// 大纲：从编辑器中提取标题列表（含文档位置 pos），支持按索引跳转与批量修改级别

export function extractHeadings(editor) {
  if (!editor?.state) return []
  const result = []
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'heading' && node.textContent.trim()) {
      result.push({ level: node.attrs.level || 1, text: node.textContent.trim(), pos })
    }
  })
  return result
}

// 从非活动文档的 HTML 提取非空标题列表（使用惰性 DOMParser，供侧栏多文档展开与分屏跳章使用）
export function extractHeadingsFromHtml(html = '') {
  const raw = String(html || '')
  if (!raw || !/<h[1-6]\b/i.test(raw)) return []
  if (typeof DOMParser === 'undefined') {
    const out = []
    const re = /<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi
    let m
    while ((m = re.exec(raw))) {
      const text = m[2].replace(/<[^>]+>/g, '').trim()
      if (text) out.push({ level: Number(m[1]), text })
    }
    return out
  }
  const doc = new DOMParser().parseFromString(raw, 'text/html')
  const out = []
  for (const el of doc.body.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
    const text = (el.textContent || '').trim()
    if (text) out.push({ level: Number(el.tagName[1]) || 1, text })
  }
  return out
}

/** 大纲与跳转使用同一份非空标题列表，避免空标题导致位置错位。 */
export function scrollToHeadingByIndex(editor, index) {
  const heading = extractHeadings(editor)[index]
  const el = heading && editor?.view?.nodeDOM(heading.pos)
  if (!el) return

  editor.commands.setTextSelection(heading.pos + 1)
  // ProseMirror focuses without scrolling; the chapter scroll below owns the viewport.
  editor.view.focus()

  const canvas = el.closest('.canvas') || document.querySelector('.canvas')
  if (canvas) {
    const canvasRect = canvas.getBoundingClientRect()
    const elementRect = el.getBoundingClientRect()
    const targetTop = Math.max(0, canvas.scrollTop + elementRect.top - canvasRect.top - 20)
    const distance = Math.abs(targetTop - canvas.scrollTop)
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    // 远距离跨章跳转（>1.5 屏）直接瞬移定位，避免长文档平滑滚动拖慢渲染和高亮漂移
    if (reduced || distance > canvas.clientHeight * 1.5) canvas.scrollTo({ top: targetTop, behavior: 'auto' })
    else canvas.scrollTo({ top: targetTop, behavior: 'smooth' })
  } else {
    el.scrollIntoView({ behavior: 'auto', block: 'start' })
  }

}

/**
 * 批量设置标题级别
 * level: 1/2/3 → 设为对应标题；null → 转为正文段落
 */
export function setHeadingsLevel(editor, indexes, level) {
  if (!editor || !indexes?.length) return
  const { state, view } = editor
  // 与 extractHeadings 保持同一份非空标题索引，避免空标题导致批量改级别错位
  const targets = []
  state.doc.descendants((node, pos) => {
    if (node.type.name === 'heading' && node.textContent.trim()) targets.push({ pos, node })
  })
  let tr = state.tr
  for (const i of indexes) {
    const t = targets[i]
    if (!t) continue
    if (level) {
      tr = tr.setNodeMarkup(t.pos, state.schema.nodes.heading, { ...t.node.attrs, level })
    } else {
      tr = tr.setNodeMarkup(t.pos, state.schema.nodes.paragraph, {})
    }
  }
  view.dispatch(tr.scrollIntoView())
}

/** Plain chapter text, including nested sections, without changing selection. */
export function chapterRange(editor, index) {
  if (!editor?.state?.doc) throw new Error('文档尚未加载')
  const headings = extractHeadings(editor)
  const heading = headings[index]
  if (!heading) throw new Error('标题已发生变化，请重新选择')
  const next = headings.slice(index + 1).find(item => item.level <= heading.level)
  return { from: heading.pos, to: next?.pos ?? editor.state.doc.content.size }
}

export function chapterText(editor, index) {
  const { from, to } = chapterRange(editor, index)
  return editor.state.doc.textBetween(from, to, '\n\n', node =>
    node.type.name === 'hardBreak' ? '\n' : node.attrs.alt || '')
}
