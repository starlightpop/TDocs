import test from 'node:test'
import assert from 'node:assert/strict'
import { _electron as electron, expect } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const launch = (profile) => electron.launch({
  executablePath: process.env.TDOCS_TEST_EXE || path.join(process.cwd(), 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'),
  args: process.env.TDOCS_TEST_EXE ? ['--tdocs-test'] : ['.', '--tdocs-test'], colorScheme: null,
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '', TDOCS_USER_DATA: profile },
})

test('拖入与粘贴图片写入正文；大文档合并输入后切换文档、重启不丢内容', { timeout: 60000 }, async () => {
  const profile = await mkdtemp(path.join(os.tmpdir(), 'tdocs-images-'))
  let app
  try {
    app = await launch(profile)
    let page = await app.firstWindow()
    await expect(page.locator('.save-status-saved')).toBeVisible()
    await page.locator('.new-doc-button').click()
    const editor = page.locator('.ProseMirror')
    await editor.fill('图片测试')
    // 1x1 PNG：拖入与截图粘贴都应作为图片插入，不报错
    await editor.evaluate(async (el) => {
      const bytes = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0))
      const file = () => new File([bytes], 'dot.png', { type: 'image/png' })
      const drop = new DataTransfer()
      drop.items.add(file())
      const rect = el.getBoundingClientRect()
      el.dispatchEvent(new DragEvent('drop', { dataTransfer: drop, clientX: rect.left + 10, clientY: rect.top + 10, bubbles: true, cancelable: true }))
      const paste = new DataTransfer()
      paste.items.add(file())
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: paste, bubbles: true, cancelable: true }))
    })
    await expect(editor.locator('img[src^="data:image/png"]')).toHaveCount(2)
    await expect(page.locator('.save-status-saved')).toBeVisible()

    // 大文档走输入合并：在提交窗口内立即切换文档，内容也必须先写入。
    const big = '<h2>开头</h2>' + '<p>院里的树叶落了一地，他推开门，把桌上的书放回原来的位置。</p>'.repeat(2500)
    await page.evaluate((content) => {
      const editorEl = document.querySelector('.ProseMirror')
      editorEl.editor.commands.insertContentAt(editorEl.editor.state.doc.content.size, content)
    }, big)
    await expect(page.locator('.save-status-saved')).toBeVisible()
    const docId = await page.evaluate(() => localStorage.getItem('inkdocs.activeDoc.v1'))
    await editor.evaluate((el) => { el.editor.commands.focus('end'); el.editor.commands.insertContent('合并输入末尾') })
    await page.locator('.new-doc-button').click()
    await page.locator(`[data-doc-id="${docId}"]`).click()
    await expect(editor.locator('p').last()).toContainText('合并输入末尾')
    await editor.evaluate((el) => { el.editor.commands.focus('end'); el.editor.commands.insertContent('退出前提交') })
    await app.close()
    app = await launch(profile)
    page = await app.firstWindow()
    await expect(page.locator('.save-status-saved')).toBeVisible()
    await page.locator(`[data-doc-id="${docId}"]`).click()
    await expect(page.locator('.ProseMirror p').last()).toContainText('退出前提交')
    assert.equal(await page.locator('.ProseMirror img').count(), 2)
  } finally {
    if (app) { const timer = setTimeout(() => app.process().kill('SIGKILL'), 4000); await app.close().catch(() => {}); clearTimeout(timer) }
    await rm(profile, { recursive: true, force: true })
  }
})
