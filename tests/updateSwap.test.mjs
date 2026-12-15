import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
const { createMacUpdateScript } = createRequire(import.meta.url)('../electron/update-swap.cjs')

for (const valid of [true, false]) {
  test(valid ? '更新保留旧应用并替换为已准备版本（含空格路径）' : '无效更新目录不会移动或删除原应用', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'tdocs-update-'))
    const app = path.join(dir, 'TDocs with spaces.app')
    const stage = path.join(dir, 'stage.app')
    const backup = path.join(dir, 'previous.app')
    const script = path.join(dir, 'apply.sh')
    try {
      await mkdir(app)
      await writeFile(path.join(app, 'version'), 'old')
      if (valid) {
        await mkdir(path.join(stage, 'Contents/MacOS'), { recursive: true })
        await writeFile(path.join(stage, 'version'), 'new')
      }
      await writeFile(script, createMacUpdateScript({ relaunch: false }))
      const run = () => execFileSync('/bin/bash', [script, app, stage, backup, '99999999'])
      if (valid) {
        run()
        assert.equal(await readFile(path.join(app, 'version'), 'utf8'), 'new')
        assert.equal(await readFile(path.join(backup, 'version'), 'utf8'), 'old')
      } else {
        assert.throws(run)
        assert.equal(await readFile(path.join(app, 'version'), 'utf8'), 'old')
      }
    } finally { await rm(dir, { recursive: true, force: true }) }
  })
}

test('新应用移动失败时旧应用自动回到原路径', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'tdocs-rollback-'))
  const app = path.join(dir, 'TDocs.app')
  const stage = path.join(app, 'staging/TDocs.app')
  const backup = path.join(dir, 'previous.app')
  const script = path.join(dir, 'apply.sh')
  try {
    await mkdir(path.join(stage, 'Contents/MacOS'), { recursive: true })
    await writeFile(path.join(app, 'version'), 'old')
    await writeFile(script, createMacUpdateScript({ relaunch: false }))
    assert.throws(() => execFileSync('/bin/bash', [script, app, stage, backup, '99999999'], { stdio: 'pipe' }))
    assert.equal(await readFile(path.join(app, 'version'), 'utf8'), 'old')
  } finally { await rm(dir, { recursive: true, force: true }) }
})
