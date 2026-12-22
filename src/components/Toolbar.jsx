import { useEffect, useRef, useState } from 'react'
import { Icon } from './Icons.jsx'
import { imageFileToDataUrl } from '../lib/imageCompress.js'

const TEXT_COLORS = [
  '#1c1e21', '#6b7280', '#9aa2b1', '#e5484d', '#f2814a', '#e0a428',
  '#9bc53d', '#2f9e6e', '#2bb3a3', '#3b82c4', '#4f6ef7', '#7048e8',
  '#9d4edd', '#d63384', '#8d5524',
]

const BLOCK_OPTIONS = [
  ['paragraph', '正文'],
  ['h1', '标题 1'],
  ['h2', '标题 2'],
  ['h3', '标题 3'],
  ['h4', '标题 4'],
  ['h5', '标题 5'],
  ['h6', '标题 6'],
  ['bulletList', '无序列表'],
  ['orderedList', '有序列表'],
  ['taskList', '任务列表'],
  ['blockquote', '引用'],
  ['codeBlock', '代码块'],
]
// 中文字号名称 → 像素值
const CN_SIZES = [
  ['初号', 42], ['小初', 36], ['一号', 26], ['小一', 24], ['二号', 22], ['小二', 18],
  ['三号', 16], ['小三', 15], ['四号', 14], ['小四', 12], ['五号', 10.5], ['小五', 9],
]
const PX_SIZES = [10, 12, 14, 16, 18, 20, 24, 28, 32, 36, 42, 48]
const FONT_FAMILIES = [
  ['', '默认'],
  ["'Songti SC', 'SimSun', serif", '宋体'],
  ["'STHeiti', 'Heiti SC', 'SimHei', sans-serif", '黑体'],
  ["'Kaiti SC', 'KaiTi', serif", '楷体'],
  ["'STFangsong', 'FangSong', serif", '仿宋'],
  ["'PingFang SC', 'Microsoft YaHei', sans-serif", '苹方'],
  ["'Baoli SC', 'LiSu', serif", '隶书'],
  ["'Xingkai SC', 'STXingkai', cursive", '行楷'],
  ["'Yuanti SC', 'YouYuan', sans-serif", '圆体'],
  ["'Georgia', 'Times New Roman', serif", '衬线'],
  ["'Menlo', 'Consolas', monospace", '等宽'],
]
const HIGHLIGHT_COLORS = [
  '#ffe58a', '#ffd3a3', '#ffb3b5', '#ffc9e2', '#d5b8ff', '#b8d4ff',
  '#a8e6d2', '#d3f2b6', '#fff3bf', '#c3fae8', '#d0ebff', '#e7e9ee',
  '#f5c6aa', '#b197fc', '#63e6be', 'transparent',
]
function TB({ icon, title, active, disabled, onClick }) {
  return (
    <button
      className={`icon-btn tip-bottom${active ? ' active' : ''}`}
      data-tip={title}
      aria-label={title}
      disabled={disabled}
      onClick={onClick}
      onMouseDown={(e) => e.preventDefault()}
    >
      <Icon name={icon} size={17} />
    </button>
  )
}

function FormatAction({ icon, label, active, onClick }) {
  return <button className={`menu-item${active ? ' active' : ''}`} onMouseDown={event => event.preventDefault()} onClick={onClick}>
    {icon && <Icon name={icon} size={16} />}<span>{label}</span>{active && <span className="menu-item-check">✓</span>}
  </button>
}

