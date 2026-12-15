import test from 'node:test'
import assert from 'node:assert/strict'
import { _electron as electron } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const root = process.cwd()
const launch = (profile) => electron.launch({
  executablePath: process.env.TDOCS_TEST_EXE || path.join(root, 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'),
  args: process.env.TDOCS_TEST_EXE ? ['--tdocs-test'] : ['.', '--tdocs-test'],
  colorScheme: null,
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '', TDOCS_USER_DATA: profile },
})

async function seed(page, { legacy = false } = {}) {
  await page.evaluate(async ({ legacy }) => {
    const docs = [
      { id: 'welcome-test', title: '欢迎使用 TDocs', isWelcome: true, content: '<p>欢迎测试</p>', updatedAt: 1 },
      { id: 'normal-test', title: '兼容性测试正文', content: '<p>绝不能被启动缓存覆盖的中文正文。</p>', updatedAt: 2 },
    ]
    localStorage.setItem('__idb_migrated__', '1')
    localStorage.setItem('inkdocs.welcomeSeed.0.2.0-document-preview', '1')
    localStorage.setItem('__docs_cache__', JSON.stringify(docs.map(({ content, ...meta }) => meta)))
    localStorage.setItem('inkdocs.activeDoc.v1', 'normal-test')
    if (legacy) localStorage.setItem('inkdocs.documents.v1', JSON.stringify(docs))
    else localStorage.removeItem('inkdocs.documents.v1')
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open('tdocs.v1', 1)
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
    await new Promise((resolve, reject) => {
      const tx = db.transaction('docs', 'readwrite')
      const store = tx.objectStore('docs')
      store.clear()
      for (const doc of docs) store.put(doc)
      tx.oncomplete = resolve
      tx.onabort = () => reject(tx.error)
    })
    db.close()
  }, { legacy })
}

async function readDocs(page) {
  return page.evaluate(async () => {
    const db = await new Promise((resolve) => {
      const req = indexedDB.open('tdocs.v1', 1)
      req.onsuccess = () => resolve(req.result)
    })
    const docs = await new Promise((resolve) => {
      const req = db.transaction('docs').objectStore('docs').getAll()
      req.onsuccess = () => resolve(req.result)
    })
    db.close()
    return docs
  })
}

test('IDB-only 正文在欢迎文档存在时重载仍完整，编辑后退出重启仍保留', { timeout: 60000 }, async () => {
  const profile = await mkdtemp(path.join(os.tmpdir(), 'tdocs-stability-'))
  let app
  try {
    app = await launch(profile)
    let page = await app.firstWindow()
    await page.locator('.ProseMirror').waitFor()
    await page.waitForTimeout(1500)
    await seed(page)
    // Prevent the old renderer's shutdown fallback from replacing our fixture.
    await page.evaluate(() => window.addEventListener('beforeunload', (event) => event.stopImmediatePropagation(), { capture: true }))
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.reload())
    await page.waitForTimeout(1200)
    const saved = (await readDocs(page)).find((doc) => doc.id === 'normal-test')
    assert.equal(saved?.content, '<p>绝不能被启动缓存覆盖的中文正文。</p>')
    assert.match(await page.locator('.ProseMirror').innerText(), /绝不能被启动缓存覆盖/)
    await page.locator('.ProseMirror').fill('连续输入后立即退出，中文正文必须保存。')
    await app.close()
    app = await launch(profile)
    page = await app.firstWindow()
    await page.locator('.ProseMirror').waitFor()
    assert.match(await page.locator('.ProseMirror').innerText(), /连续输入后立即退出/)
  } finally {
    if (app) await app.close().catch(() => {})
    await rm(profile, { recursive: true, force: true })
  }
})

