// 统一剪贴板序列化与粘贴清洗模块
// 目标：
// 1. 复制出去：自然段落单换行（无多余空行）、保留中文全角缩进与代码缩进、行内选区不包 <p>、表格制表符分列、不强加 Markdown 符号；同时支持显式“复制为 Markdown”。
// 2. 粘贴进来：清理 Word/WPS/Google Docs/微信/网页的假空行、暗色隐身色、白底块、假加粗与垃圾标签；纯文本智能分段不焊死 <br>；TDocs 内部粘贴 100% 无损保真。

import { DOMSerializer as PMDOMSerializer, Slice } from '@tiptap/pm/model'
import { documentBodyToMarkdown } from './exporter.js'
import { sanitizeImportedHtml } from './markdown.js'

export const TDOCS_CLIPBOARD_ATTR = 'data-tdocs-clipboard'
export const TDOCS_INLINE_ATTR = 'data-tdocs-inline'

const ZERO_WIDTH_RE = /[\u200B\u200C\u200D\uFEFF\u00AD]/g

const escapeHtml = (text) =>
  String(text || '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]))

/** 清理不可见脏字符与不间断空格，但严格保留中文全角空格（\u3000）与制表符。 */
export function normalizeTextChars(text) {
  return String(text || '')
    .replace(/\r\n?/g, '\n')
    .replace(ZERO_WIDTH_RE, '')
    .replace(/\u00A0/g, ' ')
}

/** 检测粘贴纯文本是否为单个 HTTP(S) 链接（用于“选中文字粘贴链接自动加超链接”）。 */
export function isSingleHttpUrl(text) {
  const trimmed = String(text || '').trim()
  if (!trimmed || /\s/.test(trimmed)) return false
  return /^https?:\/\/[^\s<>"{}|\\^`[\]]+$/i.test(trimmed)
}

/** 判断 HTML 是否来自 TDocs 自身复制（只认 TDocs 专属标记，绝不误把外部 ProseMirror 网页的 data-pm-slice 当成内部复制）。 */
export function isInternalTdocsHtml(html) {
  return String(html || '').includes(`${TDOCS_CLIPBOARD_ATTR}=`)
}

/** 判断粘贴是否仅包含图片（例如从微信/浏览器/预览复制图片，同时附带空 HTML 或仅含 <img>）。 */
export function isImageOnlyClipboard(text, html) {
  const cleanText = normalizeTextChars(text).trim()
  if (cleanText && !/^[^\n]+\.(?:png|jpe?g|gif|webp|bmp|tiff?|heic|svg)$/i.test(cleanText)) {
    return false
  }
  const rawHtml = String(html || '').trim()
  if (!rawHtml) return true
  if (typeof DOMParser === 'undefined') return !cleanText
  const doc = new DOMParser().parseFromString(rawHtml, 'text/html')
  doc.querySelectorAll('style, script, meta, link, title').forEach((el) => el.remove())
  const visibleText = normalizeTextChars(doc.body.textContent || '').trim()
  const hasImg = Boolean(doc.body.querySelector('img'))
  return hasImg && !visibleText
}

// ---------- 复制（Copy / Cut）序列化 ----------

/** 判断选区切片是否为“单块内行内局部选区”（例如只选中半句话，不应外包 <p> 导致粘贴断行）。 */
export function isInlineFragmentSlice(slice) {
  if (!slice || slice.content.childCount !== 1) return false
  const first = slice.content.firstChild
  if (!first) return false
  if (first.isInline || first.isText) return true
  // 只有单文本块且两端均未跨出块边界（openStart > 0 && openEnd > 0）时，才是纯粹的行内局部选区
  if ((first.type.name === 'paragraph' || first.type.name === 'heading' || first.type.name === 'codeBlock')
    && slice.openStart >= 1 && slice.openEnd >= 1) {
    return true
  }
  return false
}

/** 将 ProseMirror 节点转为所见即所得纯文本（自然段落单换行，真实空段保留空行，保留全角缩进）。 */
function blockNodeToPlainText(node, listContext = null) {
  const name = node.type.name
  if (name === 'hardBreak') return '\n'
  if (name === 'text') return node.text || ''
  if (name === 'horizontalRule') return '---'
  if (name === 'image') return node.attrs?.alt ? `[图片：${node.attrs.alt}]` : ''

  if (name === 'codeBlock') {
    return node.textContent
  }

  if (name === 'paragraph' || name === 'heading') {
    let out = ''
    node.forEach((child) => {
      if (child.isText) out += child.text || ''
      else if (child.type.name === 'hardBreak') out += '\n'
      else if (child.type.name === 'image') out += child.attrs?.alt ? `[图片：${child.attrs.alt}]` : ''
      else out += child.textContent || ''
    })
    return out
  }

  if (name === 'blockquote') {
    const lines = []
    node.forEach((child) => {
      lines.push(blockNodeToPlainText(child))
    })
    return lines.join('\n')
  }

  if (name === 'bulletList' || name === 'orderedList' || name === 'taskList') {
    const depth = listContext ? listContext.depth + 1 : 0
    const indent = '  '.repeat(depth)
    const start = Number(node.attrs?.start || 1)
    const items = []
    node.forEach((li, _offset, index) => {
      const prefix = name === 'orderedList'
        ? `${start + index}. `
        : name === 'taskList'
          ? (li.attrs?.checked ? '[x] ' : '[ ] ')
          : '- '
      const parts = []
      li.forEach((child) => {
        if (child.type.name === 'bulletList' || child.type.name === 'orderedList' || child.type.name === 'taskList') {
          parts.push(blockNodeToPlainText(child, { depth }))
        } else {
          parts.push(blockNodeToPlainText(child))
        }
      })
      if (!parts.length) {
        items.push(`${indent}${prefix}`.trimEnd())
      } else {
        const [first, ...rest] = parts
        items.push(`${indent}${prefix}${first}`)
        for (const sub of rest) {
          // 嵌套列表自带缩进，普通后续段落补齐缩进
          if (/^\s*(?:- |\d+\. |\[[ x]\] )/.test(sub)) items.push(sub)
          else items.push(`${indent}  ${sub}`)
        }
      }
    })
    return items.join('\n')
  }

  if (name === 'table') {
    const rows = []
    node.forEach((row) => {
      const cells = []
      row.forEach((cell) => {
        const cellLines = []
        cell.forEach((child) => cellLines.push(blockNodeToPlainText(child)))
        cells.push(cellLines.join(' ').replace(/\s*\n\s*/g, ' ').trim())
      })
      rows.push(cells.join('\t'))
    })
    return rows.join('\n')
  }

  // 兜底：遍历子块
  const lines = []
  node.forEach((child) => {
    lines.push(blockNodeToPlainText(child, listContext))
  })
  return lines.join('\n')
}

/** 将 ProseMirror Slice 序列化为干净、无多余空行的纯文本。 */
export function serializeSliceToPlainText(slice) {
  if (!slice || slice.content.size === 0) return ''
  // 单块内局部选区（如选中半句话或几行代码）：直接提取内容，不额外附带换行
  if (isInlineFragmentSlice(slice)) {
    const first = slice.content.firstChild
    if (first.isInline || first.isText) return first.textContent || ''
    return blockNodeToPlainText(first)
  }
  const lines = []
  slice.content.forEach((child) => {
    lines.push(blockNodeToPlainText(child))
  })
  return lines.join('\n')
}

/** 构造 ProseMirror 标准 data-pm-slice 属性，确保粘回 TDocs 时选区开合度完全无损。 */
function formatPmSliceAttr(slice) {
  return `${slice.openStart} ${slice.openEnd} []`
}

/**
 * 将选区 Slice 序列化为剪贴板荷载（默认干净模式：text/plain 单换行无空行，text/html 行内不包 <p> 且带内部保真标记）。
 * 当 mode === 'markdown' 时，text/plain 输出规范 Markdown（专供“复制为 Markdown”菜单与快捷键）。
 */
export function serializeSliceForClipboard(slice, schema, { mode = 'rich', inCodeBlock = false, preserveSingleBlock = false } = {}) {
  if (!slice || slice.content.size === 0) return null
  const serializer = PMDOMSerializer.fromSchema(schema)

  // 代码块内部复制（普通模式）：纯代码文本，不包 <pre> 或 ``` 围栏，方便直接粘到终端 / IDE
  if (inCodeBlock && mode !== 'markdown') {
    const plain = serializeSliceToPlainText(slice)
    if (!plain) return null
    return {
      text: plain,
      html: `<span ${TDOCS_CLIPBOARD_ATTR}="1" ${TDOCS_INLINE_ATTR}="1">${escapeHtml(plain).replace(/\n/g, '<br>')}</span>`,
    }
  }

  const inlineOnly = !preserveSingleBlock && isInlineFragmentSlice(slice)
  const wrapper = document.createElement('div')
  if (inlineOnly && !slice.content.firstChild.isInline && !slice.content.firstChild.isText) {
    // 剥掉外层 <p>/<h1-6> 壳，只序列化行内节点，避免粘到 Word/备忘录/TDocs 句中时劈出换行和空行
    wrapper.append(serializer.serializeFragment(slice.content.firstChild.content))
  } else {
    wrapper.append(serializer.serializeFragment(slice.content))
  }

  // 在根节点打上 TDocs 内部标记与 ProseMirror slice 边界信息
  let html = ''
  if (inlineOnly) {
    html = `<span ${TDOCS_CLIPBOARD_ATTR}="1" ${TDOCS_INLINE_ATTR}="1" data-pm-slice="${formatPmSliceAttr(slice)}">${wrapper.innerHTML}</span>`
  } else {
    const firstEl = wrapper.firstElementChild
    if (firstEl) {
      firstEl.setAttribute(TDOCS_CLIPBOARD_ATTR, '1')
      firstEl.setAttribute('data-pm-slice', formatPmSliceAttr(slice))
    }
    html = firstEl ? wrapper.innerHTML : `<div ${TDOCS_CLIPBOARD_ATTR}="1" data-pm-slice="${formatPmSliceAttr(slice)}">${wrapper.innerHTML}</div>`
  }

  if (mode === 'markdown') {
    // 完整序列化（保留标题/列表外层结构）以生成规范 Markdown
    const fullWrap = document.createElement('div')
    fullWrap.append(serializer.serializeFragment(slice.content))
    const md = documentBodyToMarkdown(fullWrap.innerHTML, { preserveImages: true }).replace(/\n{3,}/g, '\n\n').trim()
    return { text: md || serializeSliceToPlainText(slice), html }
  }

  const text = serializeSliceToPlainText(slice)
  return { text, html }
}

/**
 * 清洗并序列化来自只读 DOM（如右侧对照分屏 SplitPane）的选区复制：
 * 去除暗黑/彩色主题容器底色，纯文本按自然段落单换行，不产生双换行空行。
 */
export function serializeDomSelectionForClipboard(selection) {
  if (!selection || selection.isCollapsed || !selection.rangeCount) return null
  const range = selection.getRangeAt(0)
  const container = document.createElement('div')
  container.append(range.cloneContents())

  // 纯文本：如果选区完全在单个块内且不含多个块标签，不额外加换行；跨块时每块单换行
  const blocks = container.querySelectorAll('p, h1, h2, h3, h4, h5, h6, li, blockquote, pre, tr')
  let text = ''
  if (blocks.length === 0) {
    text = normalizeTextChars(container.textContent || '')
  } else {
    text = domContainerToPlainText(container)
  }

  // 富文本：剥掉暗色/容器底色与默认字色，仅留干净语义 HTML；单段局部选区剥去外层 <p> 壳防止粘进句中劈行
  let cleanedHtml = cleanPastedHtml(container.innerHTML)
  if (blocks.length === 1 && typeof DOMParser !== 'undefined' && cleanedHtml) {
    const tmp = new DOMParser().parseFromString(cleanedHtml, 'text/html')
    if (tmp.body.children.length === 1 && tmp.body.firstElementChild.tagName.toLowerCase() === 'p') {
      cleanedHtml = tmp.body.firstElementChild.innerHTML
    }
  }
  return { text, html: cleanedHtml || escapeHtml(text) }
}

function domContainerToPlainText(root) {
  const lines = []
  const walk = (node) => {
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        const val = normalizeTextChars(child.textContent || '')
        if (val.replace(/[ \t\n]+/g, '') || /\u3000/.test(val)) {
          if (lines.length === 0) lines.push(val.replace(/^\n+|\n+$/g, ''))
          else lines[lines.length - 1] += val.replace(/\n+/g, '')
        }
        continue
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue
      const tag = child.tagName.toLowerCase()
      if (tag === 'br') {
        if (lines.length === 0) lines.push('')
        else lines[lines.length - 1] += '\n'
      } else if (tag === 'pre') {
        lines.push(normalizeTextChars(child.textContent || '').replace(/\n$/, ''))
      } else if (tag === 'tr') {
        const cells = [...child.children].map((td) => normalizeTextChars(td.textContent || '').replace(/\s*\n\s*/g, ' ').trim())
        lines.push(cells.join('\t'))
      } else if (tag === 'table' || tag === 'thead' || tag === 'tbody' || tag === 'ul' || tag === 'ol' || tag === 'blockquote' || tag === 'div' || tag === 'article' || tag === 'section') {
        walk(child)
      } else if (/^(?:p|h[1-6]|li)$/.test(tag)) {
        const cellText = inlineDomToPlainText(child)
        lines.push(cellText)
      } else {
        const val = inlineDomToPlainText(child)
        if (val) {
          if (lines.length === 0) lines.push(val)
          else lines[lines.length - 1] += val
        }
      }
    }
  }
  walk(root)
  return lines.join('\n')
}

function inlineDomToPlainText(el) {
  let out = ''
  for (const child of el.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) out += normalizeTextChars(child.textContent || '')
    else if (child.nodeType === Node.ELEMENT_NODE) {
      const tag = child.tagName.toLowerCase()
      if (tag === 'br') out += '\n'
      else out += inlineDomToPlainText(child)
    }
  }
  return out
}

