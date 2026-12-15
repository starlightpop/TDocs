import { useEffect, useRef, useState } from 'react'
import { Icon } from './Icons.jsx'
import { chapterClipboardContent } from '../lib/chapterClipboard.js'

export default function ChapterCopyButton({ editor, index, title, onCopied }) {
  const [status, setStatus] = useState('')
  const timer = useRef(null)
  useEffect(() => () => clearTimeout(timer.current), [])
  const copy = async (event) => {
    event.stopPropagation()
    clearTimeout(timer.current)
    try {
      const sourceDoc = editor.state.doc
      const { text, html } = chapterClipboardContent(editor, index)
      await navigator.clipboard.write([new ClipboardItem({
        'text/plain': new Blob([text], { type: 'text/plain' }),
        'text/html': new Blob([html], { type: 'text/html' }),
      })])
      setStatus('已复制')
      // An asynchronous clipboard write must not jump into a different or edited document.
      if (!editor.isDestroyed && editor.state.doc === sourceDoc) onCopied?.()
    } catch {
      setStatus('复制失败，请重试')
    }
    timer.current = setTimeout(() => setStatus(''), 2200)
  }
  return <span className="chapter-copy-control">
    <button className="chapter-copy icon-btn" aria-label={`复制本章：${title}`} title="复制本章并跳转（含标题及下级内容，保留格式）"
      onMouseDown={event => { event.stopPropagation(); event.preventDefault() }}
      onClick={copy} disabled={!editor}>
      <Icon name="copy" size={14} />
    </button>
    {status && <span className="chapter-copy-status" role="status">{status}</span>}
  </span>
}
