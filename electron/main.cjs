// TDocs 桌面端主进程（Electron）
const { app, BrowserWindow, Menu, shell, ipcMain, dialog, clipboard, systemPreferences, nativeTheme } = require('electron')
const fs = require('fs')
const path = require('path')
const { runCode } = require('./code-runner.cjs')
const { checkForUpdates, downloadUpdate, applyMacUpdate, applyWinUpdate } = require('./updater.cjs')
const { DocumentFiles, userError, supported, markdown, digest } = require('./document-files.cjs')
const { DocumentLibrary } = require('./document-library.cjs')

// 测试/开发隔离：--tdocs-test 或 TDOCS_USER_DATA 时使用独立数据目录，
// localStorage / IndexedDB 与正式版完全隔离——自动化测试绝不触碰真实文档。
// 必须在 app ready 之前调用。
if (process.argv.includes('--tdocs-test') || process.env.TDOCS_USER_DATA) {
  const testData = process.env.TDOCS_USER_DATA
    ? path.resolve(process.env.TDOCS_USER_DATA)
    : path.join(app.getPath('temp'), 'tdocs-test-data')
  app.setPath('userData', testData)
  console.log('[tdocs-test] 独立数据目录:', testData)
}

const isMac = process.platform === 'darwin'
const mainWindows = new Set()
const documentFiles = new DocumentFiles(path.join(app.getPath('userData'), 'opened-files.json'))
function canonicalDirectory(target) {
  const remaining = []
  while (!fs.existsSync(target)) { remaining.unshift(path.basename(target)); target = path.dirname(target) }
  return path.join(fs.realpathSync(target), ...remaining)
}
const libraryDirectory = canonicalDirectory(path.join(
  process.argv.includes('--tdocs-test') || process.env.TDOCS_USER_DATA ? app.getPath('userData') : app.getPath('documents'),
  process.argv.includes('--tdocs-test') || process.env.TDOCS_USER_DATA ? 'Documents' : 'TDocs',
))
const documentLibrary = new DocumentLibrary({ directory: libraryDirectory,
  indexPath: path.join(app.getPath('userData'), 'document-library.json'), files: documentFiles,
  trash: (file) => shell.trashItem(file),
})
const openDocumentPaths = async (paths) => documentLibrary.identify(await documentFiles.open(paths))
const pendingFileEvents = []
function focusDocumentWindow() {
  if (!app.isReady()) return
  if (mainWindows.size === 0) createWindow()
  const win = [...mainWindows][0]
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
  return win
}
function queueFileEvent(event) {
  pendingFileEvents.push(event)
  const win = focusDocumentWindow()
  if (win) win.webContents.send('file-events-pending')
}
// macOS delivers this event before ready when a document launches the app.
app.on('open-file', (event, filePath) => {
  event.preventDefault()
  queueFileEvent({ kind: 'paths', paths: [filePath] })
})
const argumentFiles = (argv) => argv.filter((arg) => typeof arg === 'string' && path.isAbsolute(arg) && supported.test(arg))
const initialFiles = argumentFiles(process.argv.slice(1))
if (initialFiles.length) pendingFileEvents.push({ kind: 'paths', paths: initialFiles })
const gotLock = app.requestSingleInstanceLock()
if (!gotLock) app.quit()
app.on('second-instance', (_event, argv) => {
  const paths = argumentFiles(argv)
  if (paths.length) queueFileEvent({ kind: 'paths', paths })
  else focusDocumentWindow()
})

function logLifecycle(message) {
  try {
    const file = path.join(app.getPath('userData'), 'stability.log')
    if (fs.existsSync(file) && fs.statSync(file).size > 256 * 1024) fs.renameSync(file, file + '.previous')
    fs.appendFileSync(file, `${new Date().toISOString()} ${message}\n`)
  } catch { /* A full disk must not crash the app. */ }
}


