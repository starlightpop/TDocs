// All disk writes go through this module. Opening a file grants access to that
// canonical path; saves compare the bytes last read before replacing the file.
const fs = require('node:fs/promises')
const path = require('node:path')
const { createHash, randomUUID } = require('node:crypto')
const { pathToFileURL } = require('node:url')

const MAX_BYTES = 8 * 1024 * 1024
const supported = /\.(md|markdown|mdown|txt|html?)$/i
const markdown = /\.(md|markdown|mdown)$/i
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const normalizeText = (text) => text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
function failure(code, message) { return Object.assign(new Error(message), { code }) }
function userError(error) {
  const messages = {
    ENOENT: '文件已移动或删除，请重新打开文件，或另存为一份新文件。',
    EACCES: '没有访问此文件的权限，请检查文件权限或另存到可写位置。',
    EPERM: 'macOS 阻止了文件访问，请检查文件权限或另存到可写位置。',
    ENOSPC: '磁盘空间不足，文件尚未保存。',
    EROFS: '该位置为只读，请另存到可写位置。',
    EEXIST: '目标文件已发生变化，请重新选择保存位置。',
  }
  return { ok: false, code: error.code || 'FILE_ERROR', error: messages[error.code] || error.message || '文件操作失败。' }
}

async function readBytes(filePath) {
  const handle = await fs.open(filePath, 'r')
  try {
    const stat = await handle.stat()
    if (!stat.isFile()) throw failure('NOT_FILE', '请选择一个文档文件。')
    if (stat.size > MAX_BYTES) throw failure('TOO_LARGE', '文件超过 8 MB，请拆分后再打开。')
    // Bound the read even if another process appends while the file is open.
    const buffer = Buffer.alloc(stat.size + 1)
    let size = 0
    while (size < buffer.length) {
      const { bytesRead } = await handle.read(buffer, size, buffer.length - size, null)
      if (!bytesRead) break
      size += bytesRead
    }
    if (size > stat.size) throw failure('CHANGED', '文件正在被修改，请稍后重新打开。')
    return { bytes: buffer.subarray(0, size), stat }
  } finally { await handle.close() }
}

function describe(filePath, bytes) {
  let raw
  try { raw = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes) }
  catch { throw failure('ENCODING', '文件不是 UTF-8 文本，请先转换为 UTF-8 再打开。') }
  if (raw.includes('\0')) throw failure('ENCODING', '此文件包含二进制内容，无法作为文本打开。')
  return {
    name: path.basename(filePath), filePath, content: normalizeText(raw),
    revision: digest(bytes), isMarkdown: markdown.test(filePath),
    baseUrl: pathToFileURL(path.dirname(filePath) + path.sep).href,
  }
}

class DocumentFiles {
  constructor(registryPath) {
    this.registryPath = registryPath
    this.allowed = new Set()
    this.writes = new Map()
    this.registryWrite = Promise.resolve()
    this.ready = fs.readFile(registryPath, 'utf8').then((json) => {
      const paths = JSON.parse(json)
      if (Array.isArray(paths)) for (const p of paths) {
        if (typeof p === 'string' && path.isAbsolute(p) && supported.test(p)) this.allowed.add(p)
      }
    }).catch(() => {})
  }

  async authorize(filePath) {
    await this.ready
    if (this.allowed.has(filePath)) return
    this.allowed.add(filePath)
    // Serialize registry snapshots so a slower open cannot discard a later one.
    const snapshot = JSON.stringify([...this.allowed])
    const write = this.registryWrite.catch(() => {}).then(async () => {
      await fs.mkdir(path.dirname(this.registryPath), { recursive: true })
      const temp = this.registryPath + '.' + randomUUID() + '.tmp'
      try {
        await fs.writeFile(temp, snapshot, { mode: 0o600, flag: 'wx' })
        await fs.rename(temp, this.registryPath)
      } finally { await fs.unlink(temp).catch(() => {}) }
    })
    this.registryWrite = write
    await write
  }

  async checkKnown(filePath) {
    await this.ready
    if (!this.allowed.has(filePath)) throw failure('NOT_OPENED', '请先通过“打开文件”选择此文档。')
    const actual = await fs.realpath(filePath)
    if (actual !== filePath) throw failure('CHANGED', '文件位置已发生变化，请重新打开。')
    return actual
  }

