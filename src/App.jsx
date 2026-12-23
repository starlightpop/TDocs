import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import logoUrl from './assets/logo.svg'
import { THEMES, THEME_GROUPS, getThemeKey } from './lib/themes.js'
import Sidebar from './components/Sidebar.jsx'
import Toolbar from './components/Toolbar.jsx'
import Editor from './components/Editor.jsx'
import MarkdownFileEditor from './components/MarkdownFileEditor.jsx'
import Outline from './components/Outline.jsx'
import SettingsDialog from './components/SettingsDialog.jsx'
import AiPrompt from './components/AiPrompt.jsx'
import FindReplace from './components/FindReplace.jsx'
import VersionHistory from './components/VersionHistory.jsx'
import QuickJump from './components/QuickJump.jsx'
import LinkDialog from './components/LinkDialog.jsx'
import TabBar from './components/TabBar.jsx'
import SplitPane from './components/SplitPane.jsx'
import { Icon } from './components/Icons.jsx'
import {
  loadDocs, loadActiveId, saveActiveId, createDoc,
  loadTheme, saveTheme, stripHtml, classifyDocSize, estimateDocSize, formatTime,
  loadGroups, saveGroups, createGroup, bootstrapStorage, tryWriteDocs,
  saveDocsLocalSync, loadDocumentSnapshot, nextSnapshotTimestamp, withTimeout,
} from './lib/storage.js'
import { exportHtml, exportMarkdown, exportText, exportDocx, exportEpub, documentToMarkdown } from './lib/exporter.js'
import { scrollToHeadingByIndex, setHeadingsLevel, chapterRange } from './lib/headings.js'
import { computeTextStats } from './lib/textStats.js'
import { renderMarkdown, sanitizeImportedHtml } from './lib/markdown.js'
import { saveVersionSnapshot } from './lib/versionHistory.js'
import { storage as idbStorage } from './lib/idb.js'
import { buildRecoveryItems } from './lib/recovery.js'
import { resolveTdocsImages, renderImageTag, compressImageFile } from './lib/imageCompress.js'
import { synchronizeDocumentLibrary } from './lib/documentLibrary.js'
import { createLatestWriteQueue } from './lib/writeQueue.js'

const WELCOME_HTML = `
<h1>欢迎使用 TDocs</h1>
<p>TDocs 是本地优先的文档编辑器：文档自动保存为“文稿/TDocs”中的 Markdown 文件，数据库、缓存和版本历史保留在应用内部。欢迎文件默认置顶，也可以删除。</p>
<h2>文档编辑</h2>
<ul>
  <li>连续画布、标题大纲、查找替换、自动保存与本地版本历史</li>
  <li>标题、列表、任务清单、引用、表格、图片、链接，以及 Markdown 粘贴与直接输入自动识别</li>
  <li>浅色、深色、跟随系统主题和多档界面缩放</li>
</ul>
<h2>代码块</h2>
<ul>
  <li>C、C++、Java、JavaScript、Python、Rust、MATLAB / Octave 语法高亮</li>
  <li>统一行高、当前行号高亮、前缀补全、块内语言选择和运行按钮</li>
  <li>JavaScript 使用应用自带环境；其他语言调用电脑中已安装并加入 PATH 的运行环境</li>
  <li>缺少运行环境时会说明原因，并提供官方安装页面与系统对应命令</li>
</ul>
<h2>AI 改写</h2>
<ul>
  <li>选中文字后保持 AI 专属高亮，支持润色、精简、扩写、正式化、口语化和自定义指令</li>
  <li>模型按厂商独立配置，改写窗口只显示已经完成配置的模型</li>
  <li>支持内联差异预览、接受和撤销</li>
</ul>
<h2>文件与输出</h2>
<ul>
  <li>文件夹、置顶、拖拽移动、内联重命名和本地文件导入</li>
  <li>导出 PDF、DOCX、EPUB、Markdown、HTML 和纯文本</li>
  <li>中文右键菜单支持撤销、重做、剪切、复制、粘贴、全选，以及文字格式和 AI 操作</li>
</ul>
<h2>常用快捷键</h2>
<table><tbody>
<tr><th><p>操作</p></th><th><p>快捷键</p></th></tr>
<tr><td><p>查找与替换</p></td><td><p>⌘ / Ctrl + F</p></td></tr>
<tr><td><p>撤销 / 重做</p></td><td><p>⌘ / Ctrl + Z / Shift + Z</p></td></tr>
<tr><td><p>代码补全</p></td><td><p>Tab</p></td></tr>
<tr><td><p>退出代码块</p></td><td><p>空选区时 ⌘ / Ctrl + C，或点击代码块外</p></td></tr>
</tbody></table>
<hr>
<h2>长文档写作</h2>
<ul>
  <li>左侧标题树与右侧大纲同步当前章节，支持一键复制整章（Markdown 与富文本）</li>
  <li>⌘⌥1–6 设置标题，⌘⌥0 恢复正文</li>
  <li>大文档输入合并保存，停顿片刻或切换、失焦、退出时立即写入</li>
</ul>
<p>在“设置 → 关于与更新”中查看当前版本并检查更新。</p>
<blockquote><p>文档内容与配置默认保存在本机。AI 请求和外部下载只在你主动使用对应功能时发生。</p></blockquote>
`

const WELCOME_SEED_KEY = 'inkdocs.welcomeSeed.0.2.0-document-preview'
const VIEW_POS_KEY = 'tdocs.viewPos.v1'
const OPEN_TABS_KEY = 'tdocs.openTabs.v1'
const SPLIT_WIDTH_KEY = 'tdocs.split.widthPercent'
const PAGE_WIDTH_KEY = 'tdocs.pref.pageWidth'
const LINE_HEIGHT_KEY = 'tdocs.pref.lineHeight'
const PAGE_WIDTH_MAP = { narrow: '720px', standard: '960px', wide: '1120px' }
const LINE_HEIGHT_MAP = { compact: '1.65', standard: '1.8', relaxed: '2.05' }

function loadOpenTabIds() {
  try {
    const parsed = JSON.parse(localStorage.getItem(OPEN_TABS_KEY) || '[]')
    return Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : []
  } catch { return [] }
}

