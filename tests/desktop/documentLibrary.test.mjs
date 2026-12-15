import test from 'node:test'
import assert from 'node:assert/strict'
import { _electron as electron, expect } from '@playwright/test'
import { mkdtemp, rm, realpath, readFile, readdir, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

test('存储位置选中同名文档，文档目录只有用户文档，没有数据库和缓存', { timeout: 45000 }, async () => {
  const dir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'tdocs-library-')))
  const app = await electron.launch({
    executablePath: process.env.TDOCS_TEST_EXE || path.join(process.cwd(), 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'),
    args: process.env.TDOCS_TEST_EXE ? ['--tdocs-test'] : ['.', '--tdocs-test'],
    colorScheme: null,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '', TDOCS_USER_DATA: path.join(dir, 'profile') },
  })
  try {
    const page = await app.firstWindow()
    await page.locator('.new-doc-button').click()
    await page.locator('.doc-title-input').first().fill('可找到的文档')
    await page.locator('.ProseMirror').fill('Finder 中的文件必须是这篇正文。')
    await expect(page.locator('.save-status-saved')).toHaveText('已保存')
    await app.evaluate(({ shell }) => {
      globalThis.locatedDocument = ''
      shell.showItemInFolder = (file) => { globalThis.locatedDocument = file }
      shell.openPath = async (file) => { globalThis.locatedDocument = file; return '' }
    })
    await page.getByRole('button', { name: '存储位置', exact: true }).click()
    await expect.poll(() => app.evaluate(() => globalThis.locatedDocument)).not.toBe('')
    const target = await app.evaluate(() => globalThis.locatedDocument)
    assert.equal(path.basename(target), '可找到的文档.md', 'Finder 必须选中文档标题对应的真实文件，而不是应用数据目录')
    assert.match(await readFile(target, 'utf8'), /Finder 中的文件必须是这篇正文。/)
    const names = await readdir(path.dirname(target))
    assert.ok(names.every((name) => name.endsWith('.md')), '文档目录不应含数据库、缓存、日志或随机命名的文件')
    await page.locator('.doc-title-input').first().fill('修改后的标题')
    await expect(page.locator('.save-status-saved')).toHaveText('已保存')
    assert.deepEqual(await readdir(path.dirname(target)), ['修改后的标题.md'])
    const renamed = path.join(path.dirname(target), '修改后的标题.md')
    const count = await page.locator('.doc-item').count()
    await app.evaluate(({ app }, file) => app.emit('open-file', { preventDefault() {} }, file), renamed)
    await expect(page.locator('.doc-title-input').first()).toHaveValue('修改后的标题')
    await expect(page.locator('.save-status-saved')).toHaveText('已保存')
    assert.equal(await page.locator('.doc-item').count(), count, '从 Finder 打开已有文档应回到同一篇，不重复导入')
    await page.locator('.ProseMirror').fill('字面符号 **星号** 与 [方括号]')
    await page.locator('.ProseMirror').evaluate((el) => {
      const data = new DataTransfer()
      data.setData('text/html', '<p>内嵌图片：</p><img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aB4sAAAAASUVORK5CYII=" alt="图片正文">')
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
    })
    await expect(page.locator('.save-status-saved')).toHaveText('已保存')
    const complete = await readFile(renamed, 'utf8')
    assert.ok(complete.includes('data:image/png;base64,'), '独立文档不能省略内嵌图片')
    assert.ok(complete.includes('\\*\\*星号\\*\\*'), '正文中的 Markdown 符号不能变成格式而丢失')
    await page.reload()
    await expect(page.locator('.doc-title-input').first()).toHaveValue('修改后的标题')
    await expect(page.locator('.save-status-saved')).toHaveText('已保存')
    assert.deepEqual(await readdir(path.dirname(target)), ['修改后的标题.md'])
    await writeFile(renamed, '# 外部的新版本\n\n保留原始 Markdown。\n')
    await page.locator('.ProseMirror').fill('应用中的另一份草稿')
    await expect(page.locator('.save-status-failed')).toHaveText('保存失败')
    assert.match(await readFile(renamed, 'utf8'), /外部的新版本/)
    await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 1 }) })
    await page.getByRole('button', { name: '读取磁盘版本', exact: true }).click()
    await expect(page.locator('.markdown-source')).toHaveValue('# 外部的新版本\n\n保留原始 Markdown。\n')
    assert.equal(await page.locator('.doc-item').count(), count)
    await page.locator('.new-doc-button').click()
    await page.locator('.doc-title-input').first().fill('删除验证')
    await page.locator('.ProseMirror').fill('删除失败时必须保留')
    await expect(page.locator('.save-status-saved')).toHaveText('已保存')
    await app.evaluate(({ shell }) => { shell.trashItem = async () => { throw new Error('测试文件正在使用') } })
    const requestDelete = async () => {
      await page.locator('.doc-item').filter({ hasText: '删除验证' }).click({ button: 'right' })
      await page.getByRole('button', { name: '删除', exact: true }).click()
      await page.getByRole('button', { name: '删除', exact: true }).click()
    }
    await requestDelete()
    await expect(page.locator('.file-notice')).toContainText('未能删除文档')
    await expect(page.locator('.doc-item').filter({ hasText: '删除验证' })).toHaveCount(1)
    assert.match(await readFile(path.join(path.dirname(target), '删除验证.md'), 'utf8'), /删除失败时必须保留/)
    await app.evaluate(({ shell }) => { shell.trashItem = async (file) => {
      await process.getBuiltinModule('fs').promises.rename(file, process.env.TDOCS_USER_DATA + '/test-trashed.md')
    } })
    await requestDelete()
    await expect.poll(async () => (await readdir(path.dirname(target))).includes('删除验证.md')).toBe(false)
    await expect(page.locator('.doc-item').filter({ hasText: '删除验证' })).toHaveCount(0)
  } finally {
    const timer = setTimeout(() => app.process().kill('SIGKILL'), 4000)
    await app.close().catch(() => {})
    clearTimeout(timer)
    await rm(dir, { recursive: true, force: true })
  }
})
