import { useEffect, useState } from 'react'
import { Icon } from './Icons.jsx'
import AiPanel from './AiPanel.jsx'

const TABS = [
  ['general', '常规', 'doc'],
  ['appearance', '外观', 'highlight'],
  ['ai', 'AI 模型', 'sparkle'],
  ['about', '关于与更新', 'info'],
]

// 应用内自更新卡片：检查 GitHub Releases → 下载 → 应用（退出后由外部脚本替换重启）
function UpdateCard() {
  const [state, setState] = useState('idle') // idle | checking | latest | available | downloading | ready | error | applying
  const [info, setInfo] = useState(null)
  const [progress, setProgress] = useState(0)
  const [filePath, setFilePath] = useState('')
  useEffect(() => window.tdocs?.onUpdateProgress?.(({ percent }) => {
    setState((s) => (s === 'downloading' ? s : s))
    setProgress(percent)
  }), [])
  const check = async () => {
    setState('checking')
    const result = await window.tdocs?.updateCheck?.()
    if (!result) { setState('error'); return }
    if (result.error) { setInfo({ error: result.error }); setState('error'); return }
    setInfo(result)
    setState(result.hasUpdate ? 'available' : 'latest')
  }
  const download = async () => {
    setState('downloading')
    setProgress(0)
    const result = await window.tdocs?.updateDownload?.()
    if (!result?.filePath) { setState('error'); setInfo({ error: '下载失败，请重试' }); return }
    setFilePath(result.filePath)
    setState('ready')
  }
  const apply = async () => {
    setState('applying')
    await window.tdocs?.updateApply?.(filePath)
  }
  return (
    <div className="settings-page">
      <h2>关于与更新</h2>
      <div className="settings-field-group">
        <label>当前版本</label>
        <div className="settings-note">TDocs v{__APP_VERSION__} · 本地文档编辑器</div>
      </div>
      <div className="settings-field-group">
        <button className="btn" onClick={check} disabled={state === 'checking' || state === 'downloading' || state === 'applying'}>
          {state === 'checking' ? '正在检查…' : state === 'downloading' ? `下载中 ${progress}%` : state === 'applying' ? '正在应用更新…' : '检查更新'}
        </button>
        {state === 'latest' && <div className="settings-note" style={{ color: 'var(--ok, #2e9e5b)' }}>已是最新版本（v{info?.latest || __APP_VERSION__}）</div>}
        {state === 'error' && <div className="settings-note" style={{ color: 'var(--danger)' }}>{info?.error || '检查更新失败，请检查网络后重试'}</div>}
        {state === 'available' && (
          <div className="update-panel">
            <div className="settings-note">发现新版本 <strong>v{info?.latest}</strong>（当前 v{__APP_VERSION__}）</div>
            <div className="update-notes">{info?.notes || '（无更新说明）'}</div>
            <button className="btn btn-primary" onClick={download}>下载并更新</button>
          </div>
        )}
        {state === 'downloading' && (
          <div className="update-panel">
            <div className="settings-note">正在下载 v{info?.latest}（{info?.size ? `${Math.round(info.size / 1024 / 1024)}MB` : ''}）…</div>
            <div className="update-progress"><i style={{ width: `${Math.max(3, progress)}%` }} /></div>
          </div>
        )}
        {state === 'ready' && (
          <div className="update-panel">
            <div className="settings-note">下载完成，点击应用更新。应用将自动退出并替换为新版本。</div>
            <button className="btn btn-primary" onClick={apply}>立即应用更新</button>
          </div>
        )}
      </div>
    </div>
  )
}