// ---------- 粘贴（Paste）清洗与标准化 ----------

/** 解析 CSS 颜色字符串为 RGB，用于识别暗黑/纯黑/纯白/低饱和度默认灰。 */
function parseCssColor(raw) {
  const value = String(raw || '').trim().toLowerCase()
  if (!value || value === 'transparent' || value === 'inherit' || value === 'initial' || value === 'unset' || value === 'currentcolor' || value === 'windowtext' || value === 'auto') {
    return { neutral: true, transparent: true }
  }
  if (value === 'black') return { r: 0, g: 0, b: 0, a: 1 }
  if (value === 'white') return { r: 255, g: 255, b: 255, a: 1 }
  const rgbMatch = /^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/.exec(value)
  if (rgbMatch) {
    const a = rgbMatch[4] !== undefined ? Number(rgbMatch[4]) : 1
    if (a <= 0.05) return { neutral: true, transparent: true }
    return { r: Number(rgbMatch[1]), g: Number(rgbMatch[2]), b: Number(rgbMatch[3]), a }
  }
  const hexMatch = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(value)
  if (hexMatch) {
    let hex = hexMatch[1]
    if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('')
    const r = parseInt(hex.slice(0, 2), 16)
    const g = parseInt(hex.slice(2, 4), 16)
    const b = parseInt(hex.slice(4, 6), 16)
    const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1
    if (a <= 0.05) return { neutral: true, transparent: true }
    return { r, g, b, a }
  }
  return null
}

