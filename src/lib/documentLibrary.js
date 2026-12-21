import { documentBodyToMarkdown } from './exporter.js'
import { storage } from './idb.js'
import { resolveTdocsImages } from './imageCompress.js'

const cached = new Map()
// 最近一次成功写入磁盘的「标题 + 文件夹 + 正文」签名：未变化的文档不再整篇发送给主进程，
// 避免每次保存都读取、校验并跨进程传输全部文档。启动、窗口回到前台或文件夹变化时做完整同步。
const synced = new Map()
let syncedGroups = null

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

const groupKey = (groups) => JSON.stringify(groups.map(({ id, name }) => [id, name]))

export function resetDocumentLibrarySyncState() {
  synced.clear()
  syncedGroups = null
}

export async function synchronizeDocumentLibrary(docs, groups = [], { full = false } = {}) {
  if (!window.tdocs?.syncDocumentLibrary) return { docs, groups, result: { ok: true, errors: [] } }
  try {
    const managed = docs.filter((doc) => !doc.filePath && !doc.isWelcome)
    const liveIds = new Set(managed.map((doc) => doc.id))
    for (const id of cached.keys()) if (!liveIds.has(id)) cached.delete(id)
    for (const id of synced.keys()) if (!liveIds.has(id)) synced.delete(id)
    const groupSignature = groupKey(groups)
    const complete = full || groupSignature !== syncedGroups
    const prepared = await Promise.all(managed.map(async (doc) => {
      const content = await markdownFor(doc)
      return { id: doc.id, title: doc.title, group: doc.group, content, signature: `${doc.title}\u0000${doc.group || ''}\u0000${content}` }
    }))
    const outgoing = complete ? prepared : prepared.filter((item) => synced.get(item.id) !== item.signature)
    if (!complete && !outgoing.length) return { docs, groups, result: { ok: true, errors: [], records: [] } }
    const signatures = new Map(outgoing.map((item) => [item.id, item.signature]))
    const result = await window.tdocs.syncDocumentLibrary(
      outgoing.map(({ id, title, group, content }) => ({ id, title, group, content })),
      groups.map(({ id, name }) => ({ id, name })),
    )
    const records = new Map(result.records.map((record) => [record.id, record]))
    for (const id of signatures.keys()) {
      // 只有成功写入的文档才算已同步；失败的下次继续发送。
      const record = records.get(id)
      if (record) synced.set(id, signatures.get(id))
      else synced.delete(id)
    }
    if (Array.isArray(result.groups)) syncedGroups = groupSignature
    const folders = new Map((result.groups || []).map((group) => [group.id, group.name]))
    return { result, groups: groups.map((group) => ({ ...group, name: folders.get(group.id) || group.name })), docs: docs.map((doc) => {
      const file = records.get(doc.id)
      if (!file) return doc
      // 磁盘版本号由主进程索引维护，渲染层不使用；不再写入文档记录，避免每次保存都重写整份集合。
      const { libraryRevision: _unused, ...rest } = doc
      return { ...rest, title: file.title, libraryPath: file.filePath }
    }) }
  } catch (error) {
    return { docs, groups, result: { ok: false, errors: [{ error: error.message }] } }
  }
}
