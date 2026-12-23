import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useEditor, EditorContent } from '@tiptap/react'
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import StarterKit from '@tiptap/starter-kit'
import { Extension, Mark, mergeAttributes, markInputRule } from '@tiptap/core'
import { CodeBlockLowlight } from '@tiptap/extension-code-block-lowlight'
import { createLowlight } from 'lowlight'
import c from 'highlight.js/lib/languages/c'
import cpp from 'highlight.js/lib/languages/cpp'
import java from 'highlight.js/lib/languages/java'
import javascript from 'highlight.js/lib/languages/javascript'
import python from 'highlight.js/lib/languages/python'
import rust from 'highlight.js/lib/languages/rust'
import matlab from 'highlight.js/lib/languages/matlab'
import Underline from '@tiptap/extension-underline'
import TextStyle from '@tiptap/extension-text-style'
import Color from '@tiptap/extension-color'
import Highlight from '@tiptap/extension-highlight'
import TextAlign from '@tiptap/extension-text-align'
import Link from '@tiptap/extension-link'
import Image from '@tiptap/extension-image'
import Placeholder from '@tiptap/extension-placeholder'
import CharacterCount from '@tiptap/extension-character-count'
import Table from '@tiptap/extension-table'
import TableRow from '@tiptap/extension-table-row'
import TableHeader from '@tiptap/extension-table-header'
import TableCell from '@tiptap/extension-table-cell'
import TaskList from '@tiptap/extension-task-list'
import TaskItem from '@tiptap/extension-task-item'
import { DOMParser as PMDOMParser, Slice } from '@tiptap/pm/model'
import { looksLikeMarkdown, renderMarkdown, shouldPreferMarkdownPaste } from '../lib/markdown.js'
import {
  TDOCS_INLINE_ATTR,
  cleanPastedHtml,
  isImageOnlyClipboard,
  isInternalTdocsHtml,
  isSingleHttpUrl,
  normalizeTextChars,
  parseHtmlToSlice,
  preparePlainTextPaste,
  serializeSliceForClipboard,
  serializeSliceToPlainText,
} from '../lib/clipboard.js'
import { extractHeadings } from '../lib/headings.js'
import { computeTextStats } from '../lib/textStats.js'
import { imageFileToDataUrl } from '../lib/imageCompress.js'
import ContextMenu from './ContextMenu.jsx'
import BubbleBar from './BubbleBar.jsx'
import { Icon } from './Icons.jsx'
import CodeTerminal from './CodeTerminal.jsx'
import { SearchHighlightExtension } from '../extensions/SearchHighlight.js'
import SlashMenu from './SlashMenu.jsx'
import { isValidTriggerContext } from '../lib/slashCommands.js'
import { CODE_LANGUAGES, getCodeLanguageLabel, getCodeCompletionCandidates, resolveCodeCompletion } from '../lib/codeLanguage.js'

// 将 HTML 内容转换并插入到编辑器指定位置。
// - 空段落内粘贴结构块（标题/列表/表格/代码块等）时直接替换该空段落，绝不残留多余空行；
// - 插入后光标自动落到内容末尾之后（避开代码块等叶子块），不困在代码块内。
function insertHtmlContent(view, html, pos, options = {}) {
  const opts = typeof options === 'boolean' ? { preserveBlocks: options } : (options || {})
  const { preserveBlocks = false, forceInline = false } = opts
  const parser = PMDOMParser.fromSchema(view.state.schema)
  const slice = parseHtmlToSlice(parser, html, { preserveBlocks, forceInline })
  if (!slice || slice.content.size === 0) return false

  const { $from, $to } = view.state.selection
  const replaceEmptyParagraph = pos == null
    && !forceInline
    && $from.sameParent($to)
    && $from.parent.type.name === 'paragraph'
    && $from.parent.content.size === 0
    && slice.content.childCount > 0
    && slice.content.firstChild.isBlock
    && (preserveBlocks || slice.openStart === 0)

  let tr
  if (pos != null) {
    tr = view.state.tr.insert(pos, slice.content)
  } else if (replaceEmptyParagraph) {
    const blockSlice = slice.openStart === 0 && slice.openEnd === 0 ? slice : new Slice(slice.content, 0, 0)
    tr = view.state.tr.replaceRange($from.before(), $from.after(), blockSlice)
  } else {
    tr = view.state.tr.replaceSelection(slice)
  }

  const end = Math.min(tr.doc.content.size, pos != null ? pos + slice.content.size : tr.selection.to)
  let cursor = end
  const endRes = tr.doc.resolve(Math.max(0, Math.min(cursor, tr.doc.content.size)))
  // 光标若落在代码块内（内容末尾即代码块、文档无后续块）：代码块后新建段落再落光标
  if (endRes.parent.type.name === 'codeBlock') {
    const blockEnd = endRes.after(endRes.depth)
    if (blockEnd >= tr.doc.content.size) {
      tr = tr.insert(tr.doc.content.size, tr.doc.type.schema.nodes.paragraph.create())
      cursor = Math.max(0, tr.doc.content.size - 1)
    } else {
      cursor = blockEnd
    }
  }
  // bias=1 向后找最近的可落点：若末尾是代码块，光标落在其后的段落，而非代码块内
  tr.setSelection(TextSelection.near(tr.doc.resolve(Math.max(0, Math.min(cursor, tr.doc.content.size))), 1))
  view.dispatch(tr.scrollIntoView())
  return true
}

// 将 Markdown 文本转换并插入
function insertMarkdownText(view, text, pos) {
  const html = renderMarkdown(text)
  insertHtmlContent(view, html, pos, { preserveBlocks: /<(?:h[1-6]|ul|ol|blockquote|pre|table|hr)\b/i.test(html) })
}

// 插入图片文件：pos 为空时替换当前选区；异步压缩期间文档变化时按新文档长度夹取位置
function insertImageFile(view, file, pos) {
  const imageType = view.state.schema.nodes.image
  if (!imageType) return
  imageFileToDataUrl(file).then((src) => {
    if (view.isDestroyed) return
    const node = imageType.create({ src, alt: file.name || '' })
    const { state } = view
    const tr = typeof pos === 'number'
      ? state.tr.insert(Math.max(0, Math.min(pos, state.doc.content.size)), node)
      : state.tr.replaceSelectionWith(node)
    view.dispatch(tr.scrollIntoView())
  }).catch((error) => console.warn('插入图片失败', error))
}

// 将来自系统剪贴板的 Data URL 转为压缩后的图片插入（纯本地 base64 解码，不依赖 fetch）
async function insertImageDataUrl(view, dataUrl) {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return false
  try {
    const commaIdx = dataUrl.indexOf(',')
    if (commaIdx < 0) return false
    const header = dataUrl.slice(5, commaIdx)
    const mimeMatch = /^image\/[\w+.-]+/.exec(header)
    const mime = mimeMatch ? mimeMatch[0] : 'image/png'
    const bin = atob(dataUrl.slice(commaIdx + 1))
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i)
    const file = new File([bytes], 'clipboard-image.png', { type: mime })
    const src = await imageFileToDataUrl(file)
    if (view.isDestroyed) return false
    const imageType = view.state.schema.nodes.image
    if (!imageType) return false
    view.dispatch(view.state.tr.replaceSelectionWith(imageType.create({ src, alt: '' })).scrollIntoView())
    return true
  } catch {
    const imageType = view.state.schema.nodes.image
    if (!imageType || view.isDestroyed) return false
    view.dispatch(view.state.tr.replaceSelectionWith(imageType.create({ src: dataUrl, alt: '' })).scrollIntoView())
    return true
  }
}

