import {test,expect,type Page} from '../../../app/node_modules/@playwright/test';
import path from 'node:path';
import {readFileSync} from 'node:fs';
import {visualSafe} from '../../../app/src/components/visual-safe';
import {extractHeadings,headingTree,headingEdit,splitMarkdown} from '../../../app/src/lib/headings';

const raw='---\ntitle: Test\n---\n# Tổng quan\n\n'+('Nội dung thử.\n\n'.repeat(15))+'## Cài đặt\n\n### Chi tiết\n\n#### Cấp bốn\n\n##### Cấp năm\n\n###### Cấp sáu\n\n## Cài đặt\n\n# Kết thúc\n\n### Nhảy cấp\n';
async function choose(page:Page,label:string,option:string){const toc=label==='Từ cấp'||label==='Đến cấp';if(toc)await page.getByRole('button',{name:'Cấu hình mục lục',exact:true}).click();await page.getByRole('combobox',{name:label,exact:true}).click();await page.getByRole('option',{name:option,exact:true}).click();if(toc)await page.keyboard.press('Escape');}
async function setup(page:Page,source=raw,kind='md'){
 // Keep tests independent of user data, including settings writes.
 await page.route('**/api/**',async route=>{
  const url=new URL(route.request().url()),name=url.pathname;
  if(name==='/api/libraries/session')return route.fulfill({json:{runtimeId:'heading-runtime',libraryId:'heading-library',libraryRoot:'C:/tmp/atlas-headings',mode:'library',displayName:'Heading test'}});
  const id=name.startsWith('/api/docs/')?name.slice('/api/docs/'.length):'test/heading';
  const doc={id,kind,title:'Heading test',description:'',category:'test',updatedAt:'2026-11-03',order:1,raw:source,content:splitMarkdown(source).body,text:'',headings:extractHeadings(source)};
  const body=name==='/api/docs'?[doc]:name.startsWith('/api/docs/')?doc:name==='/api/settings'?{theme:'light',leftWidth:220,rightWidth:280,pinnedFolders:[],hiddenFolders:[],keymap:{}}:name==='/api/dashboard'?{docs:1,folders:0,topics:0,comments:0,assets:0}:name==='/api/links'?{incoming:[],outgoing:[],related:[]}:name==='/api/order'?{}:[];
  await route.fulfill({json:body});
 });
 await page.route('https://cdn.jsdelivr.net/npm/monaco-editor*/**',async route=>{
  const suffix=new URL(route.request().url()).pathname.split('/min/vs/')[1];
  if(!suffix||suffix.includes('..'))return route.abort();
  await route.fulfill({path:path.resolve('node_modules/monaco-editor/min/vs',suffix),headers:{'Access-Control-Allow-Origin':'*'}});
 });
 await page.goto('/docs/test/heading');
 if(kind!=='md')return;
 const tabs=page.getByRole('tablist',{name:'Bảng bên',exact:true}).getByRole('tab');
 await expect(tabs).toHaveText(['Mục lục','Bình luận (0)']);
 await expect(page.getByRole('tab',{name:'Mục lục',exact:true})).toHaveAttribute('aria-selected','true');
 if(source===raw)await expect(page.locator('.toc-tree a')).toHaveCount(6);
}
test('Little Café recipe has a real H2–H6 branch and stays Visual-safe',()=>{
 const recipe=readFileSync('../examples/little-cafe/docs/menu/latte.md','utf8');
 expect(visualSafe(recipe)).toBe(true);
 const tree=headingTree(extractHeadings(recipe));
 let branch=tree.find(h=>h.title==='Quality check')!;
 for(const level of [2,3,4,5,6]){
  expect(branch.level).toBe(level);
  if(level<6)branch=branch.children[0];
 }
 expect(branch.title).toBe('Shift handover note');
});

