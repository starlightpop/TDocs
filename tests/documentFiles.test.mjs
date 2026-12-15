import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, readFile, rm, symlink, unlink, readdir, chmod } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import os from 'node:os'
const { DocumentFiles } = createRequire(import.meta.url)('../electron/document-files.cjs')

async function fixture(run) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'tdocs-file-test-'))
  const file = path.join(dir, '含 空格.md')
  const registry = path.join(dir, 'profile', 'opened-files.json')
  const service = new DocumentFiles(registry)
  try { await writeFile(file, '# 原稿\n'); await run({ dir, file, registry, service }) }
  finally { await chmod(dir, 0o700).catch(() => {}); await rm(dir, { recursive: true, force: true }) }
}

test('UTF-8 BOM、CRLF、frontmatter 和代码原文在保存后仍保留', async () => fixture(async ({ file, service }) => {
  const raw = '\uFEFF---\r\ntitle: 保留\r\n---\r\n\r\n```js\r\nlet x = 1\r\n```\r\n'
  await writeFile(file, raw)
  const { files, errors } = await service.open([file])
  assert.deepEqual(errors, [])
  assert.equal(files[0].content, raw.slice(1).replace(/\r\n/g, '\n'))
  const noChange = await service.save({ ...files[0] })
  assert.equal(noChange.ok, true)
  assert.equal(await readFile(file, 'utf8'), raw)
  const saved = await service.save({ ...files[0], content: files[0].content + '追加\n' })
  assert.equal(saved.ok, true)
  assert.equal(await readFile(file, 'utf8'), raw + '追加\r\n')
}))

test('外部编辑冲突不覆盖磁盘，原草稿可以另存为新文件', async () => fixture(async ({ dir, file, service }) => {
  const { files: [opened] } = await service.open([file])
  await writeFile(file, '# 外部应用更新\n')
  const save = await service.save({ ...opened, content: '# 我的草稿\n' })
  assert.equal(save.code, 'CONFLICT')
  assert.equal(await readFile(file, 'utf8'), '# 外部应用更新\n')
  const newPath = path.join(dir, '保留草稿.md')
  const copy = await service.save({ filePath: newPath, revision: null, content: '# 我的草稿\n' }, { saveAs: true })
  assert.equal(copy.ok, true)
  assert.equal(await readFile(newPath, 'utf8'), '# 我的草稿\n')
  assert.equal((await readdir(dir)).filter((p) => p.endsWith('.tmp')).length, 0)
}))

test('未打开的路径不可写；重启可继续编辑已经打开的文档', async () => fixture(async ({ file, registry, service }) => {
  assert.equal((await service.save({ filePath: file, revision: 'x', content: '不能写' })).code, 'NOT_OPENED')
  const { files: [opened] } = await service.open([file])
  const restarted = new DocumentFiles(registry)
  const saved = await restarted.save({ ...opened, content: '重启后保存\n' })
  assert.equal(saved.ok, true)
  assert.equal(await readFile(file, 'utf8'), '重启后保存\n')
}))

test('文件已删除或替换为符号链接时，不重建旧路径、不写入新目标', async () => fixture(async ({ dir, file, service }) => {
  const { files: [opened] } = await service.open([file])
  await unlink(file)
  assert.equal((await service.save({ ...opened, content: '修改' })).code, 'ENOENT')
  const other = path.join(dir, '别的文档.md')
  await writeFile(other, '不得覆盖')
  await symlink(other, file)
  assert.equal((await service.save({ ...opened, content: '修改' })).code, 'CHANGED')
  assert.equal(await readFile(other, 'utf8'), '不得覆盖')
}))

test('并发保存使用同一旧版本时只允许一次写入', async () => fixture(async ({ file, service }) => {
  const { files: [opened] } = await service.open([file])
  const results = await Promise.all([
    service.save({ ...opened, content: '第一次' }), service.save({ ...opened, content: '第二次' }),
  ])
  assert.equal(results[0].ok, true)
  assert.equal(results[1].code, 'CONFLICT')
  assert.equal(await readFile(file, 'utf8'), '第一次')
}))

test('批量打开显示部分失败，拒绝二进制和非 UTF-8 文件', async () => fixture(async ({ dir, file, service }) => {
  const binary = path.join(dir, '损坏.md')
  await writeFile(binary, Buffer.from([0xff, 0xfe, 0]))
  const result = await service.open([file, binary, path.join(dir, '不存在.md')])
  assert.equal(result.files.length, 1)
  assert.equal(result.errors.length, 2)
  assert.equal(result.errors[0].code, 'ENCODING')
  assert.equal(result.errors[1].code, 'ENOENT')
}))

test('只读原文件保存失败，原内容和保存版本保持不变', async () => fixture(async ({ file, service }) => {
  const { files: [opened] } = await service.open([file])
  await chmod(file, 0o400)
  const saved = await service.save({ ...opened, content: '不能写入' })
  assert.equal(saved.ok, false)
  assert.equal(await readFile(file, 'utf8'), '# 原稿\n')
}))
