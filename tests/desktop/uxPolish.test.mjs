import test from 'node:test'
import assert from 'node:assert/strict'
import { _electron as electron, expect } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const launch = (profile) => electron.launch({
  executablePath: process.env.TDOCS_TEST_EXE || path.join(process.cwd(), 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'),
  args: process.env.TDOCS_TEST_EXE ? ['--tdocs-test'] : ['.', '--tdocs-test'],
  colorScheme: null,
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '', TDOCS_USER_DATA: profile },
})

test('查找连续回车不误改正文、大纲单击不卡批量栏、链接弹窗与快速跳转正常', { timeout: 90000 }, async () => {
  const profile = await mkdtemp(path.join(os.tmpdir(), 'tdocs-ux-polish-'))
  let app
  try {
    app = await launch(profile)
    let page = await app.firstWindow()
    await expect(page.locator('.save-status-saved')).toBeVisible()

    const para = '<p>沈青禾回到青禾铺时，何嫂已经把柜面收拾出一块空地方。他推开门，把桌上的书放回原来的位置。</p>'
    const novel = Array.from({ length: 40 }, (_, i) => `<h2>第${i + 1}章  青禾往事</h2>` + para.repeat(12)).join('')
    await page.evaluate((content) => {
      const docs = [
        { id: 'ux-novel', title: '长篇测试', content, updatedAt: 5000 },
        { id: 'ux-short', title: '短篇笔记', content: '<h1>短篇标题</h1><p>这里是短篇正文。</p>', updatedAt: 4000 },
      ]
      localStorage.setItem('inkdocs.documents.v1', JSON.stringify({ format: 2, savedAt: Date.now() + 1000, docs }))
      localStorage.setItem('inkdocs.activeDoc.v1', 'ux-novel')
      localStorage.setItem('inkdocs.welcomeSeed.0.2.0-document-preview', '1')
    }, novel)

    await page.reload()
    await expect(page.locator('.save-status-saved')).toBeVisible()
    await expect(page.locator('.ProseMirror h2')).toHaveCount(40)

    // 1. 状态栏显示准确中文字数，且纯文本长篇不弹红黄“文档偏大/压缩图片”焦虑芯片
    const statusText = await page.locator('.statusbar').innerText()
    assert.match(statusText, /\d[\d,]* 字/)
    await expect(page.locator('.statusbar-chip-danger')).toHaveCount(0)
    await expect(page.locator('.statusbar-chip-warn')).toHaveCount(0)

    // 2. 查找连续按 Enter 3 次：焦点留在查找框，正文一字不改、计数不变
    await page.keyboard.press('Meta+f')
    const findInput = page.locator('.find-replace input').first()
    await findInput.fill('他')
    await expect(page.locator('.find-count')).toContainText('/480')
    const beforeHtml = await page.locator('.ProseMirror').evaluate((el) => el.editor.getHTML())
    await findInput.press('Enter')
    await findInput.press('Enter')
    await findInput.press('Enter')
    assert.equal(await page.evaluate(() => document.activeElement?.closest('.find-replace') !== null), true, '连续按回车后焦点应保持在查找框内')
    assert.equal(await page.locator('.ProseMirror').evaluate((el) => el.editor.getHTML()), beforeHtml, '查找连续回车绝不能误删或拆分正文')
    await page.keyboard.press('Escape')
    await expect(page.locator('.find-replace')).toHaveCount(0)

    // 3. 右侧大纲单击章节：直接跳转，不弹出“已选 1 项”批量工具条
    await page.locator('.statusbar-link').filter({ hasText: '大纲' }).click()
    await expect(page.locator('.outline-panel')).toBeVisible()
    await page.locator('.outline-row').nth(30).click()
    await expect(page.locator('.outline-actions')).toHaveCount(0)
    await expect(page.locator('.outline-row').nth(30)).toHaveClass(/active/)
    await page.locator('.outline-panel [aria-label="关闭大纲"]').click()

    // 4. 顶栏标题清空时不立即弹回“无标题文档”；失焦或确认后才写入
    const titleInput = page.locator('.doc-title-input').first()
    await titleInput.click()
    await titleInput.fill('')
    await page.waitForTimeout(450)
    assert.equal(await titleInput.inputValue(), '', '聚焦清空期间不应强制弹回默认标题')
    await titleInput.fill('青禾新卷')
    await titleInput.press('Enter')
    await expect(page.locator('.save-status-saved')).toBeVisible()
    await expect(titleInput).toHaveValue('青禾新卷')

    // 5. ⌘K 快速跳转切换到短篇文档，且工具栏不卸载闪烁
    await page.evaluate(() => {
      window.__toolbarRemoved = false
      const obs = new MutationObserver(() => {
        if (!document.querySelector('.toolbar')) window.__toolbarRemoved = true
      })
      obs.observe(document.body, { childList: true, subtree: true })
    })
    await page.keyboard.press('Meta+k')
    await expect(page.locator('.quick-jump-dialog')).toBeVisible()
    await page.locator('.quick-jump-dialog input').fill('短篇笔记')
    await page.keyboard.press('Enter')
    await expect(page.locator('.ProseMirror h1')).toHaveText('短篇标题')
    assert.equal(await page.evaluate(() => window.__toolbarRemoved), false, '切换文档时工具栏不应卸载跳动')

    // 6. 工具栏“插入 → 链接”打开应用内弹窗，不抛 prompt 错误也不残留遮罩
    let pageErr = null
    page.on('pageerror', (e) => { pageErr = e.message })
    await page.locator('.ProseMirror').click()
    await page.locator('.grouped-toolbar').getByRole('button', { name: '插入', exact: true }).click()
    await page.locator('.grouped-toolbar').getByRole('button', { name: '链接', exact: true }).click()
    await expect(page.locator('.link-modal')).toBeVisible()
    await page.locator('.link-modal-input').fill('example.com')
    await page.locator('.link-modal-input').press('Enter')
    await expect(page.locator('.link-modal')).toHaveCount(0)
    assert.equal(pageErr, null)
    await expect(page.locator('.ProseMirror a[href="https://example.com"]')).toHaveCount(1)

    // 7. 斜杠菜单空 query 按 Backspace 真正删除 `/` 并关闭菜单
    await page.locator('.ProseMirror').click()
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    await page.keyboard.type('/')
    await expect(page.locator('.slash-menu')).toBeVisible()
    await page.keyboard.press('Backspace')
    await expect(page.locator('.slash-menu')).toHaveCount(0)
    assert.equal((await page.locator('.ProseMirror p').last().innerText()).trim(), '')

    // 8. 顶栏与设置图标完整（版本历史使用 history 图标，关于页有 info 图标），顶栏提示向下显示
    await page.getByRole('button', { name: '设置', exact: true }).click()
    await expect(page.locator('.settings-nav button').last().locator('svg')).toHaveCount(1)
    await page.keyboard.press('Escape')
    const tipClass = await page.locator('.topbar [data-tip]').first().getAttribute('class')
    assert.match(tipClass || '', /tip-bottom/)

    // 9. 主题色彩同步：切到青野/霞光/暖米后，编辑纸张与按钮必须同步变色（不再是纯白）
    for (const [themeName] of [['青野'], ['霞光'], ['暖米']]) {
      await page.getByRole('button', { name: '设置', exact: true }).click()
      await page.locator('.settings-nav').getByRole('button', { name: '外观', exact: true }).click()
      await page.getByRole('button', { name: `${themeName}主题`, exact: true }).click()
      await page.keyboard.press('Escape')
      await expect.poll(() => page.evaluate(() => ({
        pageBg: getComputedStyle(document.querySelector('.document-page')).backgroundColor,
        newBtnBg: getComputedStyle(document.querySelector('.new-doc-button')).backgroundColor,
        openBtnBg: getComputedStyle(document.querySelector('.open-file-button')).backgroundColor,
        exportBtnBg: getComputedStyle(document.querySelector('.topbar-right .btn')).backgroundColor,
      }))).toEqual({
        pageBg: expect.not.stringMatching(/^rgb\(255,\s*255,\s*255\)$/),
        newBtnBg: expect.not.stringMatching(/^rgb\(255,\s*255,\s*255\)$/),
        openBtnBg: expect.not.stringMatching(/^rgb\(255,\s*255,\s*255\)$/),
        exportBtnBg: expect.not.stringMatching(/^rgb\(255,\s*255,\s*255\)$/),
      })
    }

    // 10. 三点菜单（...）开关与消失判定：点自身收起、点分隔线不误关、点导出/设置立刻收起
    const moreBtn = page.locator('.doc-item.active .doc-more-btn')
    await moreBtn.click()
    await expect(page.locator('.context-menu')).toBeVisible()
    await expect(page.locator('.doc-item.active')).toHaveClass(/menu-open/)
    // 点击菜单分隔线不误关
    await page.locator('.context-menu .menu-sep').first().click({ force: true })
    await expect(page.locator('.context-menu')).toBeVisible()
    // 再点一次同一个三点按钮直接收起
    await moreBtn.click()
    await expect(page.locator('.context-menu')).toHaveCount(0)
    // 重新打开后点击顶栏“导出”（即便带 stopPropagation）也应立刻关掉三点菜单
    await moreBtn.click()
    await expect(page.locator('.context-menu')).toBeVisible()
    await page.locator('.topbar-right .btn').click()
    await expect(page.locator('.context-menu')).toHaveCount(0)
    await page.keyboard.press('Escape')

    // 11. 链接轻浮层、章节字数与专注模式（⇧⌘F）
    await page.locator('.ProseMirror a[href="https://example.com"]').click()
    await expect(page.locator('.link-popover')).toBeVisible()
    await page.keyboard.press('Meta+Shift+f')
    await expect(page.locator('.app')).toHaveAttribute('data-focus', 'true')
    await page.keyboard.press('Escape')
    await expect(page.locator('.app')).not.toHaveAttribute('data-focus', 'true')

    // 12. 切回长篇验证本章字数与重启后记忆阅读滚动位置
    await page.locator('[data-doc-id="ux-novel"]').click()
    await expect(page.locator('.ProseMirror h2')).toHaveCount(40)
    await expect(page.locator('.statusbar-chapter')).toContainText('本章')
    await page.locator('.canvas').evaluate((el) => { el.scrollTop = 2400 })
    await page.waitForTimeout(950)
    await app.close()
    app = await launch(profile)
    page = await app.firstWindow()
    await expect(page.locator('.save-status-saved')).toBeVisible()
    await expect(page.locator('.ProseMirror h2')).toHaveCount(40)
    await expect.poll(() => page.locator('.canvas').evaluate((el) => el.scrollTop), { timeout: 5000 }).toBeGreaterThan(1500)
  } finally {
    if (app) {
      const timer = setTimeout(() => app.process().kill('SIGKILL'), 4000)
      await app.close().catch(() => {})
      clearTimeout(timer)
    }
    await rm(profile, { recursive: true, force: true })
  }
})