test('parser preserves renderer IDs, source lines and real hierarchy',()=>{
 const input='---\ntitle: Metadata\n---\n# **Tiếng Việt** &amp; [link](https://example.com)\n\n# **Tiếng Việt** &amp; [link](https://example.com)\n\n~~~md\n## Not heading\n~~~\n\n    # Also code\n\nSetext\n======\n\n###### Six\n';
 expect(extractHeadings('---\n---\n# A\n\n---\n# B').map(h=>h.title)).toEqual(['A','B']);
 const headings=extractHeadings(input);
 expect(headings.map(h=>h.level)).toEqual([1,1,1,6]);
 expect(headings.map(h=>h.line)).toEqual([4,6,14,17]);
 expect(headings[0]).toMatchObject({title:'Tiếng Việt & link',id:'tiếng-việt--link'});
 expect(headings[1].id).toBe(headings[0].id+'-1');
 const tree=headingTree(extractHeadings('# A\n## B\n#### C\n# D\n### E'),2,6);
 expect(tree.map(h=>h.title)).toEqual(['B','E']);expect(tree[0].children[0].title).toBe('C');
});
test('source heading edits replace prefixes and protect metadata/code',()=>{
 for(const level of [1,2,3,4,5,6])expect(headingEdit('## Title ##',1,1,level).text).toBe('#'.repeat(level)+' Title');
 expect(headingEdit('### Title',1,1,0).text).toBe('Title');
 expect(headingEdit('Title\n=====',1,1,3)).toEqual({first:1,last:2,text:'### Title'});
 expect(headingEdit('---\ntitle: A\n---\n```\n# Code\n```',1,6,2).text).toBe('---\ntitle: A\n---\n```\n# Code\n```');
});
test('TOC aligns equal heading levels across leaves, branches and skipped levels',async({page})=>{
 await setup(page);
 await choose(page,'Đến cấp','H6');
 await page.reload();
 await expect(page.locator('.toc-tree a')).toHaveCount(9);
 for(const large of [false,true]){
  await page.evaluate(large=>{
   document.documentElement.dataset.uiSize=large?'xlarge':'standard';
   document.documentElement.classList.toggle('dark',large);
  },large);
  const panel=page.locator('.right-panel');
  await panel.evaluate((el,width)=>{el.style.width=el.style.flexBasis=width},large?'230px':'300px');
  const x=await page.locator('.toc-row a').evaluateAll(links=>links.map(a=>a.getBoundingClientRect().left));
  expect(x[0]).toBe(x[7]);
  expect(x[1]).toBe(x[6]);
  expect(x[2]).toBe(x[8]);
  for(let i=1;i<6;i++)expect(x[i]-x[i-1]).toBeGreaterThanOrEqual(12);
  expect(await page.locator('.toc-panel').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  await panel.screenshot({path:`test-results/toc-levels-${large?'dark':'light'}.png`});
 }
});
test('TOC keeps the selected heading during smooth jumps and follows manual scrolling',async({page})=>{
 await page.setViewportSize({width:1280,height:720});
 await setup(page,readFileSync('../examples/little-cafe/docs/start/welcome.md','utf8'));
 const links=page.locator('.toc-tree a');
 const reader=page.locator('.reader');
 await expect(links.first()).toHaveAttribute('aria-current','location');
 const changes=await page.locator('.toc-tree').evaluateHandle(tree=>{
  const seen:string[]=[];
  new MutationObserver(()=>seen.push(tree.querySelector('[aria-current]')?.textContent||''))
   .observe(tree,{subtree:true,attributeFilter:['aria-current']});
  return seen;
 });
 const waitForJump=async()=>{
  await expect.poll(()=>reader.evaluate(el=>el.scrollTop+el.clientHeight>=el.scrollHeight-1)).toBe(true);
  await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
 };
 await links.last().click();
 await waitForJump();
 expect(await changes.jsonValue()).toEqual(['A safe place to experiment']);
 await links.first().press('Enter');
 await expect.poll(()=>reader.evaluate(el=>el.scrollTop+el.clientHeight<el.scrollHeight-10)).toBe(true);
 await links.last().click();
 await waitForJump();
 expect(await changes.jsonValue()).toEqual(['A safe place to experiment','Try the file viewers','A safe place to experiment']);
 await reader.hover();
 await page.mouse.wheel(0,-5000);
 await expect(links.first()).toHaveAttribute('aria-current','location');
});
test('TOC range, keyboard collapse, persistence and narrow themes',async({page})=>{
 await setup(page);
 await page.locator('.toc-tree a[href="#kết-thúc"]').click();await expect(page.locator('.reader [id="kết-thúc"]')).toBeInViewport();
 const root=page.getByRole('button',{name:'Thu gọn Tổng quan',exact:true});await root.focus();await page.keyboard.press('Enter');
 await expect(page.locator('.toc-tree a')).toHaveCount(3);
 await choose(page,'Đến cấp','H6');
 await expect(page.locator('.toc-tree a')).toHaveCount(9);
 await expect(page.locator('.toc-tree a').filter({hasText:'Cấp sáu'})).toBeVisible();
 await root.focus();await page.keyboard.press('Enter');
 await expect(page.locator('.toc-tree a')).toHaveCount(3);
 await page.locator('.right-panel').getByRole('button',{name:'Mở tất cả',exact:true}).click();await expect(page.locator('.toc-tree a')).toHaveCount(9);
 await choose(page,'Từ cấp','H2');await expect(page.locator('.toc-tree > ul > li')).toHaveCount(3);
 await page.locator('.right-panel').getByRole('button',{name:'Thu gọn tất cả',exact:true}).click();
 await page.reload();await page.getByRole('tab',{name:'Mục lục',exact:true}).click();
 await page.getByRole('button',{name:'Cấu hình mục lục',exact:true}).click();
 await expect(page.getByRole('combobox',{name:'Từ cấp',exact:true})).toHaveText('H2');await page.keyboard.press('Escape');
 await expect(page.locator('.toc-tree a')).toHaveCount(3);
 await page.getByRole('tab',{name:'Bình luận (0)',exact:true}).click();await page.getByRole('tab',{name:'Mục lục',exact:true}).click();await expect(page.locator('.toc-tree a')).toHaveCount(3);
 await page.locator('.right-panel').getByRole('button',{name:'Mở tất cả',exact:true}).click();
 for(const dark of [false,true]){
  await page.evaluate(dark=>document.documentElement.classList.toggle('dark',dark),dark);
  await page.locator('.right-panel').evaluate(el=>{(el as HTMLElement).style.width='230px';(el as HTMLElement).style.flexBasis='230px';});
  expect(await page.locator('.toc-panel').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  await page.screenshot({path:`test-results/headings-${dark?'dark':'light'}.png`});
 }
});
test('source H1–H6, undo and live navigation in both split editors',async({page})=>{
 await setup(page);await page.getByRole('button',{name:'Sửa',exact:true}).click();await page.getByRole('radio',{name:'Source',exact:true}).click();
 await expect(page.locator('.monaco-editor').first()).toBeVisible();
 await page.locator('.toc-tree a').first().click();
 await expect.poll(()=>page.evaluate(()=>{const w=window as any;return w.monaco?.editor.getEditors()[0]?.getPosition()?.lineNumber;})).toBe(4);
 for(const level of [6,5,4,3,2,1]){
  await choose(page,'Kiểu đoạn văn',`H${level} · Tiêu đề ${level}`);
  await expect.poll(()=>page.evaluate(()=>(window as any).monaco.editor.getEditors()[0].getModel().getLineContent(4))).toBe('#'.repeat(level)+' Tổng quan');
  await expect.poll(()=>page.evaluate(()=>(window as any).monaco.editor.getEditors()[0].hasTextFocus())).toBe(true);
  await expect.poll(()=>page.evaluate(()=>{const ed=(window as any).monaco.editor.getEditors()[0];return ed.getPosition().column===ed.getModel().getLineMaxColumn(4);})).toBe(true);
 }
 await page.screenshot({path:'test-results/headings-source.png'});
 await page.evaluate(()=>(window as any).monaco.editor.getEditors()[0].focus());await page.keyboard.press('Control+z');
 await expect.poll(()=>page.evaluate(()=>(window as any).monaco.editor.getEditors()[0].getModel().getLineContent(4))).toBe('## Tổng quan');
 await choose(page,'Kiểu đoạn văn','Đoạn văn');await expect(page.locator('.toc-tree a').filter({hasText:'Tổng quan'})).toHaveCount(0);
 await page.evaluate(()=>{const ed=(window as any).monaco.editor.getEditors()[0],model=ed.getModel();ed.executeEdits('test',[{range:{startLineNumber:4,startColumn:1,endLineNumber:4,endColumn:model.getLineMaxColumn(4)},text:'# Mới chưa lưu'}]);});
 await expect(page.locator('.toc-tree a').filter({hasText:'Mới chưa lưu'})).toHaveCount(1);
 await choose(page,'Đến cấp','H6');
 for(const mode of ['Split Source','Split Visual']){
  await page.getByRole('radio',{name:mode,exact:true}).click();await page.locator('.toc-tree a[href="#cài-đặt-1"]').click();
  await expect(page.locator('.preview [id="cài-đặt-1"]')).toBeInViewport();
  const ids=await page.locator('.preview .markdown-body').locator('h1,h2,h3,h4,h5,h6').evaluateAll(nodes=>nodes.map(n=>n.id));
  expect(await page.locator('.toc-tree a').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('href')?.slice(1)))).toEqual(ids);
 }
 await page.getByRole('radio',{name:'Source',exact:true}).click();
 await expect(page.locator('.monaco-editor').first()).toBeVisible();
 await page.evaluate(()=>{const ed=(window as any).monaco.editor.getEditors()[0];ed.setValue('---\ntitle: Test\n---\nTiêu đề\n======');ed.setPosition({lineNumber:5,column:1});});
 await expect(page.getByRole('combobox',{name:'Kiểu đoạn văn',exact:true})).toHaveText('H1 · Tiêu đề 1');
 await choose(page,'Kiểu đoạn văn','Đoạn văn');await expect(page.getByText('Bài chưa có tiêu đề.',{exact:true})).toBeVisible();
});
test('Visual H1–H6, paragraph, undo and heading navigation',async({page})=>{
 await setup(page);await page.getByRole('button',{name:'Sửa',exact:true}).click();await expect(page.locator('.tiptap-content')).toBeVisible();
 for(const level of [6,5,4,3,2,1]){
  await page.locator('.tiptap-content').locator('h1,h2,h3,h4,h5,h6').first().click();
  await choose(page,'Kiểu đoạn văn',`H${level} · Tiêu đề ${level}`);
  await expect(page.locator(`.tiptap-content h${level}`).filter({hasText:'Tổng quan'})).toHaveCount(1);
  await expect(page.locator('.tiptap-content')).toBeFocused();
 }
 await page.screenshot({path:'test-results/headings-visual.png'});
 await page.getByRole('button',{name:'Hoàn tác',exact:true}).click();await expect(page.locator('.tiptap-content h2').first()).toHaveText('Tổng quan');
 await choose(page,'Kiểu đoạn văn','Đoạn văn');await expect(page.locator('.toc-tree a').filter({hasText:'Tổng quan'})).toHaveCount(0);
 await page.locator('.toc-tree a[href="#cài-đặt-1"]').click();
 await expect.poll(()=>page.evaluate(()=>window.getSelection()?.anchorNode?.parentElement?.closest('h2')?.textContent)).toBe('Cài đặt');
 await expect(page.locator('.tiptap-content h2').last()).toBeInViewport();
});

