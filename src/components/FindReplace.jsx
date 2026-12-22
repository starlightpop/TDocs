import { useCallback, useEffect, useRef, useState } from 'react'
import { Icon } from './Icons.jsx'
import { findTextMatches } from '../lib/search.js'
import { setSearchHighlights } from '../extensions/SearchHighlight.js'

const STORE_KEY = 'inkdocs.findReplace.v1'
// 同一文档内重开查找保留上次关键词；切换到新文档不再自动高亮上一篇的旧关键词
const sessionQueryByDoc = new Map()

function loadPrefs() {
  try {
    const raw = localStorage.getItem(STORE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      return {
        replacement: parsed.replacement || '',
        caseSensitive: Boolean(parsed.caseSensitive),
      }
    }
  } catch { /* ignore invalid local state */ }
  return { replacement: '', caseSensitive: false }
}

// 滚动到命中范围，但不抢夺查找框焦点（避免连续回车把正文误删）
function scrollMatchIntoView(editor, range) {
  if (!editor || editor.isDestroyed || !range) return
  try {
    const canvas = editor.view.dom.closest('.canvas') || document.querySelector('.canvas')
    const coords = editor.view.coordsAtPos(range.from)
    if (canvas && coords) {
      const rect = canvas.getBoundingClientRect()
      const margin = 64
      if (coords.top < rect.top + margin || coords.bottom > rect.bottom - margin) {
        const targetTop = Math.max(0, canvas.scrollTop + coords.top - rect.top - rect.height * 0.35)
        canvas.scrollTo({ top: targetTop, behavior: 'auto' })
      }
      return
    }
    const domPos = editor.view.domAtPos(range.from)
    const el = domPos.node?.nodeType === 1 ? domPos.node : domPos.node?.parentElement
    el?.scrollIntoView({ block: 'center' })
  } catch { /* 位置越界时静默忽略 */ }
}

