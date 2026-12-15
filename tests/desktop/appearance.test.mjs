import test from 'node:test'
import assert from 'node:assert/strict'
import { _electron as electron, expect } from '@playwright/test'
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

test('顶部两行分组、字体段落插入操作，以及风景主题切换不修改文档', { timeout: 90000 }, async () => {
  const profile = await mkdtemp(path.join(os.tmpdir(), 'tdocs-appearance-'))
  const app = await electron.launch({ executablePath: process.env.TDOCS_TEST_EXE || path.join(process.cwd(), 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'), args: process.env.TDOCS_TEST_EXE ? ['--tdocs-test'] : ['.', '--tdocs-test'], colorScheme: null, env: { ...process.env, ELECTRON_RUN_AS_NODE: '', TDOCS_USER_DATA: profile } })
  const qa = 'release/qa-0.2.19'
  await mkdir(qa, { recursive: true })
  try {
    const page = await app.firstWindow()
    await expect(page.locator('.save-status-saved')).toBeVisible()
    await page.locator('.new-doc-button').click()
    await page.locator('.doc-title-input').first().fill('夏日书页 · 顶部布局与主题检查')
    const body = page.locator('.ProseMirror')
    await body.evaluate(el => el.editor.commands.setContent('<h1>沿着河岸，慢慢写</h1><p>午后有风，树影落在书页上。写下眼前的生活，也为下一章留一点期待。</p><h2>第一章 · 夏日</h2><p>正文始终清楚，背景只在页边轻轻铺开。</p><h2>第二章 · 潮声</h2><p>切换主题不会改变文字、选区与文档历史。</p>', true))
    await expect(page.locator('.save-status-saved')).toBeVisible()
    const toolbar = page.locator('.grouped-toolbar')
    await expect(toolbar.getByRole('group', { name: '编辑历史' })).toBeVisible()
    await expect(toolbar.getByRole('group', { name: '文字样式' })).toBeVisible()
    // Commands preserve the actual selected text when opening a category menu.
    await body.evaluate(el => el.editor.chain().focus().setTextSelection(3).run())
    await toolbar.getByRole('button', { name: '字体', exact: true }).click()
    await expect(page.locator('.toolbar-font-controls')).toBeVisible()
    await page.locator('.tb-font-btn').first().click()
    await page.locator('.font-menu').getByRole('button', { name: '三号', exact: true }).click()
    assert.equal(await body.evaluate(el => el.editor.getAttributes('textStyle').fontSize), '16px')
    await page.keyboard.press('Escape')
    await toolbar.getByRole('button', { name: '字体', exact: true }).click()
    await page.locator('.tb-font-btn-wide').click()
    await page.locator('.font-menu').getByRole('button', { name: '楷体', exact: true }).click()
    assert.match(await body.evaluate(el => el.editor.getAttributes('textStyle').fontFamily), /Kaiti/)
    await page.keyboard.press('Escape')
    await toolbar.getByRole('button', { name: '段落', exact: true }).click()
    await toolbar.getByRole('button', { name: '居中对齐', exact: true }).click()
    assert.equal(await body.evaluate(el => el.editor.state.selection.$from.parent.attrs.textAlign), 'center')
    await toolbar.getByRole('button', { name: '插入', exact: true }).click()
    await toolbar.getByRole('button', { name: '表格', exact: true }).click()
    await expect(page.locator('.table-grid-pop')).toBeVisible()
    await page.locator('.table-grid-cell').nth(7).click()
    await expect(body.locator('table tr')).toHaveCount(2)
    await toolbar.getByRole('button', { name: '插入', exact: true }).click()
    await toolbar.getByRole('button', { name: '删除表格', exact: true }).click()
    await expect(body.locator('table')).toHaveCount(0)
    await body.evaluate(el => el.editor.commands.setContent('<h1>沿着河岸，慢慢写</h1><p>午后有风，树影落在书页上。写下眼前的生活，也为下一章留一点期待。</p><h2>第一章 · 夏日</h2><p>正文始终清楚，背景只在页边轻轻铺开。</p><h2>第二章 · 潮声</h2><p>切换主题不会改变文字、选区与文档历史。</p>', true))
    await page.locator('.save-status-saved').waitFor()
    // Snapshot document state after intentional isolated editing; appearance must not touch it.
    const snapshot = () => page.evaluate(async () => {
      const db = await new Promise(resolve => { const r = indexedDB.open('tdocs.v1', 1); r.onsuccess = () => resolve(r.result) })
      const docs = await new Promise(resolve => { const r = db.transaction('docs').objectStore('docs').getAll(); r.onsuccess = () => resolve(r.result) })
      db.close(); return JSON.stringify(docs)
    })
    const before = await snapshot()
    for (const [key, name] of [['sky','晴空'], ['meadow','青野'], ['sunset','霞光'], ['tide','潮汐'], ['stars','星夜']]) {
      await page.getByRole('button', { name: '设置', exact: true }).click()
      await page.locator('.settings-nav').getByRole('button', { name: '外观', exact: true }).click()
      await page.getByRole('button', { name: `${name}主题`, exact: true }).click()
      await expect(page.locator('html')).toHaveAttribute('data-palette', key)
      await expect(page.getByRole('button', { name: `${name}主题`, exact: true })).toHaveAttribute('aria-pressed', 'true')
      if (key === 'sky') await page.screenshot({ path: `${qa}/appearance-picker.png` })
      await page.keyboard.press('Escape')
      const backgrounds = await page.evaluate(() => ({ main: getComputedStyle(document.querySelector('.main')).backgroundImage, canvas: getComputedStyle(document.querySelector('.canvas')).backgroundColor }))
      assert.notEqual(backgrounds.main, 'none')
      assert.equal(backgrounds.canvas, 'rgba(0, 0, 0, 0)')
      await page.screenshot({ path: `${qa}/${key}-1280.png`, animations: 'disabled' })
    }
    // Returning to a plain theme clears the scene instead of leaking its CSS variables.
    await page.getByRole('button', { name: '设置', exact: true }).click()
    await page.locator('.settings-nav').getByRole('button', { name: '外观', exact: true }).click()
    await page.getByRole('button', { name: '清新白主题', exact: true }).click()
    await expect(page.locator('html')).toHaveAttribute('data-scene','false')
    assert.equal(await page.locator('.main').evaluate(el => getComputedStyle(el).backgroundImage),'none')
    await page.getByRole('button', { name: '晴空主题', exact: true }).click()
    await page.keyboard.press('Escape')
    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('data-palette','sky')
    await expect(page.locator('.save-status-saved')).toBeVisible()
    assert.equal(await snapshot(), before, 'Theme selection and reload preserve the entire document record')
    const layout = []
    for (const width of [1280, 900]) {
      await app.evaluate(({ BrowserWindow }, width) => BrowserWindow.getAllWindows()[0].setSize(width, 860), width)
      const result = await page.evaluate(() => {
        const rect = el => { const r = el.getBoundingClientRect(); return { x:r.x, right:r.right, y:r.y, bottom:r.bottom, width:r.width, height:r.height } }
        const top = document.querySelector('.topbar'), toolbar = document.querySelector('.grouped-toolbar')
        const actions = [...top.querySelectorAll('button, input')].filter(el => getComputedStyle(el).display !== 'none')
        return { width: innerWidth, top:rect(top), toolbar:rect(toolbar), toolbarParent:rect(toolbar.parentElement), actions:actions.map(el=>({name:el.getAttribute('aria-label')||el.textContent, ...rect(el)})), overflow:document.documentElement.scrollWidth > innerWidth }
      })
      assert.equal(result.overflow,false)
      assert.ok(result.toolbar.height <= 54, 'Normal-width workspace fits its tools on one row')
      assert.ok(result.actions.every(a => a.x >= 78 && a.right <= result.width && a.y >= result.top.y && a.bottom <= result.top.bottom))
      assert.ok(result.toolbar.right <= result.toolbarParent.right + 1)
      layout.push(result)
      await page.screenshot({ path: `${qa}/sky-${width}.png` })
    }
    await page.getByRole('button', { name: '大纲 (3)', exact: true }).click()
    await page.screenshot({ path: `${qa}/sky-900-outline.png` })
    assert.equal(await toolbar.evaluate(el => {
      const outer = el.getBoundingClientRect()
      return [...el.children].filter(c => getComputedStyle(c).display !== 'none').every(c => { const r = c.getBoundingClientRect(); return r.left >= outer.left && r.right <= outer.right + 1 })
    }), true, 'Visible controls remain reachable with outline open; hidden tooltip bounds do not count')
    await page.screenshot({ path: `${qa}/sky-900-outline.png` })
    await writeFile(`${qa}/layout-result.json`,JSON.stringify(layout,null,2))
  } finally {
    const timer = setTimeout(() => app.process().kill('SIGKILL'), 4000)
    await app.close().catch(() => {}); clearTimeout(timer)
    await rm(profile,{ recursive:true, force:true })
  }
})