test('empty messages distinguish missing headings from filtering',async({page})=>{
 await setup(page,'###### Sâu');await expect(page.getByText('Không có tiêu đề trong khoảng đã chọn.',{exact:true})).toBeVisible();
 await choose(page,'Đến cấp','H6');await expect(page.locator('.toc-tree a')).toHaveText('Sâu');
 await setup(page,'Nội dung không có tiêu đề.');await expect(page.getByText('Bài chưa có tiêu đề.',{exact:true})).toBeVisible();
});
test('collapse is remembered per document, range shared between documents',async({page})=>{
 await setup(page);await choose(page,'Đến cấp','H6');await page.locator('.right-panel').getByRole('button',{name:'Thu gọn tất cả',exact:true}).click();await expect(page.locator('.toc-tree a')).toHaveCount(2);
 await page.goto('/docs/test/other');await page.getByRole('tab',{name:'Mục lục',exact:true}).click();await expect(page.locator('.toc-tree a')).toHaveCount(9);
 await page.goto('/docs/test/heading');await page.getByRole('tab',{name:'Mục lục',exact:true}).click();await expect(page.locator('.toc-tree a')).toHaveCount(2);
});

 test('compact TOC toolbar, popover keyboard and long headings',async({page})=>{
 await setup(page,'# '+('Tiêu đề dài '.repeat(20))+'\n## Hai\n### Ba\n#### Bốn\n##### Năm\n###### Sáu');
 const settings=page.getByRole('button',{name:'Cấu hình mục lục',exact:true});
 await expect(page.getByRole('combobox',{name:'Từ cấp',exact:true})).toHaveCount(0);
 await settings.focus();await page.keyboard.press('Enter');await expect(page.getByRole('dialog',{name:'Cấu hình mục lục'})).toBeVisible();
 await page.keyboard.press('Escape');await expect(settings).toBeFocused();
 await settings.click();await page.locator('.reader h1').first().click();await expect(page.getByRole('dialog',{name:'Cấu hình mục lục'})).toHaveCount(0);
 await page.locator('.toc-tree a').first().click();
 await expect(page.locator('.toc-tree a').first()).toHaveAttribute('aria-current','location');
 await expect(page.locator('.toc-tree a').first()).toHaveCSS('font-weight','600');
 await expect(page.locator('.toc-tree a').first()).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
 await choose(page,'Đến cấp','H6');
 for(const dark of [false,true]){
 await page.evaluate(dark=>document.documentElement.classList.toggle('dark',dark),dark);
 await page.locator('.right-panel').evaluate(el=>{(el as HTMLElement).style.width='215px';(el as HTMLElement).style.flexBasis='215px';});
 const header=page.locator('.ui-sidebar-tabs .ui-tabs-header');
 expect(await header.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
 const tabs=await header.getByRole('tablist').boundingBox(),actions=await page.locator('.toc-actions').boundingBox();
 expect(tabs!.x+tabs!.width).toBeLessThanOrEqual(actions!.x+1);
 for(const button of await page.locator('.toc-actions button').all()){const box=await button.boundingBox();expect(box!.width).toBe(36);expect(box!.height).toBe(36);}
 expect(await page.locator('.toc-panel').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
 await page.screenshot({path:`test-results/toc-compact-${dark?'dark':'light'}.png`});
 await settings.click();
 const filters=page.getByRole('group',{name:'Cấp tiêu đề hiển thị trong mục lục'});
 await expect(filters.getByText('Cấp tiêu đề hiển thị trong mục lục')).toBeVisible();
 await expect(filters.getByRole('combobox')).toHaveCount(2);
 await filters.screenshot({path:`test-results/toc-filters-${dark?'dark':'light'}.png`});
 await page.keyboard.press('Escape');
 }
 await page.getByRole('tab',{name:'Bình luận (0)',exact:true}).click();await expect(settings).toHaveCount(0);
 });

test('right sidebar tabs default to Mục lục and can be reordered',async({page})=>{
 await setup(page);
 const list=page.getByRole('tablist',{name:'Bảng bên',exact:true});
 const toc=list.getByRole('tab',{name:'Mục lục',exact:true});
 const comments=list.getByRole('tab',{name:'Bình luận (0)',exact:true});
 await toc.dragTo(comments);
 await expect(list.getByRole('tab')).toHaveText(['Bình luận (0)','Mục lục']);
 await page.reload();
 await expect(page.getByRole('tablist',{name:'Bảng bên',exact:true}).getByRole('tab')).toHaveText(['Bình luận (0)','Mục lục']);
 await expect(page.getByRole('tab',{name:'Mục lục',exact:true})).toHaveAttribute('aria-selected','true');
});

test('split syncs clicks, TOC, scroll and mode changes without moving the caret on scroll',async({page})=>{
 const body=Array.from({length:75},(_,i)=>'## Heading '+i+'\n\nParagraph '+i+' here.').join('\n\n');
 await setup(page,'---\ntitle: Demo\n---\n'+body);
 await page.getByRole('button',{name:'Sửa',exact:true}).click();
 await page.getByRole('radio',{name:'Source',exact:true}).click();
 await page.getByRole('radio',{name:'Split Source',exact:true}).click();
 const preview=page.locator('.editor-box .preview');
 const line=()=>page.evaluate(()=>(window as any).monaco?.editor.getEditors()[0]?.getPosition().lineNumber);
 await expect.poll(line).toBeTruthy();
 await preview.getByText('Paragraph 30 here.',{exact:true}).click();
 await expect.poll(line).toBe(126);
 await page.locator('.toc-tree a[href="#heading-40"]').click();
 await expect.poll(line).toBe(164);
 await expect(preview.locator('#heading-40')).toBeInViewport();
 await preview.evaluate(el=>el.scrollTop=el.scrollHeight);
 await expect.poll(()=>page.evaluate(()=>(window as any).monaco.editor.getEditors()[0].getVisibleRanges()[0].startLineNumber)).toBeGreaterThan(240);
 expect(await line()).toBe(164);
 await page.evaluate(()=>(window as any).monaco.editor.getEditors()[0].setScrollTop(0));
 await expect.poll(()=>preview.evaluate(el=>el.scrollTop)).toBe(0);
 const toggle=page.getByRole('button',{name:'Đồng bộ cuộn'});
 await toggle.click();
 await preview.evaluate(el=>el.scrollTop=el.scrollHeight);
 await page.locator('.monaco-editor .view-line').filter({hasText:'Paragraph 1 here.'}).first().click({position:{x:20,y:7}});
 await expect(preview.getByText('Paragraph 1 here.',{exact:true})).toBeInViewport();
 await preview.getByText('Paragraph 18 here.',{exact:true}).click();
 await page.getByRole('radio',{name:'Split Visual',exact:true}).click();
 await expect(preview.getByText('Paragraph 18 here.',{exact:true})).toBeInViewport();
 await page.getByRole('radio',{name:'Split Source',exact:true}).click();
 await expect.poll(line).toBe(78);
 await expect(toggle).toHaveAttribute('aria-pressed','false');
});

test('embedded table rows, search, SQL and Mermaid jump to original source lines',async({page})=>{
 const fixture=['# Example','','| Name | Owner |','| --- | --- |','| Zulu | One |','| Alpha | Two |','','Needle phrase','','~~~sql','CREATE TABLE accounts (',' id INT,',' owner TEXT',');','~~~','','~~~mermaid','flowchart LR','  A[Hello] --> B[World]','~~~'].join('\n');
 await setup(page,fixture);
 await page.getByRole('button',{name:'Sửa',exact:true}).click();
 await page.getByRole('radio',{name:'Split Source',exact:true}).click();
 const preview=page.locator('.editor-box .preview');
 const line=()=>page.evaluate(()=>(window as any).monaco?.editor.getEditors()[0]?.getPosition().lineNumber);
 await expect.poll(line).toBeTruthy();
 await preview.locator('th .xt-sort').filter({hasText:'Name'}).first().click();
 await expect(preview.locator('tbody tr').first()).toContainText('Alpha');
 await preview.getByText('Alpha',{exact:true}).first().click();
 await expect.poll(line).toBe(6);
 const actions=page.locator('.source-actions');
 await expect(actions.getByRole('button',{name:'Chèn liên kết'})).toBeVisible();
 await actions.getByRole('button',{name:'Tìm trong bài'}).click();
 await page.locator('.find-bar input').fill('Needle');
 await expect.poll(line).toBe(8);
 await expect(page.locator('.find-bar input')).toBeFocused();
 await preview.locator('[data-sql-column="owner"]').first().click();
 await expect.poll(line).toBe(13);
 await preview.locator('g.node').filter({hasText:'World'}).first().click();
 await expect.poll(line).toBe(19);
});
test('source targets distinguish table columns and HTTP methods',async()=>{
 const {sqlLocations,endpointLocations}=await import('../../../app/src/lib/source-targets');
 const sql=sqlLocations('CREATE TABLE a (id INT);\nCREATE TABLE b (\n id INT, price decimal(10,2),\n name TEXT);');
 expect(sql.get('b\0id')?.line).toBe(3);
 expect(sql.get('b\0name')?.line).toBe(4);
 const paths=endpointLocations('paths:\n  /users:\n    get: {}\n    post: {}');
 expect(paths.get('GET /users')?.line).toBe(3);
 expect(paths.get('POST /users')?.line).toBe(4);
});

for(const [kind,body] of [['sql','CREATE TABLE users (id INT);'],['yaml','openapi: 3.0.0\ninfo: {title: Users, version: "1"}\npaths: {}']]){
 test('standalone '+kind+' preview header opens source in Split',async({page})=>{
  await setup(page,body,kind);
  const header=page.locator('.reader .preview-header');
  const card=page.locator('.reader .structured-content');
  const modes=header.locator('.preview-header-center button');
  await expect(modes).toHaveText(['Source','Preview','Split']);
  await modes.first().click();
  await expect(card.locator('.monaco-editor').first()).toBeVisible({timeout:15000});
  await modes.last().press('Space');
  await expect(card.locator(kind==='sql'?'.sql-canvas':'.openapi-view')).toBeVisible();
  await expect(card.locator('.monaco-editor').first()).toBeVisible();
  await modes.nth(1).press('Enter');
  await expect(card.locator('.monaco-editor')).toHaveCount(0);
  await header.locator('.source-action').click();
  const split=page.locator('.editor-box .preview .preview-header');
  await expect(split.locator('.source-action + [aria-haspopup="dialog"]')).toBeVisible();
  const pane=page.locator('.editor-box .preview');
  await expect(pane.locator('.structured-content')).toBeVisible();
  await expect(pane.locator('..').locator('.editor-label')).toBeHidden();
  if(kind==='sql'){
   await expect(pane.locator('.sql-canvas')).toHaveCSS('border-radius','0px');
   await expect(pane.locator('.sql-canvas')).toHaveCSS('border-top-width','0px');
  }
  await pane.evaluate(el=>{el.style.maxHeight='270px';el.scrollTop=120});
  await expect.poll(async()=>Math.abs((await split.boundingBox())!.y-(await pane.boundingBox())!.y)).toBeLessThan(1);
  if((await pane.boundingBox())!.width>=420){
   expect(Math.abs((await split.locator('.source-action').boundingBox())!.y-(await split.locator('.preview-header-center').boundingBox())!.y)).toBeLessThan(3);
  }
  await pane.screenshot({path:'test-results/pane-'+kind+'.png'});
 });
}

test('preview header keeps source and expand together',async({page})=>{
 await setup(page,['# Preview','~~~sql','CREATE TABLE users (id INT);','~~~','','~~~yaml','openapi: 3.0.0','info: {title: Users, version: "1"}','paths: {}','~~~','','~~~mermaid','graph TD','A --> B','~~~'].join('\n'));
 const headers=page.locator('.reader .preview-header:has(.source-action)');
 await expect(headers).toHaveCount(3);
 await expect(page.locator('.reader g.node').first()).toBeVisible();
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:900});
  await page.evaluate(large=>{
   document.documentElement.classList.toggle('dark',large);
   document.documentElement.dataset.uiSize=large?'xlarge':'medium';
  },width===390);
  for(const header of await headers.all()){
   const source=header.locator('.source-action'), expand=header.locator('[aria-haspopup="dialog"].preview-icon-btn').last();
   await expect(expand).toBeVisible();
   const a=(await source.boundingBox())!,b=(await expand.boundingBox())!;
   expect(Math.abs(a.y-b.y)).toBeLessThan(1);
   expect(b.x-a.x-a.width).toBeCloseTo(6,0);
   expect(b.x+b.width).toBeLessThanOrEqual(width);
   await header.screenshot({path:'test-results/header-'+width+'-'+await header.locator('.preview-header-label').innerText()+'.png'});
  }
 }
 const expand=headers.first().locator('.preview-source-group [aria-haspopup="dialog"]');
 await expand.press('Space');
 await expect(page.locator('.expanded-preview .source-action')).toBeVisible();
 await page.keyboard.press('Escape');
 await expect(expand).toBeFocused();
});

