import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { createRequire } from 'node:module'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import path from 'node:path'
import os from 'node:os'
const require = createRequire(import.meta.url)
const source = await readFile(new URL('../electron/updater.cjs', import.meta.url), 'utf8')

test('下载校验失败清理临时文件，成功包可读取且来源受限', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'tdocs-download-'))
  const mod = { exports: {} }
  const context = {
    module: mod, process, Buffer, AbortSignal,
    require: (name) => name === 'electron' ? { app: { getPath: () => dir } } : name === './update-swap.cjs' ? require('../electron/update-swap.cjs') : require(name),
    fetch: async () => new Response('test archive bytes'),
  }
  vm.runInNewContext(source, context)
  const download = mod.exports.downloadUpdate
  const url = 'https://github.com/starlightpop/TDocs/releases/download/v0.2.13/TDocs-0.2.13-arm64-mac.zip'
  const name = 'TDocs-0.2.13-arm64-mac.zip'
  try {
    await assert.rejects(download('https://untrusted.invalid/payload', name), /来源/)
    await assert.rejects(download(url, name), /完整性校验/)
    await assert.rejects(download(url, name, null, 'sha256:' + '0'.repeat(64)), /校验失败/)
    assert.deepEqual(await readdir(path.join(dir, 'updates')), [])
    const hash = 'sha256:' + createHash('sha256').update('test archive bytes').digest('hex')
    const result = await download(url, name, null, hash)
    assert.equal(await readFile(result, 'utf8'), 'test archive bytes')
  } finally { await rm(dir, { recursive: true, force: true }) }
})