function loadViewPositions() {
  try {
    const raw = localStorage.getItem(VIEW_POS_KEY)
    const parsed = raw ? JSON.parse(raw) : {}
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch { return {} }
}

function saveViewPositions(map) {
  try {
    const entries = Object.entries(map || {}).slice(-120)
    localStorage.setItem(VIEW_POS_KEY, JSON.stringify(Object.fromEntries(entries)))
  } catch { /* 忽略配额限制 */ }
}

function markdownFileFields(file) {
  return {
    title: file.name.replace(/\.(md|markdown|mdown)$/i, ''),
    filePath: file.filePath, fileRevision: file.revision, fileBaseUrl: file.baseUrl,
    markdown: file.content, savedMarkdown: file.content,
    content: renderMarkdown(file.content), updatedAt: Date.now(),
  }
}

// 把恢复快照标准化后插入 docs 列表（同步）
function normalizeDocImported(doc) {
  const now = Date.now()
  return {
    id: doc.id,
    title: doc.title || '无标题文档',
    content: doc.content || '',
    kind: 'document',
    group: '',
    pinned: false,
    isWelcome: false,
    autoTitle: false,
    createdAt: now,
    updatedAt: now,
  }
}

// ---------- 崩溃恢复面板 ----------
function RecoveryPanel({ items, onRestore, onDismiss, onDismissAll, onClose }) {
  if (!items?.length) return null
  return (
    <div className="modal-mask recovery-mask" onClick={onClose}>
      <div className="modal recovery-modal" onClick={(e) => e.stopPropagation()}>
        <h3>恢复未保存的内容？</h3>
        <p className="recovery-tip">
          检测到 {items.length} 份最近未保存的文档快照（默认保留 7 天）。可以选择恢复到现有文档，也可以忽略。
        </p>
        <div className="recovery-list">
          {items.map((item) => (
            <div key={item.id} className="recovery-item">
              <div className="recovery-item-head">
                <strong className="recovery-title">{item.title || '未命名文档'}</strong>
                <span className="recovery-time">{formatTime(item.savedAt)}</span>
              </div>
              <div className="recovery-preview">{item.preview}</div>
              <div className="recovery-actions">
                <button className="btn btn-primary" onClick={() => onRestore(item)}>恢复</button>
                <button className="btn" onClick={() => onDismiss(item)}>忽略</button>
              </div>
            </div>
          ))}
        </div>
        <div className="modal-actions">
          <button className="btn" onClick={onDismissAll}>全部忽略</button>
          <button className="btn" onClick={onClose}>以后再看</button>
        </div>
      </div>
    </div>
  )
}

export default function App() {
  // ---------- 主题：支持 跟随系统 / 浅色 / 深色 ----------
  const [themePref, setThemePref] = useState(loadTheme)
  const [systemDark, setSystemDark] = useState(
    () => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false,
  )

  // 监听系统深浅色变化，跟随系统时实时切换
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    let active = true
    const handler = (e) => { if (!window.tdocs?.getSystemTheme) setSystemDark(e.matches) }
    mq.addEventListener('change', handler)
    const unsubscribe = window.tdocs?.onSystemTheme?.((dark) => { if (active) setSystemDark(dark) })
    window.tdocs?.getSystemTheme?.().then((dark) => { if (active) setSystemDark(dark) }).catch(() => {})
    return () => { active = false; mq.removeEventListener('change', handler); unsubscribe?.() }
  }, [])

  const theme = themePref === 'system' ? (systemDark ? 'dark' : 'light') : themePref

  // 浅色/深色组各自记住最后选择的主题，跟随系统时自动切换
  useEffect(() => {
    saveTheme(themePref)
  }, [themePref])

  const [lightKey, setLightKey] = useState(() => {
    const saved = localStorage.getItem('inkdocs.themeLight')
    return getThemeKey(saved, 'light')
  })
  const [darkKey, setDarkKey] = useState(() => {
    const saved = localStorage.getItem('inkdocs.themeDark')
    return getThemeKey(saved, 'dark')
  })
  const activeThemeKey = theme === 'dark' ? darkKey : lightKey
  const activeTheme = THEMES[activeThemeKey]

  useEffect(() => {
    localStorage.setItem('inkdocs.themeLight', lightKey)
  }, [lightKey])
  useEffect(() => {
    localStorage.setItem('inkdocs.themeDark', darkKey)
  }, [darkKey])

  // 应用主题：data-theme + 整套 CSS 变量
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', activeTheme.mode)
    document.documentElement.setAttribute('data-palette', activeThemeKey)
    document.documentElement.setAttribute('data-scene', activeTheme.scene ? 'true' : 'false')
    const root = document.documentElement
    for (const [k, v] of Object.entries(activeTheme.colors)) {
      root.style.setProperty(`--${k}`, v)
    }
    localStorage.setItem('inkdocs.accent', activeTheme.accent)
  }, [activeTheme, activeThemeKey])

  // ---------- 文档 ----------
  const [docs, setDocs] = useState([])
  const [storageReady, setStorageReady] = useState(false)
  const [startupError, setStartupError] = useState('')
  const storageReadyRef = useRef(false)
  const saveSequenceRef = useRef(0)
  const lastSavedRef = useRef(false)
  const [activeId, setActiveId] = useState(() => {
    const id = loadActiveId()
    return id || loadDocs()[0]?.id || null
  })
  // docs 最新快照 ref：供 handleContentChange 无竞态取数（避免 updater/闭包旧值覆盖新值）
  const docsRef = useRef(docs)
  useEffect(() => { docsRef.current = docs }, [docs])
  const [saveState, setSaveState] = useState('saving') // saved | saving | failed
  const [fileNotice, setFileNotice] = useState('')
  const [fileNoticePath, setFileNoticePath] = useState('')
  const [fileSaving, setFileSaving] = useState(false)
  const fileSavingRef = useRef(false)
  const fileDialogRef = useRef(false)
  const fileActionsRef = useRef({})
  const libraryQueueRef = useRef(createLatestWriteQueue())
  const deletingDocRef = useRef(false)
  const [libraryProblems, setLibraryProblems] = useState([])
  const [stats, setStats] = useState({ words: 0, chars: 0, nonSpaceChars: 0, readMinutes: 0 })
  const [selectedChars, setSelectedChars] = useState(0)
  const [zoomMenuOpen, setZoomMenuOpen] = useState(false)
  const [showExportMenu, setShowExportMenu] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [settingsTab, setSettingsTab] = useState('general')
  const [pageWidth, setPageWidth] = useState(() => {
    const v = localStorage.getItem(PAGE_WIDTH_KEY)
    return PAGE_WIDTH_MAP[v] ? v : 'standard'
  })
  const [lineHeight, setLineHeight] = useState(() => {
    const v = localStorage.getItem(LINE_HEIGHT_KEY)
    return LINE_HEIGHT_MAP[v] ? v : 'standard'
  })
  useEffect(() => { localStorage.setItem(PAGE_WIDTH_KEY, pageWidth) }, [pageWidth])
  useEffect(() => { localStorage.setItem(LINE_HEIGHT_KEY, lineHeight) }, [lineHeight])
  const [showQuickJump, setShowQuickJump] = useState(false)
  const [linkDialog, setLinkDialog] = useState(null) // { initialUrl, hasExisting }
  const [findFocusToken, setFindFocusToken] = useState(0)
  const [findInitialQuery, setFindInitialQuery] = useState('')
  // 启动后静默检查更新：有新版本时右下角提示，点击直达设置页更新区
  const [updateHint, setUpdateHint] = useState(null)
  useEffect(() => {
    const timer = setTimeout(async () => {
      try {
        const result = await window.tdocs?.updateCheck?.()
        if (result?.hasUpdate) setUpdateHint({ latest: result.latest })
      } catch { /* 静默失败不打扰 */ }
    }, 5000)
    return () => clearTimeout(timer)
  }, [])
  const [showOutline, setShowOutline] = useState(false)
  const [showFindReplace, setShowFindReplace] = useState(false)
  const [showVersionHistory, setShowVersionHistory] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [focusMode, setFocusMode] = useState(false)
  const [openTabIds, setOpenTabIds] = useState(loadOpenTabIds)
  const [splitDocId, setSplitDocId] = useState(null)
  const [splitWidth, setSplitWidth] = useState(() => {
    const saved = Number(localStorage.getItem(SPLIT_WIDTH_KEY))
    return Number.isFinite(saved) && saved >= 28 && saved <= 66 ? saved : 44
  })
  useEffect(() => { localStorage.setItem(SPLIT_WIDTH_KEY, String(splitWidth)) }, [splitWidth])
  const pendingJumpHeadingRef = useRef(null) // { docId, index }
  const exportMenuRef = useRef(null)
  const [editor, setEditor] = useState(null)
  const editorRef = useRef(null)
  // 编辑器与标题输入合并后延迟提交；读取正文、切换、导出或退出前必须先立即提交。
  const editorFlushRef = useRef(null)
  const titleFlushRef = useRef(null)
  const flushEdits = () => {
    titleFlushRef.current?.()
    editorFlushRef.current?.()
  }
  const activeIdRef = useRef(null)
  activeIdRef.current = activeId
  // 输入合并后提交；退出前先保存阅读位置并提交待定输入，再检查本地副本是否写入成功。
  useEffect(() => {
    const flush = (event) => {
      if (!storageReadyRef.current) return
      titleFlushRef.current?.()
      editorFlushRef.current?.()
      // 退出前记忆当前文档滚动与光标位置，下次启动直接回到上次位置
      const ed = editorRef.current
      const id = activeIdRef.current
      if (ed && id) {
        const pos = ed.state.selection.from ?? -1
        const canvas = document.querySelector('.canvas')
        const scrollTop = canvas ? canvas.scrollTop : 0
        if (pos >= 0) {
          viewPosByDoc.current[id] = { pos, scrollTop }
          saveViewPositions(viewPosByDoc.current)
        }
      }
      if (!lastSavedRef.current) {
        event.preventDefault()
        event.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', flush)
    return () => window.removeEventListener('beforeunload', flush)
  }, [])
  const zoomAnchorRef = useRef(null)
  const [zoomMenuPos, setZoomMenuPos] = useState(null)
  const versionCheckpointRef = useRef(new Map())
  const lastSelectionRef = useRef(null)

  const [headings, setHeadings] = useState([])
  const [treeOpen, setTreeOpen] = useState(true)
  const [activeHeadingIdx, setActiveHeadingIdx] = useState(-1)
  // 每个文档记忆的视图位置（光标 pos + 滚动 top），切换及重启均恢复，不丢阅读/编辑进度
  const viewPosByDoc = useRef(loadViewPositions())  // { [docId]: { pos, scrollTop } }
  const [modal, setModal] = useState(null) // {type:'rename'|'delete', doc}

  // ---------- 分组 ----------
  const [groups, setGroups] = useState(loadGroups)
  const groupsRef = useRef(groups)
  const [editingGroupId, setEditingGroupId] = useState(null)

  // ---------- IDB bootstrap + 崩溃恢复 ----------
  const [recoveryItems, setRecoveryItems] = useState([])
  const [recoveryPanelOpen, setRecoveryPanelOpen] = useState(false)
  const [recoveryResolved, setRecoveryResolved] = useState(false)
  const lastRecoveryVersionRef = useRef(0)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        await bootstrapStorage()
        if (cancelled) return
        let nextDocs = await loadDocumentSnapshot()
        if (cancelled) return
        // 欢迎页只在全文读取完成后创建，绝不将侧栏元数据当正文写回。
        if (localStorage.getItem(WELCOME_SEED_KEY) !== '1') {
          if (!nextDocs.some((doc) => doc.isWelcome)) {
            nextDocs = [createDoc('欢迎使用 TDocs', WELCOME_HTML, { pinned: true, isWelcome: true }), ...nextDocs]
          }
          const savedAt = nextSnapshotTimestamp()
          const localOk = saveDocsLocalSync(nextDocs, savedAt)
          const result = await tryWriteDocs(nextDocs, savedAt)
          if (!localOk && !result?.ok) throw new Error('无法保存初始文档，请检查磁盘空间后重试。')
          localStorage.setItem(WELCOME_SEED_KEY, '1')
        }
        if (cancelled) return
        const library = await synchronizeDocumentLibrary(nextDocs, loadGroups())
        if (cancelled) return
        nextDocs = library.docs
        groupsRef.current = library.groups
        setGroups(library.groups)
        saveGroups(library.groups)
        if (!library.result.ok) {
          setLibraryProblems(library.result.errors)
          setFileNotice(library.result.errors.map((item) => item.error).join('\n'))
        }
        const librarySavedAt = nextSnapshotTimestamp()
        saveDocsLocalSync(nextDocs, librarySavedAt)
        await tryWriteDocs(nextDocs, librarySavedAt)
        nextDocs.sort((a, b) => Number(Boolean(b.isWelcome)) - Number(Boolean(a.isWelcome)) || (b.updatedAt || 0) - (a.updatedAt || 0))
        setDocs(nextDocs)
        docsRef.current = nextDocs
        setActiveId((id) => nextDocs.some((doc) => doc.id === id) ? id : nextDocs[0]?.id || null)
        storageReadyRef.current = true
        lastSavedRef.current = true
        setStorageReady(true)
        setSaveState(library.result.ok ? 'saved' : 'failed')
        // 恢复快照（读取受超时保护，IDB 卡死时跳过）
        const s2 = idbStorage()
        const recs = await withTimeout(s2.listRecoveries(), 2000, null)
        if (cancelled) return
        const items = buildRecoveryItems(recs || [])
        if (items.length && !recoveryResolved) {
          setRecoveryItems(items)
          setRecoveryPanelOpen(true)
        }
      } catch (err) {
        if (!cancelled) {
          setStartupError('文档读取失败。请重试，原有数据已保留。')
          setSaveState('failed')
        }
        console.warn('TDocs 文档读取失败', err)
      }
    })()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ---------- 字号缩放（⌘/Ctrl + 滚轮） ----------
  const [zoom, setZoom] = useState(() => Number(localStorage.getItem('inkdocs.zoom')) || 1)
  const previousZoomRef = useRef(zoom)
  const mainRef = useRef(null)

  // ---------- AI ----------
  const [aiPrompt, setAiPrompt] = useState(null) // {editor, selection, pos}
  const [aiInline, setAiInline] = useState(null) // 内联 diff 接受/撤销 {from, to, oldHtml, newHtml}

  // 大纲点击跳转后的滚动抑制，避免高亮被滚回上一个标题
  const jumpSuppressRef = useRef(0)

  // 保存全部文档（防抖由调用点控制，这里只负责异步写入）。
  // 必须在“拿到 IDB 返回”之后再 setSaveState，避免假保存。
  // 必须提前声明：多个 useCallback 在闭包里引用它，提前定义可避免 TDZ。
  const persist = useCallback((next, { fullLibrarySync = false } = {}) => {
    if (!storageReadyRef.current) return Promise.resolve(false)
    setDocs(next)
    docsRef.current = next
    const sequence = ++saveSequenceRef.current
    const savedAt = nextSnapshotTimestamp()
    const lsOk = saveDocsLocalSync(next, savedAt)
    lastSavedRef.current = lsOk
    setSaveState('saving')
    const databaseWrite = tryWriteDocs(next, savedAt)
    const groupSnapshot = groupsRef.current
    return libraryQueueRef.current(async () => {
      const result = await databaseWrite
      const library = await synchronizeDocumentLibrary(next, groupSnapshot, { full: fullLibrarySync })
      let localOk = lsOk || Boolean(result?.ok)
      if (sequence === saveSequenceRef.current) {
        // A slower file save must never replace typing from a newer snapshot.
        // 磁盘同步没有改变标题、路径或文件夹名时，不再重复写入整份文档集合。
        const docsChanged = library.docs.some((doc, index) => doc !== next[index]
          && (doc.title !== next[index]?.title || doc.libraryPath !== next[index]?.libraryPath))
        const groupsChanged = library.groups.length !== groupSnapshot.length
          || library.groups.some((group, index) => group.name !== groupSnapshot[index]?.name)
        if (groupsChanged) {
          groupsRef.current = library.groups
          setGroups(library.groups)
          saveGroups(library.groups)
        }
        if (docsChanged) {
          setDocs(library.docs)
          docsRef.current = library.docs
          const metadataAt = nextSnapshotTimestamp()
          const metadataLocalOk = saveDocsLocalSync(library.docs, metadataAt)
          const metadataResult = await tryWriteDocs(library.docs, metadataAt)
          localOk = metadataLocalOk || Boolean(metadataResult?.ok) || localOk
        }
        if (sequence === saveSequenceRef.current) {
          lastSavedRef.current = localOk
          setSaveState(localOk && library.result.ok ? 'saved' : 'failed')
          setLibraryProblems(library.result.errors)
          if (!library.result.ok) setFileNotice(library.result.errors.map((item) => `${item.title || '文档'}：${item.error}`).join('\n'))
        }
      }
      return localOk && library.result.ok
    })
  }, [])

  // 重试最后一次失败：用最新快照重新走一次保存
  const retryPersist = useCallback(() => {
    editorFlushRef.current?.()
    persist(docsRef.current || docs)
  }, [persist, docs])

  const activeDoc = useMemo(() => docs.find((d) => d.id === activeId) || null, [docs, activeId])
  const splitDoc = useMemo(() => (splitDocId ? docs.find((d) => d.id === splitDocId) || null : null), [docs, splitDocId])

  // 维护已打开标签页列表：自动同步当前活动文档、清理已删文档并持久化
  useEffect(() => {
    if (!storageReady) return
    const validSet = new Set(docs.map((d) => d.id))
    setOpenTabIds((prev) => {
      const next = prev.filter((id) => validSet.has(id))
      if (activeId && validSet.has(activeId) && !next.includes(activeId)) {
        next.push(activeId)
      }
      if (next.length === prev.length && next.every((id, i) => id === prev[i])) return prev
      return next
    })
    if (splitDocId && !validSet.has(splitDocId)) setSplitDocId(null)
  }, [storageReady, docs, activeId, splitDocId])

  useEffect(() => {
    if (!storageReady) return
    try { localStorage.setItem(OPEN_TABS_KEY, JSON.stringify(openTabIds)) } catch { /* ignore */ }
  }, [storageReady, openTabIds])

  const openTabs = useMemo(() => {
    const byId = new Map(docs.map((d) => [d.id, d]))
    const list = openTabIds.map((id) => byId.get(id)).filter(Boolean)
    if (activeDoc && !list.some((d) => d.id === activeDoc.id)) list.push(activeDoc)
    return list
  }, [docs, openTabIds, activeDoc])

  // 顶栏标题受控草稿：保护中文输入法与清空重输，停顿 350ms 或失焦/回车/切换前再写入磁盘
  const [titleDraft, setTitleDraft] = useState('')
  const titleFocusedRef = useRef(false)
  const titleComposingRef = useRef(false)
  const titlePendingRef = useRef(null) // { docId, value }
  const titleTimerRef = useRef(0)

  const commitTitleDraft = useCallback((forceFallback = false) => {
    clearTimeout(titleTimerRef.current)
    titleTimerRef.current = 0
    const pending = titlePendingRef.current
    if (!pending) return
    const trimmed = pending.value.trim()
    // 仍在输入框内且暂时清空时，不立刻强行弹回“无标题文档”，等用户输入完或失焦再兜底
    if (!trimmed && !forceFallback) return
    titlePendingRef.current = null
    const nextTitle = trimmed || '无标题文档'
    const current = docsRef.current.find((d) => d.id === pending.docId)
    if (!current) return
    if (current.title === nextTitle && current.autoTitle === false) {
      if (activeIdRef.current === pending.docId) setTitleDraft(nextTitle)
      lastSavedRef.current = true
      setSaveState('saved')
      return
    }
    if (activeIdRef.current === pending.docId) setTitleDraft(nextTitle)
    persist(docsRef.current.map((d) => (
      d.id === pending.docId ? { ...d, title: nextTitle, autoTitle: false, updatedAt: Date.now() } : d
    )))
  }, [persist])

  titleFlushRef.current = () => commitTitleDraft(true)

  useEffect(() => {
    // 仅在没有未提交的本地草稿且未在编辑中时，将文档标题同步到顶栏输入框
    if (titlePendingRef.current && titlePendingRef.current.docId === activeId) return
    if (titleFocusedRef.current && activeDoc && titleDraft === '') return
    setTitleDraft(activeDoc?.title || '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId, activeDoc?.title])

  useEffect(() => () => clearTimeout(titleTimerRef.current), [])

  const handleTitleInputChange = (value) => {
    setTitleDraft(value)
    if (!activeId) return
    titlePendingRef.current = { docId: activeId, value }
    lastSavedRef.current = false
    setSaveState('saving')
    clearTimeout(titleTimerRef.current)
    if (titleComposingRef.current) return
    if (value.trim()) {
      titleTimerRef.current = setTimeout(() => commitTitleDraft(false), 350)
    }
  }

  // ---------- 崩溃恢复操作 ----------
  const handleRecoveryRestore = useCallback(async (item) => {
    if (!item) return
    const idb = idbStorage()
    if (!idb.isUsable) return
    const s = idbStorage()
    const incoming = {
      id: item.id,
      title: item.title,
      content: item.content,
      updatedAt: Date.now(),
    }
    // 看 docs 里是否已经存在；存在则用恢复内容覆盖
    const existing = await s.getDoc(item.id)
    let next
    if (existing) {
      next = docs.map((d) => (d.id === item.id ? { ...d, ...incoming } : d))
    } else {
      next = [normalizeDocImported(incoming), ...docs]
    }
    if (!await persist(next)) return
    setActiveId(item.id)
    setEditor(null)
    setHeadings([])
    await idb.deleteRecovery(item.id)
    setRecoveryItems((list) => list.filter((r) => r.id !== item.id))
  }, [docs, persist])

  const handleRecoveryDismiss = useCallback(async (item) => {
    if (!item) return
    const idb = idbStorage()
    if (idb.isUsable) await idb.deleteRecovery(item.id)
    setRecoveryItems((list) => list.filter((r) => r.id !== item.id))
  }, [])

  const handleRecoveryDismissAll = useCallback(async () => {
    const idb = idbStorage()
    if (idb.isUsable) {
      for (const item of recoveryItems) {
        await idb.deleteRecovery(item.id)
      }
    }
    setRecoveryItems([])
    setRecoveryResolved(true)
    setRecoveryPanelOpen(false)
  }, [recoveryItems])

  // ---------- 文档体积等级 / 图片压缩 ----------
  // 只有文档确实包含内嵌/IDB 图片且体积超标时才提示压缩图片；纯文本长篇小说不弹焦虑红黄警告
  const hasDocImages = useMemo(() => {
    const html = activeDoc?.content || ''
    return html.includes('data-tdocs-img=') || html.includes('tdocs://img/')
  }, [activeDoc?.content])
  const sizeLevel = useMemo(() => {
    if (!activeDoc) return 'ok'
    return classifyDocSize(activeDoc.content || '')
  }, [activeDoc])
  const sizeBytes = useMemo(() => {
    if (!activeDoc) return 0
    return estimateDocSize(activeDoc.content || '')
  }, [activeDoc])
  const sizeLabel = useMemo(() => {
    if (!sizeBytes) return ''
    if (sizeBytes >= 1024 * 1024) return `${(sizeBytes / 1024 / 1024).toFixed(2)} MB`
    if (sizeBytes >= 1024) return `${(sizeBytes / 1024).toFixed(0)} KB`
    return `${sizeBytes} B`
  }, [sizeBytes])
  const [compressingImages, setCompressingImages] = useState(false)
  const [compressProgress, setCompressProgress] = useState(0)
  const [compressResult, setCompressResult] = useState(null)

  const compressDocImages = useCallback(async () => {
    if (!activeDoc || compressingImages) return
    setCompressingImages(true)
    setCompressResult(null)
    setCompressProgress(0)
    try {
      // 先把 data-tdocs-img 全部在内存里 resolve：先拉所有图片 id
      const s = idbStorage()
      if (!s.isUsable) {
        setCompressingImages(false)
        setCompressResult({ error: '当前环境未启用 IndexedDB' })
        return
      }
      // 扫描正文中的 data-tdocs-img / tdocs://img/xxx
      const ids = new Set()
      const html = activeDoc.content || ''
      const reData = /data-tdocs-img="([^"]+)"/g
      let m
      while ((m = reData.exec(html))) ids.add(m[1])
      const reSrc = /tdocs:\/\/img\/([^"'\s>]+)/g
      while ((m = reSrc.exec(html))) ids.add(m[1])
      const idList = Array.from(ids).filter(Boolean)
      if (!idList.length) {
        setCompressingImages(false)
        setCompressResult({ message: '未发现需要压缩的图片' })
        return
      }
      // 拉原图
      const originals = []
      for (const id of idList) {
        const img = await s.getImage(id)
        if (!img) continue
        originals.push({ id, mimeType: img.type, size: img.blob?.size || img.size || 0, blob: img.blob })
      }
      // 找出 >200KB 且还未被 WebP 处理过的
      const targets = originals.filter((i) => i.size > 200 * 1024 && i.mimeType !== 'image/webp')
      if (!targets.length) {
        setCompressingImages(false)
        setCompressResult({ message: '所有图片都已压缩' })
        return
      }
      let processed = 0
      let savedBytes = 0
      let newHtml = html
      for (const target of targets) {
        try {
          const result = await compressImageFile(target.blob, { mimeType: 'image/webp' })
          await s.setImage({ id: target.id, blob: result.blob, type: result.type, size: result.size })
          // 替换正文里的 src 为 webp 协议标记，data-tdocs-img 保持不变
          newHtml = newHtml
            .replace(new RegExp(`tdocs://img/${target.id}`, 'g'), `tdocs://img/${target.id}?fmt=webp`)
          savedBytes += Math.max(0, (target.size || 0) - result.size)
        } catch (err) {
          // 单个图片失败不影响其他
          // eslint-disable-next-line no-console
          console.warn('压缩图片失败', target.id, err)
        }
        processed += 1
        setCompressProgress(Math.round((processed / targets.length) * 100))
      }
      if (newHtml !== html) {
        const updated = { ...activeDoc, content: newHtml, updatedAt: Date.now() }
        persist(docsRef.current.map((d) => (d.id === activeDoc.id ? { ...d, content: newHtml, updatedAt: updated.updatedAt } : d)))
        editor?.commands?.setContent?.(newHtml, false)
      }
      setCompressResult({
        message: savedBytes > 0 ? `已压缩 ${targets.length} 张图片，节省 ${(savedBytes / 1024).toFixed(0)} KB` : `处理了 ${targets.length} 张图片`,
      })
    } catch (err) {
      setCompressResult({ error: `压缩失败：${err?.message || err}` })
    } finally {
      setCompressingImages(false)
    }
  }, [activeDoc, editor, persist, compressingImages])

  const handleTitlebarDoubleClick = (event) => {
    if (event.target.closest?.('button, input, select, textarea, a, [data-no-drag]')) return
    window.tdocs?.toggleMaximize?.()
  }


  // 初次加载修正 activeId
  useEffect(() => {
    if (!activeDoc && docs.length) setActiveId(docs[0].id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    saveActiveId(activeId)
  }, [activeId])

  useEffect(() => {
    localStorage.setItem('inkdocs.zoom', String(zoom))
  }, [zoom])

  // 缩放菜单始终锚定状态栏按钮。大纲、侧边栏或窗口尺寸变化时重新计算。
  useEffect(() => {
    if (!zoomMenuOpen) {
      setZoomMenuPos(null)
      return undefined
    }
    const anchor = zoomAnchorRef.current
    if (!anchor) return undefined
    const update = () => {
      const rect = anchor.getBoundingClientRect()
      const width = 144
      const height = 304
      const left = Math.min(window.innerWidth - width - 8, Math.max(8, rect.right - width))
      const top = Math.max(8, rect.top - height - 8)
      setZoomMenuPos({ top, left })
    }
    const frame = requestAnimationFrame(update)
    const Observer = window.ResizeObserver
    const observer = Observer ? new Observer(update) : null
    observer?.observe(anchor)
    if (mainRef.current) observer?.observe(mainRef.current)
    window.addEventListener('resize', update)
    return () => {
      cancelAnimationFrame(frame)
      observer?.disconnect()
      window.removeEventListener('resize', update)
    }
  }, [zoomMenuOpen, showOutline, sidebarCollapsed])

  const openFindWithSelection = useCallback(() => {
    const ed = editorRef.current
    let selected = ''
    if (ed && !ed.isDestroyed) {
      const { from, to } = ed.state.selection
      if (from !== to && to - from <= 80) {
        const text = ed.state.doc.textBetween(from, to, '\n').trim()
        if (text && !text.includes('\n')) selected = text
      }
    }
    setFindInitialQuery(selected)
    setShowFindReplace(true)
    setFindFocusToken((n) => n + 1)
  }, [])

  const openLinkDialog = useCallback(() => {
    const ed = editorRef.current
    if (!ed || ed.isDestroyed) return
    const hasExisting = ed.isActive('link')
    const initialUrl = hasExisting ? (ed.getAttributes('link').href || '') : ''
    setLinkDialog({ initialUrl, hasExisting })
  }, [])

  // 桌面文档标准快捷键：查找、快速跳转、新建、侧边栏、专注模式、设置、缩放与统一 Escape 关闭
  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.isComposing) return
      const mod = event.metaKey || event.ctrlKey
      const key = event.key.toLowerCase()
      if (mod && !event.altKey && event.shiftKey && key === 'f') {
        event.preventDefault()
        setFocusMode((v) => !v)
        return
      }
      if (mod && !event.altKey && event.shiftKey && key === '\\') {
        event.preventDefault()
        handleToggleSplitRef.current?.()
        return
      }
      if (event.ctrlKey && !event.metaKey && !event.altKey && event.key === 'Tab') {
        if (openTabsRef.current.length > 1) {
          event.preventDefault()
          const list = openTabsRef.current
          const curIdx = list.findIndex((d) => d.id === activeIdRef.current)
          const delta = event.shiftKey ? -1 : 1
          const nextDoc = list[(curIdx + delta + list.length) % list.length]
          if (nextDoc) selectDocRef.current?.(nextDoc.id)
          return
        }
      }
      if (mod && !event.altKey && !event.shiftKey) {
        if (key === 'f') {
          event.preventDefault()
          openFindWithSelection()
          return
        }
        if (key === 'k' || key === 'p') {
          event.preventDefault()
          setShowQuickJump((v) => !v)
          return
        }
        if (key === '\\') {
          event.preventDefault()
          setFocusMode(false)
          setSidebarCollapsed((v) => !v)
          return
        }
        if (key === ',') {
          event.preventDefault()
          setShowSettings((v) => !v)
          return
        }
        if (key === '=' || key === '+') {
          event.preventDefault()
          setZoom((z) => Math.min(2, Number((z + 0.1).toFixed(2))))
          return
        }
        if (key === '-') {
          event.preventDefault()
          setZoom((z) => Math.max(0.6, Number((z - 0.1).toFixed(2))))
          return
        }
        if (key === '0') {
          event.preventDefault()
          setZoom(1)
          return
        }
      }
      if (event.key === 'Escape') {
        if (linkDialog) { setLinkDialog(null); return }
        if (modal) { setModal(null); return }
        if (showQuickJump) { setShowQuickJump(false); return }
        if (showFindReplace) { setShowFindReplace(false); return }
        if (showVersionHistory) { setShowVersionHistory(false); return }
        if (showExportMenu || zoomMenuOpen) { closeAllMenus(); return }
        if (focusMode) { setFocusMode(false); return }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [openFindWithSelection, linkDialog, modal, showQuickJump, showFindReplace, showVersionHistory, showExportMenu, zoomMenuOpen, focusMode])

  // ⌘/Ctrl + 滚轮调节字号
  useEffect(() => {
    const el = mainRef.current
    if (!el) return
    const onWheel = (e) => {
      if (!(e.ctrlKey || e.metaKey)) return
      e.preventDefault()
      setZoom((z) => {
        const next = z + (e.deltaY < 0 ? 0.1 : -0.1)
        return Math.min(2, Math.max(0.6, Number(next.toFixed(2))))
      })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  // 保存全部文档（防抖由调用点控制，这里只负责异步写入）。
  // 必须在“拿到 IDB 返回”之后再 setSaveState，避免假保存。
  // 已上移到 jumpSuppressRef 之后，避免 TDZ。

  // 重试最后一次失败：重新走一次 IDB 写入
  // 已上移到 jumpSuppressRef 之后，避免 TDZ。

  // ---------- 操作 ----------
  const captureViewPos = () => {
    // 切走前把当前文档的光标 pos + 滚动位置存入记忆并持久化，切回或重启时恢复
    const ed = editorRef.current
    const id = activeIdRef.current
    if (!ed || !id) return
    const pos = ed.state.selection.from ?? -1
    const canvas = document.querySelector('.canvas')
    const scrollTop = canvas ? canvas.scrollTop : 0
    if (pos >= 0) {
      viewPosByDoc.current[id] = { pos, scrollTop }
      saveViewPositions(viewPosByDoc.current)
    }
  }

  const handleCreate = (group = '') => {
    flushEdits()
    const baseTitle = '无标题文档'
    let title = baseTitle
    let counter = 1
    const existingTitles = new Set(docsRef.current.map(d => d.title))
    while (existingTitles.has(title)) {
      counter++
      title = `${baseTitle} ${counter}`
    }
    const doc = createDoc(title, '', { group })
    doc.group = group || ''
    persist([doc, ...docsRef.current])
    captureViewPos()  // 新建文档前记住当前文档位置，切回可恢复
    setActiveId(doc.id)
    setTreeOpen(true)
    setEditor(null)
    setHeadings([])
    // 为未保存内容做 recovery 占位；真实写入启动后会被覆盖
    if (idbStorage().isUsable) {
      idbStorage().setRecovery({ id: doc.id, title: doc.title, content: '', savedAt: Date.now() }).catch(() => {})
    }
  }

  const handleSelect = (id) => {
    flushEdits()
    const currentDoc = docsRef.current.find((d) => d.id === activeIdRef.current) || activeDoc
    if (id !== activeId && currentDoc) {
      // 仅在当前快照已保存时清除恢复记录；版本历史另外保留。
      captureViewPos()
      if (lastSavedRef.current && idbStorage().isUsable) {
        idbStorage().deleteRecovery(currentDoc.id).catch(() => {})
      }
      if (!currentDoc.filePath) saveVersionSnapshot(currentDoc, { label: '切换前版本' }).catch(() => {})
    }
    if (id === activeId) { setTreeOpen(value => !value); return }
    setTreeOpen(true)
    setActiveId(id)
    setEditor(null)
    setHeadings([])
    // 刷新“最近修改的快照”面板（如果用户手动重新检查）
    lastRecoveryVersionRef.current += 1
  }

  // 从侧栏其他已展开文档直接点击某个章节：切换到该文档并自动定位到目标章节
  const handleSelectAndJumpHeading = (docId, headingIndex) => {
    if (docId === activeId) {
      jumpToHeading(headingIndex)
      return
    }
    pendingJumpHeadingRef.current = { docId, index: headingIndex }
    handleSelect(docId)
  }

  const handleCloseTab = (id) => {
    const list = openTabs.map((d) => d.id)
    if (list.length <= 1) return
    const idx = list.indexOf(id)
    const remaining = list.filter((item) => item !== id)
    setOpenTabIds(remaining)
    if (id === activeId) {
      const nextId = remaining[Math.min(idx, remaining.length - 1)] || remaining[0]
      if (nextId) handleSelect(nextId)
    }
  }

  const handleCloseOtherTabs = (keepId) => {
    setOpenTabIds([keepId])
    if (keepId !== activeId) handleSelect(keepId)
  }

  const handleReorderTabs = (sourceId, targetId) => {
    setOpenTabIds((prev) => {
      const list = prev.length ? [...prev] : openTabs.map((d) => d.id)
      const from = list.indexOf(sourceId)
      const to = list.indexOf(targetId)
      if (from < 0 || to < 0 || from === to) return prev
      const [moved] = list.splice(from, 1)
      list.splice(to, 0, moved)
      return list
    })
  }

  const handleOpenInSplit = (docId) => {
    if (!docId) return
    setShowOutline(false)
    setShowVersionHistory(false)
    setFocusMode(false)
    setSplitDocId(docId)
  }

  const handleToggleSplit = () => {
    if (splitDocId) {
      setSplitDocId(null)
      return
    }
    // 优先对照另一个已打开标签页；其次选另一篇非欢迎文档；若仅一篇则对照当前文档不同章节
    const candidate = openTabs.find((d) => d.id !== activeId)
      || docsRef.current.find((d) => d.id !== activeId && !d.isWelcome)
      || docsRef.current.find((d) => d.id !== activeId)
      || activeDoc
    if (candidate) handleOpenInSplit(candidate.id)
  }

  const handleSwapSplit = () => {
    if (!splitDocId || !activeId || splitDocId === activeId) return
    const nextMain = splitDocId
    const nextSplit = activeId
    handleSelect(nextMain)
    setSplitDocId(nextSplit)
  }

  const openTabsRef = useRef(openTabs)
  openTabsRef.current = openTabs
  const selectDocRef = useRef(handleSelect)
  selectDocRef.current = handleSelect
  const handleToggleSplitRef = useRef(handleToggleSplit)
  handleToggleSplitRef.current = handleToggleSplit

  const handleContentChange = useCallback(
    (html, docId) => {
      if (!storageReadyRef.current) return
      const targetId = docId || activeIdRef.current
      const now = Date.now()
      let changedDoc = null
      const next = docsRef.current.map((d) => {
        if (d.id !== targetId) return d
        const updated = { ...d, content: html, updatedAt: now }
        changedDoc = updated
        return updated
      })
      if (!changedDoc) return
      persist(next)
      // 版本快照（5 分钟节流）
      const lastCheckpoint = versionCheckpointRef.current.get(targetId) || 0
      if (now - lastCheckpoint >= 5 * 60 * 1000) {
        versionCheckpointRef.current.set(targetId, now)
        saveVersionSnapshot(changedDoc, { label: '自动版本' }).catch(() => {})
      }
      // 同步副本已成功保存时才清理旧恢复记录。
      if (lastSavedRef.current && idbStorage().isUsable) {
        idbStorage().deleteRecovery(changedDoc.id).catch(() => {})
      }

    },
    [persist],
  )

  // 首个未提交输入：立即显示“保存中”，退出前会先提交再判断是否允许关闭。
  const handleEditorDirty = useCallback(() => {
    lastSavedRef.current = false
    setSaveState('saving')
  }, [])

  const handleRestoreVersion = (version) => {
    flushEdits()
    const current = docsRef.current.find((d) => d.id === activeIdRef.current)
    if (!current || !version) return
    saveVersionSnapshot(current, { label: '恢复前版本', force: true })
    const restored = {
      ...current,
      title: version.title || current.title,
      content: version.content || '',
      autoTitle: false,
      updatedAt: Date.now(),
    }
    persist(docsRef.current.map((d) => (d.id === current.id ? restored : d)))
    editor?.commands.setContent(restored.content, true)
    setShowVersionHistory(false)
  }

  const handleDelete = (doc) => {
    setModal({
      type: 'delete',
      doc,
      confirm: async () => {
        if (deletingDocRef.current) return
        deletingDocRef.current = true
        flushEdits()
        const current = docsRef.current.find((item) => item.id === doc.id)
        try {
          const next = docsRef.current.filter((d) => d.id !== doc.id)
          if (await persist(next) !== true) throw new Error('文档列表尚未保存，文件已保留，请重试。')
          if (!doc.filePath && !doc.isWelcome && window.tdocs?.removeLibraryDocument) {
            const removed = await window.tdocs.removeLibraryDocument(doc.id)
            if (!removed.ok) throw new Error(removed.error)
          }
          if (activeIdRef.current === doc.id) {
            captureViewPos()
            setActiveId(docsRef.current[0]?.id || null)
            setEditor(null)
          }
          if (idbStorage().isUsable) idbStorage().deleteRecovery(doc.id).catch(() => {})
        } catch (error) {
          if (current && !docsRef.current.some((item) => item.id === doc.id)) await persist([current, ...docsRef.current])
          setFileNotice(`未能删除文档：${error.message}`)
        } finally {
          deletingDocRef.current = false
          setModal(null)
        }
      },
    })
  }

  // 文件重命名：直接原处内联编辑后提交
  const doRenameDoc = (doc, name) => {
    const fallback = '无标题文档'
    persist(docsRef.current.map((d) => (d.id === doc.id ? { ...d, title: name?.trim() || fallback, autoTitle: false, updatedAt: Date.now() } : d)))
  }

  const handleTogglePin = (doc) => {
    persist(docsRef.current.map((d) => (d.id === doc.id ? { ...d, pinned: !d.pinned, updatedAt: Date.now() } : d)))
  }

  // ---------- 分组操作 ----------
  const persistGroups = (next, nextDocs = docsRef.current) => {
    groupsRef.current = next
    setGroups(next)
    saveGroups(next)
    return persist(nextDocs)
  }

  const handleToggleGroupPin = (group) => {
    persistGroups(groups.map((item) => (
      item.id === group.id ? { ...item, pinned: !item.pinned } : item
    )))
  }

  const handleAddGroup = () => {
    // 直接创建并进入内联重命名，不依赖浏览器 prompt
    let name = '新建文件夹'
    let n = 1
    while (groups.some((g) => g.name === name)) {
      n += 1
      name = `新建文件夹 ${n}`
    }
    const g = createGroup(name)
    persistGroups([...groups, g])
    setEditingGroupId(g.id)
  }

  const handleRenameGroup = (group) => {
    setEditingGroupId(group.id)
  }

  const commitGroupName = (gid, name) => {
    const trimmed = name?.trim()
    if (trimmed) {
      persistGroups(groups.map((g) => (g.id === gid ? { ...g, name: trimmed } : g)))
    }
    setEditingGroupId(null)
  }

  const handleDeleteGroup = (group) => {
    setModal({
      type: 'deleteGroup',
      group,
      confirm: () => {
        persistGroups(groupsRef.current.filter((g) => g.id !== group.id), docsRef.current.map((d) => (d.group === group.id ? { ...d, group: '' } : d)))
        setModal(null)
      },
    })
  }

  const handleMoveDoc = (docId, groupId) => {
    persist(docsRef.current.map((d) => (d.id === docId && !d.filePath ? { ...d, group: groupId } : d)))
  }

  const handleRevealGroup = async (group) => {
    flushEdits()
    if (!await persist(docsRef.current)) return
    const result = group ? await window.tdocs?.openLibraryGroup(group.id) : await window.tdocs?.openDataFolder()
    if (result && !result.ok) setFileNotice(result.error)
  }

  // 文件拖出窗口 → 导出为本地 HTML 文件（系统拖拽）
  const handleDragExport = async (doc) => {
    flushEdits()
    const latest = docsRef.current.find((d) => d.id === doc.id) || doc
    try {
      await window.tdocs?.dragExport?.({ title: latest.title || '无标题文档', html: latest.content })
    } catch { /* 拖出导出失败时静默 */ }
  }

  // Merge into the latest snapshot: dialogs and Finder events can finish after
  // the user has edited, switched or opened another document.
  const importFiles = (result) => {
    flushEdits()
    setFileNotice('')
    setFileNoticePath('')
    const files = Array.isArray(result) ? result : result?.files || []
    if (result?.errors?.length) setFileNotice(result.errors.map((e) => `${e.name}：${e.error}`).join('\n'))
    if (!files.length) return
    const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
    let next = [...docsRef.current]
    let firstId
    for (const f of files) {
      const existing = f.filePath && next.find((d) => d.id === f.libraryId || (d.filePath || d.libraryPath || d.sourcePath) === f.filePath)
      if (existing) {
        firstId ||= existing.id
        if (existing.filePath && existing.markdown === existing.savedMarkdown) {
          next = next.map((d) => d.id === existing.id ? { ...d, ...markdownFileFields(f) } : d)
        } else if (existing.filePath && f.revision !== existing.fileRevision) {
          setFileNotice('磁盘文件已有变化；已保留当前未写回的草稿。可另存为新文件，或点击“重新读取”载入磁盘版本。')
        }
        continue
      }
      const title = String(f.name || '未命名').replace(/\.(md|markdown|mdown|txt|html?)$/i, '') || '未命名'
      let content = ''
      if (/\.(md|markdown|mdown)$/i.test(f.name)) content = renderMarkdown(f.content)
      else if (/\.(html?)$/i.test(f.name)) content = sanitizeImportedHtml(f.content)
      else content = String(f.content).split(/\r?\n/).map((l) => `<p>${esc(l)}</p>`).join('')
      const doc = { ...createDoc(title, content), group: '',
        ...(f.isMarkdown && f.filePath ? markdownFileFields(f) : { sourcePath: f.filePath || '' }),
      }
      next.unshift(doc)
      firstId ||= doc.id
    }
    persist(next)
    captureViewPos()
    setActiveId(firstId)
    editorRef.current = null
    setEditor(null)
    setHeadings([])
    setShowOutline(false)
    setShowVersionHistory(false)
  }

  const handleOpenFiles = async () => {
    if (fileDialogRef.current) return
    fileDialogRef.current = true
    try {
      setFileNotice('')
      setFileNoticePath('')
      importFiles(await window.tdocs?.openFiles?.())
    } catch (error) { setFileNotice(`打开失败：${error.message}`) }
    finally { fileDialogRef.current = false }
  }

  // Capture before ProseMirror: dropping a document opens it, without also
  // inserting its contents into whichever document happened to be selected.
  const handleWindowDrop = async (e) => {
    if (e.dataTransfer.getData('text/tdocs-doc')) return
    const files = [...(e.dataTransfer.files || [])].filter((f) => /\.(md|markdown|mdown|txt|html?)$/i.test(f.name))
    if (!files.length) return
    e.preventDefault()
    e.stopPropagation()
    try {
      if (window.tdocs?.openDroppedFiles) importFiles(await window.tdocs.openDroppedFiles(files))
      else importFiles(await Promise.all(files.map(async (f) => ({ name: f.name, content: await f.text() }))))
    } catch (error) { setFileNotice(`打开失败：${error.message}`) }
  }

  const handleMarkdownChange = (text) => {
    const id = activeIdRef.current
    persist(docsRef.current.map((d) => d.id === id ? { ...d, markdown: text, content: renderMarkdown(text), updatedAt: Date.now() } : d))
  }

  const handleRevealFile = async (doc = docsRef.current.find((d) => d.id === activeIdRef.current)) => {
    flushEdits()
    setFileNotice('')
    setFileNoticePath('')
    try {
      if (doc && !doc.filePath && !doc.isWelcome) await persist(docsRef.current)
      const result = doc?.filePath ? await window.tdocs?.revealFile(doc.filePath)
        : doc && !doc.isWelcome ? await window.tdocs?.revealLibraryDocument(doc.id)
          : await window.tdocs?.openDataFolder()
      if (result?.error) setFileNotice(result.error)
    } catch (error) { setFileNotice(`无法显示位置：${error.message}`) }
  }

  const handleSaveFile = async (saveAs = false, selectedDoc) => {
    flushEdits()
    const doc = (selectedDoc && docsRef.current.find((d) => d.id === selectedDoc.id)) || selectedDoc || docsRef.current.find((d) => d.id === activeIdRef.current)
    if (!doc || fileSavingRef.current) return
    if (!window.tdocs?.saveMarkdownAs) { exportMarkdown(doc.title, doc.content); return }
    if (!saveAs && !doc.filePath) { await persist(docsRef.current); return }
    fileSavingRef.current = true
    setFileSaving(true)
    setFileNotice('')
    setFileNoticePath('')
    const content = doc.filePath ? doc.markdown : documentToMarkdown(doc.title, doc.content)
    try {
      const payload = { title: doc.title, content, filePath: doc.filePath, revision: doc.fileRevision,
        otherOpenPaths: docsRef.current.flatMap((d) => [d.id !== doc.id ? d.filePath : '', d.libraryPath]).filter(Boolean) }
      const result = saveAs || !doc.filePath
        ? await window.tdocs.saveMarkdownAs(payload)
        : await window.tdocs.saveMarkdownFile(payload)
      if (result.canceled) return
      if (!result.ok) { setFileNotice(result.error); return }
      const file = result.file
      if (doc.filePath) {
        // Typing and document switches are allowed while disk I/O is pending.
        // Mark only the submitted text saved; never replace the newer draft.
        await persist(docsRef.current.map((d) => d.id === doc.id ? {
          ...d, title: file.name.replace(/\.(md|markdown|mdown)$/i, ''),
          filePath: file.filePath, fileRevision: file.revision, fileBaseUrl: file.baseUrl, savedMarkdown: content,
        } : d))
      } else {
        setFileNotice(`已另存为：${file.filePath}`)
        setFileNoticePath(file.filePath)
      }
    } catch (error) { setFileNotice(`保存失败：${error.message}`) }
    finally { fileSavingRef.current = false; setFileSaving(false) }
  }

  const handleReloadFile = async () => {
    const doc = docsRef.current.find((d) => d.id === activeIdRef.current)
    if (!doc?.filePath || fileSavingRef.current) return
    try {
      if (doc.markdown !== doc.savedMarkdown && !await window.tdocs.confirmFileReload()) return
      const result = await window.tdocs.refreshFile(doc.filePath)
      if (result.errors?.length) { setFileNotice(result.errors[0].error); return }
      // If more typing happened during the read, keep those new edits.
      const latest = docsRef.current.find((d) => d.id === doc.id)
      if (!latest || latest.markdown !== doc.markdown || latest.filePath !== doc.filePath) return
      await persist(docsRef.current.map((d) => d.id === doc.id ? { ...d, ...markdownFileFields(result.files[0]) } : d))
      setFileNotice('已读取磁盘中的最新内容。')
    } catch (error) { setFileNotice(`重新读取失败：${error.message}`) }
  }

  const handleReadLibraryFile = async () => {
    const doc = docsRef.current.find((d) => d.id === activeIdRef.current)
    if (!doc || doc.filePath || !await window.tdocs.confirmFileReload()) return
    const result = await window.tdocs.readLibraryDocument(doc.id)
    if (!result.ok) { setFileNotice(result.error); return }
    const current = docsRef.current.find((d) => d.id === doc.id)
    if (!current || current.content !== doc.content || current.title !== doc.title) {
      setFileNotice('读取期间有新的编辑，已保留草稿，请重试。')
      return
    }
    await saveVersionSnapshot(current, { label: '读取磁盘前版本', force: true })
    await persist(docsRef.current.map((d) => d.id === doc.id ? { ...d, ...markdownFileFields(result.file) } : d))
    setFileNotice('已读取磁盘原文。使用源码或预览查看，⌘S 保存回该文件。')
  }

  fileActionsRef.current = { newDoc: () => handleCreate(), open: handleOpenFiles, save: () => handleSaveFile(), saveAs: () => handleSaveFile(true),
    reveal: () => handleRevealFile(), dataFolder: () => handleRevealFile(null), files: importFiles }
  useEffect(() => {
    // Native menu accelerators normally consume these first. Handle any key
    // events delivered to the web editor too (and suppress browser Save Page).
    const onKey = (event) => {
      if (!storageReadyRef.current || !(event.metaKey || event.ctrlKey) || event.altKey || event.isComposing) return
      const key = event.key.toLowerCase()
      const command = key === 'n' && !event.shiftKey ? 'newDoc'
        : key === 'o' ? 'open'
          : key === 's' ? (event.shiftKey ? 'saveAs' : 'save')
            : key === 'r' && event.shiftKey ? 'reveal' : null
      if (!command) return
      event.preventDefault()
      flushEdits()
      if (!event.repeat) fileActionsRef.current[command]?.()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  useEffect(() => {
    if (!storageReady || !window.tdocs?.takeFileEvents) return undefined
    let stopped = false, running = false, requested = false
    const drain = async () => {
      requested = true
      if (running) return
      running = true
      try {
        while (requested && !stopped) {
          requested = false
          for (const event of await window.tdocs.takeFileEvents()) {
            editorFlushRef.current?.()
            if (event.kind === 'files') fileActionsRef.current.files(event)
            else await fileActionsRef.current[event.command]?.()
          }
        }
      } catch (error) { setFileNotice(`文件操作失败：${error.message}`) }
      finally { running = false }
    }
    const unsubscribe = window.tdocs.onFileEvents(drain)
    drain()
    return () => { stopped = true; unsubscribe?.() }
  }, [storageReady])

  // Refresh clean files when returning from another editor. Dirty drafts keep
  // their original revision, so Cmd+S can detect an external edit reliably.
  useEffect(() => {
    if (!storageReady || !activeDoc?.filePath) return undefined
    let cancelled = false
    const refresh = async () => {
      const doc = docsRef.current.find((d) => d.id === activeId)
      if (!doc?.filePath || doc.markdown !== doc.savedMarkdown || fileSavingRef.current) return
      try {
        const result = await window.tdocs.refreshFile(doc.filePath)
        if (cancelled) return
        if (result.errors?.length) { setFileNotice(result.errors[0].error); return }
        const file = result.files[0]
        const current = docsRef.current.find((d) => d.id === doc.id)
        if (file && current?.fileRevision === doc.fileRevision && current.markdown === current.savedMarkdown && file.revision !== current.fileRevision) {
          persist(docsRef.current.map((d) => d.id === doc.id ? { ...d, ...markdownFileFields(file) } : d))
        }
      } catch (error) { if (!cancelled) setFileNotice(`读取文件失败：${error.message}`) }
    }
    refresh()
    window.addEventListener('focus', refresh)
    return () => { cancelled = true; window.removeEventListener('focus', refresh) }
  }, [storageReady, activeId, activeDoc?.filePath, persist])

  useEffect(() => {
    if (!storageReady || activeDoc?.filePath || activeDoc?.isWelcome) return undefined
    const refresh = () => { editorFlushRef.current?.(); persist(docsRef.current, { fullLibrarySync: true }) }
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [storageReady, activeId, activeDoc?.filePath, activeDoc?.isWelcome, persist])

  // 文件夹拖拽排序：把 gid 移到 targetId 前面
  const handleReorderGroups = (gid, targetId) => {
    const next = groups.filter((g) => g.id !== gid)
    const targetIdx = next.findIndex((g) => g.id === targetId)
    const moved = groups.find((g) => g.id === gid)
    if (!moved || targetIdx < 0) return
    next.splice(targetIdx, 0, moved)
    persistGroups(next)
  }

  // ---------- AI ----------
  // 打开 AI 改写面板。e 可为事件（来自顶栏/工具栏按钮）或 preset 字符串（来自 / 命令面板）。
  const openAi = (e) => {
    if (!editor) return
    const { from, to } = editor.state.selection
    const selection = from !== to ? { from, to } : lastSelectionRef.current
    let pos = null
    if (selection) {
      const sel = window.getSelection()
      if (sel?.rangeCount) {
        const rect = sel.getRangeAt(0).getBoundingClientRect()
        // 优先显示在选区上方；空间不足时放下方，均不遮挡选中文字
        pos = {
          top: rect.top,
          left: rect.left + rect.width / 2,
          anchor: rect.top > 240 ? 'above' : 'below',
        }
      }
    }
    if (!pos) {
      // 顶栏 AI 按钮下方弹出
      const btn = e?.currentTarget
      const r = btn?.getBoundingClientRect?.() || { bottom: 90, left: window.innerWidth / 2, width: 0 }
      pos = { top: r.bottom, left: r.left + (r.width || 0) / 2, anchor: 'below' }
    }
    setAiPrompt({ editor, selection, pos, preset: typeof e === 'string' ? e : '' })
  }

  // 多选区批量 AI 改写入口：来自 BubbleBar；ranges 是 DOM range 列表。
  // 把每个 range 转成 PM 选区，存到 aiPrompt 里，AiPrompt 自行处理流式 + SPLIT 拆分。
  const openMultiAi = (ranges) => {
    if (!editor || !Array.isArray(ranges) || ranges.length < 2) {
      openAi()
      return
    }
    // 计算 pos：取第一个 range 的坐标
    const first = ranges[0]
    const rect = first.getBoundingClientRect()
    const pos = { top: rect.top, left: rect.left + rect.width / 2, anchor: rect.top > 320 ? 'above' : 'below' }
    const multiRanges = ranges.map((range) => {
      const from = editor.view.posAtCoords({ left: range.getBoundingClientRect().left + 1, top: range.getBoundingClientRect().top + 1 })
      // 兜底：posAtCoords 失败时尝试用 Range API 找节点
      let start = from?.pos
      let end = start
      try {
        if (start == null) {
          const node = range.startContainer
          if (node?.nodeType === 1) {
            start = editor.view.posAtDOM(node, range.startOffset) ?? editor.state.selection.from
            end = editor.view.posAtDOM(node, range.endOffset) ?? start
          }
        } else {
          end = editor.view.posAtCoords({ left: range.getBoundingClientRect().right - 1, top: range.getBoundingClientRect().bottom - 1 })?.pos
          if (end == null || end < start) end = start + (range.toString?.().length || 0)
        }
      } catch { /* ignore */ }
      if (typeof start !== 'number') start = editor.state.selection.from
      if (typeof end !== 'number' || end <= start) end = editor.state.selection.to
      return { from: start, to: end }
    }).filter((r) => r.from < r.to)
    if (!multiRanges.length) { openAi(); return }
    setAiPrompt({ editor, selection: null, pos, multiRanges })
  }

  // 选中改写结果：在文档内呈现内联 diff（原文划线 + 新内容高亮），供接受/撤销
  const handleInlineDiff = ({ oldHtml, newHtml, range }) => {
    if (!editor) return
    const fallback = editor.state.selection
    const from = Number.isInteger(range?.from) ? range.from : fallback.from
    const to = Number.isInteger(range?.to) ? range.to : fallback.to
    if (from >= to || to > editor.state.doc.content.size) return
    const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
    const oldText = stripHtml(oldHtml).replace(/\s+/g, ' ').trim()
    const diffHtml = `<span class="ai-inline-old">${esc(oldText)}</span><span class="ai-inline-new">${newHtml}</span>`
    editor.chain().focus().insertContentAt({ from, to }, diffHtml).run()
    const view = editor.view
    setTimeout(() => {
      const oldEl = view.dom.querySelector('.ai-inline-old')
      const newEl = view.dom.querySelector('.ai-inline-new')
      if (oldEl && newEl) {
        const f = view.posAtDOM(oldEl, 0)
        const t = view.posAtDOM(newEl, newEl.childNodes.length)
        setAiInline({ from: f, to: t, oldHtml, newHtml })
      }
    }, 60)
  }

  // ---------- 导出 ----------
  const doExport = async (kind) => {
    flushEdits()
    const current = docsRef.current.find((d) => d.id === activeIdRef.current)
    if (!current) return
    const title = current.title || '无标题文档'
    if (kind === 'html') exportHtml(title, current.content)
    else if (kind === 'md') await handleSaveFile(true)
    else if (kind === 'txt') exportText(title, stripHtml(current.content))
    else if (kind === 'docx') await exportDocx(title, current.content)
    else if (kind === 'epub') await exportEpub(title, current.content)
    else if (kind === 'pdf') {
      if (window.tdocs?.exportPdf) {
        try {
          const buf = await window.tdocs.exportPdf({ title, html: current.content })
          const blob = new Blob([buf], { type: 'application/pdf' })
          const url = URL.createObjectURL(blob)
          const a = document.createElement('a')
          a.href = url
          a.download = `${title || '未命名'}.pdf`
          document.body.appendChild(a)
          a.click()
          a.remove()
          setTimeout(() => URL.revokeObjectURL(url), 1000)
        } catch (err) {
          console.error('PDF 导出失败', err)
        }
      }
    }
    setShowExportMenu(false)
  }

  // 统一菜单互斥：打开任意一个，关闭其他所有（含缩放/标尺）
  const closeAllMenus = () => {
    setShowExportMenu(false)
    setZoomMenuOpen(false)
  }

  // 捕获阶段监听外部点击，确保点击应用任意其他按钮/菜单时导出和缩放菜单立即关闭
  useEffect(() => {
    if (!showExportMenu && !zoomMenuOpen) return undefined
    const onPointerDown = (event) => {
      if (showExportMenu && exportMenuRef.current?.contains(event.target)) return
      if (zoomMenuOpen && zoomAnchorRef.current?.contains(event.target)) return
      closeAllMenus()
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    return () => window.removeEventListener('pointerdown', onPointerDown, true)
  }, [showExportMenu, zoomMenuOpen])

  // 计算当前所在章节字数（多章节长篇写作核心指标，仅在切换章节或保存统计变化时计算）
  const chapterWords = useMemo(() => {
    if (!editor || editor.isDestroyed || !headings.length || activeHeadingIdx < 0 || activeHeadingIdx >= headings.length) return null
    try {
      const { from, to } = chapterRange(editor, activeHeadingIdx)
      const text = editor.state.doc.textBetween(from, to, '\n')
      return computeTextStats(text).words
    } catch { return null }
  }, [editor, headings, activeHeadingIdx, stats.words])

  const handleOutlineJump = (i) => {
    setActiveHeadingIdx(i)
    jumpSuppressRef.current = Date.now() + 900
  }

  // 从侧边栏标题树跳转
  const jumpToHeading = (i) => {
    scrollToHeadingByIndex(editor, i)
    handleOutlineJump(i)
  }

  // 跨文档点击侧栏章节时，待新文档编辑器就绪后自动定位到目标章节
  useEffect(() => {
    const pending = pendingJumpHeadingRef.current
    if (!pending || !editor || editor.isDestroyed || activeId !== pending.docId || !headings.length) return undefined
    const targetIdx = Math.min(pending.index, headings.length - 1)
    pendingJumpHeadingRef.current = null
    const raf = requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (!editor.isDestroyed) {
          scrollToHeadingByIndex(editor, targetIdx)
          handleOutlineJump(targetIdx)
        }
      })
    })
    return () => cancelAnimationFrame(raf)
  }, [editor, activeId, headings.length])

  // 光标驱动：选区变化时高亮光标前最近标题（侧边栏/大纲的当前章节）
  useEffect(() => {
    if (!editor) return undefined
    const update = () => {
      if (Date.now() < jumpSuppressRef.current) return
      const pos = editor.state.selection.from
      let idx = -1
      for (let i = 0; i < headings.length; i++) {
        if (headings[i].pos <= pos) idx = i
        else break
      }
      setActiveHeadingIdx(idx)
    }
    editor.on('selectionUpdate', update)
    update()
    return () => editor.off('selectionUpdate', update)
  }, [editor, headings])

  // 滚动驱动兜底：大纲或侧边栏标题树可见时，根据滚动位置高亮当前标题
  useEffect(() => {
    if (!activeDoc) return
    const canvas = document.querySelector('.canvas')
    if (!canvas) return
    let frame = 0
    const updateScrolledHeading = () => {
      frame = 0
      if (Date.now() < jumpSuppressRef.current) return
      const els = Array.from(editor?.view?.dom?.querySelectorAll('h1, h2, h3, h4, h5, h6') || [])
        .filter(el => el.textContent.trim())
      if (!els.length) {
        setActiveHeadingIdx(-1)
        return
      }
      // 滚动到底部时高亮最后一个标题（短文档也能命中末章）
      if (canvas.scrollTop + canvas.clientHeight >= canvas.scrollHeight - 8) {
        setActiveHeadingIdx(els.length - 1)
        return
      }
      // Heading jumps stop 20px below the canvas; allow fractional scroll rounding.
      const top = canvas.getBoundingClientRect().top + 22
      let low = 0, high = els.length
      while (low < high) {
        const mid = (low + high) >>> 1
        if (els[mid].getBoundingClientRect().top <= top) low = mid + 1
        else high = mid
      }
      setActiveHeadingIdx(low - 1)
    }
    let scrollSaveTimer = 0
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(updateScrolledHeading)
      clearTimeout(scrollSaveTimer)
      scrollSaveTimer = setTimeout(() => {
        const id = activeIdRef.current
        const ed = editorRef.current
        if (!id || !ed || ed.isDestroyed) return
        viewPosByDoc.current[id] = { pos: ed.state.selection.from ?? 0, scrollTop: canvas.scrollTop }
        saveViewPositions(viewPosByDoc.current)
      }, 800)
    }
    canvas.addEventListener('scroll', onScroll, { passive: true })
    // Initial highlighting comes from the cursor effect above. Measuring every
    // heading here would force a full layout before the editor's first paint.
    return () => { canvas.removeEventListener('scroll', onScroll); cancelAnimationFrame(frame); clearTimeout(scrollSaveTimer) }
  }, [activeDoc?.id, headings.length, editor])

  if (!storageReady) {
    return <div className="startup-status" role="status" style={{ padding: 48 }}>
      <h2>TDocs</h2>
      <p>{startupError || '正在读取本地文档…'}</p>
      {startupError && <button className="btn" onClick={() => location.reload()}>重新读取</button>}
    </div>
  }

  return (
    <div
      className="app"
      data-focus={focusMode ? 'true' : undefined}
      onDragOver={(e) => {
        // 允许外部文件拖入（应用内拖拽不影响）
        if ([...(e.dataTransfer.files || [])].some((f) => f.name && /\.(md|markdown|txt|html?)$/i.test(f.name))) {
          e.preventDefault()
        }
      }}
      onDropCapture={handleWindowDrop}
    >
      {/* 顶部栏 */}
      <header className="topbar" onDoubleClick={handleTitlebarDoubleClick}>
        <div className="topbar-navigation">
        <button className="icon-btn tip-bottom" aria-label="切换侧边栏" data-tip="切换侧边栏 (⌘\)" onClick={() => setSidebarCollapsed(!sidebarCollapsed)}>
          <Icon name="sidebar" />
        </button>
        <div className="brand">
          <img src={logoUrl} alt="TDocs" />
          <span>TDocs</span>
          <span className="brand-version" title="当前版本">v{__APP_VERSION__}</span>
        </div>
        </div>
        <div className="topbar-document">
        <div className="document-title-row">
        <input
          aria-label="文档名称"
          className="doc-title-input"
          value={titleDraft}
          placeholder="无标题文档"
          disabled={!activeDoc}
          readOnly={Boolean(activeDoc?.filePath)}
          title={activeDoc?.filePath || undefined}
          onFocus={() => { titleFocusedRef.current = true }}
          onCompositionStart={() => { titleComposingRef.current = true }}
          onCompositionEnd={(e) => {
            titleComposingRef.current = false
            handleTitleInputChange(e.target.value)
          }}
          onChange={(e) => handleTitleInputChange(e.target.value)}
          onBlur={() => {
            titleFocusedRef.current = false
            commitTitleDraft(true)
          }}
          onKeyDown={(e) => {
            if (e.isComposing || e.nativeEvent?.isComposing) return
            if (e.key === 'Enter') {
              e.preventDefault()
              commitTitleDraft(true)
              editorRef.current?.commands?.focus?.()
            } else if (e.key === 'Escape') {
              e.preventDefault()
              clearTimeout(titleTimerRef.current)
              titlePendingRef.current = null
              setTitleDraft(activeDoc?.title || '')
              lastSavedRef.current = true
              setSaveState('saved')
              e.currentTarget.blur()
            }
          }}
        />
          <span className={`save-status save-status-${saveState}${saveState === 'saving' ? ' saving' : ''}`}>
            <span className="dot" />
            {saveState === 'saving' ? '保存中…' : saveState === 'failed' ? '保存失败' : activeDoc?.filePath && activeDoc.markdown !== activeDoc.savedMarkdown ? '草稿已保存' : '已保存'}
          </span>
          {saveState === 'failed' && (
            <button
              className="icon-btn tip-bottom save-retry-btn"
              onClick={retryPersist}
              title="重试保存文档"
              aria-label="重试保存"
            >
              <Icon name="retry" />
            </button>
          )}
        </div>
        </div>
        {activeDoc && !activeDoc.filePath && !activeDoc.isWelcome && (
          <button className="btn doc-location-btn tip-bottom" aria-label="存储位置" data-tip="在 Finder 中显示 (⇧⌘R)" onClick={() => handleRevealFile()}
            title={activeDoc.libraryPath || '在 Finder 中选中当前文档'}>
            <Icon name="folderOpen" size={15} /><span>存储位置</span>
          </button>
        )}
        {/* 将文档位置与全局操作分开，空白区域保留原生拖动行为。 */}
        <div className="topbar-divider" aria-hidden="true" />
        <div className="topbar-right">
          <button
            className={`icon-btn tip-bottom${showFindReplace ? ' active' : ''}`}
            aria-label="查找和替换"
            data-tip="查找和替换 (⌘F)"
            onClick={() => {
              if (showFindReplace) setShowFindReplace(false)
              else openFindWithSelection()
            }}
          >
            <Icon name="search" />
          </button>
          {!activeDoc?.filePath && <button
            className={`icon-btn tip-bottom${showVersionHistory ? ' active' : ''}`}
            aria-label="版本历史"
            data-tip="版本历史"
            onClick={() => { setShowOutline(false); setSplitDocId(null); setShowVersionHistory((value) => !value) }}
          >
            <Icon name="history" />
          </button>}

          {/* 设置统一使用中央分类窗口。 */}
          <button className={`icon-btn tip-bottom tip-right${showSettings ? ' active' : ''}`} aria-label="设置" data-tip="设置 (⌘,)" onClick={(e) => { e.stopPropagation(); closeAllMenus(); setShowSettings(true) }}>
            <Icon name="settings" />
          </button>

          {/* 页边距（左右宽距）——已迁移到正文上方标尺，点击标尺弹出阈值切换 */}

          {/* 大纲面板开关（状态栏已有同功能入口，顶栏不再重复） */}


          {activeDoc && (
            <div className="menu-wrap" ref={exportMenuRef}>
              <button className="btn" onClick={(e) => { e.stopPropagation(); setZoomMenuOpen(false); setShowExportMenu((v) => !v) }}>
                <Icon name="download" size={15} />导出
              </button>
              {showExportMenu && (
                <div className="menu" onClick={(e) => e.stopPropagation()}>
                  <button className="menu-item" onClick={() => doExport('pdf')}>
                    <Icon name="download" size={15} />PDF (.pdf)
                  </button>
                  <button className="menu-item" onClick={() => doExport('docx')}>
                    <Icon name="doc" size={15} />DOCX (.docx)
                  </button>
                  <button className="menu-item" onClick={() => doExport('epub')}>
                    <Icon name="doc" size={15} />EPUB (.epub)
                  </button>
                  <button className="menu-item" onClick={() => doExport('md')}>
                    <Icon name="doc" size={15} />Markdown (.md)
                  </button>
                  <button className="menu-item" onClick={() => doExport('html')}>
                    <Icon name="doc" size={15} />网页 (.html)
                  </button>
                  <button className="menu-item" onClick={() => doExport('txt')}>
                    <Icon name="doc" size={15} />纯文本 (.txt)
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </header>

      {fileNotice && (
        <div className="file-notice" role="status">
          <span>{fileNotice}</span>
          {fileNoticePath && <button className="btn" onClick={() => window.tdocs?.revealFile(fileNoticePath).catch(() => {})}>在 Finder 中显示</button>}
          {libraryProblems.some((item) => item.id === activeId) && <>
            <button className="btn" onClick={handleReadLibraryFile}>读取磁盘版本</button>
            <button className="btn" onClick={() => handleSaveFile(true)}>另存为…</button>
          </>}
          <button className="icon-btn" aria-label="关闭文件提示" onClick={() => { setFileNotice(''); setFileNoticePath('') }}><Icon name="x" size={14} /></button>
        </div>
      )}

      {/* 主体 */}
      <div className="body">
        <Sidebar
          docs={docs}
          groups={groups}
          activeId={activeId}
          splitDocId={splitDoc?.id || null}
          collapsed={sidebarCollapsed || focusMode}
          headings={headings}
          editor={editor}
          onSelect={handleSelect}
          onCreate={handleCreate}
          onDelete={handleDelete}
          onMoveDoc={handleMoveDoc}
          onAddGroup={handleAddGroup}
          onRenameGroup={handleRenameGroup}
          onDeleteGroup={handleDeleteGroup}
          onJumpHeading={jumpToHeading}
          onSelectAndJumpHeading={handleSelectAndJumpHeading}
          onOpenInSplit={handleOpenInSplit}
          onToggleActiveTree={setTreeOpen}
          activeHeadingIdx={activeHeadingIdx}
          treeOpen={treeOpen}
          editingGroupId={editingGroupId}
          onCommitGroupName={commitGroupName}
          onRenameDoc={doRenameDoc}
          onSetHeadingLevel={(indexes, level) => setHeadingsLevel(editor, indexes, level)}
          onDragExport={handleDragExport}
          onReorderGroups={handleReorderGroups}
          onOpenFiles={handleOpenFiles}
          onRevealFile={handleRevealFile}
          onSaveFileAs={(doc) => handleSaveFile(true, doc)}
          onTogglePin={handleTogglePin}
          onToggleGroupPin={handleToggleGroupPin}
          onRevealGroup={handleRevealGroup}
        />

        <main
          className="main"
          data-workspace="document"
          ref={mainRef}
          style={{
            '--doc-zoom': zoom,
            '--editor-max-width': PAGE_WIDTH_MAP[pageWidth] || '960px',
            '--editor-line-height': LINE_HEIGHT_MAP[lineHeight] || '1.8',
          }}
        >
          {activeDoc ? (
            <div className="main-col">
              <TabBar
                tabs={openTabs}
                activeId={activeId}
                splitDocId={splitDoc?.id || null}
                onSelect={(id) => { if (id !== activeId) handleSelect(id) }}
                onCloseTab={handleCloseTab}
                onCloseOthers={handleCloseOtherTabs}
                onReorderTabs={handleReorderTabs}
                onCreate={() => handleCreate()}
                onToggleSplit={handleToggleSplit}
                onOpenInSplit={handleOpenInSplit}
                onRevealFile={handleRevealFile}
              />
              {activeDoc.filePath ? (
                <MarkdownFileEditor key={activeDoc.id} doc={activeDoc} onChange={handleMarkdownChange}
                  onSave={() => handleSaveFile()} onSaveAs={() => handleSaveFile(true)}
                  onReveal={() => handleRevealFile()} onReload={handleReloadFile} saving={fileSaving}
                  showFind={showFindReplace} onCloseFind={() => setShowFindReplace(false)} />
              ) : (<>
              <Toolbar editor={editor} onAi={openAi} onOpenLink={openLinkDialog} />
              {showFindReplace && (
                <FindReplace
                  editor={editor}
                  docId={activeDoc.id}
                  initialQuery={findInitialQuery}
                  focusToken={findFocusToken}
                  onClose={() => setShowFindReplace(false)}
                />
              )}
              {/* key 保证切换文档时编辑器重新初始化 */}
              <Editor
                key={activeDoc.id}
                doc={activeDoc}
                onChange={handleContentChange}
                onDirty={handleEditorDirty}
                flushHandleRef={editorFlushRef}
                onStats={setStats}
                onHeadings={setHeadings}
                onReady={(ed) => { editorRef.current = ed; setEditor(ed) }}
                initialViewPos={pendingJumpHeadingRef.current?.docId === activeDoc.id ? null : (viewPosByDoc.current[activeDoc.id]?.pos ?? null)}
                initialScrollTop={pendingJumpHeadingRef.current?.docId === activeDoc.id ? null : (viewPosByDoc.current[activeDoc.id]?.scrollTop ?? null)}
                onAi={openAi}
                onMultiAi={openMultiAi}
                onSelection={setSelectedChars}
                onSelectionRange={(range) => { lastSelectionRef.current = range }}
                aiSelection={aiPrompt?.selection || null}
                aiInline={aiInline}
                onResolveInline={() => setAiInline(null)}
                onOpenFind={openFindWithSelection}
                onOpenHistory={() => setShowVersionHistory(true)}
                onOpenExport={() => setShowExportMenu(true)}
                onOpenLink={openLinkDialog}
              />
              <div className="statusbar">
                {chapterWords !== null && (
                  <span className="statusbar-chapter" title={`当前章节：${headings[activeHeadingIdx]?.text || ''}`}>
                    本章 {chapterWords.toLocaleString()} 字
                  </span>
                )}
                <span title={`正文字数 ${stats.words.toLocaleString()} · 不含空白 ${(stats.nonSpaceChars ?? stats.chars).toLocaleString()} 字符 · 总计 ${stats.chars.toLocaleString()} 字符${stats.readMinutes ? ` · 预计阅读 ${stats.readMinutes} 分钟` : ''}`}>
                  {chapterWords !== null ? `全文 ${stats.words.toLocaleString()} 字` : `${stats.words.toLocaleString()} 字`}
                </span>
                {stats.readMinutes > 0 && <span className="statusbar-subtle">约 {stats.readMinutes} 分钟</span>}
                {selectedChars > 0 && <span className="statusbar-selected">已选 {selectedChars.toLocaleString()} 字符</span>}
                {hasDocImages && sizeLevel === 'danger' && (
                  <>
                    <span className="statusbar-chip statusbar-chip-warn" title="文档内嵌图片体积较大，可一键压缩为 WebP">
                      图片偏大 · {sizeLabel}
                    </span>
                    <button
                      className="statusbar-chip statusbar-chip-action"
                      disabled={compressingImages}
                      onClick={compressDocImages}
                      title="扫描当前文档中的大图并压缩到 WebP"
                    >
                      {compressingImages ? `压缩中 ${compressProgress}%` : '压缩图片'}
                    </button>
                  </>
                )}
                {compressResult && (
                  <span className={`statusbar-chip ${compressResult.error ? 'statusbar-chip-warn' : 'statusbar-chip-info'}`}>
                    {compressResult.error || compressResult.message}
                  </span>
                )}
                <div className="right">
                  <div className="menu-wrap zoom-wrap" ref={zoomAnchorRef}>
                    <button
                      className="statusbar-link zoom-main"
                      title="点击恢复 100%；⌘/Ctrl + 滚轮可微调"
                      onClick={() => setZoom(1)}
                    >
                      {Math.round(zoom * 100)}%
                    </button>
                    <button
                      className="zoom-arrow"
                      title="选择缩放比例"
                      onClick={(e) => { e.stopPropagation(); closeAllMenus(); setZoomMenuOpen(!zoomMenuOpen) }}
                    >
                      <Icon name="chevronDown" size={10} />
                    </button>
                    {zoomMenuOpen && (
                      <div className="menu zoom-menu" style={zoomMenuPos || undefined} onClick={(e) => e.stopPropagation()}>
                        {[25, 50, 75, 100, 125, 150, 175, 200].map((v) => (
                          <button
                            key={v}
                            className={`menu-item${Math.round(zoom * 100) === v ? ' active' : ''}`}
                            onClick={() => { setZoom(v / 100); setZoomMenuOpen(false) }}
                          >
                            <span>{v}%</span>
                            {Math.round(zoom * 100) === v && <span className="menu-item-check">✓</span>}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <button
                    className={`statusbar-link${focusMode ? ' active' : ''}`}
                    title={focusMode ? '退出专注模式 (⇧⌘F / Esc)' : '专注写作模式 (⇧⌘F)'}
                    onClick={() => setFocusMode((v) => !v)}
                  >
                    <Icon name="focus" size={12} />{focusMode ? '退出专注' : '专注'}
                  </button>
                  <button
                    className={`statusbar-link${showOutline && !focusMode ? ' active' : ''}`}
                    onClick={() => { setFocusMode(false); setShowVersionHistory(false); setSplitDocId(null); setShowOutline(!showOutline) }}
                  >
                    大纲 {headings.length ? `(${headings.length})` : ''}
                  </button>
                  <button className="statusbar-link statusbar-file-meta" onClick={() => handleRevealFile()}
                    title={activeDoc.libraryPath || '打开文档文件夹'}>{activeDoc.isWelcome ? '文档文件夹' : '自动保存 · Markdown 文件'}</button>
                </div>
              </div>
              </>)}
            </div>
          ) : (
            <div className="welcome">
              <div className="big-icon"><Icon name="doc" size={64} /></div>
              <h2>还没有文档</h2>
              <button className="btn btn-primary" onClick={() => handleCreate()}>
                <Icon name="plus" size={15} />创建第一篇文档
              </button>
            </div>
          )}
          {showVersionHistory && activeDoc && !activeDoc.filePath && (
            <VersionHistory
              doc={activeDoc}
              onRestore={handleRestoreVersion}
              onClose={() => setShowVersionHistory(false)}
            />
          )}
          {/* AI 改写浮动输入框（选中处上方/顶栏下方，不遮挡选中文字） */}
          {aiPrompt && (
            <AiPrompt
              editor={aiPrompt.editor}
              selection={aiPrompt.selection}
              pos={aiPrompt.pos}
              preset={aiPrompt.preset}
              multiRanges={aiPrompt.multiRanges || null}
              onClose={() => setAiPrompt(null)}
              onInlineDiff={handleInlineDiff}
            />
          )}
          {/* AI 内联 diff 接受卡片（Editor 内渲染，这里只传状态） */}
          {activeDoc && !activeDoc.filePath && showOutline && !focusMode && (
            <Outline
              key={activeDoc.id}
              headings={headings}
              editor={editor}
              activeIndex={activeHeadingIdx}
              onJump={handleOutlineJump}
              onClose={() => setShowOutline(false)}
            />
          )}
          {splitDoc && !focusMode && (
            <>
              <div
                className="split-resizer"
                role="separator"
                aria-orientation="vertical"
                aria-label="调整左右分屏宽度"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowLeft') { e.preventDefault(); setSplitWidth((w) => Math.min(66, w + 3)) }
                  if (e.key === 'ArrowRight') { e.preventDefault(); setSplitWidth((w) => Math.max(28, w - 3)) }
                }}
                onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
                onPointerMove={(e) => {
                  if (!e.currentTarget.hasPointerCapture(e.pointerId) || !mainRef.current) return
                  const rect = mainRef.current.getBoundingClientRect()
                  if (rect.width <= 0) return
                  const rightPercent = ((rect.right - e.clientX) / rect.width) * 100
                  setSplitWidth(Math.round(Math.max(28, Math.min(66, rightPercent))))
                }}
                onPointerUp={(e) => {
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
                }}
              />
              <SplitPane
                doc={splitDoc}
                docs={docs}
                groups={groups}
                activeId={activeId}
                widthPercent={splitWidth}
                onSelectDoc={(id) => setSplitDocId(id)}
                onSwap={handleSwapSplit}
                onClose={() => setSplitDocId(null)}
              />
            </>
          )}
        </main>
      </div>

      {updateHint && !showSettings && (
        <div className="update-hint" onClick={() => { setShowSettings(true); setSettingsTab('about') }}>
          <span className="update-hint-dot" />
          <span>发现新版本 <strong>v{updateHint.latest}</strong>，点击更新</span>
          <button className="icon-btn update-hint-close" title="忽略" onClick={(e) => { e.stopPropagation(); setUpdateHint(null) }}><Icon name="x" size={12} /></button>
        </div>
      )}
      {showSettings && (
        <SettingsDialog
          onClose={() => setShowSettings(false)}
          initialTab={settingsTab}
          themePref={themePref}
          setThemePref={setThemePref}
          themes={THEMES}
          themeGroups={THEME_GROUPS}
          theme={theme}
          lightKey={lightKey}
          darkKey={darkKey}
          setLightKey={setLightKey}
          setDarkKey={setDarkKey}
          pageWidth={pageWidth}
          setPageWidth={setPageWidth}
          lineHeight={lineHeight}
          setLineHeight={setLineHeight}
          onOpenDataFolder={() => handleRevealFile(null)}
        />
      )}

      {showQuickJump && (
        <QuickJump
          docs={docs}
          groups={groups}
          activeId={activeId}
          headings={headings}
          onSelectDoc={(id) => { if (id !== activeId) handleSelect(id) }}
          onJumpHeading={(index) => jumpToHeading(index)}
          onCreateDoc={() => handleCreate()}
          onClose={() => setShowQuickJump(false)}
        />
      )}

      {linkDialog && (
        <LinkDialog
          initialUrl={linkDialog.initialUrl}
          hasExisting={linkDialog.hasExisting}
          onSubmit={(href) => {
            const ed = editorRef.current
            if (!ed || ed.isDestroyed) return
            const chain = ed.chain().focus()
            if (ed.state.selection.empty && !ed.isActive('link')) {
              chain.insertContent(`<a href="${href.replace(/"/g, '&quot;')}">${href.replace(/</g, '&lt;')}</a>`).run()
            } else {
              chain.extendMarkRange('link').setLink({ href }).run()
            }
          }}
          onRemove={() => {
            const ed = editorRef.current
            if (!ed || ed.isDestroyed) return
            ed.chain().focus().extendMarkRange('link').unsetLink().run()
          }}
          onClose={() => setLinkDialog(null)}
        />
      )}

      {/* 崩溃恢复面板 */}
      {recoveryPanelOpen && recoveryItems.length > 0 && (
        <RecoveryPanel
          items={recoveryItems}
          onRestore={async (item) => {
            await handleRecoveryRestore(item)
          }}
          onDismiss={async (item) => {
            await handleRecoveryDismiss(item)
          }}
          onDismissAll={async () => {
            await handleRecoveryDismissAll()
          }}
          onClose={() => setRecoveryPanelOpen(false)}
        />
      )}

      {/* 模态框 */}
      {modal?.type === 'delete' && (
        <div className="modal-mask" onClick={() => setModal(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>{modal.doc.filePath ? '移出文档列表' : '删除文档'}</h3>
            <p>{modal.doc.filePath
              ? `将「${modal.doc.title}」移出列表？磁盘原文件会保留，尚未写回文件的草稿修改将被移除。`
              : modal.doc.isWelcome ? '删除欢迎文档？'
                : `将「${modal.doc.title || '无标题文档'}」的文件移到废纸篓，并从列表中移除？`}</p>
            <div className="modal-actions">
              <button className="btn" onClick={() => setModal(null)}>取消</button>
              <button className="btn btn-danger" onClick={modal.confirm}>删除</button>
            </div>
          </div>
        </div>
      )}
      {modal?.type === 'deleteGroup' && (
        <div className="modal-mask" onClick={() => setModal(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>删除文件夹</h3>
            <p>确定删除「{modal.group.name}」吗？组内文档会移到未分组，文档本身不会删除。</p>
            <div className="modal-actions">
              <button className="btn" onClick={() => setModal(null)}>取消</button>
              <button className="btn btn-danger" onClick={modal.confirm}>删除</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
