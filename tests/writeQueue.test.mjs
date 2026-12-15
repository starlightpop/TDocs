import test from 'node:test'
import assert from 'node:assert/strict'
import { createLatestWriteQueue } from '../src/lib/writeQueue.js'

test('持续输入只提交正在执行及最后一个完整快照，所有调用均返回结果', async () => {
  const enqueue = createLatestWriteQueue()
  let release
  const seen = []
  const first = enqueue(async () => { await new Promise((resolve) => { release = resolve }); seen.push(0); return { ok: true } })
  const writes = Array.from({ length: 100 }, (_, i) => enqueue(async () => { seen.push(i + 1); return { ok: true } }))
  release()
  assert.ok((await Promise.all([first, ...writes])).every((result) => result.ok))
  assert.deepEqual(seen, [0, 100])
  assert.equal((await enqueue(async () => { throw new Error('模拟磁盘失败') })).ok, false)
  assert.equal((await enqueue(async () => ({ ok: true }))).ok, true)
})
