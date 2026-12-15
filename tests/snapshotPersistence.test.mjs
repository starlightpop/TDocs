import test from 'node:test'
import assert from 'node:assert/strict'
import 'fake-indexeddb/auto'
const local = new Map()
globalThis.localStorage = {
  getItem: (key) => local.get(key) ?? null,
  setItem: (key, value) => local.set(key, String(value)),
  removeItem: (key) => local.delete(key),
}
globalThis.window = {}
const { tryWriteDocs, saveDocsLocalSync, loadDocumentSnapshot, bootstrapStorage } = await import('../src/lib/storage.js')
const { storage } = await import('../src/lib/idb.js')
const doc = (content) => ({ id: 'a', title: '文档', content, updatedAt: 1 })

test('配额失败后较新的 IDB 内容优先于旧本地副本', async () => {
  saveDocsLocalSync([doc('旧正文')], 10)
  assert.equal((await tryWriteDocs([doc('新正文')], 20)).ok, true)
  assert.equal((await loadDocumentSnapshot())[0].content, '新正文')
})

test('退出前本地已保存，旧数据库不能覆盖新正文', async () => {
  saveDocsLocalSync([doc('退出前正文')], 30)
  assert.equal((await loadDocumentSnapshot())[0].content, '退出前正文')
})

test('删除最后一篇后空快照不会使旧文档复活', async () => {
  saveDocsLocalSync([], 40)
  assert.deepEqual(await loadDocumentSnapshot(), [])
  await tryWriteDocs([], 50)
  local.delete('inkdocs.documents.v1')
  assert.deepEqual(await loadDocumentSnapshot(), [])
})

test('读取旧数组格式并迁移时保留全文', async () => {
  await storage().replaceDocs([], 0)
  local.clear()
  local.set('inkdocs.documents.v1', JSON.stringify([doc('旧版本中文正文')]))
  assert.equal((await bootstrapStorage()).ok, true)
  assert.equal((await loadDocumentSnapshot())[0].content, '旧版本中文正文')
})

test('损坏的本地数据没有有效数据库副本时拒绝空白初始化', async () => {
  await storage().replaceDocs([], 0)
  local.set('inkdocs.documents.v1', '{损坏的正文数据')
  await assert.rejects(loadDocumentSnapshot(), /本地文档无法读取/)
  assert.equal(local.get('inkdocs.documents.v1'), '{损坏的正文数据')
})
