import {test,expect} from '../../../app/node_modules/@playwright/test';
function expectFullscreenBox(box:{x:number;y:number;width:number;height:number}|null,width:number,height:number){
 expect(box).not.toBeNull();
 const tol=5;
 expect(Math.abs(box!.x)).toBeLessThanOrEqual(tol);
 expect(Math.abs(box!.y)).toBeLessThanOrEqual(tol);
 expect(box!.width).toBeCloseTo(width,0);
 expect(box!.height).toBeCloseTo(height,0);
}
test.beforeEach(async({page})=>{await page.goto('/');});
test('dropdown Escape and nested dialog preserve parent and restore focus',async({page})=>{
 await page.getByRole('button',{name:'Mở hộp thoại',exact:true}).click();const parent=page.getByRole('dialog',{name:'Hộp thử'});
 await page.getByRole('combobox',{name:'Trạng thái thử'}).click();await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');await expect(parent).toBeVisible();
 await page.getByRole('combobox',{name:'Trạng thái thử'}).click();await page.keyboard.press('Escape');await expect(page.getByRole('listbox')).toHaveCount(0);await expect(parent).toBeVisible();
 await page.getByRole('button',{name:'Xác nhận thử'}).click();await expect(page.getByRole('dialog',{name:'Xác nhận lồng'})).toBeVisible();await page.keyboard.press('Escape');await expect(parent).toBeVisible();await expect(page.getByRole('button',{name:'Xác nhận thử'})).toBeFocused();
 await page.getByRole('button',{name:'Đóng hộp'}).focus();await page.keyboard.press('Tab');await expect(page.getByRole('combobox',{name:'Trạng thái thử'})).toBeFocused();await page.keyboard.press('Escape');await expect(page.getByRole('button',{name:'Mở hộp thoại',exact:true})).toBeFocused();
});
test('number draft commits on Enter and blur with bounds and arrows',async({page})=>{const n=page.getByRole('spinbutton',{name:'Cỡ chữ thử'});await n.fill('');await expect(page.getByTestId('number')).toHaveText('24');await n.press('Enter');await expect(n).toHaveValue('24');await n.fill('99');await n.press('Tab');await expect(n).toHaveValue('72');await n.fill('1');await n.press('Enter');await expect(n).toHaveValue('12');await n.press('ArrowUp');await expect(n).toHaveValue('13');await n.fill('oops');await n.press('Tab');await expect(n).toHaveValue('13');});
test('link add, edit, cancel and remove keep editor selection',async({page})=>{const editor=page.getByRole('textbox',{name:'Bình luận'});await page.locator('.comment-surface').click();await page.keyboard.press('Control+a');await page.getByRole('button',{name:'Liên kết',exact:true}).click();await page.getByRole('textbox',{name:'URL',exact:true}).fill('https://example.com');await page.getByRole('button',{name:'Lưu',exact:true}).click();await expect(page.locator('.comment-surface a')).toHaveAttribute('href','https://example.com');await page.locator('.comment-surface a').click();await page.getByRole('button',{name:'Liên kết',exact:true}).click();await expect(page.getByRole('textbox',{name:'URL',exact:true})).toHaveValue('https://example.com');await page.getByRole('textbox',{name:'URL',exact:true}).fill('https://example.org');await page.getByRole('button',{name:'Hủy',exact:true}).click();await expect(page.locator('.comment-surface a')).toHaveAttribute('href','https://example.com');await page.getByRole('button',{name:'Liên kết',exact:true}).click();await page.getByRole('button',{name:'Gỡ liên kết'}).click();await expect(page.locator('.comment-surface a')).toHaveCount(0);});
test('media loads, plays, mutes, seeks and changes speed',async({page})=>{await expect(page.getByRole('slider',{name:'Vị trí phát'})).toHaveAttribute('aria-valuemax','3');await page.getByRole('button',{name:'Phát',exact:true}).click();await expect(page.getByRole('button',{name:'Tạm dừng'})).toBeVisible();await page.getByRole('button',{name:'Tạm dừng'}).click();await page.getByRole('button',{name:'Tắt tiếng'}).click();await expect(page.locator('audio')).toHaveJSProperty('muted',true);await page.getByRole('combobox',{name:'Tốc độ phát'}).click();await page.getByRole('option',{name:'1.5×',exact:true}).click();await expect(page.locator('audio')).toHaveJSProperty('playbackRate',1.5);await page.getByRole('slider',{name:'Vị trí phát'}).focus();await page.keyboard.press('End');await expect(page.locator('audio')).toHaveJSProperty('currentTime',3);});
test('color hex and popup keyboard',async({page})=>{await page.getByRole('button',{name:'Màu',exact:true}).click();await page.getByRole('textbox',{name:'Mã màu HEX'}).fill('#123456');await page.keyboard.press('Escape');await expect(page.getByRole('button',{name:'Màu',exact:true})).toContainText('#123456');});
test('key recording Escape cancels capture before closing dialog',async({page})=>{await page.getByRole('button',{name:'Phím tắt',exact:true}).click();await page.getByRole('button',{name:/Đổi phím tắt:/}).first().click();await page.keyboard.press('Escape');await expect(page.getByRole('dialog',{name:'Phím tắt'})).toBeVisible();await expect(page.locator('.keymap-listen')).toHaveCount(0);await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);});
for(const dark of [false,true])test(`mobile popup bounds and theme ${dark}`,async({page})=>{await page.setViewportSize({width:390,height:844});if(dark)await page.getByRole('button',{name:'Đổi giao diện'}).click();await page.getByRole('button',{name:'Mở hộp thoại',exact:true}).click();await page.getByRole('combobox',{name:'Trạng thái thử'}).click();const box=await page.getByRole('listbox').boundingBox();expect(box!.x).toBeGreaterThanOrEqual(0);expect(box!.x+box!.width).toBeLessThanOrEqual(390);await page.screenshot({path:`test-results/ui-mobile-${dark?'dark':'light'}.png`});});

