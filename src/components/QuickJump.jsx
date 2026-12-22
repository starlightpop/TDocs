// 快速跳转面板（⌘K / ⌘P）：跨文档与当前文档章节瞬时检索切换
import { useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from './Icons.jsx'
import { formatTime } from '../lib/storage.js'

export default function QuickJump({ docs, groups, activeId, headings = [], onSelectDoc, onJumpHeading, onCreateDoc, onClose }) {
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef(null)
  const listRef = useRef(null)

  const groupMap = useMemo(() => new Map(groups.map((g) => [g.id, g.name])), [groups])

  const items = useMemo(() => {
    const q = query.trim().toLocaleLowerCase()
    const results = []

    // 搜索关键词非空时：优先展示当前文档命中的章节标题，方便长篇小说秒跳章节
    if (q && headings.length) {
      headings.forEach((h, index) => {
        if (h.text.toLocaleLowerCase().includes(q)) {
          results.push({
            key: `heading-${index}`,
            type: 'heading',
            index,
            title: h.text,
            meta: `当前文档 · H${h.level}`,
            level: h.level,
          })
        }
      })
    }

    const sortedDocs = [...docs].sort((a, b) => (
      Number(b.id === activeId) - Number(a.id === activeId)
      || Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))
      || (b.updatedAt || 0) - (a.updatedAt || 0)
    ))

    for (const doc of sortedDocs) {
      const folder = doc.filePath ? '外部文件' : (groupMap.get(doc.group) || '未分组')
      if (!q || (doc.title || '').toLocaleLowerCase().includes(q) || folder.toLocaleLowerCase().includes(q)) {
        results.push({
          key: `doc-${doc.id}`,
          type: 'doc',
          id: doc.id,
          title: doc.title || '无标题文档',
          meta: `${folder} · ${formatTime(doc.updatedAt)}`,
          isCurrent: doc.id === activeId,
          isExternal: Boolean(doc.filePath),
        })
      }
    }

    // 空输入时在文档列表后附带当前文档前 8 个章节，方便快速预览跳转
    if (!q && headings.length) {
      headings.slice(0, 8).forEach((h, index) => {
        results.push({
          key: `heading-${index}`,
          type: 'heading',
          index,
          title: h.text,
          meta: `当前文档章节 · H${h.level}`,
          level: h.level,
        })
      })
    }

    return results.slice(0, 60)
  }, [docs, groupMap, activeId, headings, query])

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  useEffect(() => {
    setActiveIndex(0)
  }, [query])

  useEffect(() => {
    const el = listRef.current?.querySelector(`[data-qj-idx="${activeIndex}"]`)
    el?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex])

  const execute = (item) => {
    if (!item) return
    if (item.type === 'heading') onJumpHeading?.(item.index)
    else onSelectDoc?.(item.id)
    onClose?.()
  }

  return (
    <div className="modal-mask quick-jump-mask" onMouseDown={onClose}>
      <section
        className="quick-jump-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="快速跳转文档或章节"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="quick-jump-input-row">
          <Icon name="search" size={16} />
          <input
            ref={inputRef}
            value={query}
            placeholder="快速切换文档、文件夹或跳转当前章节…"
            aria-label="快速跳转搜索"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.isComposing || e.nativeEvent?.isComposing) return
              if (e.key === 'Escape') { e.preventDefault(); onClose?.() }
              else if (e.key === 'ArrowDown') {
                e.preventDefault()
                if (items.length) setActiveIndex((i) => (i + 1) % items.length)
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                if (items.length) setActiveIndex((i) => (i - 1 + items.length) % items.length)
              } else if (e.key === 'Enter') {
                e.preventDefault()
                if (items[activeIndex]) execute(items[activeIndex])
              }
            }}
          />
          <kbd className="quick-jump-kbd">Esc</kbd>
        </div>

        <div className="quick-jump-list" ref={listRef}>
          {items.length === 0 ? (
            <div className="quick-jump-empty">
              <span>没有找到匹配的文档或章节</span>
              {query.trim() && (
                <button className="btn btn-primary" onClick={() => { onCreateDoc?.(); onClose?.() }}>
                  新建文档
                </button>
              )}
            </div>
          ) : (
            items.map((item, idx) => (
              <button
                key={item.key}
                type="button"
                data-qj-idx={idx}
                className={`quick-jump-item${idx === activeIndex ? ' active' : ''}`}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => execute(item)}
              >
                <Icon name={item.type === 'heading' ? 'outline' : item.isExternal ? 'link' : 'doc'} size={15} />
                <span className="quick-jump-title">{item.title}</span>
                {item.isCurrent && <span className="quick-jump-badge">当前</span>}
                <span className="quick-jump-meta">{item.meta}</span>
              </button>
            ))
          )}
        </div>

        <div className="quick-jump-foot">
          <span>↑↓ 选择</span>
          <span>↵ 打开 / 跳转</span>
          <span>⌘K / ⌘P 随时唤起</span>
        </div>
      </section>
    </div>
  )
}
