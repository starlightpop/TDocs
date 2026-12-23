// 顶部多文档标签栏：一键来回切换已打开文档、拖动排序、右键快捷操作与左右分屏开关
import { useEffect, useRef, useState } from 'react'
import { Icon } from './Icons.jsx'
import ContextMenu from './ContextMenu.jsx'

export default function TabBar({
  tabs,
  activeId,
  splitDocId,
  onSelect,
  onCloseTab,
  onCloseOthers,
  onReorderTabs,
  onCreate,
  onToggleSplit,
  onOpenInSplit,
  onRevealFile,
}) {
  const scrollRef = useRef(null)
  const [ctxMenu, setCtxMenu] = useState(null)
  const [dragOverId, setDragOverId] = useState(null)

  useEffect(() => {
    const activeEl = scrollRef.current?.querySelector('.doc-tab.active')
    activeEl?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
  }, [activeId, tabs.length])

  if (!tabs.length) return null

  const openContext = (event, doc) => {
    event.preventDefault()
    event.stopPropagation()
    const items = [
      { label: '在右侧分屏对照', icon: <Icon name="split" size={14} />, action: () => onOpenInSplit?.(doc.id) },
      { label: doc.isWelcome ? '打开文档文件夹' : '在 Finder 中显示', icon: <Icon name="folderOpen" size={14} />, action: () => onRevealFile?.(doc) },
    ]
    if (tabs.length > 1) {
      items.push(
        { sep: true },
        { label: '关闭标签页', shortcut: '⌘W', icon: <Icon name="x" size={14} />, action: () => onCloseTab?.(doc.id) },
        { label: '关闭其他标签页', icon: <Icon name="x" size={14} />, action: () => onCloseOthers?.(doc.id) },
      )
    }
    setCtxMenu({ x: event.clientX, y: event.clientY, items })
  }

  return (
    <div className="tab-bar" role="tablist" aria-label="已打开文档标签页">
      <div
        className="tab-strip"
        ref={scrollRef}
        onWheel={(e) => {
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && scrollRef.current) {
            scrollRef.current.scrollLeft += e.deltaY
          }
        }}
      >
        {tabs.map((doc) => {
          const isActive = doc.id === activeId
          const isDirty = Boolean(doc.filePath && doc.markdown !== doc.savedMarkdown)
          const isSplit = Boolean(splitDocId && splitDocId === doc.id)
          return (
            <div
              key={doc.id}
              role="tab"
              aria-selected={isActive}
              data-tab-id={doc.id}
              className={`doc-tab${isActive ? ' active' : ''}${dragOverId === doc.id ? ' drag-over' : ''}`}
              title={doc.filePath || doc.title || '无标题文档'}
              draggable={tabs.length > 1}
              onClick={() => onSelect?.(doc.id)}
              onMouseDown={(e) => {
                // 中键直接关闭标签页（与主流浏览器 / 编辑器一致）
                if (e.button === 1 && tabs.length > 1) {
                  e.preventDefault()
                  onCloseTab?.(doc.id)
                }
              }}
              onContextMenu={(e) => openContext(e, doc)}
              onDragStart={(e) => {
                e.dataTransfer.setData('text/tdocs-tab', doc.id)
                e.dataTransfer.effectAllowed = 'move'
              }}
              onDragOver={(e) => {
                if (e.dataTransfer.types.includes('text/tdocs-tab')) {
                  e.preventDefault()
                  setDragOverId(doc.id)
                }
              }}
              onDragLeave={() => setDragOverId((cur) => (cur === doc.id ? null : cur))}
              onDrop={(e) => {
                e.preventDefault()
                setDragOverId(null)
                const sourceId = e.dataTransfer.getData('text/tdocs-tab')
                if (sourceId && sourceId !== doc.id) onReorderTabs?.(sourceId, doc.id)
              }}
            >
              <Icon name={doc.filePath ? 'link' : 'doc'} size={13} />
              <span className="doc-tab-title">{doc.title || '无标题文档'}</span>
              {isSplit && <span className="doc-tab-split-dot" title="已在右侧分屏对照">对照</span>}
              {isDirty && <span className="doc-tab-dirty" title="尚未写回原文件">●</span>}
              {tabs.length > 1 && (
                <button
                  type="button"
                  className="doc-tab-close"
                  aria-label={`关闭标签：${doc.title || '无标题文档'}`}
                  title="关闭标签页 (⌘W)"
                  onClick={(e) => { e.stopPropagation(); onCloseTab?.(doc.id) }}
                >
                  <Icon name="x" size={11} />
                </button>
              )}
            </div>
          )
        })}
        <button
          type="button"
          className="icon-btn tab-new-btn tip-bottom"
          aria-label="新建标签页"
          data-tip="新建文档 (⌘N)"
          onClick={() => onCreate?.()}
        >
          <Icon name="plus" size={14} />
        </button>
      </div>

      <div className="tab-bar-actions">
        <button
          type="button"
          className={`tab-split-btn tip-bottom tip-right${splitDocId ? ' active' : ''}`}
          aria-label="左右分屏对照"
          aria-pressed={Boolean(splitDocId)}
          data-tip={splitDocId ? '关闭左右分屏 (⇧⌘\\)' : '左右分屏对照阅读 (⇧⌘\\)'}
          onClick={onToggleSplit}
        >
          <Icon name="split" size={14} />
          <span>分屏对照</span>
        </button>
      </div>

      {ctxMenu && <ContextMenu {...ctxMenu} onClose={() => setCtxMenu(null)} />}
    </div>
  )
}