test('resource upload, image undo and discard, nested delete confirmation',async({page})=>{
 const png=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=320;c.height=200;const ctx=c.getContext('2d')!;ctx.fillStyle='#fff';ctx.fillRect(0,0,320,200);return c.toDataURL().split(',')[1];});
 const asset={id:'ui-test.png',filename:'ui-test.png',mimeType:'image/png',size:1000,alt:'',createdAt:'2026-01-01T00:00:00Z',source:'upload'};
 await page.route('**/api/media',async route=>{await route.fulfill({json:route.request().method()==='POST'?asset:[]});});
 await page.route('**/api/media/ui-test.png/usage',route=>route.fulfill({json:{folders:[],docs:[],comments:[]}}));
 await page.route(/\/api\/media\/ui-test\.png(?:\?.*)?$/,route=>route.request().method()==='DELETE'?route.fulfill({json:{ok:true}}):route.fulfill({contentType:'image/png',body:Buffer.from(png,'base64')}));
 await page.locator('input[type=file]').setInputFiles({name:'ui-test.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
 await page.getByRole('button',{name:'Xem ui-test.png',exact:true}).click();await page.getByRole('button',{name:'Sửa ảnh',exact:true}).click();
 const canvas=page.getByLabel('Vùng vẽ trên ảnh');await expect(page.getByRole('button',{name:'Lưu đè ảnh này'})).toBeEnabled();const rect=(await canvas.boundingBox())!;
 await page.mouse.move(rect.x+40,rect.y+40);await page.mouse.down();await page.mouse.move(rect.x+100,rect.y+100,{steps:5});await page.mouse.up();await expect(page.getByRole('button',{name:'Hoàn tác',exact:true})).toBeEnabled();await page.getByRole('button',{name:'Hoàn tác',exact:true}).click();await expect(page.getByRole('button',{name:'Làm lại',exact:true})).toBeEnabled();await page.getByRole('button',{name:'Làm lại',exact:true}).click();
 await page.keyboard.press('Escape');await expect(page.getByRole('dialog',{name:'Bỏ thay đổi ảnh?'})).toBeVisible();await page.keyboard.press('Escape');await expect(canvas).toBeVisible();await page.keyboard.press('Escape');await page.getByRole('button',{name:'Bỏ thay đổi',exact:true}).click();await page.getByRole('button',{name:'Xóa tệp',exact:true}).click();await expect(page.getByRole('dialog',{name:'Xóa tệp này?'})).toBeVisible();await page.getByRole('button',{name:'Hủy',exact:true}).click();await expect(page.getByRole('dialog',{name:'Chi tiết tài nguyên'})).toBeVisible();
});

test('busy dialog blocks dismissal and tabs work with arrows',async({page})=>{await page.getByRole('tab',{name:'Tab một'}).focus();await page.keyboard.press('ArrowRight');await expect(page.getByRole('tabpanel')).toHaveText('Nội dung hai');await page.getByRole('button',{name:'Mở hộp thoại',exact:true}).click();await page.getByRole('button',{name:'Đổi bận'}).click();await page.keyboard.press('Escape');await expect(page.getByRole('dialog',{name:'Hộp thử'})).toBeVisible();await expect(page.getByRole('button',{name:'Đóng hộp'})).toBeDisabled();await page.getByRole('button',{name:'Đổi bận'}).click();await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);});
test('media load failure is visible and retry is available',async({page})=>{await page.route('**/tone.wav',route=>route.abort());await page.reload();await expect(page.getByRole('alert')).toContainText('Không thể tải');await expect(page.getByRole('button',{name:'Thử lại',exact:true})).toBeVisible();});
test('video uses custom playback and fullscreen',async({page})=>{
 const bytes=await page.evaluate(async()=>{const c=document.createElement('canvas');c.width=160;c.height=90;const stream=c.captureStream(10);const rec=new MediaRecorder(stream,{mimeType:'video/webm'});const chunks:BlobPart[]=[];return await new Promise<number[]>(resolve=>{rec.ondataavailable=e=>chunks.push(e.data);rec.onstop=async()=>{resolve(Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer())));stream.getTracks().forEach(t=>t.stop());};rec.start();const ctx=c.getContext('2d')!;ctx.fillStyle='blue';ctx.fillRect(0,0,160,90);setTimeout(()=>{ctx.fillStyle='red';ctx.fillRect(0,0,160,90);},200);setTimeout(()=>rec.stop(),600);});});
 await page.route('**/clip.webm',route=>route.fulfill({contentType:'video/webm',body:Buffer.from(bytes)}));await page.goto('/?video');await expect(page.locator('video')).not.toHaveAttribute('controls');await page.getByRole('button',{name:'Phát',exact:true}).click();await expect(page.getByRole('button',{name:'Tạm dừng'})).toBeVisible();await page.getByRole('button',{name:'Toàn màn hình'}).click();await expect.poll(()=>page.evaluate(()=>!!document.fullscreenElement)).toBe(true);await page.getByRole('button',{name:'Toàn màn hình'}).click();await expect.poll(()=>page.evaluate(()=>!!document.fullscreenElement)).toBe(false);
});

test('icons keep their intended size in compact controls on desktop and mobile',async({page})=>{
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:900});
  for(const name of ['Dạng lưới','Dạng danh sách']){
   const button=page.getByRole('radio',{name,exact:true});
   const icon=button.locator('svg');const bounds=await icon.boundingBox();
   expect(bounds?.width).toBe(18);expect(bounds?.height).toBe(18);
   expect((await button.boundingBox())!.width).toBeGreaterThanOrEqual(32);
  }
  for(const selector of ['.comment-tools button svg','.resource-header-actions button svg','.ui-media-controls button svg']){
   for(const icon of await page.locator(selector).all()){
    const box=await icon.boundingBox();const declared=Number(await icon.getAttribute('width'));
    expect(box!.width).toBe(declared);expect(box!.height).toBe(declared);
   }
  }
 }
});

