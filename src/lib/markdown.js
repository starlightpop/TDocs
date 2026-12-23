// Markdown 识别与转换：粘贴、拖入 .md 文件以及编辑器输入规则共用。
// 注意：禁用“4 空格缩进即代码块”规则（markdown-it 默认启用）——
// VS Code 等编辑器的 md 源文件里缩进很常见，粘贴时会把普通文字误判成代码块。
// 只保留显式的围栏代码块（```）识别。
import MarkdownIt from 'markdown-it'

const md = new MarkdownIt({ html: false, breaks: true, linkify: true }).disable('code')

const BLOCK_MARKDOWN_PATTERNS = [
  /^\s{0,3}#{1,6}\s+\S/,                 // 标题
  /^\s{0,3}[-*+]\s+\S/,                  // 无序列表
  /^\s{0,3}\d+[.)]\s+\S/,                // 有序列表
  /^\s{0,3}>\s?\S?/,                     // 引用
  /^\s{0,3}```[\w-]*\s*$/,                // 围栏代码块
  /^\s{0,3}~~~[\w-]*\s*$/,                // 围栏代码块
  /^\s{0,3}[-*+]\s+\[[ xX]\]\s+\S/,     // 任务列表
  /^\s{0,3}[-*_](?:\s*[-*_]){2,}\s*$/,   // 分割线
]

const INLINE_MARKDOWN_PATTERNS = [
  /\*\*[^*\n]+\*\*/,                     // 加粗
  /__[^_\n]+__/,                           // 加粗
  /~~[^~\n]+~~/,                           // 删除线
  /`[^`\n]+`/,                             // 行内代码
  /\[[^\]\n]+\]\([^)\n]+\)/,             // 链接
  /!\[[^\]\n]*\]\([^)\n]+\)/,            // 图片
]

const WHOLE_INLINE_MARKDOWN_PATTERNS = [
  /^\s*\*\*[^*\n]+\*\*\s*$/,
  /^\s*__[^_\n]+__\s*$/,
  /^\s*~~[^~\n]+~~\s*$/,
  /^\s*`[^`\n]+`\s*$/,
  /^\s*\[[^\]\n]+\]\([^)\n]+\)\s*$/,
  /^\s*!\[[^\]\n]*\]\([^)\n]+\)\s*$/,
]

function hasMarkdownTable(text) {
  const lines = String(text || '').replace(/\r/g, '').split('\n')
  return lines.some((line, index) => (
    /\|/.test(line)
    && /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(lines[index + 1] || '')
  ))
}

function hasBlockMarkdown(text) {
  const lines = String(text || '').replace(/\r/g, '').split('\n')
  return lines.some((line) => BLOCK_MARKDOWN_PATTERNS.some((pattern) => pattern.test(line)))
    || hasMarkdownTable(text)
}

/** 判断纯文本是否具有足够明确的 Markdown 语法。 */
export function looksLikeMarkdown(text) {
  const value = String(text || '').replace(/\r/g, '')
  if (!value.trim()) return false
  if (hasBlockMarkdown(value)) return true
  if (WHOLE_INLINE_MARKDOWN_PATTERNS.some((pattern) => pattern.test(value))) return true

  const inlineHits = INLINE_MARKDOWN_PATTERNS.reduce((count, pattern) => (
    count + (pattern.test(value) ? 1 : 0)
  ), 0)
  return inlineHits >= 2
}

/**
 * 剪贴板经常同时提供 text/plain 与 text/html。
 * - TDocs 内部复制（带 data-tdocs-clipboard）绝不走 Markdown，保证内部样式 100% 无损；
 * - 若纯文本显式包含 Markdown 标题（# 标题）或围栏代码块（```），而 HTML 里并没有对应的 <h1-6> / <pre> 标签，
 *   说明 HTML 未把这些 Markdown 渲染出来（如 AI 对话框 / 网页源码 / ProseMirror 网页壳），必须优先按 Markdown 解析；
 * - 若 HTML 已真正渲染了对应语义块（如 Word/网页/飞书里已有 <h1>/<ul>/<ol>/<table>），则保留富文本，避免误伤。
 */
export function shouldPreferMarkdownPaste(text, html = '') {
  const value = String(text || '')
  if (!looksLikeMarkdown(value)) return false
  const rawHtml = String(html || '')
  if (!rawHtml.trim()) return true
  if (rawHtml.includes('data-tdocs-clipboard=')) return false

  const lines = value.replace(/\r/g, '').split('\n')
  const hasMdHeading = lines.some((line) => /^\s{0,3}#{1,6}\s+\S/.test(line))
  const hasMdFence = lines.some((line) => /^\s{0,3}(?:```|~~~)/.test(line))

  // 纯文本明确写了 # 标题但 HTML 里没有任何 <h1-6>：优先走 Markdown，避免丢失全部标题
  if (hasMdHeading && !/<h[1-6]\b/i.test(rawHtml)) return true
  // 纯文本明确写了围栏代码块但 HTML 里没有 <pre>：优先走 Markdown
  if (hasMdFence && !/<pre\b/i.test(rawHtml)) return true

  // HTML 已经具备渲染后的块级富文本语义（如 Word / 网页 / 飞书 / 公众号）时，绝不粗暴丢弃富文本
  const semanticBlockHtml = /<(?:h[1-6]|ul|ol|li|blockquote|table|thead|tbody|tr|td|th|img)\b/i
  if (semanticBlockHtml.test(rawHtml)) return false

  if (hasBlockMarkdown(value)) return true

  const semanticRichHtml = /<(?:h[1-6]|ul|ol|li|blockquote|pre|code|table|thead|tbody|tr|td|th|img|a|strong|b|em|i|del|s|u|mark)\b/i
  return !semanticRichHtml.test(rawHtml)
}

/** Markdown 文本 → HTML 字符串。 */
export function renderMarkdown(text) {
  return md.render(String(text || ''))
}

// 导入外部 .html 文件：去掉脚本、内嵌框架、事件属性和 javascript: 链接，只保留文档排版内容。
// 使用 DOMParser 惰性解析，解析过程中不会执行任何脚本或加载资源。
export function sanitizeImportedHtml(html) {
  if (typeof DOMParser === 'undefined') return String(html || '')
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html')
  doc.querySelectorAll('script, iframe, frame, frameset, object, embed, applet, link, meta, base, form, noscript').forEach((el) => el.remove())
  for (const el of doc.body.querySelectorAll('*')) {
    for (const attr of [...el.attributes]) {
      const name = attr.name.toLowerCase()
      const value = attr.value.replace(/[\s\u0000-\u001f]+/g, '').toLowerCase()
      if (name.startsWith('on') || name === 'srcdoc' || name === 'formaction'
        || (['href', 'src', 'xlink:href', 'action', 'poster'].includes(name) && /^(javascript|vbscript):/.test(value))
        || (name === 'src' && value.startsWith('data:') && !value.startsWith('data:image/'))) {
        el.removeAttribute(attr.name)
      }
    }
  }
  return doc.body.innerHTML
}
