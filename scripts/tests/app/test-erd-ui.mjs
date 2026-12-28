import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {appRequire} from '../../dependencies.mjs';
import {browserOptions} from '../helpers/browser.mjs';
import '../helpers/environment.mjs';

const {chromium,expect}=appRequire('@playwright/test');
const dist=process.env.ATLAS_DIST_DIR||'.next';
assert.ok(fs.existsSync(path.join(dist,'BUILD_ID')),'Run npm run build first');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-erd-test-'));
const env={...process.env,DATA_DIR:root,ATLAS_DIST_DIR:dist};
const port=String(Number(process.env.TEST_PORT||3487));
const origin='http://127.0.0.1:'+port;
const folder=path.join(root,'docs','ordering');
const fixture='../examples/little-cafe/docs/ordering';
let child,browser,log='';

try{
  const result=spawnSync(process.execPath,['../scripts/setup/bootstrap.mjs'],{env,encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);
  fs.mkdirSync(folder,{recursive:true});
  for(const filename of ['schema.sql','schema.dbml']){
    fs.copyFileSync(path.join(fixture,filename),path.join(folder,filename));
  }
  child=spawn(process.execPath,['node_modules/next/dist/bin/next','start','--hostname','127.0.0.1','--port',port],
    {env,stdio:['ignore','pipe','pipe']});
  child.stdout.on('data',chunk=>log+=chunk);
  child.stderr.on('data',chunk=>log+=chunk);
  for(let attempt=0;attempt<100;attempt++){
    if(child.exitCode!==null)throw Error(log);
    if(await fetch(origin+'/api/health').then(response=>response.ok).catch(()=>false))break;
    if(attempt===99)throw Error('Server did not start');
    await wait(250);
  }
  browser=await chromium.launch(browserOptions);
  const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true});
  page.setDefaultTimeout(12000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.context().addCookies([{name:'atlas-locale',value:'en',url:origin}]);
  await page.context().grantPermissions(['clipboard-read','clipboard-write'],{origin});
  await page.goto(origin+'/docs/ordering/schema.sql');
  await expect(page.locator('.sql-source-content .monaco-editor')).toBeVisible();
  await expect(page.locator('.sql-canvas')).toHaveCount(0);
  const sqlHeader=page.locator('.expandable-preview .preview-header');
  await expect(sqlHeader.getByRole('link',{name:'DBML',exact:true})).toHaveCount(0);
  await expect(sqlHeader.getByRole('button',{name:'Save as DBML'})).toHaveCount(0);
  const fullscreen=sqlHeader.getByRole('button',{name:'View fullscreen'});
  await fullscreen.focus();
  await fullscreen.press('Enter');
  const sqlDialog=page.getByRole('dialog',{name:'SQL',exact:true});
  await expect(sqlDialog.locator('.monaco-editor')).toBeVisible();
  await expect(sqlDialog.getByRole('link',{name:'DBML',exact:true})).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(sqlDialog).toHaveCount(0);
  await expect(fullscreen).toBeFocused();

  await page.goto(origin+'/docs/ordering/schema.dbml');

  const source=page.locator('.dbml-source-pane .monaco-editor');
  const codePane=page.locator('.dbml-source-pane');
  const canvas=page.locator('.sql-canvas');
  const stage=canvas.locator('.erd-stage');
  const table=canvas.locator('[data-sql-name="orders"]');
  const column=table.locator('[data-sql-column="menu_item_id"]');
  await expect(source).toBeVisible();
  await expect(canvas).toBeVisible();
  const statusBar=page.locator('.dbml-status');
  const counts=statusBar.locator('.dbml-counts');
  const syntaxOk=statusBar.getByText('Syntax OK',{exact:true});
  await expect(syntaxOk).toBeVisible();
  await expect(counts.getByText('Tables: 4',{exact:true})).toBeVisible();
  await expect(counts.getByText('Groups: 2',{exact:true})).toBeVisible();
  assert.ok((await syntaxOk.boundingBox()).x>(await counts.boundingBox()).x);
  await expect(canvas.locator('.react-flow__attribution')).toHaveCount(0);
  await expect(canvas.locator('.erd-panel')).toHaveCount(0);

  const tableColor='Table header color · orders';
  const palette=table.getByRole('button',{name:tableColor,exact:true});
  const colorDialog=page.locator('.erd-dialog');
  const tableHead=table.locator('.erd-head');
  const originalColor=await tableHead.evaluate(el=>getComputedStyle(el).backgroundColor);
  await palette.press('Enter');
  await colorDialog.getByRole('button',{name:tableColor,exact:true}).click();
  await page.getByRole('textbox',{name:'HEX color'}).fill('#316896');
  await page.keyboard.press('Escape');
  await colorDialog.getByRole('button',{name:'Apply',exact:true}).click();
  await expect(palette).toBeFocused();
  await expect(tableHead).toHaveCSS('background-color','rgb(49, 104, 150)');
  await expect(palette).toHaveCSS('color','rgb(255, 255, 255)');
  await expect(stage.locator('.react-flow__minimap rect[fill="#316896"]')).toHaveCount(1);
  const map=stage.locator('.react-flow__minimap');
  await expect(map).toBeVisible();
  const dbmlActions=page.locator('.expandable-preview .erd-preview-actions');
  const mapButton=dbmlActions.getByRole('button',{name:'Mini map',exact:true});
  await mapButton.click();
  await expect(map).toHaveCount(0);
  await mapButton.press('Space');
  await expect(map).toBeVisible();
  const wire=stage.locator('.react-flow__edge').filter({has:page.locator('.erd-wire-flow')}).nth(1);
  const route=wire.locator('.react-flow__edge-path');
  const wireButton=dbmlActions.getByRole('button',{name:'Line style'});
  const layoutButton=dbmlActions.getByRole('button',{name:'Auto arrange'});
  const paths=new Set();
  for(const name of ['Square','Straight','Curved','Rounded']){
    await wireButton.click();
    await page.getByRole('menuitem',{name,exact:true}).click();
    await expect(wireButton).toBeFocused();
    paths.add(await route.getAttribute('d'));
  }
  assert.equal(paths.size,4);
  await stage.scrollIntoViewIfNeeded();
  const mid=await route.evaluate(path=>{
    const point=path.getPointAtLength(path.getTotalLength()/2).matrixTransform(path.getScreenCTM());
    return {x:point.x,y:point.y};
  });
  await page.mouse.move(mid.x,mid.y);
  await expect(wire.locator('.erd-wire-hover')).toBeVisible();
  await expect(wire.locator('.erd-wire-hover text')).toHaveText(['1','0..*']);
  await expect(wire.locator('marker')).toHaveCount(2);
  await expect(wire).toHaveAttribute('aria-label',/menu_items\.id → orders\.menu_item_id/);
  await expect(wire.locator('marker[id$="-end"] .erd-crow-foot')).toHaveCount(1);
  await expect(wire.locator('marker[id$="-start"] .erd-crow-foot')).toHaveCount(0);
  await page.mouse.click(mid.x,mid.y,{button:'right'});
  await page.getByRole('menuitem',{name:'Set orders to 1..*',exact:true}).click();
  await expect(wire.locator('.erd-wire-hover text')).toHaveText(['1','1..*']);
  await page.mouse.move(mid.x,mid.y);
  await expect(wire.locator('.erd-wire-hover rect')).toHaveCount(0);
  await expect(route).toHaveCSS('stroke-width','1.65px');
  await expect(wire.locator('.erd-wire-flow')).toHaveCSS('animation-name','erd-flow');
  const dragBy=async (element,dx,dy)=>{
    const box=await element.boundingBox();
    const x=box.x+box.width/2,y=box.y+box.height/2;
    await page.mouse.move(x,y);
    await page.mouse.down();
    await page.mouse.move(x+dx,y+dy,{steps:8});
    await page.mouse.up();
  };
  const canvasTransform=()=>stage.locator('.react-flow__viewport').evaluate(el=>el.style.transform);
  const mapStart=await canvasTransform();
  await dragBy(map,12,8);
  await expect.poll(canvasTransform).not.toBe(mapStart);
  const tableTransform=()=>table.evaluate(el=>el.closest('.react-flow__node').style.transform);
  const originalPosition=await tableTransform();
  for(const name of ['Groups in rows','Groups in columns']){
    await layoutButton.click();
    await page.getByRole('menuitem',{name}).click();
    await wait(300);
  }
  const beforeMove=await tableTransform();
  const groupBar=stage.getByRole('group',{name:'Move group ordering',exact:true});
  await groupBar.click();
  await expect(table).toBeVisible();
  await dragBy(groupBar,16,18);
  await expect.poll(tableTransform).not.toBe(beforeMove);
  const afterMove=await tableTransform();
  await page.reload();
  await expect(table).toBeVisible();
  await expect.poll(tableTransform).toBe(afterMove);
  await expect(wire.locator('.erd-wire-hover text')).toHaveText(['1','1..*']);
  await expect(tableHead).toHaveCSS('background-color','rgb(49, 104, 150)');
  await palette.click();
  await colorDialog.getByRole('button',{name:'Reset',exact:true}).click();
  await expect(tableHead).toHaveCSS('background-color',originalColor);
  await layoutButton.press('Enter');
  await page.getByRole('menuitem',{name:'Restore original layout'}).press('Enter');
  await expect.poll(tableTransform).toBe(originalPosition);
  await wait(300);

  const divider=page.getByRole('separator',{name:'Drag to resize'});
  await divider.focus();
  await divider.press('Home');
  await expect(divider).toHaveAttribute('aria-valuenow','22');
  const bounds=await divider.boundingBox();
  await page.mouse.move(bounds.x+bounds.width/2,bounds.y+45);
  await page.mouse.down();
  await page.mouse.move(bounds.x+95,bounds.y+45,{steps:8});
  await page.mouse.up();
  assert.ok(Number(await divider.getAttribute('aria-valuenow'))>22);
  assert.ok((await codePane.boundingBox()).x<(await canvas.boundingBox()).x);
  await page.getByRole('button',{name:'Hide DBML code'}).click();
  await expect(source).toHaveCount(0);
  await page.getByRole('button',{name:'Show DBML code'}).click();
  await expect(source).toBeVisible();

  const search=page.getByRole('textbox',{name:'Find a table',exact:true});
  await search.fill('12');
  const noMatches=page.locator('.dbml-hits').getByRole('status');
  await expect(noMatches).toHaveText('No matches');
  assert.ok(await noMatches.evaluate(node=>parseFloat(getComputedStyle(node).paddingTop)>0));
  await search.press('Escape');
  await expect(noMatches).toHaveCount(0);
  await search.fill('orders');
  await page.locator('.dbml-hits').getByRole('button',{name:'orders',exact:true}).click();
  await expect(table.locator('.erd-grip')).toHaveAttribute('aria-pressed','true');

  const position=()=>source.evaluate(node=>window.monaco.editor.getEditors()
    .find(editor=>editor.getDomNode()===node).getPosition().lineNumber);
  const lineNumber=Number(await column.getAttribute('data-source-line'));
  await column.getByRole('button').click({button:'right'});
  await page.getByRole('menuitem',{name:'Go to source'}).click();
  assert.equal(await position(),lineNumber);

  await source.scrollIntoViewIfNeeded();
  const selectSource=sourceLine=>source.evaluate((node,line)=>{
    const editor=window.monaco.editor.getEditors().find(editor=>editor.getDomNode()===node);
    editor.setSelection({startLineNumber:line,startColumn:3,endLineNumber:line,endColumn:15});
    editor.revealLineInCenter(line);
    const pos=editor.getScrolledVisiblePosition({lineNumber:line,column:6});
    const rect=node.getBoundingClientRect();
    return {x:rect.left+pos.left,y:rect.top+pos.top+pos.height/2,text:editor.getModel().getValueInRange(editor.getSelection())};
  },sourceLine);
  const events=canvas.locator('[data-sql-name="order_events"]');
  const copied=await selectSource(Number(await events.getAttribute('data-source-line')));
  await expect(table.locator('.erd-grip')).toHaveAttribute('aria-pressed','true');
  await expect(events.locator('.erd-grip')).toHaveAttribute('aria-pressed','false');
  await page.mouse.click(copied.x,copied.y,{button:'right'});
  await page.getByRole('menuitem',{name:'Copy',exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>navigator.clipboard.readText())).toBe(copied.text);
  await expect(table.locator('.erd-grip')).toHaveAttribute('aria-pressed','true');
  await page.mouse.click(copied.x,copied.y,{button:'right'});
  await page.getByRole('menuitem',{name:'Find in diagram'}).click();
  await expect(events.locator('.erd-grip')).toHaveAttribute('aria-pressed','true');

  const pointer=await selectSource(lineNumber);
  await page.mouse.click(pointer.x,pointer.y,{button:'right'});
  await page.getByRole('menuitem',{name:'Find in diagram'}).click();
  await expect(column).toHaveClass(/\berd-field-related\b/);
  assert.ok(await canvas.locator('.erd-wire-lit').count()>0);

  const tableListButton=canvas.getByRole('button',{name:'Tables',exact:true});
  await tableListButton.click();
  const list=canvas.getByRole('complementary',{name:'Tables'});
  await expect(list).toBeVisible();
  await expect(list.getByRole('combobox')).toHaveCount(0);
  const schemas=list.getByRole('region',{name:'Schemas'});
  const groups=list.getByRole('region',{name:'Groups'});
  const rows=schemas.locator('.erd-table-row');
  await expect(list.locator('.ui-collapse-trigger[aria-expanded="true"]')).toHaveCount(4);
  await expect(groups.locator('.erd-table-row')).toHaveCount(4);
  const ordering=groups.getByRole('button',{name:/^ordering/});
  await ordering.press('Enter');
  await expect(groups.locator('.erd-table-row')).toHaveCount(2);
  await ordering.press('Space');
  await expect(groups.locator('.erd-table-row')).toHaveCount(4);
  await expect(rows).toHaveCount(4);
  if(process.env.ATLAS_ERD_SCREENSHOTS)await list.screenshot({path:path.join(process.env.ATLAS_ERD_SCREENSHOTS,'tables.png')});
  const filter=list.getByRole('textbox',{name:'Find a table, schema or group'});
  for(const term of ['catalog','ordering','public']){
    await filter.fill(term);
    await expect(rows).toHaveCount(2);
  }
  await filter.fill('orders');
  await expect(rows).toHaveCount(1);
  await schemas.getByRole('button',{name:'Hide orders',exact:true}).click();
  await expect(table).toHaveCount(0);
  await groups.getByRole('button',{name:'Show orders',exact:true}).click();
  await expect(table).toBeVisible();
  await expect(tableListButton).toHaveAttribute('aria-expanded','true');
  await tableListButton.click();
  await expect(list).toHaveCount(0);

  const view=()=>canvas.locator('.react-flow__viewport').evaluate(node=>{
    const {m41:x,m42:y,m11:zoom}=new DOMMatrix(getComputedStyle(node).transform);
    return {x,y,zoom};
  });
  await stage.scrollIntoViewIfNeeded();
  const rect=await stage.boundingBox();
  await page.mouse.move(rect.x+20,rect.y+58);
  const initial=await view();
  await page.mouse.wheel(0,95);
  await expect.poll(async()=>(await view()).y).toBeLessThan(initial.y);
  assert.equal((await view()).zoom,initial.zoom);
  assert.equal((await view()).x,initial.x);
  const ctrl=process.platform==='darwin'?'Meta':'Control';
  await page.keyboard.down(ctrl);
  await page.mouse.wheel(0,-105);
  await expect.poll(async()=>(await view()).zoom).toBeGreaterThan(initial.zoom);
  await page.keyboard.up(ctrl);
  const beforePan=await view();
  await page.mouse.move(rect.x+15,rect.y+58);
  await page.mouse.down({button:'middle'});
  await page.mouse.move(rect.x+75,rect.y+91,{steps:10});
  await page.mouse.up({button:'middle'});
  await expect.poll(async()=>(await view()).x).toBeGreaterThan(beforePan.x);
  const beforeSelect=await view();
  await page.mouse.move(rect.x+10,rect.y+58);
  await page.mouse.down();
  await page.mouse.move(rect.x+rect.width-10,Math.min(rect.y+rect.height-15,885),{steps:15});
  await expect(canvas.locator('.react-flow__selection')).toBeVisible();
  await page.mouse.up();
  assert.deepEqual(await view(),beforeSelect);
  await expect.poll(()=>canvas.locator('.erd-grip[aria-pressed="true"]').count()).toBeGreaterThan(0);

  const exporter=page.getByRole('button',{name:'Export SQL',exact:true});
  await exporter.click();
  const dialog=page.getByRole('dialog',{name:'Export SQL'});
  await dialog.getByRole('combobox',{name:'SQL dialect'}).click();
  // The demo has foreign keys across schemas, which SQLite cannot export.
  await page.getByRole('option',{name:'PostgreSQL',exact:true}).click();
  await expect(dialog.getByRole('textbox',{name:'SQL',exact:true})).toHaveValue(/CREATE TABLE.*orders/);
  const download=page.waitForEvent('download');
  await dialog.getByRole('button',{name:'Export SQL',exact:true}).click();
  assert.equal((await download).suggestedFilename(),'schema-postgres.sql');
  await page.keyboard.press('Escape');

  const readOnly=()=>source.evaluate(node=>window.monaco.editor.getEditors()
    .find(editor=>editor.getDomNode()===node).getRawOptions().readOnly);
  assert.equal(await readOnly(),true);
  const unlock=page.getByRole('button',{name:'Unlock DBML code',exact:true});
  await expect(unlock).toHaveAttribute('aria-pressed','true');
  await expect(unlock).not.toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  const lockedBackground=await unlock.evaluate(node=>getComputedStyle(node).backgroundColor);
  await unlock.press('Enter');
  await expect.poll(readOnly).toBe(false);
  const lock=page.getByRole('button',{name:'Lock DBML code',exact:true});
  await expect(lock).toHaveAttribute('aria-pressed','false');
  await expect(lock).not.toHaveCSS('background-color',lockedBackground);
  const breadcrumbs=page.locator('.breadcrumbs');
  const save=breadcrumbs.getByRole('button',{name:'Save',exact:true});
  const close=breadcrumbs.getByRole('button',{name:'Close',exact:true});
  await expect(save).toHaveCount(0);
  await expect(close).toHaveCount(0);
  await source.evaluate(node=>window.monaco.editor.getEditors()
    .find(editor=>editor.getDomNode()===node).setValue('Table a {\nmissing\n}\nTable b {\nalso_missing\n}\nTable c {\nwrong\n}\nTable d {\ninvalid\n}'));
  const syntaxErrors=statusBar.getByRole('button',{name:'Syntax Errors: 4 issues',exact:true});
  await expect(syntaxErrors).toBeVisible();
  assert.ok((await syntaxErrors.boundingBox()).x>(await counts.boundingBox()).x);
  await syntaxErrors.press('Space');
  const invalid=page.locator('.dbml-issue-list').getByRole('button');
  await expect(invalid).toHaveCount(4);
  await invalid.first().click();
  assert.equal(await position(),2);
  await lock.click();
  await expect.poll(readOnly).toBe(true);
  await expect(unlock).toHaveCSS('background-color',lockedBackground);
  await expect(page.getByRole('dialog',{name:'Discard changes'})).toHaveCount(0);
  await expect(save).toHaveCount(0);
  await expect(close).toHaveCount(0);
  await expect(syntaxErrors).toBeVisible();
  const lockedCode=await source.evaluate(node=>{
    const editor=window.monaco.editor.getEditors().find(editor=>editor.getDomNode()===node);
    editor.focus();
    return editor.getValue();
  });
  await page.keyboard.type('blocked');
  assert.equal(await source.evaluate(node=>window.monaco.editor.getEditors()
    .find(editor=>editor.getDomNode()===node).getValue()),lockedCode);

  await unlock.click();
  await expect.poll(readOnly).toBe(false);
  await source.evaluate((node,original)=>window.monaco.editor.getEditors()
    .find(editor=>editor.getDomNode()===node).setValue(original),fs.readFileSync(path.join(folder,'schema.dbml'),'utf8'));
  await expect(page.getByText('Syntax OK',{exact:true})).toBeVisible();
  await lock.click();
  await expect.poll(readOnly).toBe(true);
  assert.deepEqual(fs.readFileSync(path.join(folder,'schema.dbml')),fs.readFileSync(path.join(fixture,'schema.dbml')));

  await expect(canvas).toBeVisible();
  const snapshots=process.env.ATLAS_ERD_SCREENSHOTS;
  if(snapshots)await stage.screenshot({path:path.join(snapshots,'diagram.png'),animations:'disabled'});
  const edit=breadcrumbs.getByRole('button',{name:'Edit',exact:true});
  await edit.press('Enter');
  const editor=page.locator('.editor-scroll .monaco-editor');
  await expect(editor).toBeVisible();
  await expect(table).toBeVisible();
  await expect(save).toBeDisabled();
  for(const mode of ['Source','View','Split']){
    await page.locator('.mode-tabs').getByText(mode,{exact:true}).click();
    await expect(editor).toHaveCount(mode==='View'?0:1);
    await expect(canvas).toHaveCount(mode==='Source'?0:1);
  }
  await editor.evaluate(node=>{
    const model=window.monaco.editor.getEditors().find(e=>e.getDomNode()===node);
    model.setValue(model.getValue()+'\nTable edit_check {\n  id int [pk]\n}\n');
  });
  const added=canvas.locator('[data-sql-name="edit_check"]');
  await expect(added).toBeVisible();
  if(snapshots)await page.screenshot({path:path.join(snapshots,'edit.png')});
  await save.click();
  await expect(edit).toBeVisible();
  assert.match(fs.readFileSync(path.join(folder,'schema.dbml'),'utf8'),/Table edit_check/);
  await page.reload();
  await expect(added).toBeVisible();
  await page.getByRole('button',{name:'Utilities',exact:true}).click();
  await page.getByRole('menuitem',{name:'Appearance',exact:true}).click();
  const appearance=page.getByRole('dialog',{name:'Appearance',exact:true});
  await appearance.getByRole('radio',{name:'Dark',exact:true}).click();
  await appearance.getByRole('button',{name:'Done',exact:true}).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.setViewportSize({width:390,height:835});
  await page.evaluate(()=>{
    document.documentElement.style.setProperty('--ui-scale','1.3');
  });
  await page.locator('.dbml-content').scrollIntoViewIfNeeded();
  assert.ok((await canvas.boundingBox()).y>(await codePane.boundingBox()).y);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false);
  assert.ok((await syntaxOk.boundingBox()).x>(await counts.boundingBox()).x);
  if(snapshots)await page.screenshot({path:path.join(snapshots,'narrow.png'),animations:'disabled'});
  await tableListButton.press('Enter');
  await expect(list).toBeVisible();
  await expect(rows).toHaveCount(5);
  assert.ok(await list.evaluate(node=>node.scrollWidth<=node.clientWidth));
  if(snapshots)await list.screenshot({path:path.join(snapshots,'tables-dark.png')});
  await tableListButton.press('Space');
  await expect(list).toHaveCount(0);
  await expect(unlock).not.toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await unlock.click();
  await source.evaluate(node=>window.monaco.editor.getEditors()
    .find(editor=>editor.getDomNode()===node).setValue('Table a {\nmissing\n}'));
  const singleIssue=statusBar.getByRole('button',{name:'Syntax Errors: 1 issue',exact:true});
  await expect(singleIssue).toBeVisible();
  await singleIssue.click();
  await expect(invalid).toHaveCount(1);
  await singleIssue.click();
  await expect(invalid).toHaveCount(0);

  await page.goto(origin+'/docs/ordering/schema.sql');
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.evaluate(()=>document.documentElement.style.setProperty('--ui-scale','1.3'));
  await expect(page.locator('.sql-source-content .monaco-editor')).toBeVisible();
  await expect(sqlHeader.getByRole('link',{name:'DBML',exact:true})).toHaveCount(0);
  await fullscreen.click();
  await expect(sqlDialog.locator('.monaco-editor')).toBeVisible();
  await sqlDialog.getByRole('button',{name:'Close',exact:true}).click();
  await expect(sqlDialog).toHaveCount(0);
  assert.deepEqual(errors,[]);
  console.log('ERD UI passed — SQL fullscreen, split, lock, diagnostics, export, search, context menus, gestures and 390px layout');
} catch(error){
  const page=browser?.contexts()[0]?.pages()[0];
  if(page&&process.env.ATLAS_ERD_SCREENSHOTS){
    await page.screenshot({path:path.join(process.env.ATLAS_ERD_SCREENSHOTS,'failure.png')}).catch(()=>{});
  }
  console.error(error);
  console.error(log.slice(-500));
  process.exitCode=1;
} finally{
  await browser?.close();
  if(child&&child.exitCode===null){
    const stopped=new Promise(resolve=>child.once('exit',resolve));
    child.kill();
    await stopped;
  }
  fs.rmSync(root,{recursive:true,force:true,maxRetries:3,retryDelay:200});
}