/** 判断颜色是否属于“默认正文黑/灰/白”（在深色或彩色主题下会导致隐身或割裂，应移除）。 */
function isDefaultNeutralTextColor(raw) {
  const c = parseCssColor(raw)
  if (!c) return false
  if (c.neutral || c.transparent) return true
  const max = Math.max(c.r, c.g, c.b)
  const min = Math.min(c.r, c.g, c.b)
  const spread = max - min
  const lum = (0.299 * c.r + 0.587 * c.g + 0.114 * c.b) / 255
  // 几乎无彩度（黑白灰）或极深/极浅色，均视为默认正文色/主题色，不保留硬编码
  return spread <= 28 || lum <= 0.14 || lum >= 0.92
}

/** 判断背景色是否属于外部网页/Word 容器底色（白底/透明/中性灰/深色底），而非真正有语义的荧光高亮。 */
function isDefaultNeutralBgColor(raw) {
  const c = parseCssColor(raw)
  if (!c) return true
  if (c.neutral || c.transparent) return true
  const max = Math.max(c.r, c.g, c.b)
  const min = Math.min(c.r, c.g, c.b)
  const spread = max - min
  const lum = (0.299 * c.r + 0.587 * c.g + 0.114 * c.b) / 255
  // 白色、浅灰底、纯黑/深灰底一律剥掉，仅保留有明显彩度的高亮色（如黄/绿/蓝/粉）
  return spread <= 26 || lum >= 0.96 || lum <= 0.2
}

