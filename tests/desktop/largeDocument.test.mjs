import test from 'node:test'
import assert from 'node:assert/strict'
import { _electron as electron, expect } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

test('大文档只读切换不重写全文；末尾编辑、撤销和重启保持完整', { timeout: 60000 }, async () => {
  const profile = await mkdtemp(path.join(os.tmpdir(), 'tdocs-large-regression-'))
  const launch = () => electron.launch({
    executablePath: process.env.TDOCS_TEST_EXE || path.join(process.cwd(), 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'),
    args: process.env.TDOCS_TEST_EXE ? ['--tdocs-test'] : ['.', '--tdocs-test'], colorScheme: null,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '', TDOCS_USER_DATA: profile },
  })
  let app
  try {
    app = await launch()
    let page = await app.firstWindow()
    await expect(page.locator('.save-status-saved')).toBeVisible()
    const original = '<h1 class="imported">大文档开头</h1>' + Array.from({ length: 220 }, (_, chapter) =>
      `<h2>第${chapter + 1}章</h2>` + '<p>院里的树叶落了一地。他推开门，把桌上的书放回原来的位置。</p>'.repeat(40)).join('') + '<p>全文结束标记</p>'
    await page.evaluate((content) => {
      const docs = [{ id: 'large-regression', title: '大文档回归', content, updatedAt: 12345 }, { id: 'small-regression', title: '短文档回归', content: '<p>短文档原文</p>', updatedAt: 12346 }]
      localStorage.setItem('inkdocs.documents.v1', JSON.stringify({ format: 2, savedAt: Date.now() + 1000, docs }))
      localStorage.setItem('inkdocs.activeDoc.v1', 'small-regression')
      localStorage.setItem('inkdocs.welcomeSeed.0.2.0-document-preview', '1')
    }, original)
    await page.reload()
    await expect(page.locator('.save-status-saved')).toBeVisible()
    const click = async id => page.locator(`[data-doc-id="${id}"]`).click()
    const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('inkdocs.documents.v1')).docs)
    for (let i = 0; i < 2; i++) {
      await click('large-regression')
      await expect(page.locator('.ProseMirror > p').last()).toHaveText('全文结束标记')
      assert.equal(await page.locator('.ProseMirror h2').count(), 220)
      await click('small-regression')
      await expect(page.locator('.ProseMirror')).toHaveText('短文档原文')
      const large = (await stored()).find(d => d.id === 'large-regression')
      assert.equal(large.updatedAt, 12345, '打开和离开文档不应触发假编辑或全文保存')
      assert.equal(large.content, original, '只读浏览不能改写导入的富文本')
    }
    await click('large-regression')
    await expect(page.locator('.doc-item-wrap > .doc-heading-tree')).toBeVisible()
    await page.locator('.canvas').evaluate(el => { el.scrollTop = el.scrollHeight })
    await expect(page.locator('.doc-heading.active')).toHaveText('第220章')
    await page.locator('.canvas').evaluate(el => { el.scrollTop = 0 })
    await expect(page.locator('.doc-heading.active')).toHaveCount(0)
    await page.locator('.ProseMirror').evaluate(el => {
      const editor = el.editor
      editor.commands.focus('end')
      editor.commands.insertContent('末尾新增内容')
    })
    await expect(page.locator('.save-status-saved')).toBeVisible()
    await expect(page.locator('.ProseMirror > p').last()).toContainText('末尾新增内容')
    await page.keyboard.press('Meta+z')
    await expect(page.locator('.ProseMirror > p').last()).toHaveText('全文结束标记')
    await page.keyboard.press('Meta+Shift+z')
    await expect(page.locator('.ProseMirror > p').last()).toContainText('末尾新增内容')
    await expect(page.locator('.save-status-saved')).toBeVisible()
    await click('small-regression')
    await click('large-regression')
    await expect(page.locator('.ProseMirror > p').last()).toContainText('末尾新增内容')
    await expect(page.locator('.ProseMirror h2')).toHaveCount(220)
    await app.close()
    app = await launch()
    page = await app.firstWindow()
    await expect(page.locator('.save-status-saved')).toBeVisible()
    await expect(page.locator('.ProseMirror > p').last()).toContainText('末尾新增内容')
    await expect(page.locator('.ProseMirror h2')).toHaveCount(220)
    await expect(page.locator('.ProseMirror > h1')).toHaveText('大文档开头')
  } finally {
    if (app) { const timer = setTimeout(() => app.process().kill('SIGKILL'), 4000); await app.close().catch(() => {}); clearTimeout(timer) }
    await rm(profile, { recursive: true, force: true })
  }
})