// 粘贴内容统一判断链：Cmd+V（handlePaste 原生事件）、⇧⌘V 纯文本粘贴与右键菜单共用同一套识别逻辑。
// 优先级：代码块纯文本 → 显式纯文本模式 → 选区粘贴 URL 自动变超链接 → TDocs 内部无损粘贴 → 明确 Markdown → 外部富文本清洗 → 纯文本智能分段。
function applyPasteData(view, { text = '', html = '', plainOnly = false } = {}) {
  const { state } = view
  const { $from, $to, empty } = state.selection
  const inCode = $from.parent.type.name === 'codeBlock' || $to.parent.type.name === 'codeBlock'

  // 1. 代码块内粘贴：始终按纯代码插入，绝不误触发 Markdown 标题或富文本样式
  if (inCode) {
    const plain = normalizeTextChars(text)
    if (!plain) return false
    view.dispatch(state.tr.insertText(plain).scrollIntoView())
    return true
  }

  // 2. 显式无格式粘贴（⇧⌘V / 右键“粘贴为纯文本”）
  if (plainOnly) {
    const prepared = preparePlainTextPaste(text)
    if (!prepared) return false
    if (prepared.isInline) {
      view.dispatch(state.tr.insertText(prepared.text).scrollIntoView())
      return true
    }
    return insertHtmlContent(view, prepared.html, null, { preserveBlocks: false })
  }

  // 3. 选中文字直接粘贴纯 URL → 自动为选中文字添加超链接，不覆盖原文字
  if (!empty && $from.sameParent($to) && isSingleHttpUrl(text) && !isInternalTdocsHtml(html)) {
    const ed = view.dom.editor
    if (ed) {
      ed.chain().focus().extendMarkRange('link').setLink({ href: text.trim() }).run()
      return true
    }
  }

  // 4. TDocs 内部复制 → 粘回 TDocs：100% 无损保留字体、字号、颜色、对齐与行内/跨段边界
  if (html && isInternalTdocsHtml(html)) {
    const isInline = html.includes(`${TDOCS_INLINE_ATTR}="1"`)
    const hasStructBlock = !isInline && (/<(?:h[1-6]|ul|ol|blockquote|pre|table|hr)\b/i.test(html) || /text-align\s*:/i.test(html))
    if (insertHtmlContent(view, html, null, { preserveBlocks: hasStructBlock, forceInline: isInline })) {
      return true
    }
  }

  // 5. 明确的 Markdown 源码粘贴（不会误伤已渲染的 Word/网页/飞书富文本）
  if (text && shouldPreferMarkdownPaste(text, html)) {
    insertMarkdownText(view, text, null)
    return true
  }

  // 6. 外部富文本 HTML（Word / WPS / 微信 / 公众号 / Google Docs / 网页 / 飞书）：
  // 深度清洗假空行、暗色隐身黑字、白底块、Google Docs 假加粗和垃圾标签
  if (html) {
    const cleaned = cleanPastedHtml(html)
    if (cleaned) {
      const hasAnyBlock = /<(?:p|div|h[1-6]|ul|ol|li|blockquote|pre|table|hr)\b/i.test(cleaned)
      const hasStructBlock = /<(?:h[1-6]|ul|ol|blockquote|pre|table|hr)\b/i.test(cleaned)
      if (insertHtmlContent(view, cleaned, null, { preserveBlocks: hasStructBlock, forceInline: !hasAnyBlock })) {
        return true
      }
    }
  }

  // 7. 纯文本智能分段：单行无缝插入句中；多行自然成独立段落，保留中文全角缩进、绝不焊成一堆 <br> 或多出空行
  if (text) {
    const prepared = preparePlainTextPaste(text)
    if (!prepared) return false
    if (prepared.isInline) {
      view.dispatch(state.tr.insertText(prepared.text).scrollIntoView())
      return true
    }
    return insertHtmlContent(view, prepared.html, null, { preserveBlocks: false })
  }

  return false
}

const isMdFile = (file) => /\.(md|markdown|mdown)$/i.test(file?.name || '')

// 提取编辑器当前选区并序列化为剪贴板荷载（默认干净模式：自然段落单换行无空行、行内选区不包 <p>）
function buildSelectionClipboardPayload(view, { mode = 'rich' } = {}) {
  let slice = view.state.selection.content()
  const { $from, $to } = view.state.selection
  // PM state 选区可能与 DOM 选区未同步（如 ⌘A 全选后立即复制），用 DOM 选区兜底
  if (!slice || slice.content.size === 0) {
    const doc = view.dom.ownerDocument || document
    const domSel = doc.getSelection()
    if (domSel && !domSel.isCollapsed && domSel.rangeCount) {
      const range = domSel.getRangeAt(0)
      const from = view.posAtDOM(range.startContainer, range.startOffset)
      const to = view.posAtDOM(range.endContainer, range.endOffset)
      if (typeof from === 'number' && typeof to === 'number' && to > from) {
        slice = view.state.doc.slice(from, to)
      }
    }
  }
  if (!slice || slice.content.size === 0) return null
  const inCodeBlock = $from.sameParent($to) && $from.parent.type.name === 'codeBlock'
  const isWholeSingleBlock = $from.sameParent($to)
    && $from.parentOffset === 0
    && $to.parentOffset === $to.parent.content.size
  // 选中整行标题或带显式居中/右对齐的整段时保留该块标签，其余局部选区一律行内无 <p> 壳
  const preserveSingleBlock = isWholeSingleBlock && (
    $from.parent.type.name === 'heading'
    || ($from.parent.type.name === 'paragraph' && Boolean($from.parent.attrs?.textAlign && $from.parent.attrs.textAlign !== 'left'))
  )
  return serializeSliceForClipboard(slice, view.state.schema, { mode, inCodeBlock, preserveSingleBlock })
}

// 写入事件剪贴板（handleCopy / handleCut）
function copySelectionToEvent(view, event, options = {}) {
  try {
    const payload = buildSelectionClipboardPayload(view, options)
    if (!payload) return false
    if (payload.html) event.clipboardData.setData('text/html', payload.html)
    event.clipboardData.setData('text/plain', payload.text)
    event.preventDefault()
    return true
  } catch {
    return false
  }
}

// 主动写入系统剪贴板（右键菜单 / ⇧⌘C 复制为 Markdown）
async function writePayloadToClipboard(payload) {
  if (!payload) return false
  if (window.tdocs?.writeClipboard) {
    const ok = await window.tdocs.writeClipboard(payload)
    if (ok) return true
  }
  try {
    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write && payload.html) {
      await navigator.clipboard.write([new ClipboardItem({
        'text/plain': new Blob([payload.text], { type: 'text/plain' }),
        'text/html': new Blob([payload.html], { type: 'text/html' }),
      })])
      return true
    }
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(payload.text)
      return true
    }
  } catch { /* 兜底失败 */ }
  return false
}

// ---------- 字号 + 字体：基于 TextStyle 扩展两个属性，避免重复注册同名 mark ----------
const FontStyleExt = TextStyle.extend({
  name: 'textStyle',
  addAttributes() {
    return {
      ...this.parent?.(),
      fontSize: {
        default: null,
        parseHTML: (el) => el.style.fontSize || null,
        renderHTML: (attrs) => (attrs.fontSize ? { style: `font-size: ${attrs.fontSize}` } : {}),
      },
      fontFamily: {
        default: null,
        parseHTML: (el) => el.style.fontFamily || null,
        renderHTML: (attrs) => (attrs.fontFamily ? { style: `font-family: ${attrs.fontFamily}` } : {}),
      },
    }
  },
})

