import test from 'node:test'
import assert from 'node:assert/strict'
import { _electron as electron, expect } from '@playwright/test'
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import MarkdownIt from 'markdown-it'
const fixture = '<h1></h1><h1 style="text-align:center">第一章 <strong>回家</strong></h1><p>一段<strong>加粗</strong>、<em>斜体</em>和<u>下划线</u>。</p><p style="text-align:right"><span style="font-size:22px;font-family:Georgia;color:#a34768">带字体和颜色的正文</span></p><p>　　保留中文首行空格。</p><p></p><h2>门前</h2><ul><li><p>第一项</p><ul><li><p>子项</p></li></ul></li><li><p>第二项</p></li></ul><ol start="3"><li><p>第三项</p></li></ol><p>两行<br>仍是一个段落。</p><p>3. 普通正文不能变成列表。</p><p>字面星号 *原样* 和行内 <code>a`b</code>。</p><table><tbody><tr><th>字段</th><th>值</th></tr><tr><td>甲|乙</td><td>表格正文</td></tr></tbody></table>' + '<p>用于验证远距离跳转的正文。</p>'.repeat(60) + '<h1>第二章 开饭</h1><p>不能进入上一章。</p>' + '<p>章末检查段落。</p>'.repeat(40)

test('章节复制提供 Markdown 与富文本，并跳转到复制章节', { timeout: 60000 }, async () => {
 const profile = await mkdtemp(path.join(os.tmpdir(),'tdocs-chapter-format-'))
 let app
 try {
  app = await electron.launch({ executablePath: process.env.TDOCS_TEST_EXE || path.join(process.cwd(),'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'), args: process.env.TDOCS_TEST_EXE ? ['--tdocs-test'] : ['.','--tdocs-test'], colorScheme:null, env:{...process.env,ELECTRON_RUN_AS_NODE:'',TDOCS_USER_DATA:profile} })
  const page = await app.firstWindow()
  await expect(page.locator('.save-status-saved')).toBeVisible()
  // Capture generated test payloads in this isolated renderer; never read or write the system clipboard.
  await page.evaluate(() => Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.chapterClipboard={text,html:''}},write:async items=>{const item=items[0];window.chapterClipboard={text:await(await item.getType('text/plain')).text(),html:await(await item.getType('text/html')).text()}}}}))
  await page.locator('.new-doc-button').click()
  const body = page.locator('.ProseMirror')
  await body.evaluate((el,html)=>el.editor.commands.setContent(html,true),fixture)
  await expect(page.locator('.save-status-saved')).toBeVisible()
  const before = await body.evaluate(el=>el.editor.getHTML())
  await page.locator('.doc-heading-tree').getByRole('button',{name:'复制本章：第一章 回家',exact:true}).click()
  await expect.poll(()=>page.evaluate(()=>window.chapterClipboard?.text || ''),{timeout:2000}).toContain('# 第一章 **回家**')
  const {text,html} = await page.evaluate(()=>window.chapterClipboard)
  assert.match(text,/\*\*加粗\*\*/)
  assert.match(text,/\*斜体\*/)
  assert.match(text,/## 门前/)
  assert.match(text,/- 第一项\n(?:\s*\n)?\s+- 子项/)
  assert.match(text,/3\. 第三项/)
  assert.ok(text.includes('　　保留中文首行空格。'))
  assert.match(text,/两行 {2}\n仍是一个段落/)
  const rendered = new MarkdownIt().render(text)
  const semantic = await page.evaluate(html=>{const root=new DOMParser().parseFromString(html,'text/html').body;return {h1:root.querySelector('h1').textContent,h2:root.querySelector('h2').textContent,strong:root.querySelectorAll('strong').length,nested:!!root.querySelector('ul > li > ul'),start:root.querySelector('ol').getAttribute('start'),orders:root.querySelectorAll('ol').length,literal:root.textContent.includes('3. 普通正文不能变成列表。'),br:root.querySelectorAll('br').length,code:root.querySelector('code').textContent,cell:root.querySelector('td').textContent}},rendered)
  assert.deepEqual(semantic,{h1:'第一章 回家',h2:'门前',strong:2,nested:true,start:'3',orders:1,literal:true,br:1,code:'a`b',cell:'甲|乙'})
  assert.match(html,/<h1[^>]*>/); assert.match(html,/<strong>加粗<\/strong>/); assert.match(html,/<u>下划线<\/u>/)
  assert.match(html,/font-size:\s*22px/); assert.match(html,/text-align:\s*center/)
  assert.ok(!html.includes('第二章'));assert.ok(!text.includes('第二章'))
  assert.equal(await body.evaluate(el=>el.editor.getHTML()),before)
  assert.equal(await body.evaluate(el=>el.editor.view.hasFocus()),true)
  // Clipboard failures must not jump, report success, or silently drop formatting.
  await body.evaluate(el=>el.editor.chain().focus().setTextSelection(el.editor.state.doc.content.size-1).run())
  await page.waitForTimeout(400)
  const scrollBeforeFailure = await page.locator('.canvas').evaluate(el=>el.scrollTop)
  const tail = await body.evaluate(el=>el.editor.state.selection.from)
  await page.evaluate(()=>{window.originalWrite=navigator.clipboard.write;navigator.clipboard.write=async()=>{throw new Error('test clipboard failure')}})
  await page.locator('.doc-heading-tree').getByRole('button',{name:'复制本章：第一章 回家',exact:true}).click()
  await expect(page.getByRole('status').filter({hasText:'复制失败'})).toBeVisible()
  assert.equal(await body.evaluate(el=>el.editor.state.selection.from),tail)
  assert.equal(await page.locator('.canvas').evaluate(el=>el.scrollTop),scrollBeforeFailure)
  await page.evaluate(()=>{navigator.clipboard.write=window.originalWrite})
  // Successful copy moves the cursor and viewport to the copied heading.
  await page.locator('.doc-heading-tree').getByRole('button',{name:'复制本章：第一章 回家',exact:true}).click()
  await expect.poll(()=>body.evaluate(el=>el.editor.state.selection.from)).toBe(3)
  await expect.poll(()=>body.locator('h1').nth(1).evaluate(el=>{const r=el.getBoundingClientRect(),c=el.closest('.canvas').getBoundingClientRect();return r.top>=c.top&&r.bottom<=c.bottom})).toBe(true)
  await page.waitForTimeout(1200)
  await expect(page.locator('.doc-heading.active')).toHaveText('第一章 回家',{timeout:1500})
  await page.getByRole('button',{name:'大纲 (3)',exact:true}).click()
  await page.locator('.outline-panel').getByRole('button',{name:'复制本章：第二章 开饭',exact:true}).click()
  const lastPos = await body.evaluate(el=>{let pos;el.editor.state.doc.descendants((node,p)=>{if(node.type.name==='heading'&&node.textContent==='第二章 开饭') pos=p+1});return pos})
  await expect.poll(()=>body.evaluate(el=>el.editor.state.selection.from)).toBe(lastPos)
  await expect.poll(()=>page.evaluate(()=>window.chapterClipboard.text)).toBe('# 第二章 开饭\n\n不能进入上一章。' + '\n\n章末检查段落。'.repeat(40))
  await expect.poll(()=>body.locator('h1').last().evaluate(el=>{const r=el.getBoundingClientRect(),c=el.closest('.canvas').getBoundingClientRect();return r.top>=c.top&&r.bottom<=c.bottom})).toBe(true)
  await page.waitForTimeout(1200)
  await expect(page.locator('.doc-heading.active')).toHaveText('第二章 开饭',{timeout:1500})
  // The exact rich payload remains useful to rich-text applications as well.
  await page.evaluate(html=>{const target=document.createElement('div');target.id='rich-paste-target';Object.assign(target.style,{position:'fixed',inset:'120px 25px 30px 330px',background:'#fff',color:'#222',zIndex:'3000',padding:'25px',overflow:'auto'});target.innerHTML=html;document.body.append(target)},html)
  const target=page.locator('#rich-paste-target')
  await expect(target.locator('h1')).toHaveText('第一章 回家');await expect(target.locator('ul li')).toHaveCount(3)
  assert.equal(await target.locator('h1').evaluate(el=>getComputedStyle(el).textAlign),'center')
  assert.equal(await target.locator('span').filter({hasText:'带字体和颜色的正文'}).evaluate(el=>getComputedStyle(el).fontSize),'22px')
  await page.locator('#rich-paste-target').evaluate(el=>el.remove())
  await page.evaluate(()=>{navigator.clipboard.write=()=>new Promise(resolve=>{window.finishChapterCopy=resolve})})
  await page.locator('.outline-panel').getByRole('button',{name:'复制本章：第一章 回家',exact:true}).click()
  await body.evaluate(el=>{el.editor.commands.setContent('<h1>另一个文档</h1><p>草稿末尾</p>',true);el.editor.commands.setTextSelection(el.editor.state.doc.content.size-1)})
  const newCursor=await body.evaluate(el=>el.editor.state.selection.from)
  await page.evaluate(()=>window.finishChapterCopy())
  assert.equal(await body.evaluate(el=>el.editor.state.selection.from),newCursor,'异步复制不能把新文档的光标移走')
  await mkdir('release/qa-0.2.20',{recursive:true});await writeFile('release/qa-0.2.20/copied-chapter.md',text);await writeFile('release/qa-0.2.20/copied-chapter.html',html)
 } finally {
  if(app){const timer=setTimeout(()=>app.process().kill('SIGKILL'),4000);await app.close().catch(()=>{});clearTimeout(timer)}
  await rm(profile,{recursive:true,force:true})
 }
})