async function withApp(run) {
  const profile = await mkdtemp(path.join(os.tmpdir(), 'tdocs-desktop-'))
  const app = await launch(profile)
  try {
    const page = await app.firstWindow()
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.locator('.ProseMirror').waitFor()
    await run(app, page, profile)
    assert.deepEqual(errors, [], '渲染器不应出现未捕获错误')
  } finally {
    const timer = setTimeout(() => app.process().kill('SIGKILL'), 4000)
    await app.close().catch(() => {})
    clearTimeout(timer)
    await rm(profile, { recursive: true, force: true })
  }
}

test('本地缓存配额失败时确认数据库提交，重载仍恢复最新正文', { timeout: 60000 }, async () => {
  await withApp(async (app, page) => {
    await page.locator('.new-doc-button').click()
    await page.locator('.ProseMirror').fill('旧内容')
    await page.evaluate(() => {
      const setItem = Storage.prototype.setItem
      Storage.prototype.setItem = function (key, value) {
        if (key === 'inkdocs.documents.v1') throw new DOMException('测试配额不足', 'QuotaExceededError')
        return setItem.call(this, key, value)
      }
    })
    await page.locator('.ProseMirror').fill('配额耗尽后必须保留的新正文')
    await page.locator('.save-status-saved').waitFor()
    await page.reload()
    await page.locator('.ProseMirror').waitFor()
    assert.match(await page.locator('.ProseMirror').innerText(), /配额耗尽后必须保留的新正文/)
  })
})

test('中文编辑、撤销、Markdown 粘贴、版本历史及 PDF 导出', { timeout: 60000 }, async () => {
  await withApp(async (app, page) => {
    await page.locator('.new-doc-button').click()
    const editor = page.locator('.ProseMirror')
    await editor.fill('中文输入与撤销测试')
    await page.keyboard.press('Meta+z')
    assert.doesNotMatch(await editor.innerText(), /中文输入与撤销测试/)
    await page.keyboard.press('Meta+Shift+z')
    assert.match(await editor.innerText(), /中文输入与撤销测试/)
    await editor.evaluate((el) => {
      const data = new DataTransfer()
      data.setData('text/plain', '\n# 兼容性标题\n\n中文段落\n\n- 列表项目')
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
    })
    await editor.locator('h1').waitFor({ timeout: 3000 })
    assert.match(await editor.innerText(), /兼容性标题/)
    // Exercise preload-to-main clipboard API without changing the user's clipboard.
    await app.evaluate(({ clipboard }) => {
      clipboard.read = async () => [{ types: ['text/html'], getType: async () => new Blob(['<b>富文本剪贴板</b>']) }]
    })
    assert.equal(await page.evaluate(() => window.tdocs.readClipboardHTML()), '<b>富文本剪贴板</b>')
    const bytes = await page.evaluate(async () => {
      const data = await window.tdocs.exportPdf({ title: '导出测试', html: '<h1>中文正文</h1><p>完整导出。</p>' })
      return Array.from(data).slice(0, 5)
    })
    assert.equal(Buffer.from(bytes).toString(), '%PDF-')
    await page.locator('[data-tip="版本历史"]').click()
    await page.getByText('自动版本', { exact: true }).first().waitFor()
    await page.screenshot({ path: '/private/tmp/tdocs-macos27-editor.png' })
  })
})