/** 导出用完整 HTML 文档（带基础排版样式） */
function buildHtmlDoc(title, html) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>${String(title).replace(/[<>&"]/g, '')}</title>
<style>
  body{max-width:820px;margin:40px auto;padding:0 24px;font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;line-height:1.75;color:#1c1e21}
  h1,h2,h3{line-height:1.3}
  img{max-width:100%}
  pre{background:#f1f3f6;padding:14px;border-radius:8px;overflow-x:auto}
  blockquote{border-left:3px solid #4f6ef7;margin-left:0;padding-left:16px;color:#555}
  table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:6px 10px}
</style>
</head>
<body>
<h1>${String(title).replace(/[<>&"]/g, '')}</h1>
${html}
</body>
</html>`
}

function createWindow() {
  const win = new BrowserWindow({
    name: 'main',
    width: 1280,
    height: 860,
    minWidth: 900,
    minHeight: 600,
    // 仅 macOS 隐藏原生标题栏（保留左上角红绿灯），Windows/Linux 用系统默认标题栏
    ...(isMac
      ? {
          titleBarStyle: 'hiddenInset',
          // 红绿灯垂直居中于顶栏（topbar 高 56，中心 28；默认位置偏上）
          trafficLightPosition: { x: 16, y: 20 },
        }
      : {}),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#16191f' : '#f5f6f8',
    windowStatePersistence: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  })

  mainWindows.add(win)
  win.on('closed', () => mainWindows.delete(win))
  win.once('ready-to-show', () => win.show())
  win.webContents.on('will-prevent-unload', () => {
    dialog.showMessageBox(win, {
      type: 'warning', title: '文档尚未保存',
      message: '还有内容未保存，请等待保存完成，或返回文档重试保存。',
      buttons: ['返回文档'],
    }).catch(() => {})
  })
  let recovering = false
  win.webContents.on('render-process-gone', async (_event, details) => {
    logLifecycle(`renderer-gone reason=${details.reason} exitCode=${details.exitCode}`)
    if (details.reason === 'clean-exit' || recovering || win.isDestroyed()) return
    recovering = true
    try {
      const result = await dialog.showMessageBox(win, {
        type: 'error', title: '恢复文档窗口',
        message: '文档窗口意外停止。重新打开将读取已保存的本地文档。',
        buttons: ['重新打开', '稍后处理'], defaultId: 0, cancelId: 1,
      })
      if (result.response === 0 && !win.isDestroyed()) win.reload()
    } catch (error) {
      logLifecycle(`recovery-dialog-failed code=${error.code || 'unknown'}`)
    } finally { recovering = false }
  })
  win.on('unresponsive', () => logLifecycle('window-unresponsive'))
  win.webContents.on('did-fail-load', (_event, code, _description, _url, isMainFrame) => {
    if (isMainFrame) logLifecycle(`main-load-failed code=${code}`)
  })
  // 调试：将渲染进程 console / 错误 / 失败请求转发到主进程 stderr 和文件，
  // 启动时设置 TDOCS_DEBUG=1 即可生效。不影响生产用户。
  if (process.env.TDOCS_DEBUG) {
    const logFile = path.join(app.getPath('temp'), 'tdocs-debug.log')
    try { fs.unlinkSync(logFile) } catch { /* ignore */ }
    const append = (line) => {
      try { fs.appendFileSync(logFile, line + '\n') } catch { /* ignore */ }
      process.stderr.write(line + '\n')
    }
    append(`[startup] TDocs ${app.getVersion()} pid=${process.pid} electron=${process.versions.electron} platform=${process.platform}`)
    win.webContents.on('console-message', (_event, { level, message, lineNumber: line, sourceId }) => {
      const tag = ['VERBOSE', 'INFO', 'WARN', 'ERROR'][level] || 'LOG'
      append(`[renderer:${tag}] ${message} (${sourceId}:${line})`)
    })
    win.webContents.on('render-process-gone', (_event, details) => {
      append(`[renderer:gone] reason=${details.reason}`)
    })
    append(`[startup] log file: ${logFile}`)
  }
  // 标记平台，供 CSS 针对 macOS 隐藏标题栏布局做适配（红绿灯避让 / 拖动区域）
  win.webContents.on('did-finish-load', () => {
    if (isMac) {
      win.webContents.executeJavaScript(`document.documentElement.classList.add('platform-mac')`).catch(() => {})
    }
  })
  win.loadFile(path.join(__dirname, '../dist/index.html')).catch((error) => logLifecycle(`load-error code=${error.code || 'unknown'}`))

  // 外部链接用系统浏览器打开
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url).catch(() => {})
    return { action: 'deny' }
  })

  win.webContents.on('will-navigate', (event) => event.preventDefault())

  // 编辑器使用应用内中文菜单；普通输入框使用中文原生菜单。
  win.webContents.on('context-menu', async (_event, params) => {
    const inEditor = await win.webContents.executeJavaScript(
      `Boolean(document.elementFromPoint(${params.x}, ${params.y})?.closest('.editor-content'))`,
      true,
    ).catch(() => false)
    if (inEditor) return
    if (!params.isEditable && !params.selectionText) return
    const template = []
    if (params.misspelledWord) {
      for (const suggestion of (params.dictionarySuggestions || []).slice(0, 5)) {
        template.push({ label: suggestion, click: () => win.webContents.replaceMisspelling(suggestion) })
      }
      if ((params.dictionarySuggestions || []).length) template.push({ type: 'separator' })
      template.push({ label: '添加到词典', click: () => win.webContents.session.addWordToSpellCheckerDictionary(params.misspelledWord) })
      template.push({ type: 'separator' })
    }
    if (params.isEditable) {
      template.push(
        { label: '撤销', enabled: params.editFlags.canUndo, click: () => win.webContents.undo() },
        { label: '重做', enabled: params.editFlags.canRedo, click: () => win.webContents.redo() },
        { type: 'separator' },
        { label: '剪切', enabled: params.editFlags.canCut, click: () => win.webContents.cut() },
        { label: '复制', enabled: params.editFlags.canCopy, click: () => win.webContents.copy() },
        { label: '粘贴', enabled: params.editFlags.canPaste, click: () => win.webContents.paste() },
        { label: '粘贴并匹配样式', enabled: params.editFlags.canPaste, click: () => win.webContents.pasteAndMatchStyle() },
        { label: '删除', enabled: params.editFlags.canDelete, click: () => win.webContents.delete() },
        { type: 'separator' },
        { label: '全选', enabled: params.editFlags.canSelectAll, click: () => win.webContents.selectAll() },
      )
    } else {
      template.push({ label: '复制', click: () => win.webContents.copy() }, { type: 'separator' }, { label: '全选', click: () => win.webContents.selectAll() })
    }
    Menu.buildFromTemplate(template).popup({ window: win })
  })
}

// ---------- IPC：拖出导出 + PDF ----------
function registerIpc() {
  ipcMain.handle('system-theme', () => nativeTheme.shouldUseDarkColors)
  nativeTheme.on('updated', () => {
    for (const win of mainWindows) {
      if (!win.isDestroyed()) win.webContents.send('system-theme-changed', nativeTheme.shouldUseDarkColors)
    }
  })
  ipcMain.handle('run-code', async (_event, payload) => runCode(payload))
  ipcMain.handle('clipboard-read-text', () => clipboard.readText())
  ipcMain.handle('clipboard-read-html', async () => {
    try {
      if (typeof clipboard.read === 'function') {
        for (const item of await clipboard.read()) {
          if (item.types.includes('text/html')) return (await item.getType('text/html')).text()
        }
      }
    } catch { /* 回退到同步 readHTML */ }
    try {
      return clipboard.readHTML() || ''
    } catch {
      return ''
    }
  })
  ipcMain.handle('clipboard-read-image', () => {
    try {
      const img = clipboard.readImage()
      if (!img || img.isEmpty()) return ''
      return img.toDataURL()
    } catch {
      return ''
    }
  })
  ipcMain.handle('clipboard-write', (_event, payload = {}) => {
    try {
      const data = {}
      if (typeof payload.text === 'string') data.text = payload.text
      if (typeof payload.html === 'string' && payload.html) data.html = payload.html
      if (Object.keys(data).length === 0) return false
      clipboard.write(data)
      return true
    } catch {
      return false
    }
  })
  // 自更新：检查 / 下载 / 应用
  ipcMain.handle('update-check', async () => {
    try {
      return await checkForUpdates()
    } catch (error) {
      return { hasUpdate: false, error: String(error?.message || error) }
    }
  })
  ipcMain.handle('update-download', async () => {
    const info = await checkForUpdates()
    if (!info.hasUpdate) return { ...info, filePath: '' }
    const filePath = await downloadUpdate(info.assetUrl, info.assetName, (percent) => {
      for (const win of BrowserWindow.getAllWindows()) {
        win.webContents.send('update-progress', { percent })
      }
    }, info.digest)
    return { ...info, filePath }
  })
  ipcMain.handle('update-apply', async (_event, filePath) => {
    if (process.platform === 'darwin') applyMacUpdate(filePath)
    else applyWinUpdate(filePath)
    // 给渲染层留出响应时间后退出，由外部脚本接管替换
    setTimeout(() => app.quit(), 300)
    return true
  })
  ipcMain.handle('toggle-maximize', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return false
    if (isMac) {
      const action = systemPreferences.getUserDefault('AppleActionOnDoubleClick', 'string')
      if (action === 'None') return win.isMaximized()
      if (action === 'Minimize') { win.minimize(); return false }
    }
    if (win.isMaximized()) win.unmaximize()
    else win.maximize()
    return win.isMaximized()
  })
  ipcMain.handle('open-external', (_event, url) => {
    if (typeof url === 'string' && /^https:\/\//i.test(url)) return shell.openExternal(url)
    return false
  })

  // 文件拖出窗口：写入临时 HTML 文件并交给系统拖拽
  ipcMain.handle('drag-export', async (event, { title, html }) => {
    const safeName = String(title || '未命名').replace(/[\\/:*?"<>|]/g, '_').slice(0, 60)
    const file = path.join(app.getPath('temp'), `${safeName}-tdocs.html`)
    await fs.promises.writeFile(file, buildHtmlDoc(title, html), 'utf8')
    const icon = path.join(__dirname, '../build/icon.png')
    event.sender.startDrag({ file, icon: fs.existsSync(icon) ? icon : undefined })
  })

  // 导出 PDF：隐藏窗口渲染 → printToPDF → 返回 Buffer
  ipcMain.handle('export-pdf', async (event, { title, html }) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    const pdfWin = new BrowserWindow({
      show: false,
      width: 900,
      height: 1200,
      // 导出内容可能来自导入的外部 HTML：禁用脚本，只做静态排版打印
      webPreferences: { sandbox: true, contextIsolation: true, javascript: false },
    })
    try {
      await pdfWin.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(buildHtmlDoc(title, html)))
      const buf = await pdfWin.webContents.printToPDF({ pageSize: 'A4', printBackground: true })
      return buf
    } finally {
      pdfWin.destroy()
    }
  })

  ipcMain.handle('take-file-events', async () => {
    const events = pendingFileEvents.splice(0)
    const results = []
    for (const event of events) {
      results.push(event.kind === 'paths' ? { kind: 'files', ...await openDocumentPaths(event.paths) } : event)
    }
    return results
  })
  ipcMain.handle('open-files', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    const res = await dialog.showOpenDialog(win, {
      title: '打开本机文档',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Markdown 与文本文档', extensions: ['md', 'markdown', 'mdown', 'txt', 'html', 'htm'] }],
    })
    return res.canceled ? { files: [], errors: [] } : openDocumentPaths(res.filePaths)
  })
  ipcMain.handle('open-dropped-files', (_event, paths) => openDocumentPaths(paths))
  ipcMain.handle('sync-document-library', (_event, documents, groups) => documentLibrary.sync(documents, groups))
  ipcMain.handle('open-library-group', async (_event, id) => {
    const result = await documentLibrary.inspectGroup(id)
    if (!result.ok) return result
    const error = await shell.openPath(result.directory)
    return error ? { ok: false, error } : result
  })
  ipcMain.handle('read-library-document', (_event, id) => documentLibrary.inspect(id))
  ipcMain.handle('remove-library-document', (_event, id) => documentLibrary.remove(id))
  ipcMain.handle('reveal-library-document', async (_event, id) => {
    const result = await documentLibrary.inspect(id)
    if (result.ok) shell.showItemInFolder(result.file.filePath)
    return result
  })
  ipcMain.handle('refresh-file', (_event, filePath) => documentFiles.open([filePath], { knownOnly: true }))
  ipcMain.handle('confirm-file-reload', async (event) => {
    const result = await dialog.showMessageBox(BrowserWindow.fromWebContents(event.sender), {
      type: 'question', title: '重新读取文件', message: '用磁盘内容替换当前草稿？',
      detail: '当前草稿有尚未写回文件的修改。需要保留时，请先选择“另存为”。',
      buttons: ['保留草稿', '重新读取'], defaultId: 0, cancelId: 0,
    })
    return result.response === 1
  })
  ipcMain.handle('save-markdown-file', (_event, payload) => documentFiles.save(payload || {}))
  ipcMain.handle('save-markdown-as', async (event, payload = {}) => {
    try {
      const win = BrowserWindow.fromWebContents(event.sender)
      const title = String(payload.title || '未命名').replace(/[\\/:*?"<>|]/g, '_').slice(0, 100)
      const result = await dialog.showSaveDialog(win, {
        title: '另存为 Markdown 文件',
        defaultPath: payload.filePath || `${title}.md`,
        filters: [{ name: 'Markdown', extensions: ['md', 'markdown', 'mdown'] }],
        properties: ['createDirectory', 'showOverwriteConfirmation'],
      })
      if (result.canceled || !result.filePath) return { canceled: true }
      let filePath = path.resolve(result.filePath)
      if (!markdown.test(filePath)) filePath += '.md'
      // Resolve the parent, but don't replace a target symlink behind the user.
      filePath = path.join(await fs.promises.realpath(path.dirname(filePath)), path.basename(filePath))
      if (payload.otherOpenPaths?.includes(filePath)) return { ok: false, error: '该文件已在 TDocs 中打开。请切换到该文档保存，或选择另一文件名。' }
      let revision = null
      if (filePath === payload.filePath) revision = payload.revision
      else {
        try {
          if ((await fs.promises.stat(filePath)).size > 8 * 1024 * 1024) return { ok: false, error: '目标文件超过 8 MB，请选择另一文件名。' }
          revision = digest(await fs.promises.readFile(filePath))
        }
        catch (error) { if (error.code !== 'ENOENT') throw error }
      }
      return await documentFiles.save({ filePath, revision, content: payload.content }, { saveAs: true })
    } catch (error) { return userError(error) }
  })
  ipcMain.handle('reveal-document-file', async (_event, filePath) => {
    try {
      await documentFiles.checkKnown(filePath)
      shell.showItemInFolder(filePath)
      return { ok: true }
    } catch (error) { return userError(error) }
  })
  ipcMain.handle('open-data-folder', async () => {
    await fs.promises.mkdir(libraryDirectory, { recursive: true })
    const error = await shell.openPath(libraryDirectory)
    return error ? { ok: false, error } : { ok: true }
  })
}

// 简洁应用菜单（保留系统快捷键能力）
function buildMenu() {
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    { label: '文件', submenu: [
      { id: 'new-doc', label: '新建文档', accelerator: 'CmdOrCtrl+N', click: () => queueFileEvent({ kind: 'command', command: 'newDoc' }) },
      { id: 'open-file', label: '打开文件…', accelerator: 'CmdOrCtrl+O', click: () => queueFileEvent({ kind: 'command', command: 'open' }) },
      { id: 'save-file', label: '保存文件', accelerator: 'CmdOrCtrl+S', click: () => queueFileEvent({ kind: 'command', command: 'save' }) },
      { id: 'save-file-as', label: '另存为 Markdown…', accelerator: 'CmdOrCtrl+Shift+S', click: () => queueFileEvent({ kind: 'command', command: 'saveAs' }) },
      { type: 'separator' },
      { id: 'reveal-file', label: isMac ? '在 Finder 中显示文档位置' : '显示文档位置', accelerator: 'CmdOrCtrl+Shift+R', click: () => queueFileEvent({ kind: 'command', command: 'reveal' }) },
      { label: '打开文档文件夹', click: () => queueFileEvent({ kind: 'command', command: 'dataFolder' }) },
      { type: 'separator' },
      { role: isMac ? 'close' : 'quit' },
    ] },
    { role: 'editMenu' }, // 复制/粘贴/撤销等编辑快捷键
    { role: 'viewMenu' },
    { role: 'windowMenu' },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

if (gotLock) app.whenReady().then(() => {
  logLifecycle(`startup version=${app.getVersion()} electron=${process.versions.electron} os=${require('os').release()}`)
  buildMenu()
  registerIpc()
  if (mainWindows.size === 0) createWindow()
  app.on('activate', () => {
    if (mainWindows.size === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