export default function SettingsDialog({
  onClose, themePref, setThemePref, themes, themeGroups, theme,
  lightKey, darkKey, setLightKey, setDarkKey, initialTab = 'general',
  pageWidth = 'standard', setPageWidth, lineHeight = 'standard', setLineHeight, onOpenDataFolder,
}) {
  const [tab, setTab] = useState(initialTab)
  useEffect(() => {
    const close = (event) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [onClose])

  return (
    <div className="settings-dialog-mask" onMouseDown={onClose}>
      <section className="settings-dialog" role="dialog" aria-modal="true" aria-label="设置" onMouseDown={(event) => event.stopPropagation()}>
        <header className="settings-dialog-head">
          <div><strong>设置</strong><span>应用、外观和 AI 配置</span></div>
          <span className="settings-version" title="当前版本">v{__APP_VERSION__}</span>
          <button className="icon-btn" onClick={onClose}><Icon name="x" size={15} /></button>
        </header>
        <div className="settings-dialog-body">
          <nav className="settings-nav">
            {TABS.map(([id, label, icon]) => (
              <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}><Icon name={icon} size={15} /><span>{label}</span></button>
            ))}
          </nav>
          <div className="settings-content">
            {tab === 'general' && (
              <div className="settings-page">
                <h2>阅读与写作</h2>
                <div className="settings-field-group">
                  <label>正文版心宽度</label>
                  <div className="settings-seg settings-seg-wide">
                    <button className={pageWidth === 'narrow' ? 'active' : ''} onClick={() => setPageWidth?.('narrow')}>专注窄栏</button>
                    <button className={pageWidth === 'standard' ? 'active' : ''} onClick={() => setPageWidth?.('standard')}>标准</button>
                    <button className={pageWidth === 'wide' ? 'active' : ''} onClick={() => setPageWidth?.('wide')}>舒适宽屏</button>
                  </div>
                </div>
                <div className="settings-field-group">
                  <label>正文行距</label>
                  <div className="settings-seg settings-seg-wide">
                    <button className={lineHeight === 'compact' ? 'active' : ''} onClick={() => setLineHeight?.('compact')}>紧凑</button>
                    <button className={lineHeight === 'standard' ? 'active' : ''} onClick={() => setLineHeight?.('standard')}>标准</button>
                    <button className={lineHeight === 'relaxed' ? 'active' : ''} onClick={() => setLineHeight?.('relaxed')}>宽松</button>
                  </div>
                </div>
                <div className="settings-field-group">
                  <label>本地文档目录</label>
                  <div className="settings-inline-row">
                    <span className="settings-note">所有应用内文档自动同步为“文稿/TDocs”中的 Markdown 文件。</span>
                    {onOpenDataFolder && (
                      <button className="btn" onClick={onOpenDataFolder}>
                        <Icon name="folderOpen" size={14} />打开文件夹
                      </button>
                    )}
                  </div>
                </div>
                <div className="settings-field-group">
                  <label>常用快捷键</label>
                  <div className="shortcut-grid">
                    <div><span>快速跳转文档 / 章节</span><kbd>⌘K</kbd></div>
                    <div><span>新建文档</span><kbd>⌘N</kbd></div>
                    <div><span>查找与替换</span><kbd>⌘F</kbd></div>
                    <div><span>切换侧边栏</span><kbd>⌘\</kbd></div>
                    <div><span>专注写作模式</span><kbd>⇧⌘F</kbd></div>
                    <div><span>左右分屏对照</span><kbd>⇧⌘\</kbd></div>
                    <div><span>切换已开标签页</span><kbd>⌃Tab</kbd></div>
                    <div><span>粘贴为纯文本</span><kbd>⇧⌘V</kbd></div>
                    <div><span>复制为 Markdown</span><kbd>⇧⌘C</kbd></div>
                    <div><span>设置标题 1–6 / 正文</span><kbd>⌘⌥1–6 / 0</kbd></div>
                    <div><span>打开设置</span><kbd>⌘,</kbd></div>
                  </div>
                </div>
              </div>
            )}
            {tab === 'appearance' && (
              <div className="settings-page">
                <h2>外观</h2>
                <p className="appearance-intro">为工作区选择一种氛围。背景留在文档周围，正文保持清晰。</p>
                <div className="settings-field-group">
                  <label>明暗模式</label>
                  <div className="settings-seg settings-seg-wide">
                    <button className={themePref === 'light' ? 'active' : ''} onClick={() => setThemePref('light')}>浅色</button>
                    <button className={themePref === 'dark' ? 'active' : ''} onClick={() => setThemePref('dark')}>深色</button>
                    <button className={themePref === 'system' ? 'active' : ''} onClick={() => setThemePref('system')}>跟随系统</button>
                  </div>
                </div>
                {themeGroups.map(([groupName, keys]) => (
                  <div className="settings-field-group" key={groupName}>
                    <label>{groupName}</label>
                    <div className="settings-theme-grid">
                      {keys.map((key) => {
                        const item = themes[key]
                        const current = theme === 'dark' ? darkKey : lightKey
                        return (
                          <button key={key} aria-label={`${item.name}主题`} aria-pressed={current === key} className={`settings-theme-card${current === key ? ' active' : ''}`} onClick={() => {
                            if (item.mode === 'dark') { setDarkKey(key); setThemePref('dark') }
                            else { setLightKey(key); setThemePref('light') }
                          }}>
                            <span className="settings-theme-preview" style={{ backgroundColor: item.colors['bg-canvas'], backgroundImage: item.colors['workspace-image'], borderColor: item.colors.border }} aria-hidden="true">
                              <i className="theme-preview-sidebar" style={{ background: item.colors['sidebar-bg'] }}><b style={{ background: item.accent }} /></i>
                              <i className="theme-preview-paper" style={{ background: item.colors['page-bg'], color: item.colors['text-3'] }}><b /><b /><b /></i>
                            </span>
                            <span className="theme-card-label">{item.name}<small>{item.mode === 'dark' ? '深色' : '浅色'}</small></span>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {tab === 'ai' && <div className="settings-page"><h2>AI 模型</h2><AiPanel embedded /></div>}
            {tab === 'about' && <UpdateCard />}
          </div>
        </div>
      </section>
    </div>
  )
}
