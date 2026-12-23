import { useEffect, useMemo, useRef, useState } from 'react'
import ChapterCopyButton from './ChapterCopyButton.jsx'
import { Icon } from './Icons.jsx'
import ContextMenu from './ContextMenu.jsx'
import { formatTime, stripHtml } from '../lib/storage.js'
import { extractHeadingsFromHtml } from '../lib/headings.js'

const COLLAPSED_KEY = 'tdocs.sidebar.collapsedFolders'
const EXPANDED_DOCS_KEY = 'tdocs.sidebar.expandedDocs'
const SORT_KEY = 'tdocs.sidebar.sortBy'
const SORT_MODES = [
  { id: 'updated', label: '按修改时间' },
  { id: 'title', label: '按名称排序' },
  { id: 'created', label: '按创建时间' },
]
function readCollapsed() {
  try { return new Set(JSON.parse(localStorage.getItem(COLLAPSED_KEY) || '[]')) } catch { return new Set() }
}
function readExpandedDocs() {
  try { return new Set(JSON.parse(localStorage.getItem(EXPANDED_DOCS_KEY) || '[]')) } catch { return new Set() }
}
function readSort() {
  const v = localStorage.getItem(SORT_KEY)
  return SORT_MODES.some((m) => m.id === v) ? v : 'updated'
}

// 缓存每篇文档的小写纯文本：侧栏搜索时避免每次按键都用 DOMParser 重新解析数 MB 正文
const plainTextCache = new Map()
function cachedPlainTextLower(doc) {
  const raw = doc.filePath ? (doc.markdown || '') : (doc.content || '')
  const hit = plainTextCache.get(doc.id)
  if (hit && hit.raw === raw) return hit.lower
  const plain = doc.filePath ? raw : stripHtml(raw)
  const lower = plain.toLocaleLowerCase()
  plainTextCache.set(doc.id, { raw, lower })
  return lower
}

// 缓存非活动文档的章节标题列表：支持同文件夹内同时展开多篇文档目录，且几乎零开销
const docHeadingsCache = new Map()
function cachedDocHeadings(doc) {
  if (!doc || doc.filePath) return []
  const html = doc.content || ''
  const hit = docHeadingsCache.get(doc.id)
  if (hit && hit.html === html) return hit.headings
  const list = extractHeadingsFromHtml(html)
  docHeadingsCache.set(doc.id, { html, headings: list })
  return list
}