/** 判断一个块元素是否只包含空白、&nbsp;、零宽字符或单个 <br>（属于假空行）。 */
function isEmptyBlockElement(el) {
  if (!el || el.nodeType !== Node.ELEMENT_NODE) return false
  if (el.querySelector('img, table, hr, pre, code, iframe, video, audio')) return false
  const text = normalizeTextChars(el.textContent || '').replace(/[ \t\n\r\u3000]+/g, '')
  return text.length === 0
}

/** 递归把元素内尾随的无意义 <br> 清掉（如 <p>第一段<br></p>）。 */
function stripTrailingBr(el) {
  while (el.lastChild) {
    const last = el.lastChild
    if (last.nodeType === Node.TEXT_NODE && !normalizeTextChars(last.textContent || '').trim()) {
      last.remove()
      continue
    }
    if (last.nodeType === Node.ELEMENT_NODE && last.tagName.toLowerCase() === 'br') {
      last.remove()
      continue
    }
    break
  }
}

/** 把单个块内连续双 <br><br> 拆分为真正独立段落，避免粘贴网页/微信长文时整篇粘成一段。 */
function splitDoubleBrParagraphs(doc) {
  const candidates = [...doc.body.querySelectorAll('p, div')]
  for (const block of candidates) {
    if (!block.parentElement) continue
    if (block.closest('pre, table, li')) continue
    // 只处理直接包含行内内容（不含嵌套块级标签）的 p/div
    if (block.querySelector('p, div, h1, h2, h3, h4, h5, h6, ul, ol, table, blockquote, pre')) continue
    const html = block.innerHTML
    if (!/<br\s*\/?>\s*(?:&nbsp;|\s)*<br\s*\/?>/i.test(html)) continue
    const parts = html
      .split(/(?:<br\s*\/?>\s*(?:&nbsp;|\s)*){2,}/i)
      .map((part) => part.trim())
      .filter(Boolean)
    if (parts.length <= 1) continue
    const frag = doc.createDocumentFragment()
    for (const part of parts) {
      const p = doc.createElement('p')
      p.innerHTML = part
      stripTrailingBr(p)
      if (!isEmptyBlockElement(p)) frag.append(p)
    }
    if (frag.childNodes.length) block.replaceWith(frag)
  }
}

