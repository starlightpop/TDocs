import test from 'node:test'
import assert from 'node:assert/strict'
import { extractHeadingsFromHtml } from '../src/lib/headings.js'

test('extractHeadingsFromHtml 提取全部非空各级标题并跳过空标题', () => {
  const html = '<h1></h1><h1>卷一 开端</h1><p>正文</p><h2>第一章 <strong>风起</strong></h2><h3>小节</h3><h4>四级</h4>'
  assert.deepEqual(extractHeadingsFromHtml(html), [
    { level: 1, text: '卷一 开端' },
    { level: 2, text: '第一章 风起' },
    { level: 3, text: '小节' },
    { level: 4, text: '四级' },
  ])
  assert.deepEqual(extractHeadingsFromHtml('<p>纯正文无标题</p>'), [])
})
