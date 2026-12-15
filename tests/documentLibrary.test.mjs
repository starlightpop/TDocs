import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, realpath, rm, mkdir, readdir, readFile, writeFile, rename, symlink } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { DocumentFiles } = require('../electron/document-files.cjs')
const { DocumentLibrary } = require('../electron/document-library.cjs')

async function fixture(run) {
  const dir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'tdocs-library-unit-')))
  const directory = path.join(dir, 'Documents')
  const indexPath = path.join(dir, 'private', 'library.json')
  const files = new DocumentFiles(path.join(dir, 'private', 'opened.json'))
  const trashed = []
  const options = { directory, indexPath, files, trash: async (file) => {
    await mkdir(path.join(dir, 'Trash'), { recursive: true })
    await rename(file, path.join(dir, 'Trash', path.basename(file)))
    trashed.push(file)
  } }
  try { await run({ dir, directory, indexPath, files, options, library: new DocumentLibrary(options), trashed }) }
  finally { await rm(dir, { recursive: true, force: true }) }
}

test('文档目录只含同名 Markdown；重启继续更新同一文件', async () => fixture(async ({ library, options, directory }) => {
  let result = await library.sync([{ id: 'a', title: '我的正文', content: '第一版\n' }])
  assert.equal(result.ok, true)
  assert.deepEqual(await readdir(directory), ['我的正文.md'])
  assert.equal(await readFile(result.records[0].filePath, 'utf8'), '第一版\n')
  const next = new DocumentLibrary(options)
  result = await next.sync([{ id: 'a', title: '我的正文', content: '第二版\n' }])
  assert.equal(result.ok, true)
  assert.deepEqual(await readdir(directory), ['我的正文.md'])
  assert.equal(await readFile(result.records[0].filePath, 'utf8'), '第二版\n')
}))

test('重命名同步磁盘；同名和非法字符处理后应用标题等于文件名', async () => fixture(async ({ library, directory }) => {
  await mkdir(directory)
  await writeFile(path.join(directory, '已存在.md'), '用户原文件')
  let result = await library.sync([
    { id: 'a', title: '已存在', content: '甲' },
    { id: 'b', title: '已存在', content: '乙' },
    { id: 'c', title: '../带/斜线', content: '丙' },
  ])
  assert.equal(result.ok, true)
  assert.deepEqual(result.records.slice(0, 2).map((item) => item.title), ['已存在 (2)', '已存在 (3)'])
  for (const record of result.records) assert.equal(path.basename(record.filePath), record.title + '.md')
  result = await library.sync([{ id: 'a', title: '新标题', content: '新正文' }])
  assert.equal(result.ok, true)
  assert.equal(await readFile(path.join(directory, '新标题.md'), 'utf8'), '新正文')
  assert.ok(!(await readdir(directory)).includes('已存在 (2).md'))
  assert.equal(await readFile(path.join(directory, '已存在.md'), 'utf8'), '用户原文件')
}))

test('外部修改产生冲突，不覆盖磁盘或静默伪报已保存', async () => fixture(async ({ library, directory }) => {
  await library.sync([{ id: 'a', title: '原文件', content: '旧版' }])
  const file = path.join(directory, '原文件.md')
  await writeFile(file, '来自其他编辑器')
  const result = await library.sync([{ id: 'a', title: '新标题', content: '应用中的新草稿' }])
  assert.equal(result.ok, false)
  assert.equal(result.errors[0].code, 'CONFLICT')
  assert.equal(await readFile(file, 'utf8'), '来自其他编辑器')
  assert.deepEqual(await readdir(directory), ['原文件.md'])
  assert.equal((await library.inspect('a')).file.content, '来自其他编辑器')
}))

test('Finder 同目录改名后采用新名称，删除后不擅自重建', async () => fixture(async ({ library, directory }) => {
  await library.sync([{ id: 'a', title: '原名', content: '正文' }])
  await rename(path.join(directory, '原名.md'), path.join(directory, 'Finder 新名.md'))
  const renamed = await library.sync([{ id: 'a', title: '原名', content: '正文' }])
  assert.equal(renamed.ok, true)
  assert.equal(renamed.records[0].title, 'Finder 新名')
  assert.deepEqual(await readdir(directory), ['Finder 新名.md'])
  await rm(renamed.records[0].filePath)
  const missing = await library.sync([{ id: 'a', title: 'Finder 新名', content: '更新' }])
  assert.equal(missing.ok, false)
  assert.deepEqual(await readdir(directory), [])
}))

