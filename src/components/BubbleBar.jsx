// 选中文字后的浮动格式工具条（自定位防越界、实时反映格式激活状态）
// 多选区批量改写：用户 ⌘/Ctrl + 多选 → 触发 onMultiAi，回传多个 range 给上层。
import { useEffect, useRef, useState } from 'react'
import { Icon } from './Icons.jsx'
import { getMultiSelectionRanges, clearMultiSelection, beginMultiSelection, captureMultiRange } from '../lib/multiSelection.js'

const TEXT_COLORS = [
  '#1c1e21', '#6b7280', '#9aa2b1', '#e5484d', '#f2814a', '#e0a428',
  '#9bc53d', '#2f9e6e', '#2bb3a3', '#3b82c4', '#4f6ef7', '#7048e8',
  '#9d4edd', '#d63384', '#8d5524',
]
const BG_COLORS = [
  '#ffe58a', '#ffd3a3', '#ffb3b5', '#ffc9e2', '#d5b8ff', '#b8d4ff',
  '#a8e6d2', '#d3f2b6', '#fff3bf', '#c3fae8', '#d0ebff', '#e7e9ee',
  '#f5c6aa', '#b197fc', '#63e6be', 'transparent',
]

const BLOCK_ITEMS = [
  ['paragraph', '正文'],
  ['h1', '标题 1'], ['h2', '标题 2'], ['h3', '标题 3'],
  ['h4', '标题 4'], ['h5', '标题 5'], ['h6', '标题 6'],
]

