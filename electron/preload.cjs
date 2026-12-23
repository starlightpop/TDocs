// TDocs preload：向渲染进程安全暴露桌面能力（IPC）
const { contextBridge, ipcRenderer, webUtils } = require('electron')

contextBridge.exposeInMainWorld('tdocs', {
  getSystemTheme: () => ipcRenderer.invoke('system-theme'),
  onSystemTheme: (callback) => {
    const listener = (_event, dark) => callback(Boolean(dark))
    ipcRenderer.on('system-theme-changed', listener)
    return () => ipcRenderer.removeListener('system-theme-changed', listener)
  },
  // 文件拖出窗口：写临时文件并交给系统拖拽
  dragExport: (payload) => ipcRenderer.invoke('drag-export', payload),
  // 导出 PDF：主进程渲染后返回 PDF 字节
  exportPdf: (payload) => ipcRenderer.invoke('export-pdf', payload),
  // File objects cross the isolated bridge; only preload resolves their OS paths.
  openFiles: () => ipcRenderer.invoke('open-files'),
  openDroppedFiles: (files) => ipcRenderer.invoke('open-dropped-files', files.map((file) => webUtils.getPathForFile(file)).filter(Boolean)),
  refreshFile: (filePath) => ipcRenderer.invoke('refresh-file', filePath),
  confirmFileReload: () => ipcRenderer.invoke('confirm-file-reload'),
  saveMarkdownFile: (payload) => ipcRenderer.invoke('save-markdown-file', payload),
  saveMarkdownAs: (payload) => ipcRenderer.invoke('save-markdown-as', payload),
  revealFile: (filePath) => ipcRenderer.invoke('reveal-document-file', filePath),
  openDataFolder: () => ipcRenderer.invoke('open-data-folder'),
  syncDocumentLibrary: (documents, groups) => ipcRenderer.invoke('sync-document-library', documents, groups),
  openLibraryGroup: (id) => ipcRenderer.invoke('open-library-group', id),
  readLibraryDocument: (id) => ipcRenderer.invoke('read-library-document', id),
  removeLibraryDocument: (id) => ipcRenderer.invoke('remove-library-document', id),
  revealLibraryDocument: (id) => ipcRenderer.invoke('reveal-library-document', id),
  takeFileEvents: () => ipcRenderer.invoke('take-file-events'),
  onFileEvents: (callback) => {
    const listener = () => callback()
    ipcRenderer.on('file-events-pending', listener)
    return () => ipcRenderer.removeListener('file-events-pending', listener)
  },
  // 在独立本地进程中运行当前代码块，返回 stdout / stderr / exitCode。
  runCode: (payload) => ipcRenderer.invoke('run-code', payload),
  readClipboardText: () => ipcRenderer.invoke('clipboard-read-text'),
  readClipboardHTML: () => ipcRenderer.invoke('clipboard-read-html'),
  readClipboardImage: () => ipcRenderer.invoke('clipboard-read-image'),
  writeClipboard: (payload) => ipcRenderer.invoke('clipboard-write', payload),
  // 自更新
  updateCheck: () => ipcRenderer.invoke('update-check'),
  updateDownload: () => ipcRenderer.invoke('update-download'),
  updateApply: (filePath) => ipcRenderer.invoke('update-apply', filePath),
  onUpdateProgress: (callback) => {
    const listener = (_event, payload) => callback?.(payload)
    ipcRenderer.on('update-progress', listener)
    return () => ipcRenderer.removeListener('update-progress', listener)
  },
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  toggleMaximize: () => ipcRenderer.invoke('toggle-maximize'),
})
