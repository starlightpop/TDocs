// 右侧左右对照分屏阅读栏：
// - 支持对照任意其他文档，或对照当前文档的不同章节（实时随左侧编辑同步更新）
// - 轻量只读渲染，不与左侧编辑器争抢保存队列和焦点；支持一键“⇄ 互换到主编辑区”
import { useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from './Icons.jsx'
import { extractHeadingsFromHtml } from '../lib/headings.js'
import { renderMarkdown, sanitizeImportedHtml } from '../lib/markdown.js'
import { computeTextStats } from '../lib/textStats.js'
import { serializeDomSelectionForClipboard } from '../lib/clipboard.js'

const scrollPosBySplitDoc = new Map()

export default function SplitPane({
  doc,
  docs,
  groups,
  activeId,
  widthPercent = 44,
  onSelectDoc,
  onSwap,
  onClose,
}) {
  const canvasRef = useRef(null)
  const contentRef = useRef(null)
  const [selectedHeading, setSelectedHeading] = useState('')

  const groupMap = useMemo(() => new Map(groups.map((g) => [g.id, g.name])), [groups])

  const renderedHtml = useMemo(() => {
    if (!doc) return ''
    if (doc.filePath) return sanitizeImportedHtml(renderMarkdown(doc.markdown || ''))
    return sanitizeImportedHtml(doc.content || '')
  }, [doc?.id, doc?.content, doc?.markdown, doc?.filePath])

  const headings = useMemo(() => extractHeadingsFromHtml(renderedHtml), [renderedHtml])

  const wordCount = useMemo(() => {
    if (!renderedHtml) return 0
    if (typeof DOMParser === 'undefined') return 0
    const text = new DOMParser().parseFromString(renderedHtml, 'text/html').body.textContent || ''
    return computeTextStats(text).words
  }, [renderedHtml])

  // 切换参考文档时恢复上次阅读滚动位置
  useEffect(() => {
    setSelectedHeading('')
    const canvas = canvasRef.current
    if (!canvas || !doc?.id) return
    canvas.scrollTop = scrollPosBySplitDoc.get(doc.id) || 0
  }, [doc?.id])

  const jumpToHeading = (indexStr) => {
    setSelectedHeading(indexStr)
    const idx = Number(indexStr)
    if (!Number.isInteger(idx) || idx < 0) return
    const els = Array.from(contentRef.current?.querySelectorAll('h1, h2, h3, h4, h5, h6') || [])
      .filter((el) => el.textContent.trim())
    const target = els[idx]
    const canvas = canvasRef.current
    if (!target || !canvas) return
    const cRect = canvas.getBoundingClientRect()
    const tRect = target.getBoundingClientRect()
    const top = Math.max(0, canvas.scrollTop + tRect.top - cRect.top - 20)
    canvas.scrollTo({ top, behavior: 'auto' })
  }

  if (!doc) return null
  const isSameAsMain = doc.id === activeId

  return (
    <section
      className="split-pane"
      aria-label="右侧分屏对照"
      style={{ flexBasis: `${widthPercent}%` }}
    >
      <header className="split-pane-header">
        <div className="split-pane-selectors">
          <select
            className="split-select split-doc-select"
            aria-label="选择分屏对照文档"
            value={doc.id}
            onChange={(e) => onSelectDoc?.(e.target.value)}
            title="切换右侧对照文档"
          >
            {docs.map((item) => {
              const folder = item.filePath ? '外部文件' : (groupMap.get(item.group) || '未分组')
              return (
                <option key={item.id} value={item.id}>
                  {item.title || '无标题文档'}{item.id === activeId ? '（当前文档）' : ` · ${folder}`}
                </option>
              )
            })}
          </select>

          {headings.length > 0 && (
            <select
              className="split-select split-heading-select"
              aria-label="分屏章节跳转"
              value={selectedHeading}
              onChange={(e) => jumpToHeading(e.target.value)}
              title="跳转到指定章节"
            >
              <option value="">跳转章节 ({headings.length})</option>
              {headings.map((h, i) => (
                <option key={`${i}-${h.text}`} value={String(i)}>
                  {'　'.repeat(Math.max(0, h.level - 1))}{h.text}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="split-pane-actions">
          {!isSameAsMain && (
            <button
              type="button"
              className="icon-btn tip-bottom"
              aria-label="与主编辑区互换"
              data-tip="互换左右（编辑此文档）"
              onClick={onSwap}
            >
              <Icon name="swap" size={15} />
            </button>
          )}
          <button
            type="button"
            className="icon-btn tip-bottom tip-right"
            aria-label="关闭分屏"
            data-tip="关闭分屏"
            onClick={onClose}
          >
            <Icon name="x" size={15} />
          </button>
        </div>
      </header>

      <div
        className="split-canvas"
        ref={canvasRef}
        onScroll={(e) => {
          if (doc?.id) scrollPosBySplitDoc.set(doc.id, e.currentTarget.scrollTop)
        }}
      >
        <article
          ref={contentRef}
          className="page split-page editor-content"
          onCopy={(event) => {
            const payload = serializeDomSelectionForClipboard(window.getSelection())
            if (!payload || (!payload.text && !payload.html)) return
            if (payload.html) event.clipboardData.setData('text/html', payload.html)
            event.clipboardData.setData('text/plain', payload.text)
            event.preventDefault()
          }}
          onClick={(event) => {
            const link = event.target.closest?.('a[href]')
            if (!link) return
            event.preventDefault()
            const href = link.getAttribute('href') || ''
            if (/^https?:\/\//i.test(href)) {
              if (window.tdocs?.openExternal) window.tdocs.openExternal(href)
              else window.open(href, '_blank', 'noopener')
            }
          }}
          dangerouslySetInnerHTML={{ __html: renderedHtml || '<p class="split-empty-tip">空白文档</p>' }}
        />
      </div>

      <footer className="split-statusbar">
        <span>{isSameAsMain ? '同文档对照 · 实时同步' : '对照参考'}</span>
        <span>{wordCount.toLocaleString()} 字</span>
      </footer>
    </section>
  )
}