test('reader source action opens Split at the selected OpenAPI method',async({page})=>{
 const fixture=['# Users','','~~~yaml','openapi: 3.0.0','info: {title: Users, version: "1"}','paths:','  /users:','    get:','      responses: {}','    post:','      responses: {}','~~~'].join('\n');
 await setup(page,fixture);
 const op=page.locator('.reader .opblock-post');
 await op.locator('.opblock-summary').click();
 await expect(op).toHaveClass(/is-open/);
 const source=page.locator('.reader .preview-header .source-action');
 await expect(source).toHaveAccessibleName(/POST.*users/i);
 await source.press('Enter');
 await expect.poll(()=>page.evaluate(()=>(window as any).monaco?.editor.getEditors()[0]?.getPosition().lineNumber),{timeout:15000}).toBe(10);
});

test('reader position survives Visual, Split and closing the editor',async({page})=>{
 const body=Array.from({length:45},(_,i)=>'## Item '+i+'\n\nDetails for item '+i+'.').join('\n\n');
 await setup(page,body);
 const text='Details for item 28.';
 const inReader=page.locator('.reader').getByText(text,{exact:true});
 await inReader.click();
 await page.getByRole('button',{name:'Sửa',exact:true}).click();
 await expect(page.locator('.tiptap-content').getByText(text,{exact:true})).toBeInViewport();
 await page.getByRole('radio',{name:'Source',exact:true}).click();
 await page.getByRole('radio',{name:'Split Source',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>(window as any).monaco?.editor.getEditors()[0]?.getPosition().lineNumber),{timeout:15000}).toBe(115);
 await page.locator('.editor-box .preview').getByText('Details for item 6.',{exact:true}).click();
 await page.locator('.breadcrumbs').getByRole('button',{name:'Đóng',exact:true}).click();
 await expect(page.locator('.reader').getByText('Details for item 6.',{exact:true})).toBeInViewport();
});

