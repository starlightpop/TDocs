import test from 'node:test'
import assert from 'node:assert/strict'
import { _electron as electron, expect } from '@playwright/test'
import { mkdtemp, rm, mkdir } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

test('两处大纲复制包含 Markdown 标题和小节，末章完整并跳转，正文不变', { timeout: 60000 }, async () => {
  const profile = await mkdtemp(path.join(os.tmpdir(), 'tdocs-chapter-copy-'))
  let app
  try {
    app = await electron.launch({ executablePath: process.env.TDOCS_TEST_EXE || path.join(process.cwd(), 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'),
      args: process.env.TDOCS_TEST_EXE ? ['--tdocs-test'] : ['.', '--tdocs-test'], colorScheme: null,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '', TDOCS_USER_DATA: profile } })
    const page = await app.firstWindow()
    await expect(page.locator('.save-status-saved')).toBeVisible()
    await page.locator('.new-doc-button').click()
    await page.locator('.doc-title-input').first().fill('章节复制验证')
    await page.locator('.ProseMirror').evaluate(el => el.editor.commands.setContent('<h1>第一章 回家</h1><p>第一段正文。</p><h2>门前</h2><p>章内小节。</p><h1>第二章 开饭</h1><p>最后一段正文。</p>', true))
    await expect(page.locator('.save-status-saved')).toBeVisible()
    const snapshot = () => page.locator('.ProseMirror').evaluate(el => ({ html: el.editor.getHTML(), from: el.editor.state.selection.from, to: el.editor.state.selection.to, scroll: document.querySelector('.canvas').scrollTop }))
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write: async items => { window.chapterText = await (await items[0].getType('text/plain')).text() } } }))
    const copied = () => page.evaluate(() => window.chapterText)
    await expect(page.locator('.doc-item-wrap > .doc-heading-tree')).toBeVisible()
    let before = await snapshot()
    await page.locator('.doc-item-wrap > .doc-heading-tree').getByRole('button', { name: '复制本章：第一章 回家', exact: true }).click()
    await expect.poll(copied).toBe('# 第一章 回家\n\n第一段正文。\n\n\n## 门前\n\n章内小节。')
    await expect(page.getByRole('status').filter({ hasText: '已复制' })).toBeVisible()
    assert.equal((await snapshot()).html, before.html)
    await page.getByRole('button', { name: '大纲 (3)', exact: true }).click()
    before = await snapshot()
    await page.locator('.outline-panel').getByRole('button', { name: '复制本章：第二章 开饭', exact: true }).click()
    await expect.poll(copied).toBe('# 第二章 开饭\n\n最后一段正文。')
    assert.equal((await snapshot()).html, before.html)
    await page.locator('.outline-panel').getByRole('button', { name: '复制本章：门前', exact: true }).focus()
    await page.keyboard.press('Enter')
    await expect.poll(copied).toBe('## 门前\n\n章内小节。')
    await mkdir('release/qa-0.2.20', { recursive: true })
    await page.screenshot({ path: 'release/qa-0.2.20/chapter-copy-light.png' })
    await page.evaluate(() => localStorage.setItem('inkdocs.theme.v1', 'dark'))
    await page.reload()
    await expect(page.locator('.save-status-saved')).toBeVisible()
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(900, 650))
    await expect(page.locator('.doc-item-wrap > .doc-heading-tree')).toBeVisible()
    await page.screenshot({ path: 'release/qa-0.2.20/chapter-copy-dark.png' })
  } finally {
    if (app) {
      const timer = setTimeout(() => app.process().kill('SIGKILL'), 4000)
      await app.close().catch(() => {}); clearTimeout(timer)
    }
    await rm(profile, { recursive: true, force: true })
  }
})
