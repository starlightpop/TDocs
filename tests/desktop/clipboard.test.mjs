import test from 'node:test'
import assert from 'node:assert/strict'
import { _electron as electron, expect } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

test('复制粘贴全链路：无多余空行、行内不断行、内部保真、外部脏 HTML 清洗、代码块保护与快捷键', { timeout: 90000 }, async () => {
  const profile = await mkdtemp(path.join(os.tmpdir(), 'tdocs-clipboard-'))
  let app
  try {
    app = await electron.launch({
      executablePath: process.env.TDOCS_TEST_EXE || path.join(process.cwd(), 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'),
      args: process.env.TDOCS_TEST_EXE ? ['--tdocs-test'] : ['.', '--tdocs-test'],
      colorScheme: null,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '', TDOCS_USER_DATA: profile },
    })
    const page = await app.firstWindow()
    await expect(page.locator('.save-status-saved')).toBeVisible()
    await page.locator('.new-doc-button').click()

    const editor = page.locator('.ProseMirror')

    // Helper: 派发原生 copy / cut 事件并捕获写入 clipboardData 的 text/plain 与 text/html
    const dispatchCopy = (type = 'copy') => editor.evaluate((el, evType) => {
      const store = {}
      const fakeData = {
        setData(k, v) { store[k] = v },
        getData(k) { return store[k] || '' },
      }
      const ev = new Event(evType, { bubbles: true, cancelable: true })
      Object.defineProperty(ev, 'clipboardData', { value: fakeData })
      el.dispatchEvent(ev)
      return { text: store['text/plain'] ?? null, html: store['text/html'] ?? null, prevented: ev.defaultPrevented }
    }, type)

    // Helper: 派发原生 paste 事件
    const dispatchPaste = ({ text = '', html = '' }) => editor.evaluate((el, payload) => {
      const data = new DataTransfer()
      if (payload.text) data.setData('text/plain', payload.text)
      if (payload.html) data.setData('text/html', payload.html)
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
    }, { text, html })

    // 1. 普通多段复制：自然段落之间单换行（彻底无多余空行），不强加 Markdown 符号，且保留中文全角缩进
    await editor.evaluate((el) => {
      el.editor.commands.setContent(
        '<h1>第一章 回家</h1><p>　　沈青禾推开门。</p><p>　　桌上是<strong>热茶</strong>。</p>',
        true,
      )
      el.editor.commands.selectAll()
    })
    const copiedNormal = await dispatchCopy('copy')
    assert.equal(copiedNormal.prevented, true, 'copy 事件应由 TDocs 干净序列化接管')
    assert.equal(
      copiedNormal.text,
      '第一章 回家\n　　沈青禾推开门。\n　　桌上是热茶。',
      '复制到其他应用的纯文本自然段间必须是单换行、无多余空行、无 #/** 符号、保留全角缩进',
    )
    assert.ok(!copiedNormal.text.includes('\n\n'), '自然段之间不应出现空行')

    // 2. 真实空段保留空行 & 表格使用 Tab 分列
    await editor.evaluate((el) => {
      el.editor.commands.setContent(
        '<p>上一段</p><p></p><p>下一段</p><table><tbody><tr><th>姓名</th><th>身份</th></tr><tr><td>沈青禾</td><td>掌柜</td></tr></tbody></table>',
        true,
      )
      el.editor.commands.selectAll()
    })
    const copiedEmptyAndTable = await dispatchCopy('copy')
    assert.equal(copiedEmptyAndTable.text, '上一段\n\n下一段\n姓名\t身份\n沈青禾\t掌柜')

    // 3. 行内局部选区复制：HTML 不外包 <p>，粘到另一句话中间绝不劈断段落或生空行
    await editor.evaluate((el) => {
      el.editor.commands.setContent('<p>沈青禾回到青禾铺</p><p>前面后面</p>', true)
      // 选中第一段的“青禾铺”（pos 6..9）
      const doc = el.editor.state.doc
      const text = doc.child(0).textContent
      const idx = text.indexOf('青禾铺')
      el.editor.commands.setTextSelection({ from: 1 + idx, to: 1 + idx + 3 })
    })
    const copiedInline = await dispatchCopy('copy')
    assert.equal(copiedInline.text, '青禾铺')
    assert.ok(!/<p\b/i.test(copiedInline.html), '行内局部选区 HTML 不能外包 <p>')
    // 把光标放到第二段“前面|后面”中间粘贴
    await editor.evaluate((el) => {
      const firstSize = el.editor.state.doc.child(0).nodeSize
      el.editor.commands.setTextSelection(firstSize + 1 + 2)
    })
    await dispatchPaste({ text: copiedInline.text, html: copiedInline.html })
    const afterInlinePaste = await editor.evaluate((el) => ({
      paraCount: el.editor.state.doc.childCount,
      secondText: el.editor.state.doc.child(1).textContent,
    }))
    assert.equal(afterInlinePaste.paraCount, 2, '行内粘贴不能把目标段落劈成多段')
    assert.equal(afterInlinePaste.secondText, '前面青禾铺后面')

    // 4. TDocs 内部复制粘贴 100% 保留字体、颜色、居中对齐与标题级别（不因 Markdown 误判丢失样式）
    await editor.evaluate((el) => {
      el.editor.commands.setContent(
        '<h1 style="text-align: center"><span style="color: rgb(229, 72, 77); font-family: Georgia">红色居中标题</span></h1><p><u>下划线</u>与<mark data-color="#ffe58a" style="background-color: #ffe58a">荧光高亮</mark></p>',
        true,
      )
      el.editor.commands.selectAll()
    })
    const copiedStyled = await dispatchCopy('copy')
    // 清空文档，在空段落粘贴内部复制内容：不能残留前置空行，且所有样式完好
    await editor.evaluate((el) => {
      el.editor.commands.setContent('<p></p>', true)
      el.editor.commands.setTextSelection(1)
    })
    await dispatchPaste({ text: copiedStyled.text, html: copiedStyled.html })
    const internalResult = await editor.evaluate((el) => ({
      html: el.editor.getHTML(),
      childCount: el.editor.state.doc.childCount,
      firstType: el.editor.state.doc.child(0).type.name,
      firstAlign: el.editor.state.doc.child(0).attrs.textAlign,
    }))
    assert.equal(internalResult.childCount, 2, '空段粘贴结构块不能多留空段落')
    assert.equal(internalResult.firstType, 'heading')
    assert.equal(internalResult.firstAlign, 'center')
    assert.match(internalResult.html, /color:\s*rgb\(229,\s*72,\s*77\)/i)
    assert.match(internalResult.html, /font-family:\s*Georgia/i)
    assert.match(internalResult.html, /<u>下划线<\/u>/)
    assert.match(internalResult.html, /<mark/)

    // 5. 外部脏 HTML 清洗（模拟 Google Docs 假加粗 + Word 空 <p>&nbsp;</p> + 网页深色隐身黑字与白底块 + 语义红字）
    const dirtyExternalHtml = `
      <meta charset="utf-8">
      <style>.MsoNormal { font-size: 12pt; }</style>
      <!--[if gte mso 9]><xml><w:WordDocument></w:WordDocument></xml><![endif]-->
      <b id="docs-internal-guid-abc123" style="font-weight:normal;">
        <p class="MsoNormal" style="color: rgb(0, 0, 0); background-color: rgb(255, 255, 255); font-family: Arial; font-size: 14px;">
          <span>第一段普通正文</span><o:p></o:p>
        </p>
        <p class="MsoNormal">&nbsp;</p>
        <p style="color: #1f2328; background-color: #ffffff;"><br></p>
        <p style="color: rgb(30, 30, 30); background-color: #f8f9fa;">
          第二段含<span style="color: rgb(220, 38, 38);">红色强调</span>和<span style="background-color: rgb(255, 229, 138);">高亮词</span><br>
        </p>
      </b>
    `
    await editor.evaluate((el) => {
      el.editor.commands.setContent('<p></p>', true)
      el.editor.commands.setTextSelection(1)
    })
    await dispatchPaste({
      text: '第一段普通正文\n\n第二段含红色强调和高亮词',
      html: dirtyExternalHtml,
    })
    const cleanedResult = await editor.evaluate((el) => ({
      html: el.editor.getHTML(),
      childCount: el.editor.state.doc.childCount,
      texts: Array.from({ length: el.editor.state.doc.childCount }, (_, i) => el.editor.state.doc.child(i).textContent),
      strongCount: el.querySelectorAll('strong, b').length,
      markCount: el.querySelectorAll('mark').length,
    }))
    assert.equal(cleanedResult.childCount, 2, '外部 Word/网页的 <p>&nbsp;</p> 与 <p><br></p> 假空行必须彻底清除')
    assert.deepEqual(cleanedResult.texts, ['第一段普通正文', '第二段含红色强调和高亮词'])
    assert.equal(cleanedResult.strongCount, 0, 'Google Docs 的 font-weight:normal <b> 外壳绝不能导致整篇加粗')
    assert.equal(cleanedResult.markCount, 1, '有语义的黄色荧光背景应转为可编辑 <mark> 高亮')
    assert.ok(!/color:\s*rgb\(0,\s*0,\s*0\)|color:\s*rgb\(30,\s*30,\s*30\)|#1f2328/i.test(cleanedResult.html), '默认黑色/深灰字色必须移除，防止深色主题隐身')
    assert.ok(!/background-color:\s*rgb\(255,\s*255,\s*255\)|#ffffff|#f8f9fa/i.test(cleanedResult.html), '外部白底/浅灰容器背景色必须移除')
    assert.match(cleanedResult.html, /rgb\(220,\s*38,\s*38\)/, '有语义的红色强调文字应保留')

    // 5.5 AI 网页粘贴专项：
    // (a) text/plain 含 # 标题而外部 HTML 夹带 data-pm-slice / img 且不含 <h1> → 仍按 Markdown 正确识别为标题
    await editor.evaluate((el) => {
      el.editor.commands.setContent('<p></p>', true)
      el.editor.commands.setTextSelection(1)
    })
    await dispatchPaste({
      text: '# 我给我妈借了个女儿\n\n我在阴间当了十年差。\n\n# 1\n\n贺小满低下脑袋。',
      html: '<div data-pm-slice="1 1 []"><img src="https://example.com/a.png" width="1" height="1"><p>我给我妈借了个女儿</p><p>我在阴间当了十年差。</p><p>1</p><p>贺小满低下脑袋。</p></div>',
    })
    const aiMdHeadings = await editor.evaluate((el) =>
      Array.from(el.querySelectorAll('h1')).map((node) => node.textContent),
    )
    assert.deepEqual(aiMdHeadings, ['我给我妈借了个女儿', '1'], 'AI 网页 Markdown 标题不能因外部 HTML 含 data-pm-slice/img 而丢失')

    // (b) 外部网页用 role="heading" 或大字号加粗 <p>/<div> 模拟标题 → 自动转为真实标题，保留侧栏大纲
    await editor.evaluate((el) => {
      el.editor.commands.setContent('<p></p>', true)
      el.editor.commands.setTextSelection(1)
    })
    await dispatchPaste({
      text: '卷首标题\n普通正文\n1\n加粗段落',
      html: '<div role="heading" aria-level="1">卷首标题</div><p>普通正文</p><p style="font-size: 24px; font-weight: 700;">1</p><p style="font-weight: bold;">加粗段落</p>',
    })
    const fakeHeadingRes = await editor.evaluate((el) => ({
      h1s: Array.from(el.querySelectorAll('h1')).map((node) => node.textContent),
      strongs: Array.from(el.querySelectorAll('strong')).map((node) => node.textContent),
    }))
    assert.deepEqual(fakeHeadingRes.h1s, ['卷首标题', '1'])
    assert.deepEqual(fakeHeadingRes.strongs, ['加粗段落'])

    // 6. 代码块内保护：粘贴带 `# 注释` 的 Python 代码绝不能误判成 <h1>；复制代码绝不包反引号围栏
    await editor.evaluate((el) => {
      el.editor.commands.setContent('<pre><code class="language-python">x = 1</code></pre>', true)
      el.editor.commands.setTextSelection(6)
    })
    await dispatchPaste({ text: '\n# 这是注释\nprint(x)' })
    const codeState = await editor.evaluate((el) => ({
      h1Count: el.querySelectorAll('h1').length,
      codeText: el.querySelector('pre code')?.textContent || '',
    }))
    assert.equal(codeState.h1Count, 0, '代码块内粘贴 # 注释绝不能变成 <h1>')
    assert.equal(codeState.codeText, 'x = 1\n# 这是注释\nprint(x)')
    // 在代码块内全选复制：不能包 ``` 围栏
    await editor.evaluate((el) => {
      const codeNode = el.editor.state.doc.child(0)
      el.editor.commands.setTextSelection({ from: 1, to: 1 + codeNode.content.size })
    })
    const copiedCode = await dispatchCopy('copy')
    assert.equal(copiedCode.text, 'x = 1\n# 这是注释\nprint(x)')
    assert.ok(!copiedCode.text.includes('```'), '代码块内普通复制不能强加 ``` 围栏')

    // 7. 选中文字粘贴 URL → 自动变成超链接，不覆盖原文字
    await editor.evaluate((el) => {
      el.editor.commands.setContent('<p>点击查看参考资料详情</p>', true)
      el.editor.commands.setTextSelection({ from: 5, to: 9 }) // 选中“参考资料”
    })
    await dispatchPaste({ text: 'https://example.com/ref' })
    const linkState = await editor.evaluate((el) => ({
      text: el.editor.state.doc.textContent,
      href: el.querySelector('a')?.getAttribute('href') || '',
      linkText: el.querySelector('a')?.textContent || '',
    }))
    assert.equal(linkState.text, '点击查看参考资料详情')
    assert.equal(linkState.linkText, '参考资料')
    assert.equal(linkState.href, 'https://example.com/ref')

    // 8. ⇧⌘C 复制为 Markdown 与 ⇧⌘V 无格式纯文本粘贴（不污染系统剪贴板，mock 主进程 clipboard）
    await app.evaluate(({ clipboard }) => {
      globalThis.__mockClipboard = { text: '', html: '' }
      clipboard.write = (data) => { globalThis.__mockClipboard = { text: data.text || '', html: data.html || '' } }
      clipboard.readText = () => globalThis.__mockClipboard.text
      clipboard.readHTML = () => globalThis.__mockClipboard.html
      clipboard.read = async () => []
    })
    await editor.click()
    await editor.evaluate((el) => {
      el.editor.commands.setContent('<h2>第二章 风声</h2><p><strong>加粗</strong>文字</p>', true)
      el.editor.commands.selectAll()
    })
    await page.keyboard.press('Meta+Shift+c')
    await expect.poll(() => app.evaluate(() => globalThis.__mockClipboard.text)).toContain('## 第二章 风声')
    const mdCopied = await app.evaluate(() => globalThis.__mockClipboard.text)
    assert.match(mdCopied, /\*\*加粗\*\*/)

    // 用 ⇧⌘V 粘贴为纯文本：即使剪贴板带 HTML 和 Markdown 符号，也原样按纯文本段落粘贴不渲染成富文本
    await app.evaluate(() => {
      globalThis.__mockClipboard = {
        text: '　　纯文本第一段\n\n　　纯文本第二段',
        html: '<h1><strong>不应该被应用的样式</strong></h1>',
      }
    })
    await editor.click()
    await editor.evaluate((el) => {
      el.editor.commands.setContent('<p></p>', true)
      el.editor.commands.setTextSelection(1)
    })
    await page.keyboard.press('Meta+Shift+v')
    await expect.poll(() => editor.evaluate((el) => el.editor.state.doc.childCount)).toBe(2)
    const plainPasted = await editor.evaluate((el) => ({
      h1Count: el.querySelectorAll('h1').length,
      texts: [el.editor.state.doc.child(0).textContent, el.editor.state.doc.child(1).textContent],
    }))
    assert.equal(plainPasted.h1Count, 0)
    assert.deepEqual(plainPasted.texts, ['　　纯文本第一段', '　　纯文本第二段'])

    // 9. 右键菜单包含“复制为 Markdown”与“粘贴为纯文本”，且右键“粘贴”支持系统剪贴板截图
    await editor.click({ button: 'right' })
    const menu = page.getByRole('menu')
    await expect(menu).toBeVisible()
    await expect(menu.getByRole('button', { name: /复制为 Markdown/ })).toBeVisible()
    await expect(menu.getByRole('button', { name: /粘贴为纯文本/ })).toBeVisible()
    await app.evaluate(({ clipboard, nativeImage }) => {
      const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
      globalThis.__mockClipboard = { text: '', html: '' }
      clipboard.readImage = () => nativeImage.createFromDataURL(tinyPng)
    })
    const imgUrlCheck = await page.evaluate(() => window.tdocs.readClipboardImage())
    assert.match(imgUrlCheck, /^data:image\/png;base64,/, '主进程应能读出剪贴板图片 Data URL')
    await menu.getByRole('button', { name: /^粘贴\s*⌘V$/ }).click()
    await expect(editor.locator('img')).toHaveCount(1)

    // 10. 右侧对照分屏 SplitPane 复制也输出单换行无多余空行
    await page.locator('.tab-split-btn').click()
    await expect(page.locator('.split-page')).toBeVisible()
    const splitCopied = await page.locator('.split-page').evaluate((el) => {
      const range = document.createRange()
      range.selectNodeContents(el)
      const sel = window.getSelection()
      sel.removeAllRanges()
      sel.addRange(range)
      const store = {}
      const ev = new Event('copy', { bubbles: true, cancelable: true })
      Object.defineProperty(ev, 'clipboardData', {
        value: { setData(k, v) { store[k] = v }, getData(k) { return store[k] || '' } },
      })
      el.dispatchEvent(ev)
      return { text: store['text/plain'] || '', prevented: ev.defaultPrevented }
    })
    assert.equal(splitCopied.prevented, true)
    assert.ok(!splitCopied.text.includes('\n\n'), '右侧分屏复制的普通多段同样不能多出空行')
  } finally {
    if (app) {
      const timer = setTimeout(() => app.process().kill('SIGKILL'), 4000)
      await app.close().catch(() => {})
      clearTimeout(timer)
    }
    await rm(profile, { recursive: true, force: true })
  }
})
