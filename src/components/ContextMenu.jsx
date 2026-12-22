// 通用右键 / 三点操作菜单：
// - 捕获阶段监听外部 pointerdown，避免被导出/设置/工具栏的 stopPropagation 吞掉导致关不掉
// - 点击菜单自身空白、分隔线或已禁用项不误关
// - 点击原触发按钮（如 ...）交由触发按钮切换开关，不出现“关了又开”
// - 过滤触控板微小惯性滚动（<16px），真正滚动时才自动关闭
// - 支持方向键 ↑/↓ 选择、Enter 确认、Esc 关闭
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

export default function ContextMenu({ x, y, items, anchorEl = null, onClose }) {
  const ref = useRef(null)
  const [subIdx, setSubIdx] = useState(-1)
  const [focusIdx, setFocusIdx] = useState(-1)
  const [coords, setCoords] = useState(() => {
    const estHeight = items.length * 34 + 16
    return {
      top: Math.max(8, Math.min(y, window.innerHeight - estHeight - 8)),
      left: Math.max(8, Math.min(x, window.innerWidth - 220)),
      flipSub: x + 400 > window.innerWidth,
    }
  })
  const closeTimer = useRef(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  const interactiveIndexes = useMemo(
    () => items.map((item, idx) => (!item.sep && !item.disabled ? idx : -1)).filter((idx) => idx >= 0),
    [items],
  )

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    let left = x
    let top = y
    if (anchorEl && anchorEl.isConnected) {
      const aRect = anchorEl.getBoundingClientRect()
      // 优先贴在触发按钮下方；下方空间不足时翻转到按钮上方，绝不遮盖触发按钮本身
      if (aRect.bottom + 4 + rect.height <= window.innerHeight - 8) {
        top = aRect.bottom + 4
      } else if (aRect.top - 4 - rect.height >= 8) {
        top = aRect.top - 4 - rect.height
      } else {
        top = Math.max(8, window.innerHeight - rect.height - 8)
      }
      left = Math.max(8, Math.min(aRect.left, window.innerWidth - rect.width - 8))
    } else {
      left = Math.max(8, Math.min(x, window.innerWidth - rect.width - 8))
      top = Math.max(8, Math.min(y, window.innerHeight - rect.height - 8))
    }
    const flipSub = left + rect.width + 190 > window.innerWidth
    setCoords({ top, left, flipSub })
  }, [x, y, items.length, anchorEl])

  useEffect(() => {
    const scrollOrigins = new WeakMap()
    const onPointerDown = (e) => {
      if (ref.current?.contains(e.target)) return
      // 点击同一个触发按钮（如 ...）时，让按钮自身 onClick 负责收起，避免先关后又立刻重开
      if (anchorEl && anchorEl.contains(e.target)) return
      onCloseRef.current?.()
    }
    const onContextMenu = (e) => {
      if (ref.current?.contains(e.target)) return
      if (anchorEl && anchorEl.contains(e.target)) return
      onCloseRef.current?.()
    }
    const onScroll = (e) => {
      const target = e.target
      if (!target || ref.current?.contains(target)) return
      if (typeof target.scrollTop !== 'number') return
      const origin = scrollOrigins.get(target)
      if (!origin) {
        scrollOrigins.set(target, { top: target.scrollTop, left: target.scrollLeft || 0 })
        return
      }
      const delta = Math.abs(target.scrollTop - origin.top) + Math.abs((target.scrollLeft || 0) - origin.left)
      if (delta >= 16) onCloseRef.current?.()
    }
    const onBlur = () => onCloseRef.current?.()
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onCloseRef.current?.()
        return
      }
      if (!interactiveIndexes.length) return
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        e.stopPropagation()
        setFocusIdx((cur) => {
          const pos = interactiveIndexes.indexOf(cur)
          const step = e.key === 'ArrowDown' ? 1 : -1
          const next = pos < 0 ? (step > 0 ? 0 : interactiveIndexes.length - 1) : (pos + step + interactiveIndexes.length) % interactiveIndexes.length
          return interactiveIndexes[next]
        })
      } else if (e.key === 'Enter' && focusIdx >= 0) {
        const item = items[focusIdx]
        if (item && !item.disabled) {
          e.preventDefault()
          e.stopPropagation()
          if (item.submenu) openSub(focusIdx)
          else { item.action?.(); onCloseRef.current?.() }
        }
      }
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('contextmenu', onContextMenu, true)
    window.addEventListener('blur', onBlur)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      clearTimeout(closeTimer.current)
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('contextmenu', onContextMenu, true)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [anchorEl, interactiveIndexes, focusIdx, items])

  // 防抖：离开主菜单进入子菜单不关闭
  const openSub = (i) => {
    clearTimeout(closeTimer.current)
    setSubIdx(i)
  }
  const scheduleClose = () => {
    clearTimeout(closeTimer.current)
    closeTimer.current = setTimeout(() => setSubIdx(-1), 200)
  }

  const style = {
    position: 'fixed',
    top: coords.top,
    left: coords.left,
    zIndex: 1300,
  }

  return (
    <div
      className="menu context-menu"
      role="menu"
      style={style}
      ref={ref}
      onMouseDown={(e) => e.preventDefault() /* 保持编辑器选区和焦点，确保“复制/剪切”有效 */}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((item, i) =>
        item.sep ? (
          <div key={i} className="menu-sep" role="separator" />
        ) : (
          <div
            key={i}
            className={`ctx-item${item.danger ? ' danger' : ''}${item.disabled ? ' disabled' : ''}${focusIdx === i ? ' focused' : ''}`}
            onMouseEnter={() => { setFocusIdx(i); item.submenu ? openSub(i) : setSubIdx(-1) }}
            onMouseLeave={scheduleClose}
          >
            <button
              type="button"
              className={`menu-item${focusIdx === i ? ' focused' : ''}`}
              disabled={item.disabled}
              onClick={(event) => {
                event.stopPropagation()
                if (item.disabled) return
                if (item.submenu) { openSub(i); return }
                item.action?.()
                onClose()
              }}
            >
              {item.icon ? item.icon : <span className="menu-item-spacer" />}
              <span>{item.label}</span>
              {item.shortcut && <span className="menu-item-shortcut">{item.shortcut}</span>}
              {item.submenu && <span className="menu-item-arrow"><IconChevron /></span>}
            </button>
            {item.submenu && subIdx === i && (
              <div
                className={`menu ctx-submenu${coords.flipSub ? ' ctx-submenu-left' : ''}`}
                role="menu"
                onMouseEnter={() => openSub(i)}
                onMouseLeave={scheduleClose}
              >
                {item.submenu.length === 0 ? (
                  <div className="ctx-submenu-empty">暂无文件夹</div>
                ) : (
                  item.submenu.map((s, j) =>
                    s.sep ? (
                      <div key={j} className="menu-sep" role="separator" />
                    ) : (
                      <button
                        type="button"
                        key={j}
                        className={`menu-item${s.danger ? ' danger' : ''}`}
                        onClick={(event) => { event.stopPropagation(); s.action?.(); onClose() }}
                      >
                        {s.icon ? s.icon : <span className="menu-item-spacer" />}
                        <span>{s.label}</span>
                      </button>
                    ),
                  )
                )}
              </div>
            )}
          </div>
        ),
      )}
    </div>
  )
}

function IconChevron() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" width="12" height="12">
      <path d="m9 6 6 6-6 6" />
    </svg>
  )
}