test('串行保存不会留下旧标题副本，也不会混淆不同文档', async () => fixture(async ({ library, directory }) => {
  const first = library.sync([{ id: 'a', title: '草稿', content: '一' }])
  const second = library.sync([{ id: 'a', title: '正式标题', content: '二' }, { id: 'b', title: '另一篇', content: '三' }])
  assert.equal((await first).ok, true)
  assert.equal((await second).ok, true)
  assert.deepEqual((await readdir(directory)).sort(), ['另一篇.md', '正式标题.md'].sort())
  assert.equal(await readFile(path.join(directory, '正式标题.md'), 'utf8'), '二')
  assert.equal(await readFile(path.join(directory, '另一篇.md'), 'utf8'), '三')
}))

test('只改变标题大小写时不会在 APFS 上保存失败', async () => fixture(async ({ library, directory }) => {
  await library.sync([{ id: 'a', title: 'hello', content: '正文' }])
  const result = await library.sync([{ id: 'a', title: 'Hello', content: '正文' }])
  assert.equal(result.ok, true)
  assert.deepEqual(await readdir(directory), ['Hello.md'])
  assert.equal(result.records[0].title, 'Hello')
}))

test('删除只将对应文档移到废纸篓，外部冲突拒绝删除', async () => fixture(async ({ library, directory, trashed }) => {
  await library.sync([{ id: 'a', title: '甲', content: '一' }, { id: 'b', title: '乙', content: '二' }])
  await writeFile(path.join(directory, '乙.md'), '其他应用的新内容')
  assert.equal((await library.remove('b')).ok, false)
  assert.equal((await library.remove('a')).ok, true)
  assert.deepEqual(trashed.map((file) => path.basename(file)), ['甲.md'])
  assert.deepEqual(await readdir(directory), ['乙.md'])
}))

test('符号链接及损坏的索引不会导致覆盖原文件', async () => fixture(async ({ library, directory, dir, indexPath, options }) => {
  await library.sync([{ id: 'a', title: '甲', content: '旧文' }])
  const outside = path.join(dir, 'outside.md')
  await writeFile(outside, '唯一原文')
  await rm(path.join(directory, '甲.md'))
  await symlink(outside, path.join(directory, '甲.md'))
  assert.equal((await library.sync([{ id: 'a', title: '甲', content: '新文' }])).ok, false)
  assert.equal(await readFile(outside, 'utf8'), '唯一原文')
  await writeFile(indexPath, '{broken')
  assert.equal((await new DocumentLibrary(options).sync([{ id: 'b', title: '乙', content: '新文' }])).ok, false)
  assert.deepEqual(await readdir(directory), ['甲.md'])
}))

test('旧版平铺文档迁移到真实分组目录，移动和文件夹改名不产生副本', async () => fixture(async ({ library, options, directory }) => {
  const docs = [{ id: 'a', title: '正文', content: '完整原文', group: 'long' }, { id: 'b', title: '随笔', content: '另一篇', group: '' }]
  await library.sync(docs)
  const grouped = new DocumentLibrary(options)
  let result = await grouped.sync(docs, [{ id: 'long', name: '长篇小说' }, { id: 'empty', name: '待写' }])
  assert.equal(result.ok, true)
  assert.equal(result.records[0].filePath, path.join(directory, '长篇小说', '正文.md'))
  assert.deepEqual((await readdir(directory)).sort(), ['长篇小说', '待写', '随笔.md'].sort())
  result = await grouped.sync(docs, [{ id: 'long', name: '连载' }])
  assert.equal(result.ok, true)
  assert.equal(await readFile(path.join(directory, '连载', '正文.md'), 'utf8'), '完整原文')
  assert.deepEqual((await readdir(directory)).sort(), ['连载', '随笔.md'].sort())
  result = await grouped.sync(docs.map(d => ({ ...d, group: '' })), [])
  assert.equal(result.ok, true)
  assert.deepEqual((await readdir(directory)).sort(), ['正文.md', '随笔.md'].sort())
}))