export default function BubbleBar({ editor, pos, onAi, onMultiAi, onOpenLink }) {
  const [hoverMenu, setHoverMenu] = useState(null) // 'block' | 'color' | 'align'
  const [multiOn, setMultiOn] = useState(false)
  const [multiCount, setMultiCount] = useState(0)
  const [, setRevision] = useState(0)
  const closeTimer = useRef(null)
  const wrapRef = useRef(null)

  // 仅在浮动条可见时订阅编辑器事务，实时更新 B/I/U/S/对齐/链接等高亮状态
  useEffect(() => {
    if (!editor || !pos) return undefined
    const refresh = () => setRevision((v) => v + 1)
    editor.on('transaction', refresh)
    return () => editor.off('transaction', refresh)
  }, [editor, Boolean(pos)])

  useEffect(() => () => clearTimeout(closeTimer.current), [])

  const hoverOpen = (name) => {
    clearTimeout(closeTimer.current)
    setHoverMenu(name)
  }
  const hoverClose = () => {
    clearTimeout(closeTimer.current)
    closeTimer.current = setTimeout(() => setHoverMenu(null), 180)
  }

  const setBlock = (v) => {
    const chain = editor.chain().focus()
    if (v === 'paragraph') chain.setParagraph()
    else chain.setHeading({ level: Number(v[1]) })
    chain.run()
  }

  const handleLinkClick = () => {
    onOpenLink?.()
  }

  // 监听多选区开关状态 → 按钮高亮 + 计数器
  useEffect(() => {
    if (!multiOn) { setMultiCount(0); return undefined }
    const tick = () => setMultiCount(getMultiSelectionRanges().filter((r) => !r.collapsed).length)
    tick()
    const id = setInterval(tick, 250)
    document.addEventListener('selectionchange', tick)
    return () => { clearInterval(id); document.removeEventListener('selectionchange', tick) }
  }, [multiOn])

  const { $from, $to } = editor?.state?.selection || {}
  const inCode = $from?.parent?.type?.name === 'codeBlock' || $to?.parent?.type?.name === 'codeBlock'
  if (!editor || !pos || inCode) return null

  // 视口与工具栏边界保护：靠近顶部时自动翻转到选区下方，左右不超出窗口
  const barWidth = wrapRef.current?.offsetWidth || 380
  const barHeight = 40
  const minTop = Math.max(pos.canvasTop ?? 108, 64) + 6
  const maxBottom = Math.min(pos.canvasBottom ?? (window.innerHeight - 34), window.innerHeight - 34) - 6
  let top = pos.top - barHeight - 8
  if (top < minTop) {
    const below = (pos.bottom ?? (pos.top + 24)) + 8
    top = below + barHeight <= maxBottom ? below : Math.max(minTop, Math.min(maxBottom - barHeight, below))
  }
  const half = barWidth / 2
  const left = Math.max(12 + half, Math.min(window.innerWidth - 12 - half, pos.left))
  const currentColor = editor.getAttributes('textStyle').color || ''

  return (
    <div
      ref={wrapRef}
      className="bubble-wrap"
      style={{ top, left, transform: 'translateX(-50%)' }}
      onMouseDown={(e) => e.preventDefault() /* 防止点击浮动条让选区消失 */}
    >
      <div className="bubble-bar">
        {/* T：段落/标题，悬停展开 */}
        <div className="bm-item" onMouseEnter={() => hoverOpen('block')} onMouseLeave={hoverClose}>
          <button className={`bm-btn${hoverMenu === 'block' ? ' open' : ''}`} title="段落样式" onClick={() => setBlock('paragraph')}>
            <span className="bm-t">T</span>
            <Icon name="chevronDown" size={10} />
          </button>
          {hoverMenu === 'block' && (
            <div className="menu bm-menu" onMouseEnter={() => hoverOpen('block')} onMouseLeave={hoverClose}>
              {BLOCK_ITEMS.map(([v, label]) => {
                const active = v === 'paragraph'
                  ? !['1', '2', '3', '4', '5', '6'].some((l) => editor.isActive('heading', { level: Number(l) }))
                  : editor.isActive('heading', { level: Number(v[1]) })
                return (
                  <button
                    key={v}
                    className={`menu-item${active ? ' active' : ''}`}
                    onClick={() => { setBlock(v); setHoverMenu(null) }}
                  >
                    <span>{label}</span>
                    {active && <span className="menu-item-check">✓</span>}
                  </button>
                )
              })}
            </div>
          )}
        </div>

        <div className="bm-sep" />
        <button className={`bm-btn${editor.isActive('bold') ? ' active' : ''}`} title="加粗 (⌘B)" onClick={() => editor.chain().focus().toggleBold().run()}>B</button>
        <button className={`bm-btn${editor.isActive('italic') ? ' active' : ''}`} title="斜体 (⌘I)" onClick={() => editor.chain().focus().toggleItalic().run()}><em>I</em></button>
        <button className={`bm-btn${editor.isActive('underline') ? ' active' : ''}`} title="下划线 (⌘U)" onClick={() => editor.chain().focus().toggleUnderline().run()}><u>U</u></button>
        <button className={`bm-btn${editor.isActive('strike') ? ' active' : ''}`} title="删除线" onClick={() => editor.chain().focus().toggleStrike().run()}><s>S</s></button>
        <div className="bm-sep" />

        {/* A：文字颜色 + 背景，悬停展开 */}
        <div className="bm-item" onMouseEnter={() => hoverOpen('color')} onMouseLeave={hoverClose}>
          <button className={`bm-btn bm-color${hoverMenu === 'color' ? ' open' : ''}`} title="文字颜色 / 高亮背景">
            A
            <span className="bm-bar" style={currentColor ? { background: currentColor, opacity: 1 } : undefined} />
            <Icon name="chevronDown" size={10} />
          </button>
          {hoverMenu === 'color' && (
            <div className="menu bm-menu bm-color-menu" onMouseEnter={() => hoverOpen('color')} onMouseLeave={hoverClose}>
              <div className="bm-label">字体颜色</div>
              <div className="bm-swatches">
                {TEXT_COLORS.map((c) => (
                  <button
                    key={c}
                    className="color-swatch"
                    style={{ background: c }}
                    title={c}
                    onClick={() => { editor.chain().focus().setColor(c).run() }}
                  />
                ))}
                <button className="color-swatch none" title="清除颜色" onClick={() => { editor.chain().focus().unsetColor().run() }} />
              </div>
              <div className="bm-label">背景颜色</div>
              <div className="bm-swatches">
                {BG_COLORS.map((c, i) => (
                  <button
                    key={i}
                    className={`color-swatch${c === 'transparent' ? ' none' : ''}`}
                    style={c === 'transparent' ? undefined : { background: c }}
                    title={c === 'transparent' ? '清除高亮' : ''}
                    onClick={() => {
                      if (c === 'transparent') editor.chain().focus().unsetHighlight().run()
                      else editor.chain().focus().toggleHighlight({ color: c }).run()
                    }}
                  />
                ))}
              </div>
              <button className="bm-reset" onClick={() => { editor.chain().focus().unsetColor().unsetHighlight().run(); setHoverMenu(null) }}>
                恢复默认
              </button>
            </div>
          )}
        </div>

        {/* 对齐，悬停展开 */}
        <div className="bm-item" onMouseEnter={() => hoverOpen('align')} onMouseLeave={hoverClose}>
          <button className={`bm-btn${hoverMenu === 'align' ? ' open' : ''}`} title="对齐">
            <Icon name="alignLeft" size={15} />
            <Icon name="chevronDown" size={10} />
          </button>
          {hoverMenu === 'align' && (
            <div className="menu bm-menu" onMouseEnter={() => hoverOpen('align')} onMouseLeave={hoverClose}>
              {[
                ['left', '左对齐', 'alignLeft'],
                ['center', '居中对齐', 'alignCenter'],
                ['right', '右对齐', 'alignRight'],
              ].map(([v, label, ic]) => (
                <button
                  key={v}
                  className={`menu-item${editor.isActive({ textAlign: v }) ? ' active' : ''}`}
                  onClick={() => { editor.chain().focus().setTextAlign(v).run(); setHoverMenu(null) }}
                >
                  <Icon name={ic} size={15} />
                  <span>{label}</span>
                  {editor.isActive({ textAlign: v }) && <span className="menu-item-check">✓</span>}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="bm-sep" />
        <button className={`bm-btn${editor.isActive('link') ? ' active' : ''}`} title="插入/编辑链接" onClick={handleLinkClick}>
          <Icon name="link" size={15} />
        </button>
        <div className="bm-sep" />
        {/* 多选区批量 AI 开关 */}
        <button
          className={`bm-btn${multiOn ? ' active' : ''}`}
          title={multiOn ? `多选区批量改写（已选 ${multiCount} 段，按 ⌘/Ctrl 继续选；点 AI 触发批量）` : '多选区批量 AI 改写：先点这个开关，再用 ⌘/Ctrl + 选区'}
          onClick={() => {
            const next = !multiOn
            setMultiOn(next)
            if (!next) {
              clearMultiSelection()
            } else {
              beginMultiSelection()
              const sel = window.getSelection()
              if (sel?.rangeCount) {
                for (let i = 0; i < sel.rangeCount; i += 1) {
                  const r = sel.getRangeAt(i).cloneRange()
                  captureMultiRange(r)
                }
              }
            }
          }}
        >
          <Icon name="checkBoxMulti" size={15} />
          {multiOn && multiCount > 0 && <span className="bm-multi-count">{multiCount}</span>}
        </button>
        {onAi && (
          <>
            <div className="bm-sep" />
            <button
              className="bm-btn bm-ai"
              title={multiOn && multiCount > 1 ? `批量 AI 改写 ${multiCount} 段` : 'AI 改写选中内容'}
              onClick={() => {
                if (multiOn && multiCount > 1) {
                  const ranges = getMultiSelectionRanges().filter((r) => !r.collapsed)
                  onMultiAi?.(ranges)
                  setMultiOn(false)
                  clearMultiSelection()
                } else {
                  onAi?.()
                }
              }}
            >
              <Icon name="sparkle" size={15} />
              {multiOn && multiCount > 1 && <span className="bm-multi-count">{multiCount}</span>}
            </button>
          </>
        )}
      </div>
    </div>
  )
}