export default function Toolbar({ editor, onAi, onOpenLink }) {
  const [showTextColor, setShowTextColor] = useState(false)
  const [showHighlight, setShowHighlight] = useState(false)
  const [showTableGrid, setShowTableGrid] = useState(false)
  const [showBlockMenu, setShowBlockMenu] = useState(false)
  const [showFontSize, setShowFontSize] = useState(false)
  const [showFontFamily, setShowFontFamily] = useState(false)
  const [showFormat, setShowFormat] = useState(false)
  const [showParagraph, setShowParagraph] = useState(false)
  const [showInsert, setShowInsert] = useState(false)
  const [hoverCell, setHoverCell] = useState({ r: 0, c: 0 })
  const fileRef = useRef(null)
  const toolbarRef = useRef(null)
  const [, setRevision] = useState(0)
  const hasOpenPopover = showTextColor || showHighlight || showTableGrid || showBlockMenu || showFontSize || showFontFamily || showFormat || showParagraph || showInsert

  useEffect(() => {
    if (!editor) return undefined
    const refresh = () => setRevision((value) => value + 1)
    editor.on('transaction', refresh)
    return () => editor.off('transaction', refresh)
  }, [editor])

  // 捕获阶段监听工具栏外部点击，替代整屏遮罩层：点击侧栏/顶栏/正文一次即生效，且绝不残留卡死遮罩
  useEffect(() => {
    if (!hasOpenPopover) return undefined
    const onPointerDown = (event) => {
      if (toolbarRef.current?.contains(event.target)) return
      setShowTextColor(false); setShowHighlight(false); setShowTableGrid(false)
      setShowBlockMenu(false); setShowFontSize(false); setShowFontFamily(false)
      setShowFormat(false); setShowParagraph(false); setShowInsert(false)
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    return () => window.removeEventListener('pointerdown', onPointerDown, true)
  }, [hasOpenPopover])

  useEffect(() => {
    const escape = (event) => {
      if (event.key !== 'Escape') return
      setShowTextColor(false); setShowHighlight(false); setShowTableGrid(false)
      setShowBlockMenu(false); setShowFontSize(false); setShowFontFamily(false)
      setShowFormat(false); setShowParagraph(false); setShowInsert(false)
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [])

  // 切换文档时编辑器短暂重建：保留等高占位栏，避免正文区上下跳动 48px
  if (!editor) {
    return <div className="toolbar grouped-toolbar toolbar-loading" role="toolbar" aria-label="正文格式" aria-hidden="true" />
  }

  const inCodeBlock = editor.isActive('codeBlock')
  if (inCodeBlock) {
    return (
      <div className="toolbar code-context-toolbar">
        <TB icon="undo" title="撤销 (⌘Z)" disabled={!editor.can().undo()} onClick={() => editor.chain().focus().undo().run()} />
        <TB icon="redo" title="重做 (⌘⇧Z)" disabled={!editor.can().redo()} onClick={() => editor.chain().focus().redo().run()} />
        <div className="divider" />
        <span className="code-context-label"><Icon name="codeBlock" size={15} />代码编辑</span>
        <span className="code-context-hint">语言、补全和运行位于代码块内部；右键使用系统编辑菜单</span>
      </div>
    )
  }

  const blockValue = (() => {
    if (editor.isActive('heading', { level: 1 })) return 'h1'
    if (editor.isActive('heading', { level: 2 })) return 'h2'
    if (editor.isActive('heading', { level: 3 })) return 'h3'
    if (editor.isActive('heading', { level: 4 })) return 'h4'
    if (editor.isActive('heading', { level: 5 })) return 'h5'
    if (editor.isActive('heading', { level: 6 })) return 'h6'
    if (editor.isActive('bulletList')) return 'bulletList'
    if (editor.isActive('orderedList')) return 'orderedList'
    if (editor.isActive('taskList')) return 'taskList'
    if (editor.isActive('blockquote')) return 'blockquote'
    if (editor.isActive('codeBlock')) return 'codeBlock'
    return 'paragraph'
  })()

  const setBlock = (v) => {
    const chain = editor.chain().focus()
    if (v === 'paragraph') chain.setParagraph().run()
    else if (v.startsWith('h')) chain.setHeading({ level: Number(v[1]) }).run()
    else if (v === 'bulletList') chain.toggleBulletList().run()
    else if (v === 'orderedList') chain.toggleOrderedList().run()
    else if (v === 'taskList') chain.toggleTaskList().run()
    else if (v === 'blockquote') chain.setParagraph().toggleBlockquote().run()
    else if (v === 'codeBlock') chain.setParagraph().toggleCodeBlock().run()
  }

  const setLink = () => {
    onOpenLink?.()
  }

  const insertImage = (file) => {
    if (!file || !file.type.startsWith('image/')) return
    // 大图先压缩为 WebP，避免单张照片让文档和 Markdown 文件膨胀数 MB
    imageFileToDataUrl(file)
      .then((src) => { if (!editor.isDestroyed) editor.chain().focus().setImage({ src, alt: file.name || '' }).run() })
      .catch((error) => console.warn('插入图片失败', error))
  }

  const closePopovers = () => {
    setShowTextColor(false)
    setShowHighlight(false)
    setShowTableGrid(false)
    setShowBlockMenu(false)
    setShowFontSize(false)
    setShowFontFamily(false)
    setShowFormat(false)
    setShowParagraph(false)
    setShowInsert(false)
  }

  return (
    <div ref={toolbarRef} className="toolbar grouped-toolbar" role="toolbar" aria-label="正文格式">

      <div className="toolbar-group" role="group" aria-label="编辑历史">
      <TB icon="undo" title="撤销 (⌘Z)" disabled={!editor.can().undo()} onClick={() => editor.chain().focus().undo().run()} />
      <TB icon="redo" title="重做 (⌘⇧Z)" disabled={!editor.can().redo()} onClick={() => editor.chain().focus().redo().run()} />
      </div>
      <div className="divider" />

      {/* 段落样式：再次点击当前样式 → 恢复正文 */}
      <div className="menu-wrap">
        <button
          className="tb-block-btn"
          title="段落样式（⌘⌥0 正文；⌘⌥1–6 标题）"
          onClick={() => { const next = !showBlockMenu; closePopovers(); setShowBlockMenu(next) }}
        >
          {BLOCK_OPTIONS.find(([v]) => v === blockValue)?.[1] || '正文'}
          <Icon name="chevronDown" size={13} />
        </button>
        {showBlockMenu && (
          <div className="menu block-menu" onClick={(e) => e.stopPropagation()}>
            {BLOCK_OPTIONS.map(([v, label]) => (
              <button
                key={v}
                className={`menu-item${v === blockValue ? ' active' : ''}`}
                onClick={() => {
                  // 再次点击当前样式 = 取消，恢复正文
                  setBlock(v === blockValue ? 'paragraph' : v)
                  setShowBlockMenu(false)
                }}
              >
                <span>{label}</span>
                {(v === 'paragraph' || /^h[1-6]$/.test(v)) && <span className="format-shortcut">{navigator.platform.includes('Mac') ? '⌘⌥' : 'Ctrl+Alt+'}{v === 'paragraph' ? '0' : v[1]}</span>}
                {v === blockValue && <span className="menu-item-check">✓</span>}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="divider" />

      {/* 字号 + 字体（自定义下拉，风格统一） */}
      <div className="menu-wrap toolbar-format-wrap">
        <button className="toolbar-category" aria-expanded={showFormat} onMouseDown={e => e.preventDefault()} onClick={() => { const next = !showFormat; closePopovers(); setShowFormat(next) }}>
          字体<Icon name="chevronDown" size={12} />
        </button>
        <div className={`toolbar-font-controls${showFormat ? ' open' : ''}`}>
      <div className="menu-wrap">
        <button
          className="tb-block-btn tb-font-btn"
          title="字号"
          onClick={() => { const next = !showFontSize; closePopovers(); setShowFormat(true); setShowFontSize(next) }}
        >
          {(() => {
            const cur = Number.parseFloat(editor.getAttributes('textStyle').fontSize || '')
            if (!cur) return '字号'
            const cn = CN_SIZES.find(([, v]) => Math.abs(v - cur) < 0.01)
            return cn ? cn[0] : (Number.isInteger(cur) ? cur : cur.toFixed(1))
          })()}
          <Icon name="chevronDown" size={12} />
        </button>
        {showFontSize && (
          <div className="menu font-menu" onClick={(e) => e.stopPropagation()}>
            <button
              className={`menu-item${!editor.getAttributes('textStyle').fontSize ? ' active' : ''}`}
              onClick={() => { editor.chain().focus().setMark('textStyle', { fontSize: null }).run(); closePopovers() }}
            >
              <span>默认</span>
              {!editor.getAttributes('textStyle').fontSize && <span className="menu-item-check">✓</span>}
            </button>
            <div className="settings-label">中文字号</div>
            {CN_SIZES.map(([label, v]) => {
              const cur = Number.parseFloat(editor.getAttributes('textStyle').fontSize || '')
              return (
                <button
                  key={label}
                  className={`menu-item${Math.abs(cur - v) < 0.01 ? ' active' : ''}`}
                  onClick={() => { editor.chain().focus().setMark('textStyle', { fontSize: `${v}px` }).run(); closePopovers() }}
                >
                  <span>{label}</span>
                  {Math.abs(cur - v) < 0.01 && <span className="menu-item-check">✓</span>}
                </button>
              )
            })}
            <div className="settings-label">像素</div>
            {PX_SIZES.map((v) => {
              const cur = Number.parseFloat(editor.getAttributes('textStyle').fontSize || '')
              return (
                <button
                  key={v}
                  className={`menu-item${Math.abs(cur - v) < 0.01 ? ' active' : ''}`}
                  onClick={() => { editor.chain().focus().setMark('textStyle', { fontSize: `${v}px` }).run(); closePopovers() }}
                >
                  <span>{v}px</span>
                  {Math.abs(cur - v) < 0.01 && <span className="menu-item-check">✓</span>}
                </button>
              )
            })}
          </div>
        )}
      </div>
      <div className="menu-wrap">
        <button
          className="tb-block-btn tb-font-btn tb-font-btn-wide"
          title="字体"
          onClick={() => { const next = !showFontFamily; closePopovers(); setShowFormat(true); setShowFontFamily(next) }}
        >
          {(() => {
            const fam = editor.getAttributes('textStyle').fontFamily || ''
            const hit = FONT_FAMILIES.find(([v]) => v === fam)
            return hit ? hit[1] : '字体'
          })()}
          <Icon name="chevronDown" size={12} />
        </button>
        {showFontFamily && (
          <div className="menu font-menu" onClick={(e) => e.stopPropagation()}>
            {FONT_FAMILIES.map(([v, label]) => {
              const cur = editor.getAttributes('textStyle').fontFamily || ''
              return (
                <button
                  key={label}
                  className={`menu-item${cur === v ? ' active' : ''}`}
                  style={{ fontFamily: v || undefined }}
                  onClick={() => { editor.chain().focus().setMark('textStyle', { fontFamily: v || null }).run(); closePopovers() }}
                >
                  <span>{label}</span>
                  {cur === v && <span className="menu-item-check">✓</span>}
                </button>
              )
            })}
          </div>
        )}
      </div>

          <div className="menu-separator" />
          <FormatAction icon="strike" label="删除线" active={editor.isActive('strike')} onClick={() => { editor.chain().focus().toggleStrike().run(); closePopovers() }} />
          <FormatAction label="上标" active={editor.isActive('superscript')} onClick={() => { editor.chain().focus().toggleMark('superscript').run(); closePopovers() }} />
          <FormatAction label="下标" active={editor.isActive('subscript')} onClick={() => { editor.chain().focus().toggleMark('subscript').run(); closePopovers() }} />
          <FormatAction icon="eraser" label="清除格式" onClick={() => { editor.chain().focus().clearNodes().unsetAllMarks().run(); closePopovers() }} />
        </div>
      </div>
      <div className="divider" />
      <div className="toolbar-group" role="group" aria-label="文字样式">
      <TB icon="bold" title="加粗 (⌘B)" active={editor.isActive('bold')} onClick={() => editor.chain().focus().toggleBold().run()} />
      <TB icon="italic" title="斜体 (⌘I)" active={editor.isActive('italic')} onClick={() => editor.chain().focus().toggleItalic().run()} />
      <TB icon="underline" title="下划线 (⌘U)" active={editor.isActive('underline')} onClick={() => editor.chain().focus().toggleUnderline().run()} />
      {/* 文字颜色 */}
      <div className="menu-wrap">
        <button className="color-btn tip-bottom" data-tip="文字颜色" aria-label="文字颜色" onMouseDown={(e) => e.preventDefault()} onClick={() => { const next = !showTextColor; closePopovers(); setShowTextColor(next) }}>
          A<div className="bar" style={{ background: editor.getAttributes('textStyle').color || 'var(--accent)' }} />
        </button>
        {showTextColor && (
          <div className="color-popover" onClick={(e) => e.stopPropagation()}>
            {TEXT_COLORS.map((c) => (
              <button
                key={c}
                className="color-swatch"
                style={{ background: c }}
                onClick={() => { editor.chain().focus().setColor(c).run(); setShowTextColor(false) }}
              />
            ))}
            <button className="color-swatch none" title="清除颜色" onClick={() => { editor.chain().focus().unsetColor().run(); setShowTextColor(false) }} />
          </div>
        )}
      </div>

      {/* 高亮 */}
      <div className="menu-wrap">
        <button className="color-btn tip-bottom" data-tip="高亮背景" aria-label="高亮背景" onMouseDown={(e) => e.preventDefault()} onClick={() => { const next = !showHighlight; closePopovers(); setShowHighlight(next) }}>
          <Icon name="highlight" size={15} />
        </button>
        {showHighlight && (
          <div className="color-popover" onClick={(e) => e.stopPropagation()}>
            {HIGHLIGHT_COLORS.map((c, i) => (
              <button
                key={i}
                className={`color-swatch${c === 'transparent' ? ' none' : ''}`}
                title={c === 'transparent' ? '清除高亮' : undefined}
                style={c === 'transparent' ? undefined : { background: c }}
                onClick={() => {
                  if (c === 'transparent') editor.chain().focus().unsetHighlight().run()
                  else editor.chain().focus().toggleHighlight({ color: c }).run()
                  setShowHighlight(false)
                }}
              />
            ))}
          </div>
        )}
      </div>
      </div>
      <div className="divider" />

      <div className="menu-wrap">
        <button className="toolbar-category" aria-expanded={showParagraph} onMouseDown={e => e.preventDefault()} onClick={() => { const next = !showParagraph; closePopovers(); setShowParagraph(next) }}>
          段落<Icon name="chevronDown" size={12} />
        </button>
        {showParagraph && <div className="menu toolbar-category-menu">
          <span className="menu-section-label">对齐</span>
          {[['alignLeft', '左对齐', 'left'], ['alignCenter', '居中对齐', 'center'], ['alignRight', '右对齐', 'right']].map(([icon, label, value]) => <FormatAction key={value} icon={icon} label={label} active={editor.isActive({ textAlign: value })} onClick={() => { editor.chain().focus().setTextAlign(value).run(); closePopovers() }} />)}
          <div className="menu-separator" />
          <span className="menu-section-label">列表</span>
          {[['bulletList', '无序列表', 'toggleBulletList'], ['orderedList', '有序列表', 'toggleOrderedList'], ['taskList', '任务列表', 'toggleTaskList']].map(([icon, label, command]) => <FormatAction key={icon} icon={icon} label={label} active={editor.isActive(icon)} onClick={() => { editor.chain().focus()[command]().run(); closePopovers() }} />)}
        </div>}
      </div>
      <div className="menu-wrap toolbar-insert-wrap">
        <button className="toolbar-category" aria-expanded={showInsert} onMouseDown={e => e.preventDefault()} onClick={() => { const next = !showInsert; closePopovers(); setShowInsert(next) }}>
          插入<Icon name="chevronDown" size={12} />
        </button>
        {showInsert && <div className="menu toolbar-category-menu">
          <FormatAction icon="link" label="链接" active={editor.isActive('link')} onClick={() => { setLink(); closePopovers() }} />
          <FormatAction icon="image" label="图片" onClick={() => { fileRef.current?.click(); closePopovers() }} />
          <FormatAction icon="table" label="表格" onClick={() => { closePopovers(); setShowTableGrid(true) }} />
          <div className="menu-separator" />
          <FormatAction icon="quote" label="引用块" active={editor.isActive('blockquote')} onClick={() => { editor.chain().focus().toggleBlockquote().run(); closePopovers() }} />
          <FormatAction icon="codeBlock" label="代码块" onClick={() => { editor.chain().focus().toggleCodeBlock().run(); closePopovers() }} />
          <FormatAction icon="hr" label="分割线" onClick={() => { editor.chain().focus().setHorizontalRule().run(); closePopovers() }} />
          {editor.isActive('table') && <>
            <div className="menu-separator" />
            <FormatAction icon="plus" label="添加行" onClick={() => { editor.chain().focus().addRowAfter().run(); closePopovers() }} />
            <FormatAction icon="plus" label="添加列" onClick={() => { editor.chain().focus().addColumnAfter().run(); closePopovers() }} />
            <FormatAction icon="trash" label="删除表格" onClick={() => { editor.chain().focus().deleteTable().run(); closePopovers() }} />
          </>}
        </div>}
        {showTableGrid && (
          <div className="table-grid-pop" onMouseLeave={() => setHoverCell({ r: 0, c: 0 })}>
            <div className="table-grid">
              {Array.from({ length: 30 }).map((_, i) => {
                const r = Math.floor(i / 6) + 1
                const c = (i % 6) + 1
                return (
                  <button
                    key={i}
                    className={`table-grid-cell${r <= hoverCell.r && c <= hoverCell.c ? ' hot' : ''}`}
                    onMouseEnter={() => setHoverCell({ r, c })}
                    onClick={() => {
                      editor.chain().focus().insertTable({ rows: r, cols: c, withHeaderRow: true }).run()
                      setShowTableGrid(false)
                    }}
                  />
                )
              })}
            </div>
            <div className="table-grid-label">
              {hoverCell.r ? `${hoverCell.r} × ${hoverCell.c}` : '拖动选择大小'}
            </div>
          </div>
        )}
      </div>

      {/* 图片 */}
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={(e) => { insertImage(e.target.files?.[0]); e.target.value = '' }}
      />
      <button className="ai-btn tip-bottom tip-right" data-tip="AI 改写（调用大模型修改内容）" onMouseDown={(event) => event.preventDefault()} onClick={onAi}>
        <Icon name="sparkle" size={15} />AI
      </button>
    </div>
  )
}
