import test from 'node:test'
import assert from 'node:assert/strict'
import { computeTextStats } from '../src/lib/textStats.js'

test('中英文混排字数统计准确', () => {
  const cn = computeTextStats('沈青禾回到青禾铺时，何嫂已经把柜面收拾干净。')
  assert.equal(cn.words, 20)
  assert.equal(cn.readMinutes, 1)

  const mixed = computeTextStats('TDocs 0.2.22 支持 Markdown 与长篇小说写作')
  // TDocs(1) + 0(1) + 2(1) + 22(1) + 支(1)持(1) + Markdown(1) + 与长篇小说写作(7) = 14
  assert.equal(mixed.words, 14)

  const empty = computeTextStats('')
  assert.deepEqual(empty, { words: 0, chars: 0, nonSpaceChars: 0, readMinutes: 0 })
})
