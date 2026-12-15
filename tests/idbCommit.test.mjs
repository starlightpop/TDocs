import test from 'node:test'
import assert from 'node:assert/strict'
import { IDBFactory, IDBDatabase } from 'fake-indexeddb'
import { createIDBDriver, createStorage } from '../src/lib/idb.js'

function fresh() {
  globalThis.indexedDB = new IDBFactory()
  return createStorage({ driver: createIDBDriver() })
}

test('写请求成功后事务中止，保存必须失败', async () => {
  const s = fresh()
  await s.setDoc({ id: 'a', content: '旧正文' })
  const transaction = IDBDatabase.prototype.transaction
  IDBDatabase.prototype.transaction = function (...args) {
    const tx = transaction.apply(this, args)
    if (args[1] === 'readwrite') {
      const objectStore = tx.objectStore.bind(tx)
      tx.objectStore = (...keys) => {
        const store = objectStore(...keys)
        const put = store.put.bind(store)
        store.put = (...values) => {
          const req = put(...values)
          req.addEventListener('success', () => tx.abort())
          return req
        }
        return store
      }
    }
    return tx
  }
  try {
    await assert.rejects(s.setDoc({ id: 'a', content: '新正文' }))
    assert.equal((await s.getDoc('a')).content, '旧正文')
  } finally { IDBDatabase.prototype.transaction = transaction }
})

test('真实 IDB 与内存驱动返回相同元数据值', async () => {
  const s = fresh()
  await s.setMeta('groups', [{ id: 'g1', name: '作品' }])
  assert.deepEqual(await s.getMeta('groups'), [{ id: 'g1', name: '作品' }])
})

test('批量替换失败必须保留整个旧快照', async () => {
  const s = fresh()
  await s.setDoc({ id: 'old', content: '保留正文' })
  await assert.rejects(s.replaceDocs([{ id: 'new', content: '新正文' }, { content: '缺少主键' }]))
  assert.deepEqual(await s.getAllDocs(), [{ id: 'old', content: '保留正文' }])
})