// ---------- 上标 / 下标（图 2 功能） ----------
const Superscript = Mark.create({
  name: 'superscript',
  parseHTML: () => [{ tag: 'sup' }],
  renderHTML: () => ['sup', 0],
  addKeyboardShortcuts() {
    return { 'Mod-Shift-=': () => this.editor.commands.toggleMark('superscript') }
  },
})
const Subscript = Mark.create({
  name: 'subscript',
  parseHTML: () => [{ tag: 'sub' }],
  renderHTML: () => ['sub', 0],
  addKeyboardShortcuts() {
    return { 'Mod-=': () => this.editor.commands.toggleMark('subscript') }
  },
})

// ---------- AI 内联 diff 标记（span class 会被 PM 丢弃，必须用 mark 承载样式） ----------
const AiOldMark = Mark.create({
  name: 'aiOld',
  inclusive: false,
  excludes: '',
  parseHTML: () => [
    { tag: 'span', getAttrs: (el) => (el.classList && el.classList.contains('ai-inline-old') ? {} : false) },
  ],
  renderHTML: () => ['span', { class: 'ai-inline-old' }, 0],
})
const AiNewMark = Mark.create({
  name: 'aiNew',
  inclusive: false,
  excludes: '',
  parseHTML: () => [
    { tag: 'span', getAttrs: (el) => (el.classList && el.classList.contains('ai-inline-new') ? {} : false) },
  ],
  renderHTML: () => ['span', { class: 'ai-inline-new' }, 0],
})

// ---------- AI 改写选区保持高亮（窗口打开时选中范围仍可见） ----------
const aiSelKey = new PluginKey('aiSelectionHighlight')
const AiSelPlugin = new Plugin({
  key: aiSelKey,
  state: {
    init: () => DecorationSet.empty,
    apply: (tr, set) => {
      const meta = tr.getMeta(aiSelKey)
      if (meta !== undefined) {
        return Array.isArray(meta) && meta.length
          ? DecorationSet.create(tr.doc, meta)
          : DecorationSet.empty
      }
      return set.map(tr.mapping, tr.doc)
    },
  },
  props: {
    decorations(state) {
      return aiSelKey.getState(state)
    },
  },
})


