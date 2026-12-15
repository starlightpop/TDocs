import { DOMSerializer } from '@tiptap/pm/model'
import { chapterRange } from './headings.js'
import { documentBodyToMarkdown } from './exporter.js'

/** Serialize the chapter model, excluding editor controls and decorations. */
export function chapterClipboardContent(editor, index) {
  const { from, to } = chapterRange(editor, index)
  const { doc, schema } = editor.state
  const wrapper = document.createElement('div')
  wrapper.append(DOMSerializer.fromSchema(schema).serializeFragment(doc.slice(from, to, true).content))
  const html = wrapper.innerHTML
  const text = documentBodyToMarkdown(html, { library: true, preserveImages: true, chapter: true }).trimEnd()
  return { text, html }
}
