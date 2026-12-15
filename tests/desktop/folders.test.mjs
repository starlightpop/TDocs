import test from 'node:test'
import assert from 'node:assert/strict'
import { _electron as electron, expect } from '@playwright/test'
import { mkdtemp, rm, realpath, readFile, readdir, mkdir } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

test('文件夹创建、移组、改名与 Finder 路径一致；紧凑目录操作可用', { timeout: 60000 }, async () => {
  const dir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'tdocs-folders-')))
  const app = await electron.launch({ executablePath: process.env.TDOCS_TEST_EXE || path.join(process.cwd(), 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'),
    args: process.env.TDOCS_TEST_EXE ? ['--tdocs-test'] : ['.', '--tdocs-test'], colorScheme: null,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '', TDOCS_USER_DATA: path.join(dir, 'profile') } })
  try {
    const page = await app.firstWindow()
    await expect(page.locator('.save-status-saved')).toBeVisible()
    const folder = (name) => page.locator('.group-section').filter({ has: page.locator('.group-name').filter({ hasText: new RegExp(`^${name}$`) }) })
    const saved = () => expect(page.locator('.save-status-saved')).toBeVisible()
    const addFolder = async (name) => {
      await page.getByRole('button', { name: '新建文件夹', exact: true }).click()
      await page.getByRole('textbox', { name: '文件夹名称' }).fill(name)
      await page.getByRole('textbox', { name: '文件夹名称' }).press('Enter')
      await saved()
      await expect(folder(name)).toHaveCount(1)
    }
    await addFolder('长篇小说')
    await addFolder('短篇小说')
    await page.getByRole('button', { name: '在长篇小说中新建文档', exact: true }).click()
    await page.locator('.doc-title-input').first().fill('粮仓第一卷')
    await page.locator('.ProseMirror').fill('独立文件夹中的完整正文。')
    await saved()
    const root = path.join(dir, 'profile', 'Documents')
    await expect.poll(async () => readdir(path.join(root, '长篇小说'))).toEqual(['粮仓第一卷.md'])
    await expect(folder('长篇小说').locator('.doc-item')).toHaveCount(1)
    const row = folder('长篇小说').locator('.doc-item')
    assert.ok((await row.boundingBox()).height <= 36, JSON.stringify(await row.evaluate(el => ({height:el.getBoundingClientRect().height,children:[...el.children].map(c=>({class:c.className.baseVal||c.className,height:c.getBoundingClientRect().height}))}))))
    await row.getByRole('button', { name: '更多操作：粮仓第一卷', exact: true }).click()
    await page.getByRole('button', { name: '置顶', exact: true }).click()
    await saved()
    await expect(folder('长篇小说').locator('.group-count')).toHaveText('1')
    await expect(folder('长篇小说').locator('.doc-item')).toHaveCount(1)
    await row.click({ button: 'right' })
    await page.getByRole('button', { name: '移动到', exact: true }).click()
    await page.getByRole('button', { name: '短篇小说', exact: true }).click()
    await saved()
    await expect.poll(async () => readdir(path.join(root, '短篇小说'))).toEqual(['粮仓第一卷.md'])
    assert.deepEqual(await readdir(path.join(root, '长篇小说')), [])
    await page.getByRole('button', { name: '文件夹操作：短篇小说', exact: true }).click()
    await page.getByRole('button', { name: '重命名文件夹', exact: true }).click()
    await page.getByRole('textbox', { name: '文件夹名称' }).fill('已完成')
    await page.getByRole('textbox', { name: '文件夹名称' }).press('Enter')
    await saved()
    await expect.poll(async () => readdir(root)).toEqual(['已完成', '长篇小说'])
    assert.match(await readFile(path.join(root, '已完成', '粮仓第一卷.md'), 'utf8'), /完整正文/)
    await app.evaluate(({ shell }) => { shell.openPath = async (file) => { globalThis.openedFolder = file; return '' } })
    await page.getByRole('button', { name: '文件夹操作：已完成', exact: true }).click()
    await page.getByRole('button', { name: '在 Finder 中打开文件夹', exact: true }).click()
    await expect.poll(() => app.evaluate(() => globalThis.openedFolder)).toBe(path.join(root, '已完成'))
    await page.getByRole('button', { name: '折叠全部', exact: true }).click()
    await expect(folder('已完成').locator('.doc-item')).toHaveCount(0)
    await page.getByRole('textbox', { name: '搜索文档或文件夹' }).fill('已完成')
    await expect(page.locator('.doc-list .doc-item')).toHaveCount(1)
    await expect(page.locator('.doc-result-location')).toHaveText('已完成')
    await page.getByRole('button', { name: '清除搜索' }).click()
    await page.getByRole('button', { name: '展开全部', exact: true }).click()
    // Native DOM drag seam: move the same item without opening/exporting another copy.
    await folder('已完成').locator('.doc-item').evaluate((item) => {
      const transfer = new DataTransfer()
      transfer.setData('text/tdocs-doc', item.dataset.docId)
      const target = [...document.querySelectorAll('.group-section')].find(el => el.querySelector('.group-name')?.textContent === '长篇小说')
      target.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }))
    })
    await saved()
    await expect.poll(async () => readdir(path.join(root, '长篇小说'))).toEqual(['粮仓第一卷.md'])
    await page.getByRole('button', { name: '文件夹操作：长篇小说', exact: true }).click()
    await page.getByRole('button', { name: '重命名文件夹', exact: true }).click()
    await page.getByRole('textbox', { name: '文件夹名称' }).fill('不应保存的名称')
    await page.getByRole('textbox', { name: '文件夹名称' }).press('Escape')
    await expect(folder('长篇小说')).toHaveCount(1)
    await page.reload()
    await saved()
    await expect(folder('长篇小说').locator('.doc-item')).toHaveCount(1)
    await page.getByRole('button', { name: '文件夹操作：长篇小说', exact: true }).click()
    await page.getByRole('button', { name: '删除文件夹', exact: true }).click()
    await page.locator('.modal').getByRole('button', { name: '删除', exact: true }).click()
    await saved()
    await expect.poll(async () => readdir(root)).toEqual(['已完成', '粮仓第一卷.md'])
    assert.match(await readFile(path.join(root, '粮仓第一卷.md'), 'utf8'), /完整正文/)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    const shotDir = process.env.TDOCS_QA_SCREENSHOTS
    if (shotDir) {
      await mkdir(shotDir, { recursive: true })
      await page.screenshot({ path: path.join(shotDir, 'folders-light.png') })
      await page.evaluate(() => localStorage.setItem('inkdocs.theme.v1', 'dark'))
      await page.reload()
      await saved()
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
      await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows().find(w => w.isVisible())?.setSize(900, 650) })
      await page.screenshot({ path: path.join(shotDir, 'folders-dark-compact.png') })
    }
    assert.deepEqual(errors, [])
  } finally {
    const timer = setTimeout(() => app.process().kill('SIGKILL'), 4000)
    await app.close().catch(() => {})
    clearTimeout(timer)
    await rm(dir, { recursive: true, force: true })
  }
})
