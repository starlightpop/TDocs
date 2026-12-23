import test from 'node:test'
import assert from 'node:assert/strict'
import { _electron as electron, expect } from '@playwright/test'
import { mkdtemp, rm, mkdir } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const launch = (profile) => electron.launch({
  executablePath: process.env.TDOCS_TEST_EXE || path.join(process.cwd(), 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'),
  args: process.env.TDOCS_TEST_EXE ? ['--tdocs-test'] : ['.', '--tdocs-test'],
  colorScheme: null,
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '', TDOCS_USER_DATA: profile },
})

test('侧栏同文件夹多文档独立展开、顶部多标签页与左右分屏对照', { timeout: 90000 }, async () => {
  const profile = await mkdtemp(path.join(os.tmpdir(), 'tdocs-multi-doc-'))
  let app
  try {
    app = await launch(profile)
    const page = await app.firstWindow()
    await expect(page.locator('.save-status-saved')).toBeVisible()

    const filler = '<p>沈青禾回到青禾铺时，何嫂已经把柜面收拾出一块空地方，桌上留着昨晚没核完的账册。</p>'.repeat(18)
    await page.evaluate((filler) => {
      const groups = [{ id: 'g-novel', name: '长篇小说', collapsed: false, pinned: false }]
      const docs = [
        {
          id: 'doc-lc1', title: '粮仓1', group: 'g-novel', updatedAt: 5000,
          content: `<h1>第139章 县城风声</h1>${filler}<h1>第140章 借道青禾镇</h1><p>第一卷结尾的线索在这里。</p>`,
        },
        {
          id: 'doc-lc2', title: '粮仓2', group: 'g-novel', updatedAt: 6000,
          content: `<h1>第141章 小满少进两趟城</h1>${filler}<h1>第142章 新账与旧债</h1><p>第二卷正文持续更新。</p>`,
        },
        {
          id: 'doc-set', title: '人物设定', group: 'g-novel', updatedAt: 4000,
          content: '<h2>核心人物</h2><p>沈青禾：青禾铺掌柜；何嫂：铺子管事。</p><h2>地理线索</h2><p>青禾镇距县城三十里。</p>',
        },
      ]
      localStorage.setItem('inkdocs.groups.v1', JSON.stringify(groups))
      localStorage.setItem('inkdocs.documents.v1', JSON.stringify({ format: 2, savedAt: Date.now() + 1000, docs }))
      localStorage.setItem('inkdocs.activeDoc.v1', 'doc-lc2')
      localStorage.setItem('inkdocs.welcomeSeed.0.2.0-document-preview', '1')
    }, filler)

    await page.reload()
    await expect(page.locator('.save-status-saved')).toBeVisible()
    await expect(page.locator('.doc-title-input').first()).toHaveValue('粮仓2')

    // 1. 侧栏多篇文档独立展开：当前在“粮仓2”，点击“粮仓1”和“人物设定”的展开箭头，三篇目录同时展开且不打断当前文档
    await page.getByRole('button', { name: '展开目录：粮仓1', exact: true }).click()
    await expect(page.locator('.doc-title-input').first()).toHaveValue('粮仓2')
    await page.getByRole('button', { name: '展开目录：人物设定', exact: true }).click()
    await expect(page.locator('.doc-title-input').first()).toHaveValue('粮仓2')
    await expect(page.locator('.doc-item-wrap > .doc-heading-tree')).toHaveCount(3)

    // 从未激活的“粮仓1”目录中直接点击“第140章 借道青禾镇”：自动切到粮仓1并高亮该章
    await page.locator('.doc-heading', { hasText: '第140章 借道青禾镇' }).click()
    await expect(page.locator('.doc-title-input').first()).toHaveValue('粮仓1')
    await expect(page.locator('.doc-heading.active')).toHaveText('第140章 借道青禾镇')
    // “粮仓1”和“人物设定”仍保持展开
    await expect(page.locator('.doc-item-wrap > .doc-heading-tree')).toHaveCount(2)
    await page.getByRole('button', { name: '展开目录：粮仓2', exact: true }).click()
    await expect(page.locator('.doc-item-wrap > .doc-heading-tree')).toHaveCount(3)

    // 2. 顶部多文档标签页：已打开“粮仓2”与“粮仓1”，可一键来回切换、新建和关闭
    await expect(page.locator('.tab-bar .doc-tab')).toHaveCount(2)
    await page.locator('.doc-tab[data-tab-id="doc-lc2"]').click()
    await expect(page.locator('.doc-title-input').first()).toHaveValue('粮仓2')
    await page.locator('.doc-tab[data-tab-id="doc-lc1"]').click()
    await expect(page.locator('.doc-title-input').first()).toHaveValue('粮仓1')

    // 3. 左右对照分屏：一键开启分屏、切换对照文档、跳章、互换左右、同文档实时同步与关闭
    await page.getByRole('button', { name: '左右分屏对照', exact: true }).click()
    await expect(page.locator('.split-pane')).toBeVisible()
    await expect(page.locator('.split-pane .split-page')).toContainText('小满少进两趟城')

    // 切换右侧对照文档为“人物设定”并验证内容
    await page.locator('.split-doc-select').selectOption('doc-set')
    await expect(page.locator('.split-pane .split-page')).toContainText('青禾镇距县城三十里')

    // 截图保留给视觉验收
    const qaDir = '/Users/twffsz/.gemini/antigravity/brain/93d3fd0f-48c0-4966-a51b-ebd9b2c2ccf9/scratch/multi-verify'
    await mkdir(qaDir, { recursive: true })
    await page.screenshot({ path: `${qaDir}/01-light-multi-split.png` })

    // 切到“霞光”主题再拍一张，检查标签栏/分屏栏与主题色完全同步
    await page.getByRole('button', { name: '设置', exact: true }).click()
    await page.locator('.settings-nav').getByRole('button', { name: '外观', exact: true }).click()
    await page.getByRole('button', { name: '霞光主题', exact: true }).click()
    await page.keyboard.press('Escape')
    await page.waitForTimeout(200)
    await page.screenshot({ path: `${qaDir}/02-sunset-multi-split.png` })

    // 切到“星夜”深色主题拍一张
    await page.getByRole('button', { name: '设置', exact: true }).click()
    await page.locator('.settings-nav').getByRole('button', { name: '外观', exact: true }).click()
    await page.getByRole('button', { name: '星夜主题', exact: true }).click()
    await page.keyboard.press('Escape')
    await page.waitForTimeout(200)
    await page.screenshot({ path: `${qaDir}/03-stars-multi-split.png` })

    // 点击“互换左右”：人物设定进入主编辑区，粮仓1进入右侧分屏
    await page.getByRole('button', { name: '与主编辑区互换', exact: true }).click()
    await expect(page.locator('.doc-title-input').first()).toHaveValue('人物设定')
    await expect(page.locator('.split-pane .split-page')).toContainText('借道青禾镇')

    // 同文档对照实时同步：右侧也选“人物设定”，在左侧输入文字，右侧立即更新
    await page.locator('.split-doc-select').selectOption('doc-set')
    await page.locator('.ProseMirror').evaluate((el) => {
      el.editor.commands.focus('end')
      el.editor.commands.insertContent('新增对照设定条目')
    })
    await expect(page.locator('.split-pane .split-page')).toContainText('新增对照设定条目')

    // 关闭分屏 & 关闭多余标签页
    await page.getByRole('button', { name: '关闭分屏', exact: true }).click()
    await expect(page.locator('.split-pane')).toHaveCount(0)

    const beforeTabs = await page.locator('.tab-bar .doc-tab').count()
    assert.ok(beforeTabs >= 2)
    await page.locator('.doc-tab[data-tab-id="doc-lc1"] .doc-tab-close').click()
    await expect(page.locator('.tab-bar .doc-tab')).toHaveCount(beforeTabs - 1)
  } finally {
    if (app) {
      const timer = setTimeout(() => app.process().kill('SIGKILL'), 4000)
      await app.close().catch(() => {})
      clearTimeout(timer)
    }
    await rm(profile, { recursive: true, force: true })
  }
})
