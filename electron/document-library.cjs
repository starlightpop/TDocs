// User documents live here; Chromium databases, recovery copies and the index
// remain in userData. The index owns paths by document ID, never by title alone.
const fs = require('node:fs/promises')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { digest, userError } = require('./document-files.cjs')

const key = (name) => name.normalize('NFC').toLocaleLowerCase('en-US')
function fileTitle(value) {
  let title = String(value || '无标题文档').normalize('NFC').replace(/[\\/:*?"<>|\x00-\x1f]/g, '＿').trim().replace(/^\.+|\.+$/g, '') || '无标题文档'
  while (Buffer.byteLength(title) > 180) title = [...title].slice(0, -1).join('')
  return title
}
const problem = (code, message) => Object.assign(new Error(message), { code })

class DocumentLibrary {
  constructor({ directory, indexPath, files, trash }) {
    this.directory = directory
    this.indexPath = indexPath
    this.files = files
    this.trash = trash
    this.entries = {}
    this.groups = {}
    this.retired = []
    this.queue = Promise.resolve()
    this.ready = fs.readFile(indexPath, 'utf8').then((raw) => {
      const index = JSON.parse(raw)
      if (![1, 2].includes(index.version) || !index.entries || typeof index.entries !== 'object') throw new Error('文档目录索引损坏，原有文件已保留。')
      this.entries = index.entries
      this.groups = index.groups || {}
      this.retired = index.retired || []
      if (index.directory !== directory) throw new Error('文档目录与索引不一致，请恢复原目录。')
      for (const entry of Object.values(this.entries)) this.location(entry.name)
      for (const group of [...Object.values(this.groups), ...this.retired]) this.folderLocation(group.name)
    }).catch((error) => { if (error.code !== 'ENOENT') throw error })
    // Retain errors for callers without an unhandled rejection at app startup.
    this.ready.catch(() => {})
  }

  location(name) {
    if (typeof name !== 'string' || name.split('/').length > 2 || name.split('/').some((part) => !part || part.startsWith('.') || part.includes('\\')) || !name.endsWith('.md')) {
      throw new Error('文档文件名无效，未操作磁盘文件。')
    }
    return path.join(this.directory, name)
  }

  folderLocation(name) {
    if (typeof name !== 'string' || !name || path.basename(name) !== name || name.startsWith('.') || name.includes('\\')) throw new Error('文件夹名称无效。')
    return path.join(this.directory, name)
  }

  async checkFolder(name) {
    const folder = name ? this.folderLocation(name) : this.directory
    const stat = await fs.lstat(folder)
    if (!stat.isDirectory() || stat.isSymbolicLink() || await fs.realpath(folder) !== folder) throw problem('CHANGED', '文件夹位置已被替换，原文已保留。')
    const owner = [...Object.values(this.groups), ...this.retired].find((group) => group.name === name)
    if (owner?.ino && owner.ino !== stat.ino) throw problem('CHANGED', '文件夹已在 Finder 中移动或替换，请恢复原目录后重试。')
    return folder
  }

  async checkParent(name) {
    return this.checkFolder(path.dirname(name) === '.' ? '' : path.dirname(name))
  }

  run(work) {
    const task = this.queue.catch(() => {}).then(async () => { await this.ready; return work() })
    this.queue = task
    return task
  }

  async commit() {
    await fs.mkdir(path.dirname(this.indexPath), { recursive: true })
    const temp = this.indexPath + '.' + randomUUID() + '.tmp'
    try {
      const handle = await fs.open(temp, 'wx', 0o600)
      try {
        await handle.writeFile(JSON.stringify({ version: 2, directory: this.directory, entries: this.entries, groups: this.groups, retired: this.retired }))
        await handle.sync()
      } finally { await handle.close() }
      await fs.rename(temp, this.indexPath)
    } finally { await fs.unlink(temp).catch(() => {}) }
  }

  async chooseName(title, ownName, folder = '') {
    const directory = await this.checkFolder(folder)
    const used = new Set((await fs.readdir(directory)).map((name) => path.join(folder, name)).filter((name) => !ownName || key(name) !== key(ownName)).map(key))
    for (const entry of Object.values(this.entries)) if (entry.name !== ownName) used.add(key(entry.name))
    let chosen = fileTitle(title), suffix = 1
    while (used.has(key(path.join(folder, chosen + '.md')))) chosen = `${fileTitle(title)} (${++suffix})`
    return path.join(folder, chosen + '.md')
  }

  async syncGroups(groups) {
    const live = new Set()
    let changed = false
    for (const group of groups) {
      if (!group || typeof group.id !== 'string' || ['__proto__', 'constructor', 'prototype'].includes(group.id) || live.has(group.id) || typeof group.name !== 'string') throw new Error('文件夹数据无效。')
      live.add(group.id)
      const old = this.groups[group.id]
      if (old?.pending) await this.finishFolderCreation(old)
      if (old?.caseRename) await this.finishGroupCaseRename(old)
      if (old && (old.requestedName === group.name || old.name === group.name)) {
        await this.checkFolder(old.name)
        continue
      }
      if (old) await this.checkFolder(old.name)
      if (old && key(old.name) === key(fileTitle(group.name))) {
        old.caseRename = { from: old.name, to: fileTitle(group.name), requestedName: group.name }
        await this.commit()
        await this.finishGroupCaseRename(old)
        continue
      }
      const used = new Set((await fs.readdir(this.directory)).map(key))
      let name = fileTitle(group.name), suffix = 1
      while (used.has(key(name))) name = `${fileTitle(group.name)} (${++suffix})`
      // Reserve the directory before creating it so an interrupted creation
      // resumes at the same path instead of producing numbered empty folders.
      this.groups[group.id] = { name, requestedName: group.name, pending: true }
      if (old) this.retired.push(old)
      await this.commit()
      await this.finishFolderCreation(this.groups[group.id])
    }
    for (const [id, group] of Object.entries(this.groups)) if (!live.has(id)) {
      this.retired.push(group)
      delete this.groups[id]
      changed = true
    }
    if (changed) await this.commit()
  }

  async finishGroupCaseRename(group) {
    const { from, to, requestedName } = group.caseRename
    const old = this.folderLocation(from), next = this.folderLocation(to)
    let stat
    try { stat = await fs.lstat(next) } catch (error) { if (error.code !== 'ENOENT') throw error }
    if (!stat) stat = await fs.lstat(old)
    if (!stat.isDirectory() || stat.isSymbolicLink() || stat.ino !== group.ino) throw problem('CHANGED', '文件夹改名期间位置发生变化，未继续操作。')
    // On case-insensitive APFS both spellings refer to the owned directory.
    try { await fs.rename(old, next) } catch (error) { if (error.code !== 'ENOENT') throw error }
    const renamed = await fs.lstat(next)
    if (renamed.ino !== group.ino) throw problem('CHANGED', '文件夹改名失败，原文已保留。')
    for (const entry of Object.values(this.entries)) {
      for (const record of [entry, entry.previous, entry.move]) if (record && path.dirname(record.name) === from) record.name = path.join(to, path.basename(record.name))
    }
    group.name = to
    group.requestedName = requestedName
    delete group.caseRename
    await this.commit()
  }

  async finishFolderCreation(group) {
    try { await fs.mkdir(this.folderLocation(group.name)) }
    catch (error) {
      if (error.code !== 'EEXIST') throw error
      await this.checkFolder(group.name)
      if ((await fs.readdir(this.folderLocation(group.name))).length) throw problem('CONFLICT', '新文件夹中出现其他文件，已暂停整理，请检查该目录。')
    }
    group.ino = (await fs.lstat(this.folderLocation(group.name))).ino
    delete group.pending
    await this.commit()
  }

  async cleanupFolders() {
    for (const group of [...this.retired]) {
      if (Object.values(this.entries).some((entry) => [entry.name, entry.previous?.name, entry.move?.name].some((name) => name && path.dirname(name) === group.name))) continue
      try {
        await this.checkFolder(group.name)
        // Never recursively remove a folder: Finder may contain user-added files.
        await fs.rmdir(this.folderLocation(group.name))
      } catch (error) { if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(error.code)) throw error }
      this.retired = this.retired.filter((item) => item !== group)
      await this.commit()
    }
  }

  async finishMove(entry) {
    if (!entry.move) return
    await this.checkParent(entry.name)
    await this.checkParent(entry.move.name)
    const old = this.location(entry.name), next = this.location(entry.move.name)
    const source = await fs.lstat(old)
    if (!source.isFile() || source.isSymbolicLink() || digest(await fs.readFile(old)) !== entry.move.revision) throw problem('CONFLICT', '移动期间原文件发生变化，已保留原文件。')
    let target
    try { target = await fs.lstat(next) } catch (error) { if (error.code !== 'ENOENT') throw error }
    if (target && (!target.isFile() || target.ino !== source.ino)) throw problem('CONFLICT', '目标位置出现同名文件，已保留两边的文件。')
    const caseOnly = key(entry.name) === key(entry.move.name)
    if (caseOnly) await fs.rename(old, next)
    else if (!target) await fs.link(old, next)
    if (!caseOnly) entry.previous = { name: entry.name, revision: entry.move.revision }
    entry.name = entry.move.name
    delete entry.move
    await this.commit()
    await this.cleanupPrevious(entry)
  }

  async readEntry(entry) {
    await this.checkParent(entry.name)
    let filePath = this.location(entry.name)
    try { await fs.lstat(filePath) }
    catch (error) {
      if (error.code !== 'ENOENT' || !entry.ino) throw error
      // A Finder rename in the same directory retains the inode. Adopt its
      // visible name instead of recreating the old path or losing the document.
      const matches = []
      const parent = path.dirname(entry.name)
      for (const basename of await fs.readdir(path.dirname(filePath))) {
        const name = path.join(parent, basename)
        if (!basename.endsWith('.md') || basename.startsWith('.')) continue
        const stat = await fs.lstat(this.location(name))
        if (stat.isFile() && stat.ino === entry.ino) matches.push(name)
      }
      if (matches.length !== 1) throw error
      entry.name = matches[0]
      entry.renamedInFinder = true
      filePath = this.location(entry.name)
      await this.commit()
    }
    const stat = await fs.lstat(filePath)
    if (!stat.isFile() || stat.isSymbolicLink()) throw problem('CHANGED', '文档位置已被替换，未写入。请重新选择文件。')
    await this.files.authorize(filePath)
    const result = await this.files.open([filePath], { knownOnly: true })
    if (result.errors.length) throw problem(result.errors[0].code, result.errors[0].error)
    return result.files[0]
  }

  async cleanupPrevious(entry) {
    if (!entry.previous) return
    await this.checkParent(entry.previous.name)
    const old = this.location(entry.previous.name)
    try {
      const stat = await fs.lstat(old)
      if (!stat.isFile() || stat.isSymbolicLink() || digest(await fs.readFile(old)) !== entry.previous.revision) {
        throw problem('CONFLICT', '改名前的文件被其他应用修改，已保留两份文件，请检查后处理。')
      }
      await fs.unlink(old)
    } catch (error) { if (error.code !== 'ENOENT') throw error }
    delete entry.previous
    await this.commit()
  }

  sync(documents, groups = []) {
    return this.run(async () => {
      const records = [], errors = []
      await fs.mkdir(this.directory, { recursive: true })
      // Resolve macOS /var aliases once, keeping paths accepted by DocumentFiles.
      const actual = await fs.realpath(this.directory)
      if (actual !== this.directory) throw new Error('文档目录不是实际路径，请使用真实目录。')
      await this.syncGroups(groups)
      for (const doc of documents) {
        try {
          if (!doc || typeof doc.id !== 'string' || ['__proto__', 'constructor', 'prototype'].includes(doc.id) || typeof doc.content !== 'string') throw new Error('文档数据无效。')
          let entry = this.entries[doc.id]
          const folder = this.groups[doc.group]?.name || ''
          if (!entry) {
            entry = { name: await this.chooseName(doc.title, null, folder), requestedTitle: doc.title, revision: null, pending: true }
            this.entries[doc.id] = entry
            // Reserve before creating: a crash must not generate another copy.
            await this.commit()
          }
          await this.finishMove(entry)
          await this.cleanupPrevious(entry)
          if (entry.pending) await this.commit()
          let file
          try { file = await this.readEntry(entry) }
          catch (error) { if (error.code !== 'ENOENT' || !entry.pending) throw error }
          if (file && entry.revision !== file.revision && file.content !== doc.content) {
            throw problem('CONFLICT', '文件已在 Finder 或其他应用中修改。当前草稿已保留，请读取磁盘版本，或另存为新文件。')
          }
          let title = doc.title
          if (entry.renamedInFinder && doc.title === entry.requestedTitle) title = path.basename(entry.name, '.md')
          const moved = path.dirname(entry.name) !== (folder || '.')
          if (!moved && !entry.pending && !entry.renamedInFinder && title === entry.requestedTitle && file?.revision === entry.revision && file.content === doc.content) {
            records.push({ id: doc.id, title: path.basename(entry.name, '.md'), filePath: file.filePath, revision: entry.revision })
            continue
          }
          const save = await this.files.save({ filePath: this.location(entry.name), revision: file?.revision || null, content: doc.content }, { saveAs: !file })
          if (!save.ok) throw problem(save.code, save.error)
          entry.revision = save.file.revision
          entry.pending = false
          entry.ino = (await fs.stat(save.file.filePath)).ino
          await this.commit()

          if (moved || (title !== entry.requestedTitle && fileTitle(title) + '.md' !== path.basename(entry.name))) {
            const nextName = await this.chooseName(title, entry.name, folder)
            if (nextName !== entry.name) {
              entry.move = { name: nextName, revision: entry.revision }
              await this.commit()
              await this.finishMove(entry)
            }
          }
          entry.requestedTitle = title
          delete entry.renamedInFinder
          await this.commit()
          await this.files.authorize(this.location(entry.name))
          records.push({ id: doc.id, title: path.basename(entry.name, '.md'), filePath: this.location(entry.name), revision: entry.revision })
        } catch (error) {
          errors.push({ id: doc.id, title: doc.title, filePath: this.entries[doc.id] ? this.location(this.entries[doc.id].name) : '', ...userError(error) })
        }
      }
      await this.cleanupFolders()
      return { ok: !errors.length, records, errors, directory: this.directory, groups: Object.entries(this.groups).map(([id, group]) => ({ id, name: group.name })) }
    }).catch((error) => ({ ok: false, records: [], errors: [userError(error)], directory: this.directory }))
  }

  inspectGroup(id) {
    return this.run(async () => {
      try {
        if (!this.groups[id]) throw new Error('文件夹尚未保存，请重试。')
        return { ok: true, directory: await this.checkFolder(this.groups[id].name) }
      } catch (error) { return userError(error) }
    })
  }

  inspect(id) {
    return this.run(async () => {
      const entry = this.entries[id]
      if (!entry) return { ok: false, error: '文档尚未保存成文件，请先完成保存。' }
      try { return { ok: true, file: await this.readEntry(entry) } }
      catch (error) { return userError(error) }
    })
  }

  identify(result) {
    return this.run(async () => ({ ...result, files: result.files.map((file) => ({
      ...file, libraryId: Object.entries(this.entries).find(([, entry]) => this.location(entry.name) === file.filePath)?.[0],
    })) }))
  }

  remove(id) {
    return this.run(async () => {
      const entry = this.entries[id]
      if (!entry) return { ok: true }
      try {
        const file = await this.readEntry(entry)
        if (file.revision !== entry.revision) throw problem('CONFLICT', '文件已在其他应用中修改，未移到废纸篓。请先检查磁盘版本。')
        await this.trash(file.filePath)
        delete this.entries[id]
        await this.commit()
        return { ok: true }
      } catch (error) { return userError(error) }
    })
  }
}

module.exports = { DocumentLibrary, fileTitle }