/**
 * 深度清洗来自外部应用（Word / WPS / 微信 / 公众号 / 网页 / Google Docs / 飞书 / 备忘录）的粘贴 HTML。
 */
export function cleanPastedHtml(rawHtml) {
  const source = String(rawHtml || '')
  if (!source.trim()) return ''
  // 先剔除 Word / Office 条件注释（<!--[if gte mso 9]>...<![endif]-->）与 StartFragment 标记，再过安全过滤
  const withoutComments = source
    .replace(/<!--\[if[\s\S]*?<!\[endif\]-->/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\/?o:p[^>]*>/gi, '')
    .replace(/<\/?(?:w|m|v):[^>]*>/gi, '')
  const safe = sanitizeImportedHtml(withoutComments)
  if (typeof DOMParser === 'undefined') return safe

  const doc = new DOMParser().parseFromString(safe, 'text/html')

  // 1. 移除非内容标签、隐藏节点与 1×1 追踪像素图片
  doc.querySelectorAll('style, title, meta, link, xml, script, noscript, svg').forEach((el) => el.remove())
  for (const el of [...doc.body.querySelectorAll('*')]) {
    const style = (el.getAttribute('style') || '').toLowerCase()
    if (/display\s*:\s*none|visibility\s*:\s*hidden/.test(style)) {
      el.remove()
      continue
    }
    if (el.tagName.toLowerCase() === 'img') {
      const w = Number(el.getAttribute('width'))
      const h = Number(el.getAttribute('height'))
      const src = el.getAttribute('src') || ''
      // 过滤 1×1 统计像素和无法访问的本地 file:// 裂图
      if ((w === 1 && h === 1) || /^file:\/\//i.test(src)) {
        el.remove()
      }
    }
  }

  // 2. 解包 Google Docs 臭名昭著的 <b style="font-weight:normal" id="docs-internal-guid-..."> 整篇假加粗外壳
  for (const el of [...doc.body.querySelectorAll('b, strong')]) {
    const fw = (el.style?.fontWeight || '').trim().toLowerCase()
    const isGoogleWrapper = /^docs-internal-guid-/i.test(el.id || '') || fw === 'normal' || fw === '400'
    if (isGoogleWrapper) {
      el.replaceWith(...el.childNodes)
    }
  }

  // 2.5 将网页/AI 对话框常用的 ARIA 语义标题（role="heading"）与大字号加粗单行标题段规整为真实 <h1>-<h6>
  for (const el of [...doc.body.querySelectorAll('[role="heading"]')]) {
    const tag = el.tagName.toLowerCase()
    if (/^h[1-6]$/.test(tag)) continue
    const level = Math.max(1, Math.min(6, Number(el.getAttribute('aria-level')) || 2))
    const heading = doc.createElement(`h${level}`)
    heading.append(...el.childNodes)
    el.replaceWith(heading)
  }

  // 3. 清理外部样式污染（默认黑/灰字色、白底块、网页杂乱字体与常规正文字号），保留真正有意义的彩色/高亮/对齐/粗体与大字号标题
  for (const el of [...doc.body.querySelectorAll('*')]) {
    const tag = el.tagName.toLowerCase()
    if (el.hasAttribute('class')) el.removeAttribute('class')
    if (el.hasAttribute('id')) el.removeAttribute('id')
    if (el.hasAttribute('data-pm-slice')) el.removeAttribute('data-pm-slice')

    if (el.hasAttribute('style')) {
      const keep = []
      const textAlign = (el.style.textAlign || '').trim().toLowerCase()
      if (['center', 'right', 'justify'].includes(textAlign) && /^(?:p|h[1-6]|div|blockquote|li|td|th)$/.test(tag)) {
        keep.push(`text-align: ${textAlign}`)
      }
      const color = (el.style.color || '').trim()
      if (color && !isDefaultNeutralTextColor(color)) {
        keep.push(`color: ${color}`)
      }
      const bg = (el.style.backgroundColor || '').trim()
      if (bg && !isDefaultNeutralBgColor(bg)) {
        if (tag === 'span') {
          const mark = doc.createElement('mark')
          mark.setAttribute('data-color', bg)
          mark.setAttribute('style', `background-color: ${bg}`)
          mark.append(...el.childNodes)
          el.append(mark)
        } else {
          keep.push(`background-color: ${bg}`)
        }
      }
      const fw = (el.style.fontWeight || '').trim().toLowerCase()
      const isBoldStyle = fw === 'bold' || fw === 'bolder' || Number(fw) >= 600
      const fsMatch = /^([\d.]+)\s*(px|pt|rem|em)$/i.exec((el.style.fontSize || '').trim())
      const fontSizePx = fsMatch
        ? Number(fsMatch[1]) * ({ px: 1, pt: 1.333, rem: 16, em: 16 }[fsMatch[2].toLowerCase()] || 1)
        : 0
      const elText = normalizeTextChars(el.textContent || '').trim()
      const hasWholeBoldChild = !isBoldStyle
        && el.children.length === 1
        && /^(?:b|strong)$/i.test(el.firstElementChild.tagName)
        && normalizeTextChars(el.firstElementChild.textContent || '').trim() === elText

      // 若网页用大号加粗的独立短行 <p>/<div> 模拟标题（如 ≥20px 且加粗、无子块），转为真实 <h1>/<h2>
      const isFakeHeadingBlock = (tag === 'p' || tag === 'div')
        && !el.closest('table, li, blockquote, pre')
        && !el.querySelector('p, div, h1, h2, h3, h4, h5, h6, ul, ol, table, blockquote, pre, br')
        && fontSizePx >= 20
        && (isBoldStyle || hasWholeBoldChild)
        && elText.length > 0
        && elText.length <= 60

      if (isFakeHeadingBlock) {
        const heading = doc.createElement(fontSizePx >= 24 ? 'h1' : 'h2')
        if (keep.length) heading.setAttribute('style', keep.join('; '))
        heading.append(...el.childNodes)
        el.replaceWith(heading)
        continue
      }

      if (isBoldStyle && (tag === 'span' || tag === 'p' || tag === 'div') && !el.querySelector('p, div, h1, h2, h3, h4, h5, h6, ul, ol, table, blockquote, pre')) {
        const strong = doc.createElement('strong')
        strong.append(...el.childNodes)
        el.append(strong)
      }
      const fs = (el.style.fontStyle || '').trim().toLowerCase()
      if (fs === 'italic' && tag === 'span') {
        const em = doc.createElement('em')
        em.append(...el.childNodes)
        el.append(em)
      }
      const td = (el.style.textDecoration || el.style.textDecorationLine || '').trim().toLowerCase()
      if (td.includes('underline') && tag === 'span') {
        const u = doc.createElement('u')
        u.append(...el.childNodes)
        el.append(u)
      }
      if (td.includes('line-through') && tag === 'span') {
        const s = doc.createElement('s')
        s.append(...el.childNodes)
        el.append(s)
      }
      if (keep.length) el.setAttribute('style', keep.join('; '))
      else el.removeAttribute('style')
    }

    // 剥掉没有任何属性的无意义 <span> 外壳，减小 DOM 噪音
    if (tag === 'span' && el.attributes.length === 0) {
      el.replaceWith(...el.childNodes)
    }
  }

  // 4. 清理文本节点里的零宽字符与多余 &nbsp;（完整保留中文全角空格 \u3000）
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
  let textNode
  while ((textNode = walker.nextNode())) {
    if (textNode.parentElement?.closest('pre, code')) {
      textNode.textContent = String(textNode.textContent || '').replace(/\r\n?/g, '\n').replace(ZERO_WIDTH_RE, '')
    } else {
      textNode.textContent = normalizeTextChars(textNode.textContent || '')
    }
  }

  // 5. 段内双 <br><br> 拆成独立段落；去掉每个段落末尾的多余尾随 <br>
  splitDoubleBrParagraphs(doc)
  for (const el of [...doc.body.querySelectorAll('p, div, h1, h2, h3, h4, h5, h6, li')]) {
    if (!el.closest('pre')) stripTrailingBr(el)
  }

  // 6. 移除外部排版夹塞的空段落（<p>&nbsp;</p>、<p><br></p>、空 <div>）——彻底终结粘贴满屏空行
  const removeEmptyBlocks = (parent) => {
    for (const child of [...parent.children]) {
      const tag = child.tagName.toLowerCase()
      if ((tag === 'p' || tag === 'div') && isEmptyBlockElement(child)) {
        child.remove()
      } else if (tag === 'td' || tag === 'th' || tag === 'li') {
        const emptyPs = [...child.children].filter((el) => el.tagName.toLowerCase() === 'p' && isEmptyBlockElement(el))
        if (emptyPs.length < child.children.length) {
          emptyPs.forEach((el) => el.remove())
        }
      } else if (tag === 'div' || tag === 'section' || tag === 'article' || tag === 'blockquote' || tag === 'table' || tag === 'thead' || tag === 'tbody' || tag === 'tr' || tag === 'ul' || tag === 'ol') {
        removeEmptyBlocks(child)
        if ((tag === 'div' || tag === 'section' || tag === 'article') && isEmptyBlockElement(child)) {
          child.remove()
        }
      }
    }
  }
  removeEmptyBlocks(doc.body)

  // 清除首尾悬空的裸 <br>
  while (doc.body.firstChild && (
    (doc.body.firstChild.nodeType === Node.ELEMENT_NODE && doc.body.firstChild.tagName.toLowerCase() === 'br')
    || (doc.body.firstChild.nodeType === Node.TEXT_NODE && !doc.body.firstChild.textContent.trim())
  )) {
    doc.body.firstChild.remove()
  }
  while (doc.body.lastChild && (
    (doc.body.lastChild.nodeType === Node.ELEMENT_NODE && doc.body.lastChild.tagName.toLowerCase() === 'br')
    || (doc.body.lastChild.nodeType === Node.TEXT_NODE && !doc.body.lastChild.textContent.trim())
  )) {
    doc.body.lastChild.remove()
  }

  return doc.body.innerHTML.trim()
}

/**
 * 纯文本粘贴智能转 HTML：
 * - 单行文本返回 { isInline: true, text }，无缝插入当前句子，不劈断段落。
 * - 多行文本（微信 / 备忘录 / TXT 小说 / 网页）按行成独立段落，自动吞掉段间多余空行，
 *   并且严格保留中文全角首行缩进（\u3000），不再把几十段焊成一个 <p> 加一堆 <br>！
 */
export function preparePlainTextPaste(rawText) {
  const normalized = normalizeTextChars(rawText)
  if (!normalized) return null

  if (!normalized.includes('\n')) {
    return { isInline: true, text: normalized, html: '' }
  }

  // 按换行拆分，去除首尾纯空行；保留中文全角空格 \u3000，仅清理行首尾普通半角空格与 Tab
  const rawLines = normalized.split('\n')
  const paragraphs = []
  for (const line of rawLines) {
    // 只裁剪普通半角空格/Tab，绝不误删行首的全角中文缩进 \u3000
    const cleaned = line.replace(/^[ \t]+|[ \t]+$/g, '')
    if (!cleaned) continue
    paragraphs.push(`<p>${escapeHtml(cleaned)}</p>`)
  }

  if (!paragraphs.length) return null
  if (paragraphs.length === 1) {
    const single = rawLines.map((l) => l.replace(/^[ \t]+|[ \t]+$/g, '')).find(Boolean) || ''
    return { isInline: true, text: single, html: '' }
  }
  return { isInline: false, text: normalized, html: paragraphs.join('') }
}

/**
 * 解析带 data-pm-slice 的内部 HTML 切片，恢复精确的 openStart / openEnd；
 * 若外部/普通 HTML，则按语义边界解析并在需要时剥掉冗余空段。
 */
export function parseHtmlToSlice(parser, html, { preserveBlocks = false, forceInline = false } = {}) {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  if (forceInline || doc.body.querySelector(`[${TDOCS_INLINE_ATTR}="1"]`)) {
    const inlineHost = doc.body.querySelector(`[${TDOCS_INLINE_ATTR}="1"]`) || doc.body
    const parsed = parser.parseSlice(inlineHost, { preserveWhitespace: true })
    // 如果行内包装被 ProseMirror 兜底包成了单 <p>，展开为 openStart=1, openEnd=1 的行内切片
    if (parsed.content.childCount === 1 && parsed.content.firstChild.type.name === 'paragraph' && parsed.openStart === 0 && parsed.openEnd === 0) {
      return new Slice(parsed.content, 1, 1)
    }
    return parsed
  }

  const sliceEl = doc.body.querySelector('[data-pm-slice]')
  if (sliceEl) {
    const match = /^(\d+)\s+(\d+)\s+/.exec(sliceEl.getAttribute('data-pm-slice') || '')
    if (match) {
      const openStart = Number(match[1])
      const openEnd = Number(match[2])
      const parsed = parser.parse(doc.body, { preserveWhitespace: true })
      const maxStart = Math.min(openStart, parsed.content.firstChild ? openStart : 0)
      const maxEnd = Math.min(openEnd, parsed.content.lastChild ? openEnd : 0)
      try {
        return new Slice(parsed.content, maxStart, maxEnd)
      } catch {
        // 深度越界时回退到默认 parseSlice
      }
    }
  }

  if (preserveBlocks) {
    return new Slice(parser.parse(doc.body).content, 0, 0)
  }
  return parser.parseSlice(doc.body)
}