export default function Sidebar({
  docs, groups, activeId, splitDocId = null, collapsed, headings = [], editor, onSelect, onCreate, onDelete,
  onMoveDoc, onAddGroup, onRenameGroup, onDeleteGroup, onRevealGroup,
  onJumpHeading, onSelectAndJumpHeading, onOpenInSplit, onToggleActiveTree,
  activeHeadingIdx = -1, treeOpen = true, editingGroupId, onCommitGroupName,
  onRenameDoc, onSetHeadingLevel, onReorderGroups, onOpenFiles, onTogglePin,
  onToggleGroupPin, onRevealFile, onSaveFileAs,
}) {
  const [query, setQuery] = useState('')
  const [sortBy, setSortBy] = useState(readSort)
  const [ctxMenu, setCtxMenu] = useState(null)
  const [collapsedGroups, setCollapsedGroups] = useState(readCollapsed)
  const [pinnedExpandedDocs, setPinnedExpandedDocs] = useState(readExpandedDocs)
  const [selectedGroup, setSelectedGroup] = useState('')
  const [editName, setEditName] = useState('')
  const [headingSel, setHeadingSel] = useState(() => new Set())
  const [dragOverGroupId, setDragOverGroupId] = useState(null)
  const [editingDocId, setEditingDocId] = useState(null)
  const [docEditName, setDocEditName] = useState('')
  const editCancelled = useRef(false)
  const listRef = useRef(null)
  const treeRef = useRef(null)
  const [width, setWidth] = useState(() => Math.min(420, Math.max(240, Number(localStorage.getItem('tdocs.sidebar.width')) || 288)))
  useEffect(() => { document.documentElement.style.setProperty('--library-sidebar-width', `${width}px`) }, [width])
  const activeDoc = docs.find((doc) => doc.id === activeId)
  const searching = Boolean(query.trim())
  const groupName = (id) => groups.find((group) => group.id === id)?.name || '未分组'
  const filtered = useMemo(() => {
    const liveIds = new Set(docs.map((d) => d.id))
    for (const id of plainTextCache.keys()) if (!liveIds.has(id)) plainTextCache.delete(id)
    for (const id of docHeadingsCache.keys()) if (!liveIds.has(id)) docHeadingsCache.delete(id)
    const q = query.trim().toLocaleLowerCase()
    const compare = (a, b) => {
      const pinDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))
      if (pinDiff) return pinDiff
      if (sortBy === 'title') {
        return (a.title || '').localeCompare(b.title || '', 'zh-CN', { numeric: true })
      }
      if (sortBy === 'created') {
        return (b.createdAt || 0) - (a.createdAt || 0)
      }
      return (b.updatedAt || 0) - (a.updatedAt || 0)
    }
    return docs.filter((doc) => {
      if (!q) return true
      if ((doc.title || '').toLocaleLowerCase().includes(q)) return true
      if (groupName(doc.group).toLocaleLowerCase().includes(q)) return true
      return cachedPlainTextLower(doc).includes(q)
    }).sort(compare)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docs, groups, query, sortBy])
  const orderedGroups = useMemo(
    () => [...groups].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))),
    [groups],
  )

  // 自动将侧栏标题树滚动到当前阅读章节
  useEffect(() => {
    if (!treeOpen || activeHeadingIdx < 0) return
    const activeEl = treeRef.current?.querySelector('.doc-heading.active')
    activeEl?.scrollIntoView({ block: 'nearest' })
  }, [activeHeadingIdx, treeOpen])

  useEffect(() => {
    if (editingGroupId) {
      setEditName(groups.find((group) => group.id === editingGroupId)?.name || '')
      editCancelled.current = false
    }
  }, [editingGroupId])
  useEffect(() => {
    setSelectedGroup(activeDoc?.filePath ? '' : activeDoc?.group || '')
    setHeadingSel(new Set())
    if (activeDoc?.group) setCollapsedGroups((previous) => { const next = new Set(previous); next.delete(activeDoc.group); return next })
  }, [activeId, Boolean(activeDoc), activeDoc?.group])
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      listRef.current?.querySelector(`[data-doc-id="${CSS.escape(activeId || '')}"]`)?.scrollIntoView({ block: 'nearest' })
    })
    return () => cancelAnimationFrame(frame)
  }, [activeId, Boolean(activeDoc), activeDoc?.group, searching])
  useEffect(() => { localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...collapsedGroups])) }, [collapsedGroups])
  useEffect(() => { localStorage.setItem(EXPANDED_DOCS_KEY, JSON.stringify([...pinnedExpandedDocs])) }, [pinnedExpandedDocs])
  useEffect(() => { localStorage.setItem('tdocs.sidebar.width', String(width)) }, [width])
  useEffect(() => { localStorage.setItem(SORT_KEY, sortBy) }, [sortBy])

  const isDocExpanded = (doc) => {
    if (doc.filePath) return false
    return (doc.id === activeId && treeOpen) || pinnedExpandedDocs.has(doc.id)
  }

  // 独立展开/收起某篇文档的章节目录：支持同一文件夹内同时展开多篇文档，且不切走当前编辑区
  const toggleDocTree = (doc) => {
    const currentlyOpen = isDocExpanded(doc)
    if (currentlyOpen) {
      setPinnedExpandedDocs((prev) => {
        if (!prev.has(doc.id)) return prev
        const next = new Set(prev)
        next.delete(doc.id)
        return next
      })
      if (doc.id === activeId && treeOpen) onToggleActiveTree?.(false)
    } else {
      setPinnedExpandedDocs((prev) => {
        const next = new Set(prev)
        next.add(doc.id)
        return next
      })
      if (doc.id === activeId && !treeOpen) onToggleActiveTree?.(true)
    }
  }

  const toggleGroup = (id) => setCollapsedGroups((previous) => {
    const next = new Set(previous)
    next.has(id) ? next.delete(id) : next.add(id)
    return next
  })
  const createIn = (id) => {
    setQuery('')
    setCollapsedGroups((previous) => { const next = new Set(previous); next.delete(id); return next })
    onCreate(id)
  }
  const showMenu = (event, items, menuKey = '') => {
    event.preventDefault(); event.stopPropagation()
    const isButton = event.type !== 'contextmenu'
    // 再次点击同一个“三个点”按钮直接收起菜单，不再反复重开
    if (isButton && menuKey && ctxMenu?.menuKey === menuKey) {
      setCtxMenu(null)
      return
    }
    const rect = event.currentTarget.getBoundingClientRect()
    setCtxMenu({
      x: isButton ? rect.left : event.clientX,
      y: isButton ? rect.bottom + 4 : event.clientY,
      items,
      menuKey,
      anchorEl: isButton ? event.currentTarget : null,
    })
  }
  const renameDoc = (doc, suggestFromContent = false) => {
    editCancelled.current = false
    let name = doc.title || ''
    const hasDefaultName = /^无标题文档(?:\s+\d+)?$/.test(name.trim())
    if (suggestFromContent && (doc.autoTitle || hasDefaultName)) {
      const body = new DOMParser().parseFromString(doc.content || '', 'text/html').body
      const first = [...body.children].map(node => node.textContent.trim()).find(Boolean)
      name = (first || body.textContent.trim()).replace(/^#{1,6}\s+/, '')
    }
    setDocEditName(name)
    setEditingDocId(doc.id)
  }
  const commitDoc = (doc) => {
    if (!editCancelled.current) onRenameDoc?.(doc, docEditName)
    editCancelled.current = true
    setEditingDocId(null)
  }
  const commitGroup = (id, cancel = false) => {
    if (!editCancelled.current) onCommitGroupName(id, cancel ? null : editName)
    editCancelled.current = true
  }
  const docMenuItems = (doc) => [
    { label: '打开', icon: <Icon name="doc" size={15} />, action: () => onSelect(doc.id) },
    { label: '在右侧分屏对照', icon: <Icon name="split" size={15} />, action: () => onOpenInSplit?.(doc.id) },
    ...(!doc.filePath ? [{ label: '重命名', icon: <Icon name="edit" size={15} />, action: () => renameDoc(doc) }] : []),
    { label: doc.pinned ? '取消置顶' : '置顶', icon: <Icon name="pin" size={15} />, action: () => onTogglePin?.(doc) },
    { label: doc.isWelcome ? '打开文档文件夹' : '在 Finder 中显示', icon: <Icon name="folderOpen" size={15} />, action: () => onRevealFile?.(doc) },
    { label: '另存为 Markdown…', icon: <Icon name="download" size={15} />, action: () => onSaveFileAs?.(doc) },
    ...(!doc.filePath && !doc.isWelcome ? [
      { sep: true },
      { label: '移动到', icon: <Icon name="folder" size={15} />, submenu: [
        ...groups.filter((group) => group.id !== doc.group).map((group) => ({ label: group.name, icon: <Icon name="folder" size={14} />, action: () => onMoveDoc(doc.id, group.id) })),
        ...(doc.group ? [{ label: '未分组', icon: <Icon name="doc" size={14} />, action: () => onMoveDoc(doc.id, '') }] : []),
      ] },
    ] : []),
    { sep: true },
    { label: doc.filePath ? '移出列表' : '删除', icon: <Icon name="trash" size={15} />, danger: true, action: () => onDelete(doc) },
  ]
  const folderMenu = (group) => [
    { label: '新建文档', icon: <Icon name="plus" size={15} />, action: () => createIn(group.id) },
    { label: '在 Finder 中打开文件夹', icon: <Icon name="folderOpen" size={15} />, action: () => onRevealGroup(group) },
    { label: '重命名文件夹', icon: <Icon name="edit" size={15} />, action: () => onRenameGroup(group) },
    { label: group.pinned ? '取消置顶' : '置顶', icon: <Icon name="pin" size={15} />, action: () => onToggleGroupPin?.(group) },
    { sep: true },
    { label: '删除文件夹', icon: <Icon name="trash" size={15} />, danger: true, action: () => onDeleteGroup(group) },
  ]
  const dropInto = (event, id) => {
    event.preventDefault(); event.stopPropagation(); setDragOverGroupId(null)
    const docId = event.dataTransfer.getData('text/tdocs-doc')
    if (docId) {
      onMoveDoc(docId, id)
      setCollapsedGroups((previous) => { const next = new Set(previous); next.delete(id); return next })
    } else {
      const sourceId = event.dataTransfer.getData('text/tdocs-group')
      if (sourceId && id && sourceId !== id) onReorderGroups?.(sourceId, id)
    }
  }
  const startDrag = (event, type, id, title) => {
    event.dataTransfer.setData(type, id)
    event.dataTransfer.effectAllowed = 'move'
    const ghost = document.createElement('div')
    ghost.className = 'drag-ghost'
    ghost.textContent = title
    document.body.appendChild(ghost)
    event.dataTransfer.setDragImage(ghost, 12, 12)
    setTimeout(() => ghost.remove(), 0)
  }
  const renderDoc = (doc) => {
    const isActive = doc.id === activeId
    const docHeadings = isActive ? headings : cachedDocHeadings(doc)
    const hasHeadings = !doc.filePath && docHeadings.length > 0
    const expanded = hasHeadings && isDocExpanded(doc)
    const isInSplit = Boolean(splitDocId && splitDocId === doc.id)
    return (
    <div key={doc.id} className="doc-item-wrap">
      <div className={`doc-item${isActive ? ' active' : ''}${ctxMenu?.menuKey === `doc:${doc.id}` ? ' menu-open' : ''}`} data-doc-id={doc.id}
        title={`${doc.title}\n${doc.filePath || doc.libraryPath || groupName(doc.group)}\n${formatTime(doc.updatedAt)}`}
        tabIndex={0} aria-current={isActive ? 'page' : undefined}
        onClick={() => {
          if (editingDocId === doc.id) return
          if (isActive && expanded) {
            setPinnedExpandedDocs((prev) => {
              if (!prev.has(doc.id)) return prev
              const next = new Set(prev); next.delete(doc.id); return next
            })
            onToggleActiveTree?.(false)
            return
          }
          if (isActive && !expanded) {
            onToggleActiveTree?.(true)
            return
          }
          onSelect(doc.id)
        }}
        onDoubleClick={() => { if (!doc.filePath) renameDoc(doc, true) }}
        onKeyDown={(event) => {
          if (event.target.tagName === 'INPUT' || event.target.tagName === 'BUTTON') return
          if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelect(doc.id) }
          if (event.key === 'F2' && !doc.filePath) { event.preventDefault(); renameDoc(doc) }
        }}
        draggable={!doc.filePath && !doc.isWelcome && editingDocId !== doc.id}
        onDragStart={(event) => startDrag(event, 'text/tdocs-doc', doc.id, doc.title)}
        onContextMenu={(event) => showMenu(event, docMenuItems(doc), `doc:${doc.id}`)}>
        {hasHeadings ? (
          <button
            type="button"
            className={`doc-tree-toggle${expanded ? ' expanded' : ''}`}
            aria-label={`${expanded ? '收起' : '展开'}目录：${doc.title}`}
            aria-expanded={expanded}
            title={expanded ? '收起章节目录' : '展开章节目录（可同时展开多篇）'}
            onClick={(event) => { event.stopPropagation(); toggleDocTree(doc) }}
          >
            <Icon name="chevronRight" size={12} />
          </button>
        ) : (
          <Icon name={doc.filePath ? 'link' : 'doc'} size={15} />
        )}
        {editingDocId === doc.id ? <input className="doc-title-input doc-rename-input" autoFocus value={docEditName}
          onChange={(event) => setDocEditName(event.target.value)} onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            if (event.isComposing || event.nativeEvent?.isComposing) return
            if (event.key === 'Enter') { event.preventDefault(); commitDoc(doc) }
            if (event.key === 'Escape') { editCancelled.current = true; setEditingDocId(null) }
          }} onBlur={() => commitDoc(doc)} /> :
          <div className="doc-row-text"><div className="doc-item-title"><span>{doc.title || '无标题文档'}</span></div>
            {searching && <span className="doc-result-location">{doc.filePath ? '外部文件' : groupName(doc.group)}</span>}
          </div>}
        {isInSplit && <span className="doc-split-badge" title="正在右侧分屏对照中">对照</span>}
        {doc.pinned && <span className="doc-pin" title="置顶"><Icon name="pin" size={11} /></span>}
        {doc.filePath && doc.markdown !== doc.savedMarkdown && <span className="doc-unsaved" title="尚未写回原文件">●</span>}
        <button className={`icon-btn doc-more-btn${ctxMenu?.menuKey === `doc:${doc.id}` ? ' active' : ''}`} aria-label={`更多操作：${doc.title}`} aria-expanded={ctxMenu?.menuKey === `doc:${doc.id}`} title="更多操作"
          onClick={(event) => showMenu(event, docMenuItems(doc), `doc:${doc.id}`)}><Icon name="dots" size={15} /></button>
      </div>
      {expanded && <div className="doc-heading-tree" ref={isActive ? treeRef : undefined}>{docHeadings.map((heading, i) => <div className="sidebar-heading-row" key={`${doc.id}-${i}-${heading.text}`}><button title={heading.text}
        className={`doc-heading lv-${heading.level}${isActive && headingSel.has(i) ? ' selected' : ''}${isActive && i === activeHeadingIdx ? ' active' : ''}`}
        onClick={(event) => {
          if (isActive && (event.metaKey || event.ctrlKey)) {
            setHeadingSel((previous) => { const next = new Set(previous); next.has(i) ? next.delete(i) : next.add(i); return next })
          } else if (isActive) {
            onJumpHeading?.(i)
          } else {
            onSelectAndJumpHeading?.(doc.id, i)
          }
        }}>{heading.text}</button>{isActive && <ChapterCopyButton editor={editor} index={i} title={heading.text} onCopied={() => onJumpHeading?.(i)} />}</div>)}
        {isActive && headingSel.size > 0 && <div className="doc-heading-actions"><span>已选 {headingSel.size}</span>{[1, 2, 3, null].map((level) => <button key={level || 'text'} className="icon-btn" title={level ? `标题 ${level}` : '转正文'} onClick={() => { onSetHeadingLevel?.([...headingSel], level); setHeadingSel(new Set()) }}>{level ? `H${level}` : 'T'}</button>)}</div>}
      </div>}
    </div>
    )
  }
  const renderFolder = (group) => {
    const children = filtered.filter((doc) => !doc.filePath && (group.id ? doc.group === group.id : !groups.some((g) => g.id === doc.group)))
    const isCollapsed = collapsedGroups.has(group.id)
    const isEditing = editingGroupId === group.id && Boolean(group.id)
    return <section key={group.id} className={`group-section${dragOverGroupId === group.id ? ' drag-over' : ''}`} data-group-id={group.id}
      onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; setDragOverGroupId(group.id) }}
      onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setDragOverGroupId(null) }}
      onDrop={(event) => dropInto(event, group.id)}>
      <div className={`group-header${selectedGroup === group.id ? ' selected-folder' : ''}${ctxMenu?.menuKey === `folder:${group.id}` ? ' menu-open' : ''}`}
        onClick={() => { if (!isEditing) { setSelectedGroup(group.id); toggleGroup(group.id) } }}
        draggable={Boolean(group.id) && !isEditing}
        onDragStart={(event) => startDrag(event, 'text/tdocs-group', group.id, group.name)}
        onContextMenu={(event) => { if (group.id) showMenu(event, folderMenu(group), `folder:${group.id}`) }}>
        <button className="folder-toggle" aria-label={`${isCollapsed ? '展开' : '折叠'}${group.name}`} aria-expanded={!isCollapsed}
          onClick={(event) => { event.stopPropagation(); setSelectedGroup(group.id); toggleGroup(group.id) }}>
          <span className={`group-caret${isCollapsed ? ' collapsed' : ''}`}><Icon name="chevronDown" size={12} /></span>
          <Icon name={isCollapsed ? 'folder' : 'folderOpen'} size={16} />
        </button>
        {isEditing ? <input className="group-name-input" autoFocus value={editName} aria-label="文件夹名称"
          onFocus={(event) => event.target.select()} onChange={(event) => setEditName(event.target.value)}
          onClick={(event) => event.stopPropagation()} onKeyDown={(event) => {
            if (event.isComposing || event.nativeEvent?.isComposing) return
            if (event.key === 'Enter') { event.preventDefault(); commitGroup(group.id) }
            if (event.key === 'Escape') commitGroup(group.id, true)
          }} onBlur={() => commitGroup(group.id)} /> : <span className="group-name" title={group.name}>{group.name}</span>}
        <span className="group-count" title={`${children.length} 篇文档`}>{children.length}</span>
        <div className="group-actions">
          <button className="icon-btn" aria-label={`在${group.name}中新建文档`} title="在此文件夹新建文档"
            onClick={(event) => { event.stopPropagation(); createIn(group.id) }}><Icon name="plus" size={14} /></button>
          <button className={`icon-btn${ctxMenu?.menuKey === `folder:${group.id}` ? ' active' : ''}`} aria-label={`文件夹操作：${group.name}`} aria-expanded={ctxMenu?.menuKey === `folder:${group.id}`} title="文件夹操作"
            onClick={(event) => showMenu(event, group.id ? folderMenu(group) : [{ label: '在 Finder 中打开文件夹', action: () => onRevealGroup(null) }], `folder:${group.id}`)}><Icon name="dots" size={14} /></button>
        </div>
      </div>
      {!isCollapsed && <div className="group-docs">{children.length ? children.map(renderDoc) : <button className="group-empty" onClick={() => createIn(group.id)}>新建文档，或拖入文档</button>}</div>}
    </section>
  }
  const allCollapsed = groups.every((group) => collapsedGroups.has(group.id)) && collapsedGroups.has('')
  return <aside className={`sidebar library-sidebar${collapsed ? ' collapsed' : ''}`} style={{ '--sidebar-width': `${width}px` }} aria-label="文档导航">
    <div className="sidebar-header">
      <div className="sidebar-primary-actions">
        <button className="btn btn-primary new-doc-button" title={`在${groupName(selectedGroup)}中新建`} onClick={() => createIn(groups.some((g) => g.id === selectedGroup) ? selectedGroup : '')}>新建文档</button>
        <button className="btn open-file-button" onClick={onOpenFiles} title="打开本机文件（⌘O）"><Icon name="folderOpen" size={16} /><span>打开…</span></button>
      </div>
      <div className="search-box"><span className="search-icon"><Icon name="search" size={15} /></span>
        <input value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Escape') setQuery('') }} placeholder="搜索文档或文件夹…" aria-label="搜索文档或文件夹" />
        {searching && <button className="icon-btn search-clear" aria-label="清除搜索" onClick={() => setQuery('')}><Icon name="x" size={12} /></button>}
      </div>
    </div>
    <div className="library-toolbar"><span>{searching ? `搜索结果 · ${filtered.length}` : '我的文档'}</span>
      <div>
        <button
          className={`icon-btn${ctxMenu?.menuKey === 'sort' ? ' active' : ''}`}
          title={`排序方式：${SORT_MODES.find((m) => m.id === sortBy)?.label || '按修改时间'}`}
          aria-label="排序方式"
          aria-expanded={ctxMenu?.menuKey === 'sort'}
          onClick={(event) => showMenu(event, SORT_MODES.map((m) => ({
            label: `${m.label}${sortBy === m.id ? ' ✓' : ''}`,
            action: () => setSortBy(m.id),
          })), 'sort')}
        ><Icon name="sort" size={14} /></button>
        <button className="icon-btn" title="打开文档文件夹" aria-label="打开文档文件夹" onClick={() => onRevealGroup(null)}><Icon name="folderOpen" size={15} /></button>
        <button className="icon-btn" title="新建文件夹" aria-label="新建文件夹" onClick={() => { setQuery(''); onAddGroup() }}><Icon name="plus" size={15} /></button>
        <button className={`icon-btn${allCollapsed ? ' all-collapsed' : ''}`} title={allCollapsed ? '展开全部' : '折叠全部'} aria-label={allCollapsed ? '展开全部' : '折叠全部'} onClick={() => setCollapsedGroups(allCollapsed ? new Set() : new Set(['', ...groups.map((group) => group.id)]))}><Icon name="chevronDown" size={15} /></button>
      </div>
    </div>
    <div className="doc-list" ref={listRef}>
      {searching ? (filtered.length ? filtered.map(renderDoc) : <div className="doc-list-empty">没有匹配的文档</div>) : <>
        {orderedGroups.map(renderFolder)}
        {renderFolder({ id: '', name: '未分组' })}
        {filtered.some((doc) => doc.filePath) && <section className="external-section"><div className="pinned-section-label" title="保存在原来的磁盘位置">外部文件</div>{filtered.filter((doc) => doc.filePath).map(renderDoc)}</section>}
      </>}
    </div>
    <div className="sidebar-footer"><span>{docs.length} 篇文档 · {groups.length} 个文件夹</span></div>
    <div className="sidebar-resizer" role="separator" aria-orientation="vertical" aria-label="调整侧栏宽度" aria-valuemin={240} aria-valuemax={420} aria-valuenow={width} tabIndex={0}
      onKeyDown={(event) => { if (['ArrowLeft', 'ArrowRight'].includes(event.key)) { event.preventDefault(); setWidth((value) => Math.max(240, Math.min(420, value + (event.key === 'ArrowLeft' ? -16 : 16)))) } }}
      onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId) }}
      onPointerMove={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) setWidth(Math.max(240, Math.min(420, window.innerWidth * .45, event.clientX))) }}
      onPointerUp={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId) }} />
    {ctxMenu && <ContextMenu {...ctxMenu} onClose={() => setCtxMenu(null)} />}
  </aside>
}
