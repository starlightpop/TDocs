// 通用右键/上下文菜单（支持 hover 展开子菜单、边界自适应防裁切、不抢编辑器选区焦点）
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

export default function ContextMenu({ x, y, items, onClose }) {
  const ref = useRef(null)
  const [subIdx, setSubIdx] = useState(-1)
  const [coords, setCoords] = useState(() => {
    const estHeight = items.length * 34 + 16
    return {
      top: Math.max(8, Math.min(y, window.innerHeight - estHeight - 8)),
      left: Math.max(8, Math.min(x, window.innerWidth - 220)),
      flipSub: x + 400 > window.innerWidth,
    }
  })
  const closeTimer = useRef(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const left = Math.max(8, Math.min(x, window.innerWidth - rect.width - 8))
    const top = Math.max(8, Math.min(y, window.innerHeight - rect.height - 8))
    const flipSub = left + rect.width + 190 > window.innerWidth
    setCoords({ top, left, flipSub })
  }, [x, y, items.length])

  useEffect(() => {
    const close = () => onClose()
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    const onScroll = (e) => {
      if (ref.current?.contains(e.target)) return
      onClose()
    }
    const t = setTimeout(() => {
      window.addEventListener('click', close)
      window.addEventListener('contextmenu', close)
      window.addEventListener('blur', close)
      window.addEventListener('keydown', onKey)
      window.addEventListener('scroll', onScroll, true)
    }, 0)
    return () => {
      clearTimeout(t)
      clearTimeout(closeTimer.current)
      window.removeEventListener('click', close)
      window.removeEventListener('contextmenu', close)
      window.removeEventListener('blur', close)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [onClose])

  // 防抖：离开主菜单进入子菜单不关闭
  const openSub = (i) => {
    clearTimeout(closeTimer.current)
    setSubIdx(i)
  }
  const scheduleClose = () => {
    clearTimeout(closeTimer.current)
    closeTimer.current = setTimeout(() => setSubIdx(-1), 160)
  }

  const style = {
    position: 'fixed',
    top: coords.top,
    left: coords.left,
    zIndex: 600,
  }

  return (
    <div
      className="menu context-menu"
      style={style}
      ref={ref}
      onMouseDown={(e) => e.preventDefault() /* 保持编辑器选区和焦点，确保“复制/剪切”有效 */}
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((item, i) =>
        item.sep ? (
          <div key={i} className="menu-sep" />
        ) : (
          <div
            key={i}
            className={`ctx-item${item.danger ? ' danger' : ''}${item.disabled ? ' disabled' : ''}`}
            onMouseEnter={() => (item.submenu ? openSub(i) : setSubIdx(-1))}
            onMouseLeave={scheduleClose}
          >
            <button
              className="menu-item"
              disabled={item.disabled}
              onClick={(event) => {
                if (item.disabled) return
                if (item.submenu) { event.stopPropagation(); openSub(i); return }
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
                onMouseEnter={() => openSub(i)}
                onMouseLeave={scheduleClose}
              >
                {item.submenu.length === 0 ? (
                  <div className="ctx-submenu-empty">暂无文件夹</div>
                ) : (
                  item.submenu.map((s, j) =>
                    s.sep ? (
                      <div key={j} className="menu-sep" />
                    ) : (
                      <button
                        key={j}
                        className={`menu-item${s.danger ? ' danger' : ''}`}
                        onClick={() => { s.action?.(); onClose() }}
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
