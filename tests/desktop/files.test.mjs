import test from 'node:test'
import assert from 'node:assert/strict'
import { _electron as electron, expect } from '@playwright/test'
import { mkdtemp, rm, writeFile, readFile, realpath } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const root = process.cwd()
async function withApp(run, { initialFile = false } = {}) {
  const dir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'tdocs-files-')))
  const file = path.join(dir, '外部 Markdown 空格.md')
  const original = '---\ntitle: 原始属性\n---\n\n# 原始标题\n\n- [x] 任务\n\n```js\nconst n = 1\n```\n'
  await writeFile(file, original)
  const app = await electron.launch({
    executablePath: process.env.TDOCS_TEST_EXE || path.join(root, 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'),
    args: [...(process.env.TDOCS_TEST_EXE ? [] : ['.']), '--tdocs-test', ...(initialFile ? [file] : [])],
    colorScheme: null,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '', TDOCS_USER_DATA: path.join(dir, 'profile') },
  })
  try {
    const page = await app.firstWindow()
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.locator('.sidebar-header').waitFor()
    await run({ app, page, dir, file, original })
    assert.deepEqual(errors, [])
  } finally {
    const timer = setTimeout(() => app.process().kill('SIGKILL'), 4000)
    await app.close().catch(() => {})
    clearTimeout(timer)
    await rm(dir, { recursive: true, force: true })
  }
}

test('文件菜单可打开本机 Markdown，并能定位和保存回原文件', { timeout: 45000 }, async () => {
  await withApp(async ({ app, page, file, original }) => {
    const menu = await app.evaluate(({ Menu }) => {
      const item = Menu.getApplicationMenu().getMenuItemById('open-file')
      return item && { label: item.label, accelerator: item.accelerator }
    })
    assert.ok(menu, '文件菜单应有打开文件入口，支持 Cmd/Ctrl+O')
    assert.equal(menu.accelerator, 'CmdOrCtrl+O')
    await app.evaluate(({ dialog, Menu, shell }, file) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
      globalThis.revealedFile = ''
      shell.showItemInFolder = (filePath) => { globalThis.revealedFile = filePath }
      Menu.getApplicationMenu().getMenuItemById('open-file').click()
    }, file)
    await expect(page.locator('.markdown-source')).toHaveValue(original)
    await page.getByRole('button', { name: '在 Finder 中显示', exact: true }).click()
    assert.equal(await app.evaluate(() => globalThis.revealedFile), file)
    const edited = original + '\n新增的本机文件内容。\n'
    await page.locator('.markdown-source').fill(edited)
    assert.equal(await readFile(file, 'utf8'), original, '自动保存草稿不应偷偷改写原文件')
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].focus())
    await page.locator('.markdown-source').press('Meta+s')
    await expect(page.locator('.file-save-state')).toHaveText('文件已保存')
    assert.equal(await readFile(file, 'utf8'), edited, '源码与不支持的语法必须保留')
    if (process.env.TDOCS_CAPTURE_QA) {
      await page.screenshot({ path: '/private/tmp/tdocs-0.2.14-source.png' })
    }
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(900, 700))
      await page.waitForFunction(() => window.innerWidth === 900)
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      const bounds = await page.locator('.markdown-source').boundingBox()
      assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 901, '窄窗口正文不得被裁到视口之外')
      const sidebar = await page.locator('.sidebar').boundingBox()
      assert.ok(bounds.x >= sidebar.x + sidebar.width - 1, '900px 窗口侧栏不得遮挡正文和文件工具栏')
    if (process.env.TDOCS_CAPTURE_QA) {
      await page.screenshot({ path: '/private/tmp/tdocs-0.2.14-small.png' })
    }
  })
})

test('Finder 打开事件加载真实文件，重复打开聚焦同一份文档', { timeout: 45000 }, async () => {
  await withApp(async ({ app, page, file, original }) => {
    const sendFile = () => app.evaluate(({ app }, file) => app.emit('open-file', { preventDefault() {} }, file), file)
    await sendFile()
    await expect(page.locator('.markdown-source')).toHaveValue(original)
    const before = await page.locator('.doc-item').count()
    await sendFile()
    await expect(page.locator('.markdown-source')).toHaveValue(original)
    assert.equal(await page.locator('.doc-item').count(), before)
  })
})

