import { useEffect, useMemo, useRef, useState } from 'react'
import { renderMarkdown } from '../lib/markdown.js'
import { Icon } from './Icons.jsx'

// Keep the original Markdown as the editable value. A rich-text round trip
// would silently rewrite front matter, HTML, reference links and code fences.
export default function MarkdownFileEditor({ doc, onChange, onSave, onSaveAs, onReveal, onReload, saving, showFind, onCloseFind }) {
  const [mode, setMode] = useState('edit')
  const [query, setQuery] = useState('')
  const [found, setFound] = useState(true)
  const sourceRef = useRef(null)
  const text = doc.markdown || ''
  const dirty = text !== doc.savedMarkdown
  const preview = useMemo(() => {
    if (mode !== 'preview') return ''
    const html = new DOMParser().parseFromString(renderMarkdown(text), 'text/html')
    for (const image of html.querySelectorAll('img[src]')) {
      const src = image.getAttribute('src')
      if (src && !/^[a-z][a-z\d+.-]*:/i.test(src) && doc.fileBaseUrl) {
        try { image.src = new URL(src, doc.fileBaseUrl).href } catch { /* retain original */ }
      }
    }
    return html.body.innerHTML
  }, [text, mode, doc.fileBaseUrl])
  useEffect(() => { if (showFind) setMode('edit') }, [showFind])
  const findNext = () => {
    if (!query) return
    const el = sourceRef.current
    const offset = el?.selectionEnd || 0
    const lower = text.toLocaleLowerCase(), needle = query.toLocaleLowerCase()
    let index = lower.indexOf(needle, offset)
    if (index < 0) index = lower.indexOf(needle)
    setFound(index >= 0)
    if (index >= 0 && el) { el.focus(); el.setSelectionRange(index, index + query.length) }
  }
  return (
    <section className="markdown-file-editor" aria-label="Markdown 文件编辑器">
      <div className="file-location-bar">
        <button className="file-path" onClick={onReveal} title={doc.filePath} aria-label="在 Finder 中显示">
          <Icon name="folderOpen" size={16} />
          <span className="file-name">{doc.filePath.split(/[\\/]/).pop()}</span>
          <span className="file-directory">{doc.filePath.replace(/[\\/][^\\/]+$/, '')}</span>
        </button>
        <span className={`file-save-state${dirty ? ' dirty' : ''}`}>
          {saving ? '正在保存文件…' : dirty ? '文件有修改 · ⌘S 保存' : '文件已保存'}
        </span>
        <button className="btn btn-primary" onClick={onSave} disabled={saving}>保存文件</button>
      </div>
      <div className="markdown-mode-bar">
        <div className="markdown-modes" role="group" aria-label="Markdown 显示方式">
          <button className={`btn${mode === 'edit' ? ' active' : ''}`} onClick={() => setMode('edit')}>源码</button>
          <button className={`btn${mode === 'preview' ? ' active' : ''}`} onClick={() => setMode('preview')}>预览</button>
        </div>
        <span className="markdown-mode-hint">Markdown 原文编辑</span>
        <button className="btn" onClick={onReload} disabled={saving}>重新读取</button>
        <button className="btn" onClick={onSaveAs} disabled={saving}>另存为…</button>
      </div>
      {showFind && (
        <div className="markdown-find" role="search">
          <input aria-label="查找 Markdown" placeholder="查找文字" autoFocus value={query}
            onChange={(e) => { setQuery(e.target.value); setFound(true) }} onKeyDown={(e) => { if (e.key === 'Enter') findNext() }} />
          <button className="btn" onClick={findNext}>下一个</button>
          {!found && <span>没有找到</span>}
          <button className="icon-btn" aria-label="关闭查找" onClick={onCloseFind}><Icon name="x" size={14} /></button>
        </div>
      )}
      {mode === 'edit' ? (
        <textarea ref={sourceRef} className="markdown-source" aria-label="Markdown 源码" spellCheck={false}
          value={text} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <div className="markdown-file-preview" onClick={(event) => {
          const link = event.target.closest('a')
          if (!link) return
          event.preventDefault()
          const href = link.getAttribute('href') || ''
          if (/^https:\/\//i.test(href)) window.tdocs?.openExternal?.(href)
        }} dangerouslySetInnerHTML={{ __html: preview }} />
      )}
      <div className="statusbar">
        <span>{text.length} 字符</span>
        <span>{text.split('\n').length} 行</span>
        <div className="right"><span>草稿自动保存在 TDocs · ⌘S 写回原文件</span></div>
      </div>
    </section>
  )
}