// ---------- Markdown 直接输入识别 ----------
// StarterKit 已处理标题、列表、引用、分割线与代码围栏；这里补齐行内 Markdown。
const MarkdownTyping = Extension.create({
  name: 'markdownTyping',
  addInputRules() {
    const marks = this.editor.schema.marks
    return [
      markInputRule({ find: /(?:^|\s)((?:\*\*)((?:[^*\n]+))(?:\*\*))$/, type: marks.bold }),
      markInputRule({ find: /(?:^|\s)((?:__)((?:[^_\n]+))(?:__))$/, type: marks.bold }),
      markInputRule({ find: /(?:^|\s)((?:\*)((?:[^*\n]+))(?:\*))$/, type: marks.italic }),
      markInputRule({ find: /(?:^|\s)((?:_)((?:[^_\n]+))(?:_))$/, type: marks.italic }),
      markInputRule({ find: /(?:^|\s)((?:~~)((?:[^~\n]+))(?:~~))$/, type: marks.strike }),
      markInputRule({ find: /(?:^|\s)((?:`)((?:[^`\n]+))(?:`))$/, type: marks.code }),
    ].filter((rule) => Boolean(rule))
  },
})

// 列表缩进与正文段落 Tab：列表项中 Tab/Shift-Tab 升降级，普通段落插入中文段首空格而不跳出编辑器
const ParagraphTabExt = Extension.create({
  name: 'paragraphTab',
  addKeyboardShortcuts() {
    return {
      Tab: () => {
        const { state } = this.editor
        const parentName = state.selection.$from.parent.type.name
        if (parentName === 'codeBlock' || this.editor.isActive('table')) return false
        if (this.editor.isActive('taskItem')) {
          this.editor.commands.sinkListItem('taskItem')
          return true
        }
        if (this.editor.isActive('listItem')) {
          this.editor.commands.sinkListItem('listItem')
          return true
        }
        this.editor.commands.insertContent('　　')
        return true
      },
      'Shift-Tab': () => {
        const { state } = this.editor
        const parentName = state.selection.$from.parent.type.name
        if (parentName === 'codeBlock' || this.editor.isActive('table')) return false
        if (this.editor.isActive('taskItem')) {
          this.editor.commands.liftListItem('taskItem')
          return true
        }
        if (this.editor.isActive('listItem')) {
          this.editor.commands.liftListItem('listItem')
          return true
        }
        return false
      },
    }
  },
})

// ---------- 代码块：语法高亮、连续行号、当前行高亮与块内运行 ----------
const lowlight = createLowlight()
lowlight.register('c', c)
lowlight.register('cpp', cpp)
lowlight.register('java', java)
lowlight.register('javascript', javascript)
lowlight.register('python', python)
lowlight.register('rust', rust)
lowlight.register('matlab', matlab)
const countCodeLines = (text) => Math.max(1, String(text || '').split('\n').length)

// 退出代码块：光标移到代码块后的段落（无段落则新建）。供 ⌘Enter / Esc 共用。
function exitCodeBlock(editor) {
  const { state, view } = editor
  const { $from, empty } = state.selection
  if (!empty || $from.parent.type.name !== 'codeBlock') return false
  const depth = $from.depth
  const after = $from.after(depth)
  const next = state.doc.nodeAt(after)
  let tr = state.tr
  if (next?.type.name !== 'paragraph') tr = tr.insert(after, state.schema.nodes.paragraph.create())
  const target = Math.min(tr.doc.content.size, after + 1)
  tr = tr.setSelection(TextSelection.near(tr.doc.resolve(target))).scrollIntoView()
  view.dispatch(tr)
  return true
}

const CodeBlock = CodeBlockLowlight.configure({ lowlight }).extend({
  addKeyboardShortcuts() {
    return {
      ...this.parent?.(),
      Tab: () => {
        const { state, view } = this.editor
        const { $from, empty } = state.selection
        if (!empty || $from.parent.type.name !== 'codeBlock') return false
        const language = $from.parent.attrs.language || 'plaintext'
        const before = $from.parent.textBetween(0, $from.parentOffset, '\n', '\n')
        const completion = resolveCodeCompletion(language, before)
        if (!completion) {
          view.dispatch(state.tr.insertText('  '))
          return true
        }
        const from = state.selection.from - completion.replaceLength
        let tr = state.tr.insertText(completion.insert, from, state.selection.from)
        const cursor = from + completion.insert.length - (completion.cursorBack || 0)
        tr = tr.setSelection(TextSelection.create(tr.doc, cursor))
        view.dispatch(tr)
        return true
      },
      'Shift-Tab': () => {
        const { state, view } = this.editor
        const { $from, empty } = state.selection
        if (!empty || $from.parent.type.name !== 'codeBlock') return false
        const lineStart = state.selection.from - $from.parent.textBetween(0, $from.parentOffset, '\n', '\n').split('\n').at(-1).length
        const lineText = $from.parent.textBetween(lineStart - $from.start(), $from.parentOffset, '\n', '\n')
        const remove = lineText.startsWith('  ') ? 2 : lineText.startsWith('\t') ? 1 : 0
        if (!remove) return true
        view.dispatch(state.tr.delete(lineStart, lineStart + remove))
        return true
      },
      Escape: () => {
        const { state, view } = this.editor
        const { $from, empty } = state.selection
        // 代码块内按 Esc 直接退出（部分输入法会抢占 ⌘Enter，Esc 是最可靠的兜底）
        if (empty && $from.parent.type.name === 'codeBlock') {
          return exitCodeBlock(this.editor)
        }
        this.editor.view.dom.dispatchEvent(new CustomEvent('tdocs:hide-code-completions'))
        return false
      },
      // 代码块内回车永远只是换行：不允许通过连续回车退出代码块
      Enter: () => {
        const { state, view } = this.editor
        const { $from } = state.selection
        if ($from.parent.type.name !== 'codeBlock') return false
        const tr = state.tr.deleteSelection().insertText('\n').scrollIntoView()
        view.dispatch(tr)
        return true
      },
      // 退出方式（除点击代码块外部）：⌘Enter / Ctrl+Enter / Esc
      'Mod-Enter': () => exitCodeBlock(this.editor),
    }
  },
  addNodeView() {
    return ({ node: initialNode, getPos, view }) => {
      let node = initialNode
      const shell = document.createElement('div')
      shell.className = 'code-block-shell'
      const head = document.createElement('div')
      head.className = 'code-block-head'
      head.contentEditable = 'false'
      const title = document.createElement('span')
      title.className = 'code-block-title'
      const actions = document.createElement('div')
      actions.className = 'code-block-head-actions'
      const select = document.createElement('select')
      select.className = 'code-language-select'
      select.setAttribute('aria-label', '代码语言')
      for (const [value, label] of CODE_LANGUAGES) {
        const option = document.createElement('option')
        option.value = value
        option.textContent = label
        select.append(option)
      }
      const runButton = document.createElement('button')
      runButton.type = 'button'
      runButton.className = 'code-run-btn'
      runButton.title = '运行当前代码块'
      runButton.textContent = '▶ 运行'
      select.addEventListener('change', () => {
        const pos = getPos()
        if (typeof pos !== 'number') return
        view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, language: select.value }))
      })
      runButton.addEventListener('click', () => {
        const pos = getPos()
        if (typeof pos !== 'number') return
        const rect = shell.getBoundingClientRect()
        shell.dispatchEvent(new CustomEvent('tdocs:run-code', {
          bubbles: true,
          detail: {
            pos,
            code: node.textContent,
            language: node.attrs.language || 'plaintext',
            anchor: { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, width: rect.width, height: rect.height },
          },
        }))
      })
      actions.append(select, runButton)
      head.append(title, actions)

      const body = document.createElement('div')
      body.className = 'code-block-body'
      const gutter = document.createElement('div')
      gutter.className = 'code-gutter'
      gutter.setAttribute('aria-hidden', 'true')
      gutter.contentEditable = 'false'
      const scroller = document.createElement('div')
      scroller.className = 'code-scroll'
      const pre = document.createElement('pre')
      const code = document.createElement('code')
      code.className = 'code-editable'
      pre.append(code)
      scroller.append(pre)
      body.append(gutter, scroller)

      const completionMenu = document.createElement('div')
      completionMenu.className = 'code-completion-menu'
      completionMenu.hidden = true

      const footer = document.createElement('div')
      footer.className = 'code-block-footer'
      footer.contentEditable = 'false'
      footer.textContent = 'Tab 补全 · Shift+Tab 减少缩进 · ⌘Enter / Ctrl+Enter / Esc 退出代码块'
      shell.append(head, body, footer, completionMenu)

      const syncActiveLine = () => {
        const spans = [...gutter.children]
        spans.forEach((span) => span.classList.remove('active'))
        const pos = getPos()
        if (typeof pos !== 'number') return
        const from = view.state.selection.from
        const start = pos + 1
        const end = start + node.content.size
        if (from < start || from > end) return
        const offset = Math.max(0, Math.min(node.content.size, from - start))
        const before = node.textBetween(0, offset, '\n', '\n')
        const lineIndex = (before.match(/\n/g) || []).length
        spans[lineIndex]?.classList.add('active')
      }



      const applyCompletion = (candidate) => {
        const { state } = view
        const { empty, from } = state.selection
        if (!empty || !candidate) return
        const start = Math.max(0, from - candidate.replaceLength)
        let tr = state.tr.insertText(candidate.insert, start, from)
        const cursor = start + candidate.insert.length - (candidate.cursorBack || 0)
        tr = tr.setSelection(TextSelection.create(tr.doc, cursor)).scrollIntoView()
        view.dispatch(tr)
        completionMenu.hidden = true
      }

      const renderCompletions = () => {
        const pos = getPos()
        const { state } = view
        if (typeof pos !== 'number' || !state.selection.empty) { completionMenu.hidden = true; return }
        const start = pos + 1
        const end = start + node.content.size
        if (state.selection.from < start || state.selection.from > end) { completionMenu.hidden = true; return }
        const offset = Math.max(0, Math.min(node.content.size, state.selection.from - start))
        const before = node.textBetween(0, offset, '\n', '\n')
        const candidates = getCodeCompletionCandidates(node.attrs.language || 'plaintext', before)
        if (!candidates.length) { completionMenu.hidden = true; return }
        completionMenu.replaceChildren(...candidates.map((candidate, index) => {
          const button = document.createElement('button')
          button.type = 'button'
          button.className = `code-completion-item${index === 0 ? ' active' : ''}`
          const label = document.createElement('strong')
          label.textContent = candidate.label
          const detail = document.createElement('span')
          detail.textContent = candidate.detail || ''
          button.append(label, detail)
          button.addEventListener('mousedown', (event) => { event.preventDefault(); applyCompletion(candidate) })
          return button
        }))
        const caret = view.coordsAtPos(state.selection.from)
        const rect = shell.getBoundingClientRect()
        completionMenu.style.left = `${Math.max(44, Math.min(rect.width - 240, caret.left - rect.left))}px`
        completionMenu.style.top = `${Math.max(40, caret.bottom - rect.top + 4)}px`
        completionMenu.hidden = false
      }

      const render = () => {
        const count = countCodeLines(node.textContent)
        const start = 1
        gutter.replaceChildren(...Array.from({ length: count }, (_, index) => {
          const span = document.createElement('span')
          span.textContent = String(start + index)
          return span
        }))
        select.value = node.attrs.language || 'plaintext'
        title.textContent = '代码'
        shell.dataset.language = getCodeLanguageLabel(select.value)
        syncActiveLine()
        requestAnimationFrame(renderCompletions)
      }
      const onSelection = () => { syncActiveLine(); requestAnimationFrame(renderCompletions) }
      const hideCompletions = () => { completionMenu.hidden = true }
      const onDocumentPointerDown = (event) => {
        if (!shell.contains(event.target)) hideCompletions()
      }
      view.dom.addEventListener('tdocs:code-selection', onSelection)
      view.dom.addEventListener('tdocs:hide-code-completions', hideCompletions)
      document.addEventListener('pointerdown', onDocumentPointerDown, true)
      render()
      return {
        dom: shell,
        contentDOM: code,
        update: (nextNode) => {
          if (nextNode.type.name !== 'codeBlock') return false
          node = nextNode
          render()
          return true
        },
        stopEvent: (event) => Boolean(event.target.closest?.('.code-block-head, .code-block-footer, .code-completion-menu')),
        ignoreMutation: (mutation) => !code.contains(mutation.target),
        destroy: () => {
          view.dom.removeEventListener('tdocs:code-selection', onSelection)
          view.dom.removeEventListener('tdocs:hide-code-completions', hideCompletions)
          document.removeEventListener('pointerdown', onDocumentPointerDown, true)
        },
      }
    }
  },
})

// AI 内联 diff 接受卡片（图 2 样式：原文划线 + 撤销/接受，浮在 diff 上方）
function AiAcceptCard({ editor, diff, onResolve }) {
  const [pos, setPos] = useState(null)
  const [leaving, setLeaving] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => {
      const el = editor?.view?.dom?.querySelector('.ai-inline-new')
      if (!el) return
      const r = el.getBoundingClientRect()
      setPos({ top: r.top - 8, left: r.left + r.width / 2 })
    }, 80)
    return () => clearTimeout(t)
  }, [editor, diff])
  const oldText = (diff.oldHtml || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
  const resolve = (accept) => {
    if (!editor) return
    editor.chain().focus().insertContentAt({ from: diff.from, to: diff.to }, accept ? diff.newHtml : diff.oldHtml).run()
    onResolve?.(accept)
  }
  if (!pos) return null
  return (
    <div
      className={`ai-accept-card${leaving ? ' leaving' : ''}`}
      style={{ top: pos.top, left: pos.left, transform: 'translate(-50%, -100%)' }}
      onMouseLeave={() => { setLeaving(true); setTimeout(() => setLeaving(false), 300) }}
    >
      <div className="ai-accept-original">{oldText || '（原文）'}</div>
      <div className="ai-accept-btns">
        <button className="btn ai-accept-undo" onClick={() => resolve(false)}>撤销</button>
        <button className="btn btn-primary ai-accept-ok" onClick={() => resolve(true)}>接受</button>
      </div>
    </div>
  )
}

// 输入合并：停顿 EDIT_IDLE_MS 或连续输入满 EDIT_MAX_WAIT_MS 后才做一次全文序列化、统计和大纲提取。
// 大文档逐字 getHTML + 全量保存会让每次按键阻塞数十毫秒；失焦、切换、卸载和退出前都会立即提交。
export const EDIT_IDLE_MS = 300
export const EDIT_MAX_WAIT_MS = 1500
// 小文档序列化成本很低，继续逐次即时提交，保持原有“输入即保存”的行为。
export const IMMEDIATE_SAVE_LIMIT = 50000

export default function Editor({ doc, onChange, onDirty, flushHandleRef, onStats, onReady, onHeadings, onAi, onMultiAi, onSelection, onSelectionRange, aiSelection = null, aiInline = null, onResolveInline, onOpenFind, onOpenHistory, onOpenExport, onOpenLink, initialViewPos = null, initialScrollTop = null }) {
  // Tiptap normalizes imported HTML. Compare input snapshots, not serialized
  // output, so opening a document does not parse and replace it a second time.
  const appliedContentRef = useRef(null)
  const [ctxMenu, setCtxMenu] = useState(null)
  const [terminalRun, setTerminalRun] = useState(null)
  const wrapRef = useRef(null)
  const imageInputRef = useRef(null)
  // 选中文字浮动条位置
  const [bubblePos, setBubblePos] = useState(null)
  // 光标落在链接上时的轻浮层（打开 / 编辑 / 移除）
  const [linkPopover, setLinkPopover] = useState(null)
  // 长文档滚动超过一定距离时显示“回到顶部”浮标
  const [showScrollTop, setShowScrollTop] = useState(false)
  const canvasRef = useRef(null)
  const scrollBubbleRafRef = useRef(0)
  // / 命令面板状态
  const [slashMenu, setSlashMenu] = useState(null) // {triggerPos, coords, query}
  const dismissedSlashPosRef = useRef(null)
  const emitStats = (ed) => {
    if (!ed || ed.isDestroyed) return
    const text = ed.state.doc.textBetween(0, ed.state.doc.content.size, '\n')
    callbacksRef.current.onStats?.(computeTextStats(text))
  }
  // 回调始终取最新 props，避免 useEditor 创建时的闭包过期
  const callbacksRef = useRef({})
  callbacksRef.current = { onChange, onDirty, onStats, onHeadings, docId: doc?.id }
  const pendingRef = useRef({ dirty: false, timer: 0, maxTimer: 0, editor: null })
  const flushPending = () => {
    const pending = pendingRef.current
    clearTimeout(pending.timer)
    clearTimeout(pending.maxTimer)
    pending.timer = 0
    pending.maxTimer = 0
    const ed = pending.editor
    if (!pending.dirty || !ed || ed.isDestroyed) return
    pending.dirty = false
    const { onChange: emit, onHeadings: headings, docId } = callbacksRef.current
    emitStats(ed)
    headings?.(extractHeadings(ed))
    // Unmount must not serialize/re-save an unchanged document.
    const html = ed.getHTML()
    appliedContentRef.current = html
    emit?.(html, docId)
  }
  const scheduleFlush = (ed) => {
    const pending = pendingRef.current
    pending.editor = ed
    if (!pending.dirty) {
      pending.dirty = true
      callbacksRef.current.onDirty?.()
    }
    if (ed.state.doc.content.size < IMMEDIATE_SAVE_LIMIT) {
      flushPending()
      return
    }
    clearTimeout(pending.timer)
    pending.timer = setTimeout(flushPending, EDIT_IDLE_MS)
    if (!pending.maxTimer) pending.maxTimer = setTimeout(flushPending, EDIT_MAX_WAIT_MS)
  }

  const extensions = useMemo(
    () => [
      StarterKit.configure({
        heading: { levels: [1, 2, 3, 4, 5, 6] },
        codeBlock: false, // 用带行号的自定义 CodeBlock
      }),
      CodeBlock,
      MarkdownTyping,
      Underline,
      TextStyle,
      Color,
      Highlight.configure({ multicolor: true }),
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Link.configure({ openOnClick: false, autolink: true, linkOnPaste: true }),
      Image.configure({ allowBase64: true }),
      Placeholder.configure({
        placeholder: '开始写作，输入 / 或直接输入文字…',
      }),
      CharacterCount,
      Table.configure({ resizable: true }),
      TableRow,
      TableHeader,
      TableCell,
      TaskList,
      TaskItem.configure({ nested: true }),
      FontStyleExt,
      Superscript,
      Subscript,
      AiOldMark,
      AiNewMark,
      AiSelPlugin,
      SearchHighlightExtension,
      ParagraphTabExt,
    ],
    [],
  )

  const editor = useEditor({
    extensions,
    // EditorContent attaches the view and installs node views after mounting.
    // Populate once after that step, avoiding a detached full-document render
    // followed by another full node-view rebuild.
    content: '',
    editorProps: {
      attributes: { class: 'editor-content' },
      handleClick: (_view, _pos, event) => {
        // ⌘/Ctrl + 点击正文中的链接，直接在系统浏览器中打开
        if (!(event.metaKey || event.ctrlKey)) return false
        const anchor = event.target?.closest?.('a[href]')
        if (!anchor) return false
        const href = anchor.getAttribute('href') || ''
        if (/^https?:\/\//i.test(href)) {
          event.preventDefault()
          if (window.tdocs?.openExternal) window.tdocs.openExternal(href)
          else window.open(href, '_blank', 'noopener')
          return true
        }
        return false
      },
      handleKeyDown: (view, event) => {
        if (event.isComposing) return false
        const mod = event.metaKey || event.ctrlKey
        // ⇧⌘V / ⇧⌥⌘V：无格式纯文本粘贴（直接从剪贴板读纯文本按自然段落插入）
        if (mod && event.shiftKey && event.code === 'KeyV') {
          event.preventDefault()
          Promise.resolve(window.tdocs?.readClipboardText?.() ?? navigator.clipboard?.readText?.() ?? '')
            .then((text) => {
              if (!view.isDestroyed && text) applyPasteData(view, { text, html: '', plainOnly: true })
            })
            .catch(() => {})
          return true
        }
        // ⇧⌘C：复制为 Markdown（不干扰默认 ⌘C 的无空行干净纯文本）
        if (mod && event.shiftKey && !event.altKey && event.code === 'KeyC') {
          if (view.state.selection.empty) return false
          const payload = buildSelectionClipboardPayload(view, { mode: 'markdown' })
          if (!payload) return false
          event.preventDefault()
          writePayloadToClipboard(payload)
          return true
        }
        // Option changes event.key on macOS; physical digit codes stay stable.
        const match = /^Digit([0-6])$/.exec(event.code)
        if (!match || !mod || !event.altKey || event.shiftKey) return false
        const level = Number(match[1])
        const ed = view.dom.editor
        if (!ed) return false
        event.preventDefault()
        if (level === 0) ed.commands.setParagraph()
        else ed.commands.setHeading({ level })
        return true
      },
      // 复制/剪切：必须在 handleDOMEvents 中注册，ProseMirror 才会触发；
      // 同时覆盖 clipboardTextSerializer 兜底，彻底替换 TipTap 默认的 \n\n 双换行拼接。
      clipboardTextSerializer: (slice) => serializeSliceToPlainText(slice),
      handleDOMEvents: {
        copy: (view, event) => {
          if (view.state.selection.empty) return false
          return copySelectionToEvent(view, event, { mode: 'rich' })
        },
        cut: (view, event) => {
          if (view.state.selection.empty) return false
          if (!copySelectionToEvent(view, event, { mode: 'rich' })) return false
          view.dispatch(view.state.tr.deleteSelection().scrollIntoView())
          return true
        },
      },
      handleDrop: (view, event) => {
        const file = event.dataTransfer?.files?.[0]
        if (!file) return false
        const coords = { left: event.clientX, top: event.clientY }
        if (file.type.startsWith('image/')) {
          event.preventDefault()
          // 原实现调用了不存在的 insertImageWithStorage，拖入图片会直接报错；
          // 现在与工具栏插入一致：大图压缩后以 data URL 写入正文，Markdown 文件中同样保留图片。
          const { pos } = view.posAtCoords(coords) || {}
          insertImageFile(view, file, pos)
          return true
        }
        // 拖入 Markdown 文件自动转换
        if (isMdFile(file)) {
          event.preventDefault()
          const reader = new FileReader()
          reader.onload = () => {
            const { from } = view.posAtCoords(coords) || {}
            insertMarkdownText(view, reader.result, from ?? undefined)
          }
          reader.readAsText(file)
          return true
        }
        return false
      },
      handlePaste: (view, event) => {
        const dt = event.clipboardData
        if (!dt) return false
        // 粘贴 .md 文件
        const file = dt.files?.[0]
        if (file && isMdFile(file)) {
          event.preventDefault()
          const reader = new FileReader()
          reader.onload = () => insertMarkdownText(view, reader.result, null)
          reader.readAsText(file)
          return true
        }
        const text = dt.getData('text/plain') || ''
        const html = dt.getData('text/html') || ''
        // 截图或图片剪贴板（兼容 files 与 items，并兼容微信/浏览器同时附带 file:// 裂图 HTML 的场景）
        let imageFile = [...(dt.files || [])].find((item) => item.type?.startsWith('image/'))
        if (!imageFile && dt.items) {
          const imgItem = [...dt.items].find((item) => item.kind === 'file' && item.type?.startsWith('image/'))
          if (imgItem) imageFile = imgItem.getAsFile()
        }
        if (imageFile && isImageOnlyClipboard(text, html)) {
          event.preventDefault()
          insertImageFile(view, imageFile, null)
          return true
        }
        // 剪贴板常同时带 text/plain 与 text/html；与右键粘贴共用同一判断链
        if (applyPasteData(view, { text, html })) {
          event.preventDefault()
          return true
        }
        return false
      },
    },
    // Toolbar 和选区浮动条各自订阅事务；整个编辑区无需随每次按键重新渲染。
    shouldRerenderOnTransaction: false,
    onUpdate: ({ editor: ed }) => scheduleFlush(ed),
    onBlur: () => flushPending(),
  })

  // 向 App 暴露立即提交入口；卸载（切换文档）前先提交未保存的输入。
  useEffect(() => {
    if (!editor) return undefined
    pendingRef.current.editor = editor
    const flush = () => flushPending()
    if (flushHandleRef) flushHandleRef.current = flush
    const onHidden = () => { if (document.visibilityState === 'hidden') flush() }
    document.addEventListener('visibilitychange', onHidden)
    window.addEventListener('pagehide', flush)
    return () => {
      document.removeEventListener('visibilitychange', onHidden)
      window.removeEventListener('pagehide', flush)
      flush()
      if (flushHandleRef?.current === flush) flushHandleRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor])

  useEffect(() => {
    if (!editor) return undefined
    const root = editor.view.dom
    const handleRun = async (event) => {
      const detail = event.detail || {}
      const code = detail.code || ''
      const id = `${Date.now()}-${Math.random()}`
      const base = { id, running: true, ok: true, stdout: '', stderr: '', language: detail.language || 'plaintext', anchor: detail.anchor }
      setTerminalRun(base)
      if (!window.tdocs?.runCode) {
        setTerminalRun((current) => current?.id === id ? { ...current, running: false, ok: false, stderr: '代码运行仅在 TDocs 桌面应用中可用。' } : current)
        return
      }
      try {
        const result = await window.tdocs.runCode({ language: base.language, code })
        setTerminalRun((current) => current?.id === id ? { ...current, running: false, ...result } : current)
      } catch (error) {
        setTerminalRun((current) => current?.id === id ? { ...current, running: false, ok: false, stderr: String(error?.message || error) } : current)
      }
    }
    root.addEventListener('tdocs:run-code', handleRun)
    return () => root.removeEventListener('tdocs:run-code', handleRun)
  }, [editor])

  // 初始化统计 + 向父级暴露 editor 实例
  useEffect(() => {
    if (editor) {
      emitStats(editor)
      onHeadings?.(extractHeadings(editor))
      onReady?.(editor)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor])

  // 外部内容回填：启动加载 / 恢复快照等场景，App 层把 localStorage/IDB 全文填进 docs 后，
  // Compare the last applied/emitted snapshot without serializing the document.
  useEffect(() => {
    if (!editor) return
    const html = doc?.content || ''
    if (appliedContentRef.current === html) return
    // 仅在编辑器当前内容确实落后于外部时回填（emitUpdate=false，不回环上报）
    // Loading a snapshot must not become an undo step that erases the body.
    editor.chain().setContent(html, false).setMeta('addToHistory', false).run()
    appliedContentRef.current = html
    // 回填不触发 onUpdate，手动补一次统计与大纲
    emitStats(editor)
    onHeadings?.(extractHeadings(editor))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, doc?.id, doc?.content])

  // 切文档回到本编辑器（或重启恢复）时，恢复上次的光标位置与滚动位置（不丢阅读/编辑进度）
  const restoredViewRef = useRef(false)
  useEffect(() => {
    if (!editor || (initialViewPos == null && initialScrollTop == null)) return undefined
    if (restoredViewRef.current) return undefined
    // 双帧确保 ProseMirror 内容已渲染（回填后的 pos 与 scrollHeight 才可靠）
    const raf = requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (editor.isDestroyed) return
        restoredViewRef.current = true
        // 先设置光标位置，再恢复精确滚动位置，避免 focus() 把已读滚动位置顶回光标处
        if (initialViewPos != null) {
          try {
            const safePos = Math.max(0, Math.min(initialViewPos, editor.state.doc.content.size))
            editor.commands.setTextSelection(safePos)
          } catch { /* pos 越界等场景静默忽略 */ }
        }
        const canvas = canvasRef.current
        if (canvas && initialScrollTop != null && initialScrollTop > 0) {
          canvas.scrollTop = initialScrollTop
        }
      })
    })
    return () => cancelAnimationFrame(raf)
  }, [editor, initialViewPos, initialScrollTop, doc?.id])

  useLayoutEffect(() => {
    const canvas = canvasRef.current
    const page = wrapRef.current?.querySelector('.document-page')
    if (!canvas || !page) return undefined

    let previousHeight = 0
    const updateViewportReserve = () => {
      // clientHeight includes canvas padding; keep the initial and resize
      // measurements identical instead of alternating between box models.
      const viewport = Math.ceil(Math.max(480, canvas.clientHeight))
      if (viewport === previousHeight) return
      previousHeight = viewport
      page.style.setProperty('--editor-viewport-height', `${viewport}px`)
    }
    // Measure the empty canvas before the passive effect inserts the full body.
    // Setting padding after its first layout would lay out every paragraph twice.
    updateViewportReserve()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(updateViewportReserve) : null
    observer?.observe(canvas)
    return () => observer?.disconnect()
  }, [editor, doc?.id])

  // 选中文字统计：选区变化时上报选中字符数，并定位浮动条
  useEffect(() => {
    if (!editor) return
    editor.on('selectionUpdate', updateBubble)
    editor.on('transaction', updateBubble)
    return () => {
      editor.off('selectionUpdate', updateBubble)
      editor.off('transaction', updateBubble)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor])

  // AI 面板打开后使用请求发起时保存的范围，不受后续光标移动影响。
  useEffect(() => {
    if (!editor) return
    if (!aiSelection && !aiSelKey.getState(editor.state)?.find().length) return
    const max = editor.state.doc.content.size
    const from = Math.max(0, Math.min(max, Number(aiSelection?.from)))
    const to = Math.max(from, Math.min(max, Number(aiSelection?.to)))
    const decos = Number.isFinite(from) && Number.isFinite(to) && from < to
      ? [Decoration.inline(from, to, { class: 'ai-sel-highlight' })]
      : []
    editor.view.dispatch(editor.state.tr.setMeta(aiSelKey, decos))
  }, [aiSelection, editor])

  // / 命令面板：检测 `/` 输入，更新 trigger 位置 + query + 浮层位置
  useEffect(() => {
    if (!editor) return undefined
    const onTransaction = () => {
      const { state } = editor
      const { from } = state.selection
      if (from === state.selection.to) {
        // 空选区：尝试匹配光标前最近的 `/`
        const lookback = Math.min(40, from)
        const text = state.doc.textBetween(Math.max(0, from - lookback), from, '\n', '\n')
        const slashIdx = text.lastIndexOf('/')
        if (slashIdx >= 0) {
          const triggerPos = from - (text.length - slashIdx)
          const after = text.slice(slashIdx + 1)
          // 触发字符后不能包含空白或换行
          if (!/[\s\n]/.test(after)) {
            const { $from } = state.selection
            const inCode = $from.parent.type.name === 'codeBlock'
            const valid = isValidTriggerContext({
              beforeText: text.slice(0, slashIdx),
              inCodeBlock: inCode,
              hasSelection: false,
            })
            if (valid) {
              try {
                if (dismissedSlashPosRef.current === triggerPos) {
                  setSlashMenu(null)
                  return
                }
                const coords = editor.view.coordsAtPos(from)
                setSlashMenu({ triggerPos, query: after, coords: { top: coords.top, bottom: coords.bottom, left: coords.left } })
                return
              } catch { /* 坐标解析失败不弹 */ }
            }
          }
        }
      }
      dismissedSlashPosRef.current = null
      setSlashMenu(null)
    }
    editor.on('transaction', onTransaction)
    return () => {
      editor.off('transaction', onTransaction)
    }
  }, [editor])

  // 编辑器统一使用中文自绘菜单；普通输入框由 Electron 提供中文原生菜单。
  const buildCtxItems = () => {
    if (!editor) return []
    const chain = () => editor.chain().focus()
    const { $from, $to, empty } = editor.state.selection
    const inCode = $from.parent.type.name === 'codeBlock' || $to.parent.type.name === 'codeBlock'
    const copyViaMenu = async (mode = 'rich') => {
      const payload = buildSelectionClipboardPayload(editor.view, { mode })
      if (!payload) return false
      return writePayloadToClipboard(payload)
    }
    const cutViaMenu = async () => {
      if (editor.state.selection.empty) return
      const ok = await copyViaMenu('rich')
      if (ok && !editor.isDestroyed) {
        editor.view.dispatch(editor.state.tr.deleteSelection().scrollIntoView())
      }
    }
    const pasteFromClipboard = async ({ plainOnly = false } = {}) => {
      try {
        const text = await (window.tdocs?.readClipboardText?.() ?? navigator.clipboard?.readText?.() ?? '')
        const html = plainOnly ? '' : await (window.tdocs?.readClipboardHTML?.() ?? '')
        const { state, view } = editor
        if (!plainOnly && !inCode && isImageOnlyClipboard(text, html) && window.tdocs?.readClipboardImage) {
          const imgDataUrl = await window.tdocs.readClipboardImage()
          if (imgDataUrl) {
            await insertImageDataUrl(view, imgDataUrl)
            return
          }
        }
        if (!text && !html) return
        if (applyPasteData(view, { text, html, plainOnly })) return
        if (text) view.dispatch(state.tr.insertText(normalizeTextChars(text)).scrollIntoView())
      } catch (e) {
        console.error('粘贴异常', e)
        try {
          const text = await window.tdocs?.readClipboardText?.() ?? ''
          if (text) editor.view.dispatch(editor.state.tr.insertText(normalizeTextChars(text)).scrollIntoView())
        } catch {}
      }
    }
    const selectAll = () => {
      if (!inCode) { chain().selectAll().run(); return }
      const { state, view } = editor
      const depth = $from.depth
      const start = $from.before(depth) + 1
      const end = start + $from.parent.content.size
      view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, start, end)))
    }
    const base = [
      { label: '撤销', shortcut: '⌘Z', icon: <Icon name="undo" size={15} />, disabled: !editor.can().undo(), action: () => chain().undo().run() },
      { label: '重做', shortcut: '⌘⇧Z', icon: <Icon name="redo" size={15} />, disabled: !editor.can().redo(), action: () => chain().redo().run() },
      { sep: true },
      { label: '剪切', shortcut: '⌘X', icon: <Icon name="edit" size={15} />, disabled: empty, action: cutViaMenu },
      { label: '复制', shortcut: '⌘C', icon: <Icon name="doc" size={15} />, disabled: empty, action: () => copyViaMenu('rich') },
      ...(!inCode ? [{ label: '复制为 Markdown', shortcut: '⇧⌘C', icon: <Icon name="code" size={15} />, disabled: empty, action: () => copyViaMenu('markdown') }] : []),
      { label: '粘贴', shortcut: '⌘V', icon: <Icon name="paste" size={15} />, action: () => pasteFromClipboard({ plainOnly: false }) },
      ...(!inCode ? [{ label: '粘贴为纯文本', shortcut: '⇧⌘V', icon: <Icon name="paste" size={15} />, action: () => pasteFromClipboard({ plainOnly: true }) }] : []),
      { label: '全选', shortcut: '⌘A', icon: <Icon name="doc" size={15} />, action: selectAll },
    ]
    if (inCode) return base
    const linkHref = editor.isActive('link') ? editor.getAttributes('link').href : ''
    const linkItems = linkHref ? [
      { sep: true },
      ...(/^https?:\/\//i.test(linkHref) ? [{ label: '打开链接', icon: <Icon name="link" size={15} />, action: () => { if (window.tdocs?.openExternal) window.tdocs.openExternal(linkHref); else window.open(linkHref, '_blank', 'noopener') } }] : []),
      { label: '编辑链接', icon: <Icon name="edit" size={15} />, action: () => onOpenLink?.() },
      { label: '移除链接', icon: <Icon name="x" size={15} />, action: () => chain().extendMarkRange('link').unsetLink().run() },
    ] : []
    return [
      ...base,
      ...linkItems,
      { sep: true },
      { label: '加粗', icon: <Icon name="bold" size={15} />, action: () => chain().toggleBold().run() },
      { label: '斜体', icon: <Icon name="italic" size={15} />, action: () => chain().toggleItalic().run() },
      { label: '高亮', icon: <Icon name="highlight" size={15} />, action: () => chain().toggleHighlight().run() },
      { label: '清除格式', icon: <Icon name="eraser" size={15} />, action: () => chain().clearNodes().unsetAllMarks().run() },
      { sep: true },
      { label: 'AI 改写', icon: <Icon name="sparkle" size={15} />, action: () => onAi?.() },
    ]
  }

  // 选区浮动条定位（视口坐标，选区滚出画布时自动隐藏）
  const positionBubble = () => {
    if (!editor || editor.isDestroyed) return
    const { from, to, $from, $to } = editor.state.selection
    const inCode = $from.parent.type.name === 'codeBlock' || $to.parent.type.name === 'codeBlock'
    if (inCode) { setBubblePos(null); setLinkPopover(null); return }
    const canvasRect = canvasRef.current?.getBoundingClientRect()
    // 空选区且光标落在链接上：弹出轻量链接浮层（打开 / 编辑 / 移除）
    if (from === to) {
      setBubblePos(null)
      if (editor.isActive('link')) {
        const href = editor.getAttributes('link').href || ''
        if (href) {
          try {
            const coords = editor.view.coordsAtPos(from)
            if (canvasRect && coords.bottom >= canvasRect.top && coords.top <= canvasRect.bottom) {
              setLinkPopover({ href, top: coords.bottom + 8, left: Math.max(12, Math.min(window.innerWidth - 312, coords.left)) })
              return
            }
          } catch { /* ignore */ }
        }
      }
      setLinkPopover(null)
      return
    }
    setLinkPopover(null)
    const sel = window.getSelection()
    if (!sel?.rangeCount) { setBubblePos(null); return }
    const rect = sel.getRangeAt(0).getBoundingClientRect()
    if (rect.width < 1 && rect.height < 1) { setBubblePos(null); return }
    if (canvasRect && (rect.bottom < canvasRect.top + 4 || rect.top > canvasRect.bottom - 4)) {
      setBubblePos(null)
      return
    }
    setBubblePos({
      top: rect.top,
      bottom: rect.bottom,
      left: rect.left + rect.width / 2,
      canvasTop: canvasRect?.top ?? 108,
      canvasBottom: canvasRect?.bottom ?? (window.innerHeight - 34),
    })
  }

  const updateBubble = () => {
    if (!editor || editor.isDestroyed) return
    const { from, to } = editor.state.selection
    const len = from !== to ? editor.state.doc.textBetween(from, to).length : 0
    onSelection?.(len)
    onSelectionRange?.(from !== to ? { from, to } : null)
    editor.view.dom.dispatchEvent(new CustomEvent('tdocs:code-selection'))
    positionBubble()
  }

  // 画布滚动时合并帧更新浮动条位置及“回到顶部”浮标可见态
  const handleCanvasScroll = () => {
    if (scrollBubbleRafRef.current) return
    scrollBubbleRafRef.current = requestAnimationFrame(() => {
      scrollBubbleRafRef.current = 0
      const canvas = canvasRef.current
      if (canvas) {
        const shouldShow = canvas.scrollTop > 1400
        setShowScrollTop((prev) => (prev === shouldShow ? prev : shouldShow))
      }
      if (!editor || editor.isDestroyed) return
      if (!editor.state.selection.empty || editor.isActive('link')) positionBubble()
    })
  }

  useEffect(() => () => cancelAnimationFrame(scrollBubbleRafRef.current), [])

  return (
    <div
      className="canvas"
      ref={canvasRef}
      onMouseDown={(e) => {
        // 点击编辑器内容外的空白：光标移到点击处（可退出代码块）
        const content = wrapRef.current?.querySelector('.editor-content')
        if (!editor || !content || content.contains(e.target)) return
        if (e.target.closest?.('.bubble-wrap, .ai-accept-card, .menu, .overlay')) return
        if (e.button !== 0) return
        const res = editor.view.posAtCoords({ left: e.clientX, top: e.clientY })
        if (res?.pos != null) {
          const node = editor.state.doc.nodeAt(res.pos)
          // 落在代码块/引用内且点在内容区外：失焦退出编辑
          if (node && (node.type.name === 'codeBlock' || node.type.name === 'blockquote')) {
            editor.commands.blur()
            return
          }
          editor.chain().focus().setTextSelection(res.pos).run()
        }
      }}
      onScroll={handleCanvasScroll}
      onContextMenu={(e) => {
        if (!editor) return
        e.preventDefault()
        setCtxMenu({ x: e.clientX, y: e.clientY })
      }}
    >
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file && editor && !editor.isDestroyed) insertImageFile(editor.view, file, null)
          e.target.value = ''
        }}
      />
      <CodeTerminal run={terminalRun} onClose={() => setTerminalRun(null)} />
      <BubbleBar editor={editor} pos={bubblePos} onAi={onAi} onMultiAi={onMultiAi} onOpenLink={onOpenLink} />
      {linkPopover && !bubblePos && (
        <div
          className="link-popover"
          style={{ top: Math.min(linkPopover.top, window.innerHeight - 80), left: linkPopover.left }}
          onMouseDown={(e) => e.preventDefault()}
        >
          <span className="link-popover-url" title={linkPopover.href}>{linkPopover.href}</span>
          {/^https?:\/\//i.test(linkPopover.href) && (
            <button
              type="button"
              className="icon-btn"
              title="在浏览器中打开"
              aria-label="在浏览器中打开链接"
              onClick={() => {
                if (window.tdocs?.openExternal) window.tdocs.openExternal(linkPopover.href)
                else window.open(linkPopover.href, '_blank', 'noopener')
              }}
            >
              <Icon name="externalLink" size={14} />
            </button>
          )}
          <button type="button" className="icon-btn" title="编辑链接" aria-label="编辑链接" onClick={() => onOpenLink?.()}>
            <Icon name="edit" size={14} />
          </button>
          <button
            type="button"
            className="icon-btn"
            title="移除链接"
            aria-label="移除链接"
            onClick={() => { editor?.chain().focus().extendMarkRange('link').unsetLink().run(); setLinkPopover(null) }}
          >
            <Icon name="x" size={14} />
          </button>
        </div>
      )}
      {showScrollTop && (
        <button
          type="button"
          className="canvas-scroll-top"
          aria-label="回到顶部"
          title="回到文档顶部"
          onClick={() => canvasRef.current?.scrollTo({ top: 0, behavior: 'smooth' })}
        >
          <Icon name="arrowUp" size={16} />
        </button>
      )}
      {/* AI 内联 diff 接受卡片 */}
      {aiInline && <AiAcceptCard editor={editor} diff={aiInline} onResolve={onResolveInline} />}
      {/* / 命令面板 */}
      {slashMenu && (
        <SlashMenu
          editor={editor}
          triggerPos={slashMenu.triggerPos}
          coords={slashMenu.coords}
          query={slashMenu.query}
          onClose={() => setSlashMenu(null)}
          onDismiss={(pos) => { dismissedSlashPosRef.current = pos; setSlashMenu(null) }}
          onAi={onAi}
          onOpenFind={onOpenFind}
          onOpenHistory={onOpenHistory}
          onOpenExport={onOpenExport}
          onOpenLink={onOpenLink}
          onPickImage={() => imageInputRef.current?.click()}
        />
      )}
      <div className="page-wrap" ref={wrapRef}>
        <EditorContent editor={editor} className="page document-page" />
          </div>
          {ctxMenu && (
        <ContextMenu x={ctxMenu.x} y={ctxMenu.y} items={buildCtxItems()} onClose={() => setCtxMenu(null)} />
      )}
    </div>
  )
}
