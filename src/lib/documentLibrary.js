import { documentBodyToMarkdown } from './exporter.js'
import { storage } from './idb.js'
import { resolveTdocsImages } from './imageCompress.js'

const cached = new Map()
async function markdownFor(doc) {
  const previous = cached.get(doc.id)
  if (previous?.html === doc.content && !doc.content.includes('tdocs://img/')) return previous.markdown
  const images = new Map()
  for (const match of doc.content.matchAll(/tdocs:\/\/img\/([^"\s>]+)/g)) {
    const image = await storage().getImage(match[1])
    if (!image?.blob) throw new Error(`「${doc.title}」的图片暂时无法读取，未写入不完整的文件。`)
    images.set(match[1], await new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(image.blob)
    }))
  }
  const html = resolveTdocsImages(doc.content, (id) => images.get(id))
  const markdown = documentBodyToMarkdown(html, { preserveImages: true, library: true })
  cached.set(doc.id, { html: doc.content, markdown })
  return markdown
}

export async function synchronizeDocumentLibrary(docs, groups = []) {
  if (!window.tdocs?.syncDocumentLibrary) return { docs, groups, result: { ok: true, errors: [] } }
  try {
    const managed = docs.filter((doc) => !doc.filePath && !doc.isWelcome)
    const liveIds = new Set(managed.map((doc) => doc.id))
    for (const id of cached.keys()) if (!liveIds.has(id)) cached.delete(id)
    const snapshot = await Promise.all(managed.map(async (doc) => ({ id: doc.id, title: doc.title, group: doc.group, content: await markdownFor(doc) })))
    const result = await window.tdocs.syncDocumentLibrary(snapshot, groups.map(({ id, name }) => ({ id, name })))
    const records = new Map(result.records.map((record) => [record.id, record]))
    const folders = new Map((result.groups || []).map((group) => [group.id, group.name]))
    return { result, groups: groups.map((group) => ({ ...group, name: folders.get(group.id) || group.name })), docs: docs.map((doc) => {
      const file = records.get(doc.id)
      return file ? { ...doc, title: file.title, libraryPath: file.filePath, libraryRevision: file.revision } : doc
    }) }
  } catch (error) {
    return { docs, groups, result: { ok: false, errors: [{ error: error.message }] } }
  }
}