test('dictionary matches resource width and combines search with removable filters',async({page})=>{
 await page.setViewportSize({width:1920,height:1080});
 const toolbar=page.locator('.resource-toolbar');
 const width=(await toolbar.boundingBox())!.width;
 await page.route('**/api/terms',route=>route.fulfill({json:[
  {id:'1',name:'Latte',topic:'Menu',definition:'Coffee',docId:'menu'},
  {id:'2',name:'Iced latte',topic:'Menu',definition:'Coffee',docId:''},
  {id:'3',name:'Milk',topic:'Ingredients',definition:'Dairy',docId:''},
  {id:'4',name:'Tea',topic:'Menu',definition:'Tea',docId:''},
 ]}));
 await page.goto('/?dictionary');
 const cards=page.locator('.dictionary-card');
 await expect(cards).toHaveCount(4);
 expect((await toolbar.boundingBox())!.width).toBe(width);
 expect((await cards.first().boundingBox())!.y).toBe((await cards.last().boundingBox())!.y);
 await page.locator('.resource-filter-trigger').click();
 await page.getByRole('combobox',{name:'Chủ đề'}).click();
 await page.getByRole('option',{name:'Menu'}).click();
 await page.getByRole('checkbox').check();
 await page.getByRole('button',{name:'Xong',exact:true}).click();
 await expect(cards).toHaveCount(2);
 await expect(page.locator('.resource-filter-count')).toHaveText('2');
 await page.locator('.resource-search input').fill('latte');
 await expect(cards).toHaveCount(1);
 await expect(cards).toContainText('Iced latte');
 await page.setViewportSize({width:390,height:844});
 expect(await toolbar.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
 await page.locator('.resource-active-filters button').nth(1).click();
 await expect(cards).toHaveCount(2);
 await page.locator('.resource-clear-filters').click();
 await expect(page.locator('.resource-active-filters')).toHaveCount(0);
 await expect(cards).toHaveCount(2);
});

test('resource filters are grouped, removable and fit mobile toolbar',async({page})=>{
 const assets=[{id:'a.png',filename:'a.png',mimeType:'image/png',source:'upload',size:20,createdAt:'2026-01-01',alt:''},{id:'b.png',filename:'b.png',mimeType:'image/png',source:'paste',size:10,createdAt:'2026-01-02',alt:''},{id:'c.pdf',filename:'c.pdf',mimeType:'application/pdf',source:'upload',size:30,createdAt:'2026-01-03',alt:''}];
 await page.route('**/api/media',r=>r.fulfill({json:assets}));await page.reload();
 await expect(page.locator('.resource-active-filters')).toHaveCount(0);
 await page.getByRole('button',{name:'Bộ lọc',exact:true}).click();
 await page.getByRole('combobox',{name:'Loại tệp',exact:true}).click();await page.getByRole('option',{name:'Ảnh',exact:true}).click();
 await page.getByRole('combobox',{name:'Nguồn / tình trạng',exact:true}).click();await page.getByRole('option',{name:'Tải lên',exact:true}).click();await page.getByRole('button',{name:'Xong',exact:true}).click();
 await expect(page.locator('.resource-card')).toHaveCount(1);await expect(page.locator('.resource-filter-count')).toHaveText('2');
 await page.getByRole('button',{name:'Bỏ lọc nguồn: Tải lên'}).click();await expect(page.locator('.resource-card')).toHaveCount(2);
 await page.getByRole('button',{name:'Xóa bộ lọc',exact:true}).click();await expect(page.locator('.resource-card')).toHaveCount(3);await expect(page.locator('.resource-active-filters')).toHaveCount(0);
 await page.setViewportSize({width:390,height:844});const bar=page.locator('.resource-toolbar');await bar.scrollIntoViewIfNeeded();
 for(const el of await bar.locator('button').all()){const b=await el.boundingBox();expect(b!.x).toBeGreaterThanOrEqual(0);expect(b!.x+b!.width).toBeLessThanOrEqual(390);}
 await page.screenshot({path:'test-results/resource-toolbar-mobile.png'});
 await page.getByRole('button',{name:'Bộ lọc',exact:true}).click();await page.getByRole('combobox',{name:'Loại tệp',exact:true}).click();await page.keyboard.press('Escape');await expect(page.getByRole('dialog',{name:'Bộ lọc tài nguyên'})).toBeVisible();await page.keyboard.press('Escape');await expect(page.getByRole('dialog',{name:'Bộ lọc tài nguyên'})).toHaveCount(0);
});


test('Mermaid preserves style, natural size, zoom anchor and fullscreen layout',async({page})=>{
 test.setTimeout(60000);
 await page.goto('/?diagram');
 const svg=page.locator('.diagram-scroll svg').first();await expect(svg).toBeVisible();
 for(const width of [1280,390]){
  await page.setViewportSize({width,height:720});
  for(const dark of [false,true]){
   if(dark)await page.getByRole('button',{name:'Theme',exact:true}).click();
   await expect(page.locator('.diagram-action')).toHaveCount(0);
   for(const selector of ['.diagram-open','.zoom-hit']){
    const trigger=page.locator(selector).first();await trigger.scrollIntoViewIfNeeded();
    const before=await trigger.boundingBox();await trigger.hover();
    await expect(page.getByRole('tooltip',{name:'Phóng to',exact:true})).toHaveCount(0);
    expect(await trigger.boundingBox()).toEqual(before);
    await expect(trigger).toHaveCSS('cursor','zoom-in');
    await page.mouse.move(0,0);await trigger.focus();
    await expect(page.getByRole('tooltip',{name:'Phóng to',exact:true})).toHaveCount(0);
    for(const key of ['Enter','Space']){
     await trigger.press(key);const dialog=page.getByRole('dialog',{name:'Phóng to',exact:true});await expect(dialog).toBeVisible();
     await expect(dialog).toHaveAttribute('data-mode','medium');
     if(key==='Enter'&&selector==='.diagram-open')await page.screenshot({path:`test-results/medium-${width}-${dark}.png`});
     const box=await dialog.boundingBox();expect(box!.width).toBeCloseTo(width===390?366:1024,0);expect(box!.height).toBeCloseTo(width===390?612:576,0);
     await page.getByRole('button',{name:'Toàn màn hình',exact:true}).click();await expect(dialog).toHaveAttribute('data-mode','fullscreen');
     expectFullscreenBox(await dialog.boundingBox(),width,720);
     await page.getByRole('button',{name:'Khung vừa',exact:true}).click();await expect(dialog).toHaveAttribute('data-mode','medium');
     await page.keyboard.press('Escape');await expect(trigger).toBeFocused();
    }
   }
   for(const icon of await page.locator('.preview-fullscreen').all()){
    expect(await icon.locator('svg').boundingBox()).toMatchObject({width:18,height:18});
    await icon.click();await expect(page.getByRole('dialog')).toHaveAttribute('data-mode','fullscreen');
    await page.keyboard.press('Escape');await expect(icon).toBeFocused();
   }
   await page.locator('.zoom-hit').click();await page.mouse.click(2,2);await expect(page.getByRole('dialog')).toHaveCount(0);await expect(page.locator('.zoom-hit')).toBeFocused();
   if(dark)await page.getByRole('button',{name:'Theme',exact:true}).click();
  }
 }
 await page.setViewportSize({width:1280,height:720});
 await expect(svg).toBeVisible();
 const original=await svg.locator('.node rect').first().evaluate(el=>getComputedStyle(el).fill);
 const size=await svg.boundingBox();expect(size!.height).toBeGreaterThan(40);await page.screenshot({path:'test-results/mermaid-inline.png'});
 const open=page.getByRole('button',{name:'Xem sơ đồ toàn màn hình'}).first();await open.click();
 const dialog=page.getByRole('dialog',{name:'Phóng to',exact:true});await expect(dialog).toBeVisible();
 await expect(page.locator('.zoom-bar output')).toHaveText('150%');
 expectFullscreenBox(await dialog.boundingBox(),1280,720);
 expect(await dialog.locator('.node rect').first().evaluate(el=>getComputedStyle(el).fill)).toBe(original);
 const ids=await page.locator('svg[id]').evaluateAll(els=>els.map(e=>e.id));expect(new Set(ids).size).toBe(ids.length);
 await expect(page.locator('.zoom-bar button')).toHaveCount(5);await expect(page.getByRole('button',{name:'100%',exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:'Thu nhỏ',exact:true}).click();await page.getByRole('button',{name:'Vừa khung',exact:true}).click();await expect(page.locator('.zoom-bar output')).toHaveText('150%');
 await page.getByRole('button',{name:'Phóng lớn',exact:true}).click();await expect(page.locator('.zoom-bar output')).toHaveText('180%');
 const frame=page.locator('.zoom-frame'),content=page.locator('.zoom-content');
 const before=await content.boundingBox();const bounds=await frame.boundingBox();const anchor={x:bounds!.x+200,y:bounds!.y+120};
 await page.mouse.move(anchor.x,anchor.y);await page.mouse.wheel(0,-100);await expect(page.locator('.zoom-bar output')).toHaveText('216%');
 const after=await content.boundingBox();expect((anchor.x-after!.x)/(anchor.x-before!.x)).toBeCloseTo(1.2,1);
 await page.mouse.down();await page.mouse.move(anchor.x+40,anchor.y+30);await page.mouse.up();
 const dragged=await content.boundingBox();expect(dragged!.x-after!.x).toBeCloseTo(40,0);
 await page.mouse.down({button:'middle'});await page.mouse.move(anchor.x+10,anchor.y+15);await page.mouse.up({button:'middle'});
 const midDragged=await content.boundingBox();expect(midDragged!.x-dragged!.x).toBeCloseTo(-30,0);
 await page.getByRole('button',{name:'Thu nhỏ',exact:true}).click();
 await page.setViewportSize({width:1000,height:800});await expect(page.locator('.zoom-bar output')).toHaveText('180%');
 await page.keyboard.press('Escape');await expect(open).toBeFocused();
 await page.getByRole('button',{name:'Theme',exact:true}).click();await expect(svg).toBeVisible();
 await expect.poll(()=>svg.locator('.node rect').first().evaluate(el=>getComputedStyle(el).fill)).not.toBe(original);
 await open.click();expect(await dialog.locator('.node rect').first().evaluate(el=>getComputedStyle(el).fill)).toBe(await svg.locator('.node rect').first().evaluate(el=>getComputedStyle(el).fill));
 await page.screenshot({path:'test-results/mermaid-dark.png'});
 await page.keyboard.press('Escape');
 await page.locator('.zoom-hit').click();await expect(dialog.locator('img')).toBeVisible();await page.keyboard.press('Escape');
 const result=await page.evaluate(()=>{
  const api=(window as any).diagramTest;
  const view=api.zoomView({scale:1,x:10,y:20},2,{x:100,y:80});
  const html=api.prefixSvgIds('<svg xmlns="http://www.w3.org/2000/svg" id="fff"><style>#fff rect {fill:#fff;stroke:#abcdef}</style><defs><marker id="arrow"/></defs><rect marker-end="url(#arrow)"/><use href="#fff"/></svg>');
  return {view,html};
 });
 expect(result.view).toEqual({scale:2,x:-80,y:-40});expect(result.html).toContain('fill: rgb(255, 255, 255)');expect(result.html).not.toContain('href="#fff"');expect(result.html).not.toContain('url(#arrow)');
});

test('wide tables wrap long cells and keep scrolling inside the preview',async({page})=>{
 await page.goto('/?wide-table');
 const grid=page.locator('.reading-table').first();
 for(const width of [1280,360]){
  await page.setViewportSize({width,height:800});
  await expect(grid.locator('td').first()).toBeVisible();
  expect(await grid.evaluate(el=>el.scrollWidth>el.clientWidth)).toBeTruthy();
  expect(await grid.locator('th,td').evaluateAll(cells=>cells.every(c=>c.scrollWidth<=c.clientWidth+1))).toBeTruthy();
  await expect(grid.locator('td').first()).toHaveCSS('position','static');
  expect(await grid.evaluate(el=>{
   el.scrollLeft=el.scrollWidth;
   return el.querySelector('td:last-child')!.getBoundingClientRect().right<=el.getBoundingClientRect().right+1;
  })).toBeTruthy();
  expect(await page.locator('.reading-table').last().evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
 }
});
test('table modes work inline and in fullscreen',async({page})=>{
 await page.goto('/?inline-preview');
 const card=page.locator('.expandable-preview').first();
 await expect(card.getByRole('button',{name:'Ghim cột đầu'})).toHaveCount(0);
 for(const fullscreen of [false,true]){
  if(fullscreen)await card.getByRole('button',{name:'Xem toàn màn hình'}).click();
  const preview=fullscreen?page.getByRole('dialog'):card;
  const mode=preview.getByRole('combobox',{name:'Cách xem bảng'});
  await mode.click();
  await page.keyboard.press('Escape');
  await expect(mode).toBeFocused();
  await expect(page.getByRole('listbox')).toHaveCount(0);
  for(const [option,selector] of [['Đọc từng dòng','.record-list dl'],['Đổi hàng và cột','th[scope=row]'],['Bảng ngang','thead th']]){
   await mode.click();
   await page.getByRole('option',{name:option}).click();
   await expect(preview.locator(selector).first()).toBeVisible();
  }
 }
});

test('Markdown preview height and fullscreen are independent',async({page})=>{
 await page.goto('/?inline-preview');
 for(const width of [1280,390]){
  await page.setViewportSize({width,height:720});
  const card=page.locator('.expandable-preview').first();
  const table=card.locator('.reading-table');
  const extend=card.getByRole('button',{name:'Mở rộng xuống dưới'});
  const restore=card.getByRole('button',{name:'Thu gọn chiều cao'});
  const fullscreen=card.getByRole('button',{name:'Xem toàn màn hình'});
  const zoom=card.getByRole('button',{name:/Tỷ lệ phóng to:/});
  await card.getByRole('button',{name:'Phóng lớn',exact:true}).click();
  const originalHeight=await table.evaluate(el=>el.clientHeight);
  const followingText=page.getByText('After the previews');
  const followingTop=await followingText.evaluate(el=>el.getBoundingClientRect().top+window.scrollY);
  await extend.press('Enter');
  await expect(restore).toHaveAttribute('aria-expanded','true');
  await expect.poll(()=>table.evaluate(el=>el.clientHeight)).toBeGreaterThan(originalHeight);
  expect(await followingText.evaluate(el=>el.getBoundingClientRect().top+window.scrollY)).toBeGreaterThan(followingTop);
  await expect(zoom).toHaveText('120%');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await fullscreen.click();
  const dialog=page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  expectFullscreenBox(await dialog.boundingBox(),width,720);
  await page.keyboard.press('Escape');
  await expect(fullscreen).toBeFocused();
  await restore.click();
  await expect(extend).toHaveAttribute('aria-expanded','false');
  await expect.poll(()=>table.evaluate(el=>el.clientHeight)).toBe(originalHeight);
  await zoom.click();
 }
 const code=page.locator('.expandable-preview').filter({hasText:'Line 50'});
 const pre=code.locator('pre');
 const codeHeight=await pre.evaluate(el=>el.clientHeight);
 await code.getByRole('button',{name:'Mở rộng xuống dưới'}).click();
 await expect.poll(()=>pre.evaluate(el=>el.clientHeight)).toBeGreaterThan(codeHeight);
 const artifact=page.locator('.expandable-preview').filter({has:page.locator('iframe')});
 const frame=artifact.frameLocator('iframe').frameLocator('iframe');
 const field=frame.getByRole('textbox',{name:'Example'});
 await field.fill('Preserve this value');
 const viewport=artifact.locator('.artifact-iframe-viewport');
 const artifactHeight=await viewport.evaluate(el=>el.clientHeight);
 await artifact.getByRole('button',{name:'Mở rộng xuống dưới'}).click();
 await expect.poll(()=>viewport.evaluate(el=>el.clientHeight)).toBeGreaterThan(artifactHeight);
 await expect(field).toHaveValue('Preserve this value');
 const sql=page.locator('.expandable-preview').filter({has:page.locator('.sql-canvas')});
 const canvas=sql.locator('.sql-canvas');
 await expect(canvas.getByText('orders')).toBeVisible();
 const sqlHeight=await canvas.evaluate(el=>el.clientHeight);
 await sql.getByRole('button',{name:'Mở rộng xuống dưới'}).click();
 await expect.poll(()=>canvas.evaluate(el=>el.clientHeight)).toBeGreaterThan(sqlHeight);
 await sql.getByRole('button',{name:'Xem toàn màn hình'}).click();
 const sqlDialog=page.getByRole('dialog',{name:'SQL'});
 const fullCanvas=sqlDialog.locator('.sql-canvas');
 await expect(fullCanvas.getByText('orders')).toBeVisible();
 expect((await fullCanvas.boundingBox())!.height).toBeGreaterThan(600);
 await page.keyboard.press('Escape');
 await expect(sql.getByRole('button',{name:'Thu gọn chiều cao'})).toHaveAttribute('aria-expanded','true');
 const sqlZoom=sql.getByRole('button',{name:/Tỷ lệ phóng to:/});
 const scale=await sqlZoom.textContent();
 await sql.getByRole('button',{name:'Thu nhỏ',exact:true}).click();
 await expect(sqlZoom).not.toHaveText(scale!);
});

test('toolbar zoom keeps the last pointer location in each code and HTML preview',async({page})=>{
 await page.goto('/?inline-preview');
 for(const card of [
  page.locator('.expandable-preview').filter({hasText:'Line 50'}),
  page.locator('.expandable-preview').filter({has:page.locator('iframe')}),
 ]){
  const viewport=card.locator('.preview-zoom-viewport');
  if(await card.locator('iframe').count()){
   await expect(card.frameLocator('iframe').frameLocator('iframe').getByRole('textbox')).toBeVisible();
  }
  await viewport.scrollIntoViewIfNeeded();
  const bounds=(await viewport.boundingBox())!;
  const x=Math.round(bounds.width*.72),y=Math.round(bounds.height*.28);
  await page.mouse.move(bounds.x+x,bounds.y+y);
  const error=(scale:number)=>viewport.evaluate((el,{x,y,scale})=>
   Math.max(Math.abs(el.scrollLeft-x*(scale-1)),Math.abs(el.scrollTop-y*(scale-1))),{x,y,scale});
  const plus=card.getByRole('button',{name:'Phóng lớn',exact:true});
  await plus.click();
  await expect.poll(()=>error(1.2)).toBeLessThan(2);
  await plus.click();
  await expect.poll(()=>error(1.44)).toBeLessThan(2);
  await card.locator('.preview-zoom-btn').first().click();
  await expect.poll(()=>error(1.2)).toBeLessThan(2);
 }
});

test('HTML zoom updates the iframe rendering density and keeps gestures aligned',async({page})=>{
 await page.goto('/?inline-preview');
 const card=page.locator('.expandable-preview').filter({has:page.locator('iframe')});
 const viewport=card.locator('.artifact-iframe-viewport');
 const frame=card.frameLocator('iframe').frameLocator('iframe');
 const field=frame.getByRole('textbox',{name:'Example'});
 const reset=card.getByRole('button',{name:/Tỷ lệ phóng to:/});
 await field.fill('Keep this value');
 const pixelRatio=await frame.locator('body').evaluate(()=>window.devicePixelRatio);
 const originalWidth=await frame.locator('body').evaluate(()=>window.innerWidth);
 await viewport.scrollIntoViewIfNeeded();
 const bounds=(await viewport.boundingBox())!;
 const x=bounds.x+bounds.width/2, y=bounds.y+bounds.height/2;

 await page.mouse.move(x,y);
 await page.keyboard.down('Control');
 for(const label of ['87%','76%','66%']){
  await page.mouse.wheel(0,100);
  await expect(reset).toHaveText(label);
 }
 await page.keyboard.up('Control');
 await expect.poll(async()=>await frame.locator('body').evaluate(()=>window.devicePixelRatio)/pixelRatio).toBeCloseTo(0.6575,2);
 expect(await frame.locator('body').evaluate(()=>window.innerWidth)).toBeGreaterThan(originalWidth);
 await expect(field).toHaveValue('Keep this value');

 await reset.click();
 await card.getByRole('button',{name:'Phóng lớn',exact:true}).click();
 await expect.poll(async()=>await frame.locator('body').evaluate(()=>window.devicePixelRatio)/pixelRatio).toBeCloseTo(1.2,2);
 await viewport.scrollIntoViewIfNeeded();
 const zoomedBox=(await viewport.boundingBox())!;
 const zoomedX=zoomedBox.x+zoomedBox.width/2, zoomedY=zoomedBox.y+zoomedBox.height/2;
 const initialScroll=await viewport.evaluate(el=>el.scrollTop);
 await page.mouse.move(zoomedX,zoomedY);
 await page.mouse.down({button:'middle'});
 await page.mouse.move(zoomedX,zoomedY-40);
 await page.mouse.up({button:'middle'});
 await expect.poll(async()=>await viewport.evaluate(el=>el.scrollTop)-initialScroll).toBeCloseTo(40,-1);
 await reset.click();
 await expect.poll(()=>frame.locator('body').evaluate(()=>window.devicePixelRatio)).toBeCloseTo(pixelRatio,2);
});

test('Pan follows the pointer across preview edges and scrolls nested content',async({page})=>{
 await page.setViewportSize({width:1000,height:800});
 await page.goto('/?inline-preview');
 const tableCard=page.locator('.expandable-preview').first();
 const table=tableCard.locator('.reading-table');
 const panName=/Kéo & thu phóng/;
 await table.locator('table').evaluate(el=>{el.style.minWidth='1200px';});
 await tableCard.getByRole('button',{name:panName}).click();
 await table.scrollIntoViewIfNeeded();

 const drag=async(x:number,y:number,dx:number,dy:number)=>{
  await page.mouse.move(x,y);
  await page.mouse.down();
  await page.mouse.move(x+dx,y+dy,{steps:12});
  await page.mouse.up();
 };
 const tableBox=(await table.boundingBox())!;
 const tx=tableBox.x+tableBox.width/2,ty=tableBox.y+tableBox.height/2;
 await drag(tx,ty,-300,-300);
 await expect.poll(()=>table.evaluate(el=>el.scrollWidth-el.clientWidth-el.scrollLeft)).toBe(0);
 await expect.poll(()=>table.evaluate(el=>el.scrollTop)).toBe(300);
 await drag(tx,ty,300,300);
 await expect.poll(()=>table.evaluate(el=>[el.scrollLeft,el.scrollTop])).toEqual([0,0]);

 const artifact=page.locator('.expandable-preview').filter({has:page.locator('iframe')});
 const doc=artifact.frameLocator('iframe').frameLocator('iframe');
 await doc.getByRole('textbox',{name:'Example'}).evaluate(el=>{
  const region=document.createElement('div');
  region.id='nested-scroll';
  region.style.cssText='width:600px;height:180px;overflow:auto';
  const content=document.createElement('div');
  content.style.cssText='width:700px;height:240px;background:aliceblue';
  region.append(content);
  el.before(region);
  document.body.style.minWidth='1500px';
  document.body.style.minHeight='900px';
 });
 const nested=doc.locator('#nested-scroll');
 await artifact.getByRole('button',{name:panName}).click();
 await expect(doc.locator('html')).toHaveAttribute('data-atlas-pan','');
 const dragInFrame=async(dx:number,dy:number)=>{
  const position={x:200,y:100};
  await nested.hover({position});
  const box=(await nested.boundingBox())!;
  await page.mouse.down();
  await expect(page.locator('.preview-pan-shield')).toBeVisible();
  await page.mouse.move(box.x+position.x+dx,box.y+position.y+dy,{steps:12});
  await page.mouse.up();
 };
 await dragInFrame(-160,-140);
 await expect.poll(()=>nested.evaluate(el=>[el.scrollWidth-el.clientWidth-el.scrollLeft,el.scrollHeight-el.clientHeight-el.scrollTop])).toEqual([0,0]);
 await expect.poll(()=>doc.locator('body').evaluate(()=>window.scrollX)).toBeGreaterThan(40);
 await expect.poll(()=>doc.locator('body').evaluate(()=>window.scrollY)).toBeGreaterThan(60);
 await doc.locator('body').evaluate(()=>window.scrollTo(0,0));
 await dragInFrame(160,140);
 await expect.poll(()=>nested.evaluate(el=>[el.scrollLeft,el.scrollTop])).toEqual([0,0]);
 await artifact.getByRole('button',{name:panName}).click();
 await doc.getByRole('textbox',{name:'Example'}).fill('Editable after dragging');
 await expect(doc.getByRole('textbox',{name:'Example'})).toHaveValue('Editable after dragging');
});

test('wide and tall diagrams remain readable on mobile',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 for(const shape of ['wide','tall']){
  await page.goto('/?diagram&'+shape);const svg=page.locator('.diagram-scroll svg').first();await expect(svg).toBeVisible();
  if(shape==='wide')expect(await page.locator('.diagram-scroll').first().evaluate(el=>el.scrollWidth>el.clientWidth)).toBe(true);
  if(shape==='tall'){
   const viewport=page.locator('.diagram-scroll').first();
   const initialHeight=await viewport.evaluate(el=>el.clientHeight);
   const diagramHeight=(await svg.boundingBox())!.height;
   await page.getByRole('button',{name:'Mở rộng xuống dưới'}).first().click();
   await expect.poll(()=>viewport.evaluate(el=>el.clientHeight)).toBeGreaterThan(initialHeight);
   expect((await svg.boundingBox())!.height).toBe(diagramHeight);
  }
  await page.getByRole('button',{name:'Xem sơ đồ toàn màn hình'}).first().click();
  const dialog=page.getByRole('dialog',{name:'Phóng to',exact:true});await expect(dialog).toBeVisible();
  expectFullscreenBox(await dialog.boundingBox(),390,844);
  await page.screenshot({path:`test-results/mermaid-${shape}.png`});await page.keyboard.press('Escape');
  if(shape==='tall')await expect(page.getByRole('button',{name:'Thu gọn chiều cao'})).toHaveAttribute('aria-expanded','true');
 }
});

test('D2 renders two diagrams, embeds local AWS icons, and recovers from an invalid live edit',async({page})=>{
 const {readFile}=await import('node:fs/promises');
 const {resolve}=await import('node:path');
 const app=process.cwd();
 await page.route('**/atlas-viewers/d2-0.3.0.mjs',r=>r.fulfill({path:resolve(app,'node_modules/@d2lang/d2/dist/browser/index.js'),contentType:'text/javascript'}));
 await page.route('**/icons/aws/*.png',r=>r.fulfill({path:resolve(app,'public','.'+new URL(r.request().url()).pathname),contentType:'image/png'}));
 await page.goto('/?d2');
 const images=page.getByRole('img',{name:'D2',exact:true});
 await expect(images).toHaveCount(2);
 const editor=page.getByRole('textbox',{name:'D2 source'});
 await editor.fill('api: {');
 await expect(page.getByRole('alert')).toBeVisible();
 const sample=await readFile(resolve(app,'../examples/little-cafe/docs/viewers/aws-architecture.md'),'utf8');
 await editor.fill(sample.split('```d2')[1].split('```')[0].replace('Order service','Checkout API'));
 await expect(images).toHaveCount(2);
 const svg=await images.first().evaluate(async el=>(await fetch((el as HTMLImageElement).src)).text());
 expect(svg).toContain('Checkout API');
 expect(svg.match(/href="data:image\/png;base64,/g)).toHaveLength(3);
 await expect.poll(()=>images.first().evaluate(el=>(el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
 const d2Zoom=page.locator('.preview-header-actions .preview-zoom-group').first();
 await expect(d2Zoom).toBeVisible();
 const d2Reset=d2Zoom.getByRole('button',{name:/Tỷ lệ phóng to:/});
 await expect(d2Reset).toHaveText('100%');
 const baseD2Box=await images.first().boundingBox();
 expect(baseD2Box).not.toBeNull();
 await d2Zoom.getByRole('button',{name:'Phóng lớn',exact:true}).click();
 await expect(d2Reset).toHaveText('120%');
 await page.waitForTimeout(150);
 const zoomedD2Box=await images.first().boundingBox();
 expect(zoomedD2Box).not.toBeNull();
 expect(zoomedD2Box!.width).toBeGreaterThan(baseD2Box!.width*1.1);
 expect(zoomedD2Box!.width).toBeLessThan(baseD2Box!.width*1.5);
 const d2Vp=images.first().locator('xpath=ancestor::*[contains(@class,"preview-zoom-viewport")]');
 const imagePosition=async()=>images.first().evaluate(el=>{
  const box=el.getBoundingClientRect();
  return {x:box.x,y:box.y};
 });
 const initial=await imagePosition();
 const vpRect=await d2Vp.boundingBox();
 await page.mouse.move(vpRect!.x+vpRect!.width/2,vpRect!.y+vpRect!.height/2);
 await page.mouse.down({button:'middle'});
 await page.mouse.move(vpRect!.x+vpRect!.width/2-60,vpRect!.y+vpRect!.height/2-40);
 await page.mouse.up({button:'middle'});
 await expect.poll(async()=>Math.round((await imagePosition()).x-initial.x)).toBe(-60);
 await expect.poll(async()=>Math.round((await imagePosition()).y-initial.y)).toBe(-40);
 await page.keyboard.down('Alt');
 await page.mouse.move(vpRect!.x+vpRect!.width/2,vpRect!.y+vpRect!.height/2);
 await page.mouse.down({button:'left'});
 await page.mouse.move(vpRect!.x+vpRect!.width/2+30,vpRect!.y+vpRect!.height/2);
 await page.mouse.up({button:'left'});
 await page.keyboard.up('Alt');
 await expect.poll(async()=>Math.round((await imagePosition()).x-initial.x)).toBe(-30);
 await d2Reset.click();
 await expect(d2Reset).toHaveText('100%');
 await expect.poll(()=>d2Vp.locator('.preview-zoom-stage').evaluate(el=>el.style.translate)).toBe('');
});

test('quick terms keep exact matches collapsed and label details',async({page})=>{
 await page.route('**/api/terms',route=>route.fulfill({json:[{id:'coffee',name:'Espresso',topic:'Menu',aliases:['Single shot'],definition:'Coffee',example:'Double espresso'}]}));
 await page.goto('/?quick-terms');
 const row=page.getByRole('button',{name:/Espresso/});
 await expect(row).toHaveAttribute('aria-expanded','false');
 await row.click();
 await expect(page.locator('.quick-term-body dt')).toHaveText(['Định nghĩa','Tên gọi khác','Ví dụ sử dụng']);
 await expect(page.locator('.quick-term-body dd')).toHaveText(['Coffee','Single shot','Double espresso']);
 await page.setViewportSize({width:360,height:640});
 expect(await page.locator('.search-results').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBeTruthy();
 await row.click();
 await expect(page.locator('.quick-term-body')).toBeHidden();
});

test('Drinks table combines column visibility, search and filtering',async({page})=>{
 const {readFileSync}=await import('node:fs');
 const menu=readFileSync('../examples/little-cafe/docs/menu/menu.md','utf8').split('## Drinks')[1].split('Oat milk is available')[0];
 await page.goto('/?menu='+encodeURIComponent(menu));
 const table=page.locator('.reading-table');
 await page.getByRole('button',{name:'Cột 12/12'}).click();
 for(const box of (await page.getByRole('checkbox').all()).slice(3))await box.uncheck();
 await expect(table.locator('th')).toHaveText(['Drink','Size','Price']);
 expect(await table.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
 await page.getByRole('button',{name:'Sắp xếp'}).click();
 await page.getByRole('combobox',{name:'Cột sắp xếp'}).click();
 await page.getByRole('option',{name:'Price'}).click();
 const drinks=table.locator('tbody td:first-child');
 await expect(drinks).toHaveText(['Espresso','Iced tea','Latte']);
 await page.getByRole('button',{name:'Giảm dần'}).click();
 await expect(drinks).toHaveText(['Latte','Iced tea','Espresso']);
 await page.getByRole('button',{name:'Thứ tự gốc'}).click();
 await expect(drinks).toHaveText(['Espresso','Latte','Iced tea']);
 await page.getByRole('button',{name:'Tăng dần'}).click();
 await page.getByRole('button',{name:'Tìm và lọc'}).click();
 await page.getByRole('searchbox',{name:'Tìm trong tất cả cột'}).fill('CAFE_');
 await expect(table.locator('tbody tr')).toHaveCount(3);
 await page.getByRole('combobox',{name:'Cột cần lọc'}).click();
 await page.getByRole('option',{name:'Size'}).click();
 const filter=page.getByRole('searchbox',{name:'Có chứa'});
 await filter.fill('900');
 await expect(page.getByText('Không có dòng phù hợp')).toBeVisible();
 await filter.fill('240');
 await expect(table.locator('tbody tr')).toHaveCount(1);
 await expect(table).toContainText('Latte');
 await page.getByRole('button',{name:'Xem toàn màn hình'}).click();
 const dialog=page.getByRole('dialog');
 await expect(dialog.locator('td')).toHaveCount(3);
 await dialog.getByRole('button',{name:'Cột 3/12'}).click();
 await dialog.getByRole('button',{name:'Hiện tất cả'}).click();
 await expect(dialog.locator('td')).toHaveCount(12);
});

test('saved views follow named columns, keep search temporary and support reset',async({page})=>{
 const visit=(text:string)=>page.goto('/?menu='+encodeURIComponent(text));
 const original='## Drinks\n\n| Drink | Size | Price |\n| --- | --- | --- |\n| Latte | 240 ml | $4 |\n| Tea | 300 ml | $3 |';
 const changed='## Drinks\n\n| Price | Drink | Size | Extra |\n| --- | --- | --- | --- |\n| $4 | Latte | 240 ml | hot |\n| $3 | Tea | 300 ml | cold |';
 const button=(name:string)=>page.getByRole('button',{name,exact:true});
 const item=(name:string)=>page.getByRole('menuitem',{name,exact:true});
 await visit(original);
 await button('Cột 3/3').click();
 await page.getByRole('checkbox',{name:'Size'}).uncheck();
 await button('Tìm và lọc').click();
 await page.getByRole('searchbox',{name:'Tìm trong tất cả cột'}).fill('latte');
 await page.getByRole('searchbox',{name:'Có chứa'}).fill('te');
 await button('Phóng lớn').click();
 await button('Mở rộng xuống dưới').click();
 await button('Ghi nhớ chế độ xem').click();
 await item('Lưu chế độ xem hiện tại').click();
 await expect(button('Đã lưu chế độ xem')).toBeVisible();
 await visit(changed);
 await expect(page.locator('th')).toHaveText(['Price','Drink','Extra']);
 await expect(page.locator('tbody tr')).toHaveCount(2);
 await expect(button('Thu gọn chiều cao')).toBeVisible();
 await expect(page.locator('.preview-zoom-reset')).toHaveText('120%');
 await button('Đã lưu chế độ xem').click();
 await item('Tự động ghi nhớ').click();
 await button('Phóng lớn').click();
 await expect(page.locator('.preview-zoom-reset')).toHaveText('144%');
 await visit('## Drinks\n\nRemoved');
 await expect(page.getByText('Removed')).toBeVisible();
 await visit(changed);
 await expect(page.locator('.preview-zoom-reset')).toHaveText('144%');
 await button('Tự động ghi nhớ').click();
 await item('Khôi phục chế độ xem mặc định').click();
 await expect(page.locator('th')).toHaveCount(4);
 await page.reload();
 await expect(page.locator('.preview-zoom-reset')).toHaveText('100%');
});

test('type defaults are opt-in and block saves take priority',async({page})=>{
 const visit=(text:string)=>page.goto('/?menu='+encodeURIComponent(text));
 const first='~~~text\nfirst\n~~~',second='~~~text\nsecond\n~~~';
 const button=(name:string)=>page.getByRole('button',{name,exact:true});
 const item=(name:string)=>page.getByRole('menuitem',{name,exact:true});
 await visit(first);
 await button('Ngắt dòng').click();
 await button('Ghi nhớ chế độ xem').click();
 await item('Đặt mặc định cho loại này').click();
 await expect(item('Đặt mặc định cho loại này')).toBeHidden();
 await visit(second);
 await expect(button('Ngắt dòng')).toHaveAttribute('aria-pressed','true');
 await button('Ngắt dòng').click();
 await button('Ghi nhớ chế độ xem').click();
 await item('Lưu chế độ xem hiện tại').click();
 await expect(button('Đã lưu chế độ xem')).toBeVisible();
 await visit(first+'\n\n'+second);
 await expect(button('Ngắt dòng').first()).toHaveAttribute('aria-pressed','true');
 await expect(button('Ngắt dòng').last()).toHaveAttribute('aria-pressed','false');
 await button('Đã lưu chế độ xem').click();
 await item('Xóa mặc định của loại này').click();
 await page.reload();
 await expect(button('Ngắt dòng').first()).toHaveAttribute('aria-pressed','false');
});

test('CSV saves its embedded grid filter and numeric sort',async({page})=>{
 const {readFileSync}=await import('node:fs');
 await page.route('**/atlas-viewers/sheets.txt',route=>route.fulfill({body:readFileSync('public/atlas-viewers/sheets.txt'),contentType:'text/plain'}));
 await page.goto('/?menu='+encodeURIComponent('~~~csv\nDrink,Price\nTea,5\nLatte,4\nCoffee,8\n~~~'));
 const grid=page.frameLocator('iframe');
 await grid.getByPlaceholder('Filter rows').fill('te');
 await grid.getByRole('button',{name:/Price/}).click();
 await expect(grid.locator('tbody td:first-child')).toHaveText(['Latte','Tea']);
 await page.getByRole('button',{name:'Ghi nhớ chế độ xem'}).click();
 await page.getByRole('menuitem',{name:'Lưu chế độ xem hiện tại'}).click();
 await expect(page.getByRole('button',{name:'Đã lưu chế độ xem'})).toBeVisible();
 await page.reload();
 await expect(grid.getByPlaceholder('Filter rows')).toHaveValue('te');
 await expect(grid.locator('tbody td:first-child')).toHaveText(['Latte','Tea']);
});

test('HTML restores split and zoom, then expires after 30 days missing',async({page})=>{
 const html='/?menu='+encodeURIComponent('~~~html\n<p>Remember zoom</p>\n~~~');
 await page.goto(html);
 const button=(name:string)=>page.getByRole('button',{name,exact:true});
 await button('Split').click();
 await button('Phóng lớn').click();
 await button('Ghi nhớ chế độ xem').click();
 await page.getByRole('menuitem',{name:'Lưu chế độ xem hiện tại'}).click();
 await expect(button('Đã lưu chế độ xem')).toBeVisible();
 await page.reload();
 await expect(button('Split')).toHaveAttribute('aria-pressed','true');
 await expect(page.locator('.preview-zoom-reset')).toHaveText('120%');
 await page.goto('/?menu=Removed');
 await expect.poll(()=>page.evaluate(async()=>{
  const db=await new Promise<IDBDatabase>(resolve=>{const req=indexedDB.open('atlas-preview-views');req.onsuccess=()=>resolve(req.result);});
  return new Promise<boolean>(resolve=>{
   const req=db.transaction('views').objectStore('views').getAll();
   req.onsuccess=()=>{db.close();resolve(!!req.result[0]?.missing);};
  });
 })).toBeTruthy();
 await page.clock.setFixedTime(new Date(Date.now()+31*86400000));
 await page.goto(html);
 await expect(button('Ghi nhớ chế độ xem')).toBeVisible();
 await expect(button('Preview')).toHaveAttribute('aria-pressed','true');
 await expect(page.locator('.preview-zoom-reset')).toHaveText('100%');
});

test('native diagram zoom and SQL zoom survive a reload independently',async({page})=>{
 const {readFileSync}=await import('node:fs');
 await page.route('**/atlas-viewers/dot.txt',route=>route.fulfill({body:readFileSync('public/atlas-viewers/dot.txt'),contentType:'text/plain'}));
 await page.goto('/?menu='+encodeURIComponent('~~~dot\ndigraph { a -> b }\n~~~\n\n~~~sql\nCREATE TABLE orders (id INTEGER PRIMARY KEY);\n~~~'));
 const cards=page.locator('.expandable-preview');
 const graph=cards.first(),sql=cards.last();
 const zoom='.preview-zoom-reset';
 await expect(graph.locator(zoom)).toHaveText('150%');
 await expect(sql.locator('.sql-canvas').getByText('orders')).toBeVisible();
 const scales:string[]=[];
 for(const card of [graph,sql]){
  const before=await card.locator(zoom).innerText();
  await card.getByRole('button',{name:'Thu nhỏ',exact:true}).click();
  await expect(card.locator(zoom)).not.toHaveText(before);
  await card.getByRole('button',{name:'Ghi nhớ chế độ xem'}).click();
  await page.getByRole('menuitem',{name:'Lưu chế độ xem hiện tại'}).click();
  await expect(card.getByRole('button',{name:'Đã lưu chế độ xem'})).toBeVisible();
  scales.push(await card.locator(zoom).innerText());
 }
 await page.reload();
 await expect(graph.locator(zoom)).toHaveText(scales[0]);
 await expect(sql.locator(zoom)).toHaveText(scales[1]);
});

test('interactive charts from Example, Markdown, CSV and JSON',async({page,context})=>{
 const {readFileSync}=await import('node:fs');
 await context.grantPermissions(['clipboard-read','clipboard-write']);
 for(const engine of ['vega','sheets'])await page.route('**/atlas-viewers/'+engine+'.txt',route=>route.fulfill({body:readFileSync('public/atlas-viewers/'+engine+'.txt'),contentType:'text/plain'}));
 const sample=readFileSync('../examples/little-cafe/docs/start/charts.md','utf8');
 await page.goto('/?menu='+encodeURIComponent(sample));
 await expect(page.frameLocator('iframe[title="preview.vega-lite"]').locator('svg.marks')).toBeVisible();
 const select=async(name:string,label:string)=>{
  await page.getByRole('combobox',{name,exact:true}).click();
  await page.getByRole('option',{name:label,exact:true}).click();
 };
 await select('Cách xem bảng','Biểu đồ');
 const plot=page.frameLocator('iframe[title="Biểu đồ"]');
 const rendered=async()=>expect(plot.locator('svg.marks .role-mark').first()).toBeVisible();
 await rendered();
 await select('Giá trị','Minutes per cup');
 await expect(plot.locator('svg.marks')).toContainText('Minutes per cup');
 await select('Giá trị','Orders');
 for(const label of ['Đường','Miền','Tròn','Phân tán','Bản đồ nhiệt','Radar','Bản đồ cây','Sankey']){
  await select('Loại biểu đồ',label);
  await rendered();
 }
 await expect(plot.locator('svg.marks')).toContainText('Tea counter');
 await page.getByRole('button',{name:'Sao chép Markdown'}).click();
 await expect.poll(()=>page.evaluate(()=>navigator.clipboard.readText())).toContain('schema/vega/');
 for(const lang of ['csv','json','tsv']){
  const block=lang==='tsv'?'Drink\tOrders\nTea\t15\nLatte\t45\n':sample.split('```'+lang+'\n')[1].split('```')[0];
  await page.goto('/?menu='+encodeURIComponent('~~~'+lang+'\n'+block+'~~~'));
  await page.getByRole('button',{name:'Biểu đồ',exact:true}).click();
  await rendered();
  await select('Loại biểu đồ','Sankey');
  await expect(page.getByText('Chọn các cột khác nhau',{exact:false})).toBeVisible();
  await select('Loại biểu đồ','Cột');
  await rendered();
 }
});
test('shortcut group headings appear only in All',async({page})=>{
 await page.getByRole('button',{name:'Phím tắt',exact:true}).click();
 const buttons=page.locator('.keymap-categories button'), headings=page.locator('.keymap-list h3');
 const count=await buttons.count();
 await expect(headings).toHaveCount(count-1);
 for(let i=1;i<count;i++){
  await buttons.nth(i).click();
  await expect(page.locator('.keymap-results strong')).toHaveText(await buttons.nth(i).locator('span').first().innerText());
  await expect(headings).toHaveCount(0);
  await expect(page.locator('.keymap-row').first()).toBeVisible();
 }
 await buttons.first().click();
 await expect(headings).toHaveCount(count-1);
});
