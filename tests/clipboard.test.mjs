import test from 'node:test'
import assert from 'node:assert/strict'
import {
  isInternalTdocsHtml,
  isSingleHttpUrl,
  normalizeTextChars,
  preparePlainTextPaste,
} from '../src/lib/clipboard.js'
import { shouldPreferMarkdownPaste } from '../src/lib/markdown.js'

test('normalizeTextChars 清理零宽字符与 &nbsp;，但严格保留中文全角缩进空格', () => {
  const input = '\uFEFF\u3000\u3000沈青禾\u00A0回到\u200B铺子\r\n第二行'
  assert.equal(normalizeTextChars(input), '\u3000\u3000沈青禾 回到铺子\n第二行')
})

test('preparePlainTextPaste 单行返回行内文本，多行独立成段并保留全角缩进且无多余空行', () => {
  assert.deepEqual(preparePlainTextPaste('青禾镇'), {
    isInline: true,
    text: '青禾镇',
    html: '',
  })

  // 微信 / 备忘录单换行多段：必须拆为独立 <p>，绝不能焊成一堆 <br>
  const singleBreak = preparePlainTextPaste('　　第一段。\n　　第二段。\n　　第三段。')
  assert.equal(singleBreak.isInline, false)
  assert.equal(singleBreak.html, '<p>　　第一段。</p><p>　　第二段。</p><p>　　第三段。</p>')

  // 网页 / 外部复制带双换行或三换行：自动吞掉多余空行，不产生空 <p>
  const multiBreak = preparePlainTextPaste('\n\n  第一段  \n\n\n  第二段\r\n\r\n第三段\n\n')
  assert.equal(multiBreak.isInline, false)
  assert.equal(multiBreak.html, '<p>第一段</p><p>第二段</p><p>第三段</p>')
})

test('isSingleHttpUrl 准确识别单条 HTTP(S) 链接并排除多行或普通文字', () => {
  assert.equal(isSingleHttpUrl('https://example.com/docs?a=1'), true)
  assert.equal(isSingleHttpUrl('  http://tdocs.app/guide  '), true)
  assert.equal(isSingleHttpUrl('参考 https://example.com'), false)
  assert.equal(isSingleHttpUrl('https://a.com\nhttps://b.com'), false)
  assert.equal(isSingleHttpUrl('javascript:alert(1)'), false)
})

test('shouldPreferMarkdownPaste 保留源码 Markdown 识别，同时不误杀 TDocs 内部复制与真实富文本', () => {
  // 源码复制（无语义外壳 HTML）→ 识别 Markdown
  assert.equal(shouldPreferMarkdownPaste('# 标题', '<div># 标题</div>'), true)
  assert.equal(shouldPreferMarkdownPaste('**重点**', '<span>**重点**</span>'), true)
  assert.equal(shouldPreferMarkdownPaste('- 列表项', '<pre>- 列表项</pre>'), true)

  // TDocs 内部复制 → 绝不降级成 Markdown
  assert.equal(
    shouldPreferMarkdownPaste('# 第一章\n1. 列表', '<h1 data-tdocs-clipboard="1">第一章</h1><ol><li>列表</li></ol>'),
    false,
  )
  assert.equal(isInternalTdocsHtml('<span data-tdocs-clipboard="1" data-tdocs-inline="1">字</span>'), true)

  // 外部 ProseMirror 网页（仅含 data-pm-slice，无 data-tdocs-clipboard）绝不误判为 TDocs 内部
  assert.equal(isInternalTdocsHtml('<p data-pm-slice="1 1 []">外部网页文字</p>'), false)
  assert.equal(
    shouldPreferMarkdownPaste('# 我给我妈借了个女儿\n\n正文\n\n# 1\n\n第一段', '<div data-pm-slice="1 1 []"><img src="avatar.png"><p>我给我妈借了个女儿</p></div>'),
    true,
  )

  // Word / 网页已渲染的富文本（已有对应语义块标签）→ 不因纯文本含 1. 或 - 而丢弃富文本样式
  assert.equal(
    shouldPreferMarkdownPaste('1. 重点条目\n2. 第二条', '<ol><li><strong>重点条目</strong></li><li>第二条</li></ol>'),
    false,
  )
  assert.equal(
    shouldPreferMarkdownPaste('# 标题\n正文', '<h1><span style="color:red">标题</span></h1><p>正文</p>'),
    false,
  )
})
