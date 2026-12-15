import test from 'node:test'
import assert from 'node:assert/strict'
import { Schema } from '@tiptap/pm/model'
import { chapterText } from '../src/lib/headings.js'
const schema = new Schema({ nodes: {
  doc: { content: 'block+' }, text: { group: 'inline' },
  paragraph: { content: 'inline*', group: 'block' },
  heading: { attrs: { level: { default: 1 } }, content: 'inline*', group: 'block' },
  hardBreak: { inline: true, group: 'inline' },
} })
const p = text => schema.node('paragraph', null, text ? schema.text(text) : [])
const h = (level, text) => schema.node('heading', { level }, text ? schema.text(text) : [])
const editor = nodes => ({ state: { doc: schema.node('doc', null, nodes) } })
test('复制章节包含标题、空段和下级小标题，不包含同级下一章', () => {
  const ed = editor([p('前言'), h(1, '第一章'), p('第一段'), p(''), h(2, '回家'), p('章内正文'), h(1, '第二章'), p('不应复制')])
  assert.equal(chapterText(ed, 0), '第一章\n\n第一段\n\n\n\n回家\n\n章内正文')
  assert.equal(chapterText(ed, 1), '回家\n\n章内正文')
})
test('末章复制到文末；高级标题也结束当前章；重复标题按位置区分', () => {
  const ed = editor([h(2, '相同章名'), p('甲'), h(1, '新卷'), h(2, '相同章名'), p('乙')])
  assert.equal(chapterText(ed, 0), '相同章名\n\n甲')
  assert.equal(chapterText(ed, 2), '相同章名\n\n乙')
})
test('空标题不影响大纲索引，软换行保留，缺失标题明确失败', () => {
  const ed = editor([h(1, ''), h(1, '正文'), schema.node('paragraph', null, [schema.text('上行'), schema.node('hardBreak'), schema.text('下行')])])
  assert.equal(chapterText(ed, 0), '正文\n\n上行\n下行')
  assert.throws(() => chapterText(ed, 9), /标题/)
  assert.throws(() => chapterText(null, 0), /文档/)
})