test('分组内重名独立处理；已有文件夹、外部文件与符号链接受到保护', async () => fixture(async ({ library, directory, dir }) => {
  await mkdir(directory)
  await mkdir(path.join(directory, '我的文件'))
  await writeFile(path.join(directory, '我的文件', '保留.txt'), '唯一数据')
  const docs = [{ id: 'a', title: '正文', content: '甲', group: 'g' }, { id: 'b', title: '正文', content: '乙', group: '' }]
  let result = await library.sync(docs, [{ id: 'g', name: '我的文件' }])
  assert.equal(result.ok, true)
  assert.equal(result.groups[0].name, '我的文件 (2)')
  assert.equal(path.basename(result.records[0].filePath), '正文.md')
  assert.equal(path.basename(result.records[1].filePath), '正文.md')
  const owned = path.join(directory, '我的文件 (2)')
  await writeFile(path.join(owned, '外来.txt'), '保留外来文件')
  result = await library.sync(docs.map(d => ({ ...d, group: '' })), [])
  assert.equal(result.ok, true)
  assert.equal(await readFile(path.join(owned, '外来.txt'), 'utf8'), '保留外来文件')
  assert.equal(await readFile(path.join(directory, '我的文件', '保留.txt'), 'utf8'), '唯一数据')
  assert.equal(result.records[0].title, '正文 (2)')
  await mkdir(path.join(dir, 'outside'))
  await library.sync(docs, [{ id: 'g', name: '目标' }])
  await rename(path.join(directory, '目标'), path.join(dir, 'moved'))
  await symlink(path.join(dir, 'outside'), path.join(directory, '目标'))
  result = await library.sync(docs.map(d => ({ ...d, content: '不得外泄' })), [{ id: 'g', name: '目标' }])
  assert.equal(result.ok, false)
  assert.deepEqual(await readdir(path.join(dir, 'outside')), [])
}))

test('移动前发现外部正文修改则保留原文件；恢复同步后继续移动', async () => fixture(async ({ library, directory }) => {
  const docs = [{ id: 'a', title: '正文', content: '原文', group: 'g' }]
  await library.sync(docs, [{ id: 'g', name: '原目录' }])
  await writeFile(path.join(directory, '原目录', '正文.md'), '外部新正文')
  const result = await library.sync(docs, [{ id: 'g', name: '新目录' }])
  assert.equal(result.ok, false)
  assert.equal(await readFile(path.join(directory, '原目录', '正文.md'), 'utf8'), '外部新正文')
  assert.deepEqual(await readdir(path.join(directory, '新目录')), [])
}))

test('移动过程中索引写入中断，重启只保留目标目录的一份完整文件', async () => fixture(async ({ library, options, directory }) => {
  const docs = [{ id: 'a', title: '正文', content: '完整正文', group: '' }]
  await library.sync(docs)
  const commit = library.commit.bind(library)
  library.commit = async () => {
    if (library.entries.a.previous) throw new Error('模拟链接完成但索引写入中断')
    return commit()
  }
  const moved = docs.map(doc => ({ ...doc, group: 'g' }))
  assert.equal((await library.sync(moved, [{ id: 'g', name: '我的小说' }])).ok, false)
  const next = new DocumentLibrary(options)
  const result = await next.sync(moved, [{ id: 'g', name: '我的小说' }])
  assert.equal(result.ok, true)
  assert.deepEqual(await readdir(directory), ['我的小说'])
  assert.deepEqual(await readdir(path.join(directory, '我的小说')), ['正文.md'])
  assert.equal(await readFile(result.records[0].filePath, 'utf8'), '完整正文')
}))

test('文件夹创建中断，重启复用已预留的空文件夹', async () => fixture(async ({ library, options, directory }) => {
  const commit = library.commit.bind(library)
  let writes = 0
  library.commit = async () => {
    if (++writes === 2) throw new Error('模拟创建文件夹后索引写入中断')
    return commit()
  }
  const groups = [{ id: 'g', name: '小说' }]
  assert.equal((await library.sync([], groups)).ok, false)
  const next = new DocumentLibrary(options)
  assert.equal((await next.sync([], groups)).ok, true)
  assert.deepEqual(await readdir(directory), ['小说'])
}))

test('分组中的 Finder 文件改名仍能定位并采用标题', async () => fixture(async ({ library, directory }) => {
  const groups = [{ id: 'g', name: '小说' }]
  const docs = [{ id: 'a', title: '原名', content: '原文', group: 'g' }]
  await library.sync(docs, groups)
  await rename(path.join(directory, '小说', '原名.md'), path.join(directory, '小说', '新名.md'))
  const result = await library.sync(docs, groups)
  assert.equal(result.ok, true)
  assert.equal(result.records[0].title, '新名')
  assert.equal((await library.identify({ files: [{ filePath: result.records[0].filePath }] })).files[0].libraryId, 'a')
}))

test('文件夹只改大小写也精确同步，不添加无意义编号', async () => fixture(async ({ library, options, directory }) => {
  const docs = [{ id: 'a', title: '正文', content: '完整原文', group: 'g' }]
  await library.sync(docs, [{ id: 'g', name: 'novel' }])
  const result = await library.sync(docs, [{ id: 'g', name: 'Novel' }])
  assert.equal(result.ok, true)
  assert.equal(result.groups[0].name, 'Novel')
  assert.deepEqual(await readdir(directory), ['Novel'])
  assert.equal(await readFile(result.records[0].filePath, 'utf8'), '完整原文')
  assert.equal((await new DocumentLibrary(options).sync(docs, [{ id: 'g', name: 'Novel' }])).ok, true)
}))