export default function FindReplace({ editor, docId, initialQuery = '', focusToken = 0, onClose }) {
  const prefs = useRef(loadPrefs()).current
  const [query, setQuery] = useState(() => initialQuery || sessionQueryByDoc.get(docId) || '')
  const [replacement, setReplacement] = useState(prefs.replacement)
  const [caseSensitive, setCaseSensitive] = useState(prefs.caseSensitive)
  const [matches, setMatches] = useState([])
  const [activeIndex, setActiveIndex] = useState(-1)
  const [replaceNotice, setReplaceNotice] = useState('')
  const inputRef = useRef(null)
  const timerRef = useRef(0)
  const noticeTimerRef = useRef(0)
  const activeIndexRef = useRef(-1)
  activeIndexRef.current = activeIndex
  const matchesRef = useRef([])
  matchesRef.current = matches

  // 再次按下 ⌘F 或切换选区查找词时：同步查找词并重新聚焦选中输入框
  useEffect(() => {
    if (initialQuery) setQuery(initialQuery)
    requestAnimationFrame(() => {
      inputRef.current?.focus()
      inputRef.current?.select()
    })
  }, [focusToken, initialQuery])

  // 切换文档时同步该文档上次查找词
  useEffect(() => {
    if (!initialQuery) setQuery(sessionQueryByDoc.get(docId) || '')
  }, [docId, initialQuery])

  useEffect(() => {
    if (docId) sessionQueryByDoc.set(docId, query)
  }, [docId, query])

  useEffect(() => {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ replacement, caseSensitive }))
    } catch { /* ignore */ }
  }, [replacement, caseSensitive])

  const runSearch = useCallback((scrollToFirst = false) => {
    if (!editor || editor.isDestroyed || !query) {
      setMatches([])
      setActiveIndex(-1)
      return
    }
    const next = findTextMatches(editor.state.doc, query, caseSensitive)
    setMatches(next)
    let nextIdx = -1
    if (next.length) {
      const cur = activeIndexRef.current
      if (cur >= 0 && cur < next.length) {
        nextIdx = cur
      } else {
        // 优先定位到当前光标之后最近的一处匹配
        const caret = editor.state.selection.from
        const afterCaret = next.findIndex((m) => m.from >= caret)
        nextIdx = afterCaret >= 0 ? afterCaret : 0
      }
    }
    setActiveIndex(nextIdx)
    if (scrollToFirst && nextIdx >= 0) {
      scrollMatchIntoView(editor, next[nextIdx])
    }
  }, [editor, query, caseSensitive])

  useEffect(() => {
    clearTimeout(timerRef.current)
    const isLarge = (editor?.state?.doc?.content?.size || 0) > 30000
    if (!query || !isLarge) {
      runSearch(true)
    } else {
      timerRef.current = setTimeout(() => runSearch(true), 120)
    }
    if (!editor) return () => clearTimeout(timerRef.current)
    const onDocUpdate = () => {
      clearTimeout(timerRef.current)
      timerRef.current = setTimeout(() => runSearch(false), isLarge ? 180 : 40)
    }
    editor.on('update', onDocUpdate)
    return () => {
      clearTimeout(timerRef.current)
      editor.off('update', onDocUpdate)
    }
  }, [editor, query, caseSensitive, runSearch])

  useEffect(() => {
    setSearchHighlights(editor, matches, activeIndex)
    return () => setSearchHighlights(editor, [], -1)
  }, [editor, matches, activeIndex])

  useEffect(() => () => clearTimeout(noticeTimerRef.current), [])

  const showNotice = (text) => {
    clearTimeout(noticeTimerRef.current)
    setReplaceNotice(text)
    noticeTimerRef.current = setTimeout(() => setReplaceNotice(''), 2200)
  }

  const move = useCallback((delta) => {
    const list = matchesRef.current
    if (!list.length || !editor || editor.isDestroyed) return
    const current = activeIndexRef.current
    const nextIndex = current < 0 ? (delta > 0 ? 0 : list.length - 1) : (current + delta + list.length) % list.length
    const range = list[nextIndex]
    setActiveIndex(nextIndex)
    // 保持焦点在查找框内，连续按 Enter / ⇧Enter 顺畅跳转而不误改正文
    scrollMatchIntoView(editor, range)
  }, [editor])

  const closeAndFocusMatch = useCallback(() => {
    const list = matchesRef.current
    const idx = activeIndexRef.current
    if (editor && !editor.isDestroyed && idx >= 0 && list[idx]) {
      const range = list[idx]
      const max = editor.state.doc.content.size
      if (range.from <= max && range.to <= max) {
        editor.chain().focus().setTextSelection(range).run()
      }
    }
    onClose?.()
  }, [editor, onClose])

  // 支持 macOS/Windows 标准 ⌘G / ⇧⌘G 跳转下一处/上一处
  useEffect(() => {
    const onKey = (event) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'g') {
        event.preventDefault()
        move(event.shiftKey ? -1 : 1)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [move])

  const replaceCurrent = () => {
    if (!editor || editor.isDestroyed || activeIndex < 0 || !matches[activeIndex]) return
    const range = matches[activeIndex]
    // 使用 insertText 保留原有加粗/颜色/字体等格式，避免 insertContentAt 解析 HTML 破坏排版
    editor.view.dispatch(editor.state.tr.insertText(replacement, range.from, range.to))
    // 立即重新检索并滚动到下一处
    requestAnimationFrame(() => {
      const next = findTextMatches(editor.state.doc, query, caseSensitive)
      setMatches(next)
      if (next.length) {
        const nextIdx = activeIndex < next.length ? activeIndex : 0
        setActiveIndex(nextIdx)
        scrollMatchIntoView(editor, next[nextIdx])
      } else {
        setActiveIndex(-1)
      }
    })
  }

  const replaceAll = () => {
    if (!editor || editor.isDestroyed || !matches.length) return
    const count = matches.length
    let tr = editor.state.tr
    for (const range of [...matches].sort((a, b) => b.from - a.from)) {
      tr = tr.insertText(replacement, range.from, range.to)
    }
    editor.view.dispatch(tr)
    showNotice(`已替换 ${count} 处`)
  }

  return (
    <div className="find-replace find-replace-dock" role="search" aria-label="查找和替换">
      <div className="find-row">
        <Icon name="search" size={16} />
        <input
          ref={inputRef}
          value={query}
          placeholder="查找（↵ 下一个 · ⇧↵ 上一个）"
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.isComposing || event.nativeEvent?.isComposing) return
            if (event.key === 'Enter') {
              event.preventDefault()
              move(event.shiftKey ? -1 : 1)
            }
            if (event.key === 'Escape') {
              event.preventDefault()
              closeAndFocusMatch()
            }
          }}
        />
        <span className={`find-count${query && !matches.length ? ' find-count-empty' : ''}`}>
          {matches.length ? `${Math.max(0, activeIndex) + 1}/${matches.length}` : '0/0'}
        </span>
        <button className="icon-btn tip-bottom" data-tip="上一个 (⇧↵)" aria-label="上一个" disabled={!matches.length} onClick={() => move(-1)}>↑</button>
        <button className="icon-btn tip-bottom" data-tip="下一个 (↵)" aria-label="下一个" disabled={!matches.length} onClick={() => move(1)}>↓</button>
        <button className="icon-btn tip-bottom tip-right" data-tip="关闭 (Esc)" aria-label="关闭查找" onClick={closeAndFocusMatch}><Icon name="x" size={14} /></button>
      </div>
      <div className="replace-row">
        <Icon name="edit" size={16} />
        <input
          value={replacement}
          placeholder="替换为"
          onChange={(event) => setReplacement(event.target.value)}
          onKeyDown={(event) => {
            if (event.isComposing || event.nativeEvent?.isComposing) return
            if (event.key === 'Enter') {
              event.preventDefault()
              replaceCurrent()
            }
            if (event.key === 'Escape') {
              event.preventDefault()
              closeAndFocusMatch()
            }
          }}
        />
        <button className="btn" disabled={activeIndex < 0} onClick={replaceCurrent}>替换</button>
        <button className="btn" disabled={!matches.length} onClick={replaceAll}>全部替换</button>
      </div>
      <div className="find-footer">
        <label className="find-option">
          <input type="checkbox" checked={caseSensitive} onChange={(event) => setCaseSensitive(event.target.checked)} />
          区分大小写
        </label>
        {replaceNotice && <span className="find-notice" role="status">{replaceNotice}</span>}
      </div>
    </div>
  )
}