test('macOS 深浅色、全屏往返、窗口恢复与渲染崩溃恢复', { timeout: 60000 }, async () => {
  await withApp(async (app, page) => {
    await app.evaluate(({ nativeTheme }) => { nativeTheme.themeSource = 'dark' })
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark', null, { timeout: 3000 })
    await app.evaluate(({ nativeTheme }) => { nativeTheme.themeSource = 'light' })
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'light')
    await app.evaluate(({ BrowserWindow, app }) => {
      app.focus({ steal: true })
      const win = BrowserWindow.getAllWindows()[0]
      win.show()
      win.focus()
    })
    await page.waitForTimeout(700)
    await app.evaluate(async ({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0]
      const transition = (event, value) => new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(event + ' timeout; ' + JSON.stringify({ fullscreen: win.isFullScreen(), focused: win.isFocused(), visible: win.isVisible(), fullScreenable: win.isFullScreenable(), minimized: win.isMinimized(), bounds: win.getBounds() }))), 8000)
        win.once(event, () => { clearTimeout(timer); resolve() })
        win.setFullScreen(value)
      })
      await transition('enter-full-screen', true)
      await transition('leave-full-screen', false)
    })
    await page.locator('.new-doc-button').click()
    await page.locator('.ProseMirror').fill('崩溃恢复测试正文')
    await page.locator('.save-status-saved').waitFor()
    await app.evaluate(async ({ dialog, BrowserWindow }) => {
      dialog.showMessageBox = async () => ({ response: 0 })
      const contents = BrowserWindow.getAllWindows()[0].webContents
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('崩溃恢复超时')), 8000)
        contents.once('did-finish-load', () => { clearTimeout(timer); resolve() })
        contents.forcefullyCrashRenderer()
      })
    })
    const recovered = await app.evaluate(async ({ BrowserWindow }) => {
      const contents = BrowserWindow.getAllWindows()[0].webContents
      return contents.executeJavaScript(`new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('恢复后正文未出现')), 5000)
        const check = () => {
          const editor = document.querySelector('.ProseMirror')
          if (editor) { clearTimeout(timer); resolve(editor.textContent) }
          else setTimeout(check, 50)
        }
        check()
      })`)
    })
    assert.match(recovered, /崩溃恢复测试正文/)
    const reopenedText = await app.evaluate(async ({ BrowserWindow, app }) => {
      const win = BrowserWindow.getAllWindows()[0]
      const next = new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('关闭重开超时，窗口数=' + BrowserWindow.getAllWindows().length)), 8000)
        app.once('browser-window-created', (_event, created) => {
          created.webContents.once('did-finish-load', () => { clearTimeout(timer); resolve(created) })
        })
      })
      win.once('closed', () => setTimeout(() => app.emit('activate'), 0))
      win.close()
      const created = await next
      return created.webContents.executeJavaScript(`new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('重开后正文未出现')), 5000)
        const check = () => {
          const editor = document.querySelector('.ProseMirror')
          if (editor) { clearTimeout(timer); resolve(editor.textContent) }
          else setTimeout(check, 50)
        }
        check()
      })`)
    })
    assert.match(reopenedText, /崩溃恢复测试正文/)
  })
})

test('两种存储同时失败时阻止关窗，重试成功后才允许退出', { timeout: 60000 }, async () => {
  await withApp(async (app, page) => {
    await page.locator('.new-doc-button').click()
    await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 0 }) })
    await page.evaluate(() => {
      const setItem = Storage.prototype.setItem
      const put = IDBObjectStore.prototype.put
      window.restoreTestStorage = () => { Storage.prototype.setItem = setItem; IDBObjectStore.prototype.put = put }
      Storage.prototype.setItem = function (key, value) {
        if (key === 'inkdocs.documents.v1') throw new DOMException('配额不足', 'QuotaExceededError')
        return setItem.call(this, key, value)
      }
      IDBObjectStore.prototype.put = function (...args) {
        if (this.name === 'docs') throw new DOMException('数据库写入失败', 'QuotaExceededError')
        return put.apply(this, args)
      }
    })
    await page.locator('.ProseMirror').fill('未保存时不得退出的正文')
    await page.locator('.save-status-failed').waitFor()
    page.on('dialog', () => {}) // Electron handles will-prevent-unload itself.
    await app.evaluate(async ({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0]
      await new Promise((resolve) => { win.webContents.once('will-prevent-unload', resolve); win.close() })
    })
    assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1)
    assert.match(await page.locator('.ProseMirror').innerText(), /未保存时不得退出/)
    await page.evaluate(() => window.restoreTestStorage())
    await page.getByRole('button', { name: '重试保存', exact: true }).click()
    await page.locator('.save-status-saved').waitFor()
  })
})