  async open(paths, { knownOnly = false } = {}) {
    const files = [], errors = []
    for (const input of [...new Set(Array.isArray(paths) ? paths : [])].slice(0, 64)) {
      try {
        if (typeof input !== 'string' || !path.isAbsolute(input) || !supported.test(input)) {
          throw failure('UNSUPPORTED', '支持 Markdown、纯文本和 HTML 文件。')
        }
        const filePath = knownOnly ? await this.checkKnown(input) : await fs.realpath(input)
        if (!supported.test(filePath)) throw failure('UNSUPPORTED', '文件类型不受支持。')
        const { bytes } = await readBytes(filePath)
        const file = describe(filePath, bytes)
        await this.authorize(filePath)
        files.push(file)
      } catch (error) { errors.push({ name: typeof input === 'string' ? path.basename(input) : '文件', ...userError(error) }) }
    }
    return { files, errors }
  }

  async save({ filePath, revision, content }, { saveAs = false } = {}) {
    if (typeof filePath !== 'string' || !path.isAbsolute(filePath) || !markdown.test(filePath)) {
      return userError(failure('UNSUPPORTED', '请选择 .md、.markdown 或 .mdown 文件。'))
    }
    if (typeof content !== 'string' || Buffer.byteLength(content) > MAX_BYTES) {
      return userError(failure('TOO_LARGE', 'Markdown 内容超过 8 MB，无法保存。'))
    }
    if (saveAs) {
      try { filePath = path.join(await fs.realpath(path.dirname(filePath)), path.basename(filePath)) }
      catch (error) { return userError(error) }
    }
    // Serialize saves to the same path, including Save As and rapid Cmd+S.
    const previous = this.writes.get(filePath) || Promise.resolve()
    const operation = previous.catch(() => {}).then(async () => {
      let temp
      try {
        if (!saveAs) await this.checkKnown(filePath)
        let before
        try {
          const stat = await fs.lstat(filePath)
          if (stat.isSymbolicLink()) throw failure('CHANGED', '目标是符号链接，请选择实际文件。')
          before = await readBytes(filePath)
        } catch (error) {
          if (error.code !== 'ENOENT' || !saveAs || revision) throw error
        }
        const currentRevision = before ? digest(before.bytes) : null
        if (currentRevision !== revision) {
          throw failure('CONFLICT', '文件已被其他应用修改，尚未覆盖。请重新打开磁盘版本，或将当前草稿另存为新文件。')
        }
        if (before) await fs.access(filePath, fs.constants.W_OK)
        if (saveAs) await this.authorize(filePath)
        const normalized = normalizeText(content)
        const raw = before ? new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(before.bytes) : ''
        const newline = raw.includes('\r\n') ? '\r\n' : raw.includes('\r') ? '\r' : '\n'
        const output = Buffer.from((raw.startsWith('\uFEFF') ? '\uFEFF' : '') + normalized.replace(/\n/g, newline))
        if (output.length > MAX_BYTES) throw failure('TOO_LARGE', 'Markdown 内容超过 8 MB，无法保存。')
        if (!before || !output.equals(before.bytes)) {
          temp = path.join(path.dirname(filePath), `.${path.basename(filePath)}.tdocs-${randomUUID()}.tmp`)
          const handle = await fs.open(temp, 'wx', before ? before.stat.mode & 0o777 : 0o600)
          try {
            if (before) await handle.chmod(before.stat.mode & 0o777)
            await handle.writeFile(output)
            await handle.sync()
          } finally { await handle.close() }
          if (before) {
            const latest = await readBytes(filePath)
            const latestPath = await fs.realpath(filePath)
            if (digest(latest.bytes) !== revision || latestPath !== filePath || latest.stat.ino !== before.stat.ino) {
              throw failure('CONFLICT', '保存期间文件被其他应用修改，尚未覆盖。请另存为新文件。')
            }
            await fs.rename(temp, filePath)
          } else {
            // link() is exclusive: never overwrite a file created after the dialog.
            await fs.link(temp, filePath)
          }
        }
        return { ok: true, file: describe(filePath, output) }
      } catch (error) { return userError(error) }
      finally { if (temp) await fs.unlink(temp).catch(() => {}) }
    })
    this.writes.set(filePath, operation)
    try { return await operation }
    finally { if (this.writes.get(filePath) === operation) this.writes.delete(filePath) }
  }
}

module.exports = { DocumentFiles, userError, supported, markdown, digest }
