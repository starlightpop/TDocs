// 应用内链接编辑弹窗：替代 Electron 不支持的 window.prompt()
import { useEffect, useRef, useState } from 'react'

function normalizeHref(raw) {
  const trimmed = String(raw || '').trim()
  if (!trimmed) return ''
  if (/^(javascript|vbscript|data):/i.test(trimmed)) return ''
  if (/^[a-z][a-z\d+.-]*:/i.test(trimmed)) return trimmed
  if (/^mailto:/i.test(trimmed)) return trimmed
  return `https://${trimmed}`
}

export default function LinkDialog({ initialUrl = '', hasExisting = false, onSubmit, onRemove, onClose }) {
  const [url, setUrl] = useState(initialUrl || '')
  const [error, setError] = useState('')
  const inputRef = useRef(null)

  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [])

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose?.() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const submit = (e) => {
    e?.preventDefault?.()
    if (!url.trim()) {
      if (hasExisting) { onRemove?.(); onClose?.(); return }
      setError('请输入链接地址')
      return
    }
    const href = normalizeHref(url)
    if (!href) {
      setError('不支持该链接协议，请使用 https:// 或 http:// 开头')
      return
    }
    onSubmit?.(href)
    onClose?.()
  }

  return (
    <div className="modal-mask" onMouseDown={onClose}>
      <form className="modal link-modal" role="dialog" aria-modal="true" aria-label={hasExisting ? '编辑链接' : '插入链接'}
        onMouseDown={(e) => e.stopPropagation()} onSubmit={submit}>
        <h3>{hasExisting ? '编辑链接' : '插入链接'}</h3>
        <input
          ref={inputRef}
          className="link-modal-input"
          type="text"
          value={url}
          placeholder="https://example.com"
          aria-label="链接地址"
          onChange={(e) => { setUrl(e.target.value); setError('') }}
          onKeyDown={(e) => {
            if (e.isComposing || e.nativeEvent?.isComposing) return
            if (e.key === 'Escape') { e.preventDefault(); onClose?.() }
          }}
        />
        {error && <div className="link-modal-error" role="alert">{error}</div>}
        <div className="modal-actions">
          {hasExisting && (
            <button type="button" className="btn btn-danger-outline" style={{ marginRight: 'auto' }}
              onClick={() => { onRemove?.(); onClose?.() }}>
              移除链接
            </button>
          )}
          <button type="button" className="btn" onClick={onClose}>取消</button>
          <button type="submit" className="btn btn-primary">确定</button>
        </div>
      </form>
    </div>
  )
}