test('启动参数打开文件；草稿重载保留，外部冲突可另存为且取消无副作用', { timeout: 45000 }, async () => {
  await withApp(async ({ app, page, dir, file, original }) => {
    await expect(page.locator('.markdown-source')).toHaveValue(original)
    const draft = original + 'TDocs 未写回的草稿\n'
    await page.locator('.markdown-source').fill(draft)
    await expect(page.locator('.save-status-saved')).toHaveText('草稿已保存')
    await page.reload()
    await expect(page.locator('.markdown-source')).toHaveValue(draft)
    await writeFile(file, '# 其他应用修改\n')
    await page.getByRole('button', { name: '保存文件', exact: true }).click()
    await expect(page.locator('.file-notice')).toContainText('其他应用修改')
    assert.equal(await readFile(file, 'utf8'), '# 其他应用修改\n')
    await app.evaluate(({ dialog }) => { dialog.showSaveDialog = async () => ({ canceled: true }) })
    await page.getByRole('button', { name: '另存为…', exact: true }).click()
    await expect(page.locator('.markdown-source')).toHaveValue(draft)
    const newPath = path.join(dir, '草稿副本.md')
    await app.evaluate(({ dialog }, filePath) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath }) }, newPath)
    await page.getByRole('button', { name: '另存为…', exact: true }).click()
    await expect(page.locator('.file-save-state')).toHaveText('文件已保存')
    assert.equal(await readFile(newPath, 'utf8'), draft)
    assert.equal(await readFile(file, 'utf8'), '# 其他应用修改\n')
    await expect(page.locator('.file-path')).toHaveAttribute('title', newPath)
  }, { initialFile: true })
})

test('真实文件拖到正文时独立打开，不插入原文；预览、源码和查找可切换', { timeout: 45000 }, async () => {
  await withApp(async ({ app, page, dir, file, original }) => {
    await page.locator('.ProseMirror').waitFor()
    const previous = await page.locator('.ProseMirror').innerText()
    const originalTitle = await page.locator('.doc-title-input').first().inputValue()
    await page.evaluate(() => {
      const input = document.createElement('input')
      input.type = 'file'; input.id = 'test-file-drop'; document.body.append(input)
    })
    await page.locator('#test-file-drop').setInputFiles(file)
    await page.evaluate(() => {
      const transfer = new DataTransfer()
      transfer.items.add(document.getElementById('test-file-drop').files[0])
      document.querySelector('.ProseMirror').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }))
    })
    await expect(page.locator('.markdown-source')).toHaveValue(original)
    await page.getByRole('button', { name: '预览', exact: true }).click()
    await expect(page.locator('.markdown-file-preview h1')).toHaveText('原始标题')
    await page.getByRole('button', { name: '源码', exact: true }).click()
    await page.keyboard.press('Meta+f')
    await page.getByRole('textbox', { name: '查找 Markdown', exact: true }).fill('任务')
    await page.getByRole('button', { name: '下一个', exact: true }).click()
    assert.equal(await page.locator('.markdown-source').evaluate((el) => el.value.slice(el.selectionStart, el.selectionEnd)), '任务')
    await page.locator('.doc-item').filter({ hasText: originalTitle }).click()
    await page.locator('.ProseMirror').waitFor()
    assert.equal(await page.locator('.ProseMirror').innerText(), previous)
    await page.locator('.new-doc-button').click()
    await page.locator('.doc-title-input').first().fill('独立保存的文档')
    await page.locator('.ProseMirror').fill('干净目录中的正文')
    await expect(page.locator('.save-status-saved')).toHaveText('已保存')
    await app.evaluate(({ shell }) => { globalThis.openedDataFolder = ''; shell.showItemInFolder = (filePath) => { globalThis.openedDataFolder = filePath } })
    await page.getByRole('button', { name: '存储位置', exact: true }).click()
    await expect.poll(() => app.evaluate(() => globalThis.openedDataFolder)).toBe(path.join(dir, 'profile', 'Documents', '独立保存的文档.md'))
  })
})

test('保存期间继续输入保留新草稿，切换文档不会把内容写到别的文件', { timeout: 45000 }, async () => {
  await withApp(async ({ app, page, file, original }) => {
    await app.evaluate(({ app }, file) => app.emit('open-file', { preventDefault() {} }, file), file)
    await expect(page.locator('.markdown-source')).toHaveValue(original)
    await app.evaluate(({ app }) => {
      const require = process.getBuiltinModule('module').createRequire(app.getAppPath() + '/electron/main.cjs')
      const { DocumentFiles } = require('./document-files.cjs')
      const save = DocumentFiles.prototype.save
      DocumentFiles.prototype.save = async function (...args) {
        await new Promise((resolve) => setTimeout(resolve, 500))
        return save.apply(this, args)
      }
    })
    await page.locator('.markdown-source').fill('第一次写回\n')
    await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('save-file').click())
    await expect(page.locator('.file-save-state')).toHaveText('正在保存文件…')
    await page.locator('.markdown-source').fill('保存期间继续输入的新内容\n')
    await page.locator('.doc-item').filter({ hasText: '欢迎使用 TDocs' }).first().click()
    await page.waitForTimeout(700)
    assert.equal(await readFile(file, 'utf8'), '第一次写回\n')
    await page.locator('.doc-item').filter({ hasText: '外部 Markdown 空格' }).click()
    await expect(page.locator('.markdown-source')).toHaveValue('保存期间继续输入的新内容\n')
    await expect(page.locator('.file-save-state')).toContainText('文件有修改')
    await page.getByRole('button', { name: '保存文件', exact: true }).click()
    await expect(page.locator('.file-save-state')).toHaveText('文件已保存')
    assert.equal(await readFile(file, 'utf8'), '保存期间继续输入的新内容\n')
  })
})