test('history keeps the selected passage in split, unified and content views',async({page})=>{
 const old=Array.from({length:80},(_,i)=>'Previous row '+i+'.').join('\n\n');
 await setup(page,old.replaceAll('Previous','Current'));
 await page.route('**/api/history?**',r=>r.fulfill({json:r.request().url().includes('revision=')?{raw:old}:{items:[{id:'rev',capturedAt:'2026-11-03T00:00:00Z',reason:'edit',sizeBytes:old.length}],totalCount:1,totalBytes:old.length,limits:{maxCount:20,maxBytes:200000},nextCursor:null}}));
 await page.getByRole('button',{name:'Lịch sử',exact:true}).click();
 const dialog=page.locator('.history-modal');
 const passage=dialog.getByText('Previous row 42.',{exact:true});
 await passage.evaluate(el=>el.scrollIntoView({block:'start'}));
 await dialog.getByRole('tab',{name:'Thay đổi'}).click();
 await expect(dialog.locator('[data-before="85"]').first()).toBeInViewport();
 await dialog.getByRole('button',{name:'Hợp nhất'}).click();
 await expect(dialog.locator('[data-before="85"]').first()).toBeInViewport();
 await dialog.getByRole('tab',{name:'Nội dung'}).click();
 await expect(passage).toBeInViewport();
});
test('comment jump in Split keeps the matching paragraph visible at large scale',async({page})=>{
 await setup(page,raw);
 await page.route('**/api/comments?**',r=>r.fulfill({json:[{id:'1',docId:'test/heading',blockId:'missing',quote:'Cấp sáu',content:'Check details',createdAt:'2026-11-03T00:00:00Z'}]}));
 await page.reload();
 await page.getByRole('button',{name:'Sửa',exact:true}).click();
 await page.getByRole('radio',{name:'Source',exact:true}).click();
 await page.getByRole('radio',{name:'Split Source',exact:true}).click();
 await expect(page.locator('.monaco-editor').first()).toBeVisible();
 await page.evaluate(()=>{document.documentElement.classList.add('dark');document.documentElement.dataset.uiSize='xlarge'});
 await page.getByRole('tab',{name:'Bình luận (1)'}).click();
 await page.locator('.thread').first().press('Enter');
 await expect.poll(()=>page.evaluate(()=>(window as any).monaco.editor.getEditors()[0].getPosition().lineNumber)).toBe(extractHeadings(raw).find(h=>h.level===6)!.line);
 await expect(page.locator('.preview h6')).toBeInViewport();
 await page.setViewportSize({width:430,height:850});
 const actions=page.locator('.source-actions');
 const insert=actions.getByRole('button',{name:'Chèn liên kết'});
 await actions.getByRole('button',{name:'Tìm trong bài'}).focus();
 await page.keyboard.press('Shift+Tab');
 await expect(insert).toBeFocused();
 await expect(page.getByRole('tooltip')).toHaveText('Chèn liên kết');
 await page.keyboard.press('Escape');
 await expect(actions.getByRole('button',{name:'Đồng bộ cuộn'})).toBeVisible();
 expect(await page.locator('.editor-scroll').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
 await page.locator('.source-actions').scrollIntoViewIfNeeded();
 await page.locator('.editor-label').first().screenshot({path:'test-results/sync-narrow.png',animations:'disabled'});
});

for (const editor of ['Visual','Source']) test('stable Split preview while typing in '+editor,async({page})=>{
 const body=Array.from({length:60},(_,i)=>'## Section '+i+'\n\nText number '+i+'.').join('\n\n');
 await setup(page,'---\ntitle: Demo\n---\n'+body);
 const mode=(name:string)=>page.getByRole('radio',{name,exact:true});
 await page.getByRole('button',{name:'Sửa',exact:true}).click();
 await mode(editor).click();
 await mode('Split '+editor).click();
 const preview=page.locator('.editor-box .preview');
 await expect(preview.locator('h2')).toHaveCount(60);
 const visual=page.locator('.tiptap-content');
 if(editor==='Visual'){
  await visual.getByText('Text number 24.',{exact:true}).click();
  await page.keyboard.press('End');
  await visual.evaluate(el=>el.scrollTop=el.scrollHeight/3);
  await expect.poll(()=>preview.evaluate(el=>el.scrollTop)).toBeGreaterThan(200);
  await preview.evaluate(el=>el.scrollTop=el.scrollHeight/2);
  await expect.poll(()=>visual.evaluate(el=>el.scrollTop/el.scrollHeight)).toBeGreaterThan(0.42);
  await preview.getByText('Text number 24.',{exact:true}).click();
  await expect(visual.getByText('Text number 24.',{exact:true})).toBeInViewport();
  await visual.getByText('Text number 24.',{exact:true}).click();
  await page.keyboard.press('End');
 }else{
  await expect(page.locator('.monaco-editor').first()).toBeVisible();
  await page.evaluate(()=>{
   const ed=(window as any).monaco.editor.getEditors()[0];
   ed.setPosition({lineNumber:102,column:16});ed.revealLineInCenter(102,1);ed.focus();
  });
 }
 await page.waitForTimeout(450);
 const start=await preview.evaluate(el=>{
  const state=(window as any).previewCheck={node:el.querySelector('#section-22'),moves:[] as number[]};
  el.addEventListener('scroll',()=>state.moves.push(el.scrollTop));
  return el.scrollTop;
 });
 expect(start).toBeGreaterThan(100);
 await page.keyboard.type('stable123',{delay:32});
 expect(await preview.textContent()).not.toContain('stable123');
 await expect(preview).toContainText('stable123');
 await page.waitForTimeout(300);
 const result=await preview.evaluate(el=>{
  const state=(window as any).previewCheck;
  return {same:state.node===el.querySelector('#section-22'),scroll:el.scrollTop,moves:state.moves};
 });
 expect(result).toEqual({same:true,scroll:start,moves:[]});
 await page.screenshot({path:'test-results/split-'+editor+'.png'});
 // Keep writing until the editor has to move the caret into view.
 const leftTop=()=>page.evaluate(()=>
   document.querySelector('.tiptap-content')?.scrollTop ?? (window as any).monaco.editor.getEditors()[0].getScrollTop());
 const before=await leftTop();
 for(let i=0;i<21;i++){
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('Next paragraph '+i);
 }
 await expect(preview).toContainText('Next paragraph 20');
 expect(await leftTop()).toBeGreaterThan(before);
 expect(await preview.evaluate(el=>el.scrollTop)).toBe(start);
 expect(await preview.evaluate(()=>(window as any).previewCheck.moves)).toEqual([]);
 if(editor==='Visual'){
  const toggle=page.getByRole('button',{name:'Đồng bộ cuộn'});
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed','false');
  await visual.evaluate(el=>el.scrollTop=0);
  await page.waitForTimeout(100);
  expect(await preview.evaluate(el=>el.scrollTop)).toBe(start);
  await toggle.click();
 }
 await mode(editor==='Visual'?'Split Source':'Split Visual').click();
 await expect(preview).toContainText('stable123');
 await mode('Split '+editor).click();
 await page.setViewportSize({width:390,height:844});
 await page.evaluate(()=>{document.documentElement.dataset.uiPalette='atlas-navy';document.documentElement.style.setProperty('--ui-scale','1.3');});
 await expect(mode('Split '+editor)).toHaveAttribute('aria-checked','true');
 await expect(page.locator('.editor-modes')).toBeVisible();
 expect(await page.locator('.editor-modes').evaluate(el=>el.scrollWidth<=el.clientWidth && el.getBoundingClientRect().right<=innerWidth)).toBe(true);
 await page.screenshot({path:'test-results/split-mobile-'+editor+'.png'});
 await page.reload();
 await page.getByRole('button',{name:'Sửa',exact:true}).click();
 await expect(mode('Split '+editor)).toHaveAttribute('aria-checked','true');
});

test('Split keeps the same Mermaid SVG when source lines above it change',async({page})=>{
 await setup(page,'# Topic\n\nDraft\n\n~~~mermaid\nflowchart LR\n  A[Hello] --> B[World]\n~~~');
 await page.getByRole('button',{name:'Sửa',exact:true}).click();
 await expect(page.getByRole('radio',{name:'Visual',exact:true})).toBeEnabled();
 await page.getByRole('radio',{name:'Split Source',exact:true}).click();
 const diagram=page.locator('.preview .diagram svg').first();
 await expect(diagram).toBeVisible({timeout:15000});
 await diagram.evaluate(el=>{(window as any).originalChart=el;});
 await expect(page.locator('.monaco-editor').first()).toBeVisible({timeout:15000});
 await page.evaluate(()=>{
  const ed=(window as any).monaco.editor.getEditors()[0];
  ed.setPosition({lineNumber:3,column:6});ed.focus();
 });
 await page.keyboard.press('Enter');
 await page.keyboard.type('More text');
 await expect(page.locator('.preview')).toContainText('More text');
 await expect(diagram.locator('g.node').filter({hasText:'World'})).toHaveAttribute('data-source-line','8');
 expect(await diagram.evaluate(el=>el===(window as any).originalChart)).toBe(true);
});

test('mixed Markdown preserves untouched bytes when switching and editing blocks',async({page})=>{
 const raw=['---','title: Keep   me','---','# Mixed','','Intro text.','','','An _emphasis_ and **bold**.  ','Line two','','| Key | Value |','| --- | :---: |','| A | 001 |','','- [x] Done','- [ ] Todo','','~~~mermaid','flowchart LR','  A --> B','~~~','','<!-- keep:  09 -->','','$$','a + b','$$','','[[secret:example]]','','[example]: https://example.org',''].join('\r\n');
 await setup(page,raw);
 await page.getByRole('button',{name:'Sửa',exact:true}).click();
 const mode=(name:string)=>page.getByRole('radio',{name,exact:true});
 const visual=page.locator('.tiptap-content');
 await expect(page.locator('.mode-tabs [role=radio]')).toHaveText(['Source','Visual','Split Source','Split Visual']);
 const read=async()=>{
  await mode('Source').click();
  await expect(page.locator('.editor-box .monaco-editor').first()).toBeVisible({timeout:15000});
  return page.evaluate(()=>(window as any).monaco.editor.getEditors().find((e:any)=>e.getDomNode()?.closest('.editor-box')).getValue());
 };
 await expect(visual.locator('table').first()).toBeVisible({timeout:25000});
 await mode('Split Visual').click();
 await expect(page.locator('.preview .diagram svg').first()).toBeVisible({timeout:20000});
 expect(await read()).toBe(raw);
 await mode('Visual').click();
 await visual.getByText('Intro text.',{exact:true}).click();
 await page.keyboard.press('End');
 await page.keyboard.type(' Added');
 const edited=raw.replace('Intro text.','Intro text. Added');
 expect(await read()).toBe(edited);
 await mode('Split Visual').click();
 const block=visual.locator('.visual-block').filter({hasText:'Todo'}).first();
 const edit=block.getByRole('button',{name:'Sửa khối'});
 await edit.click();
 const dialog=page.getByRole('dialog');
 await dialog.locator('textarea').fill('- [x] Done\n- [x] Todo');
 expect(await dialog.evaluate(el=>el.clientWidth)).toBeGreaterThan(900);
 await page.screenshot({path:'test-results/visual-block-wide.png',animations:'disabled'});
 await page.keyboard.press('Escape');
 await expect(edit).toBeFocused();
 await edit.press('Enter');
 await expect(dialog.locator('textarea')).toHaveValue('- [x] Done\n- [ ] Todo');
 await dialog.locator('textarea').fill('- [x] Done\n- [x] Todo');
 await dialog.getByRole('button',{name:'Áp dụng'}).click();
 await page.screenshot({path:'test-results/visual-mixed.png'});
 expect(await read()).toBe(edited.replace('[ ] Todo','[x] Todo'));
 const updated=edited.replace('[ ] Todo','[x] Todo').replace('001 |','002 |')+
   '\r\n:::note\r\nA note\r\n\r\nSecond line\r\n:::\r\n\r\n~~~json\r\n{"x":  12}\r\n~~~\r\n';
 await page.evaluate(text=>(window as any).monaco.editor.getEditors()[0].setValue(text),updated);
 await mode('Split Visual').click();
 await expect(visual.locator('table').first()).toContainText('002');
 await page.setViewportSize({width:390,height:844});
 await page.evaluate(()=>{document.documentElement.dataset.uiPalette='atlas-navy';document.documentElement.style.setProperty('--ui-scale','1.3');});
 await edit.click();
 await expect(dialog.locator('textarea')).toBeFocused();
 expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth&&el.getBoundingClientRect().right<=innerWidth)).toBe(true);
 await page.screenshot({path:'test-results/visual-block-mobile.png',animations:'disabled'});
 await dialog.getByRole('button',{name:'Hủy'}).click();
 await mode('Visual').click();
 expect(await read()).toBe(updated);
});
