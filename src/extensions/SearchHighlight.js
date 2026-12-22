import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

export const searchHighlightKey = new PluginKey('tdocsSearchHighlight')

// 大文档搜索高频字（如“他”“的”）可能命中上万处；
// 仅围绕当前命中位置渲染窗口内的 Decoration，既保证肉眼可见范围全高亮，又避免卡死编辑器。
const MAX_RENDERED_HIGHLIGHTS = 400

function selectVisibleMatches(matches, activeIndex) {
  if (!matches.length) return []
  if (matches.length <= MAX_RENDERED_HIGHLIGHTS) {
    return matches.map((match, index) => ({ match, isActive: index === activeIndex }))
  }
  const center = activeIndex >= 0 && activeIndex < matches.length ? activeIndex : 0
  const half = Math.floor(MAX_RENDERED_HIGHLIGHTS / 2)
  let start = Math.max(0, center - half)
  const end = Math.min(matches.length, start + MAX_RENDERED_HIGHLIGHTS)
  start = Math.max(0, end - MAX_RENDERED_HIGHLIGHTS)
  const out = []
  for (let i = start; i < end; i += 1) {
    out.push({ match: matches[i], isActive: i === activeIndex })
  }
  return out
}

export const SearchHighlightExtension = Extension.create({
  name: 'tdocsSearchHighlight',
  addProseMirrorPlugins() {
    return [new Plugin({
      key: searchHighlightKey,
      state: {
        init: () => DecorationSet.empty,
        apply(tr, current) {
          const meta = tr.getMeta(searchHighlightKey)
          if (meta) {
            const visible = selectVisibleMatches(meta.matches || [], meta.activeIndex ?? -1)
            const decorations = visible.map(({ match, isActive }) => Decoration.inline(
              match.from,
              match.to,
              { class: isActive ? 'search-match search-match-active' : 'search-match' },
            ))
            return DecorationSet.create(tr.doc, decorations)
          }
          return current.map(tr.mapping, tr.doc)
        },
      },
      props: {
        decorations(state) { return searchHighlightKey.getState(state) },
      },
    })]
  },
})

export function setSearchHighlights(editor, matches = [], activeIndex = -1) {
  if (!editor || editor.isDestroyed) return
  editor.view.dispatch(editor.state.tr.setMeta(searchHighlightKey, { matches, activeIndex }))
}
