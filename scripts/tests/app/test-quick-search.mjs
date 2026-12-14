import '../helpers/environment.mjs';
import {browserOptions} from '../helpers/browser.mjs';
import {appRequire} from '../../dependencies.mjs';
import {seedDemo} from '../../setup/seed-demo.mjs';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';

const {chromium,expect}=appRequire('@playwright/test');
const root=await mkdtemp(join(tmpdir(),'atlas-quick-'));
const port=process.env.TEST_PORT||'3276', origin='http://127.0.0.1:'+port;
let browser,server;
try{
 await seedDemo(root);
 server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p',port],
  {env:{...process.env,DATA_DIR:root},windowsHide:true,stdio:'inherit'});
 for(let i=0;i<100;i++){
  assert.equal(server.exitCode,null);
  if(await fetch(origin+'/api/health').then(r=>r.ok,()=>false))break;
  await delay(200);
 }
 browser=await chromium.launch(browserOptions);
 for(const count of [1000,10000]){
  const page=await browser.newPage();
  await page.context().addCookies([{name:'atlas-locale',value:'en',url:origin}]);
  const errors=[];
  await page.addInitScript(()=>{
   // The dashboard formats the dates of all eight recent documents on each render.
   const format=Date.prototype.toLocaleDateString;
   window.dashboardDates=0;
   Date.prototype.toLocaleDateString=function(...args){
    if(this.getTime()===Date.parse('2026-01-01'))window.dashboardDates++;
    return format.apply(this,args);
   };
  });
  page.on('pageerror',e=>errors.push(e.message));
  const docs=Array.from({length:count},(_,i)=>({
   id:'bench/'+i,title:'Document '+i,description:'',category:'bench',headings:[],order:i,
   updatedAt:'2026-01-01',text:'Cà phê nóng '.repeat(80)+(i===count-1?'đặc biệt':'')
  }));
  await page.route('**/api/docs',r=>r.fulfill({json:docs}));
  await page.goto(origin+'/workspace');
  await expect(page.locator('.list-doc').first()).toContainText('Document 0');
  await page.keyboard.press('Control+k');
  const input=page.locator('.search-input input'),results=page.locator('.search-results');
  await expect(results.locator('a').first()).toBeVisible();
  await page.waitForTimeout(350);
  const bounds=await results.boundingBox();
  const dates=await page.evaluate(()=>window.dashboardDates);
  assert.ok(dates>=8);
  const samples=await input.evaluate(async el=>{
   const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
   const times=[];
   for(const value of ['đ','đặ','đặc','đặc b','đặc bi','đặc biệt','đặc','đ','','cà','cà phê','đặc biệt']){
    await new Promise(requestAnimationFrame);
    const start=performance.now();
    set.call(el,value);
    el.dispatchEvent(new InputEvent('input',{bubbles:true}));
    times.push(performance.now()-start);
   }
   return times.sort((a,b)=>a-b);
  });
  await expect(results.locator('a')).toHaveCount(1);
  await expect(results.locator('a')).toHaveAttribute('href','/docs/bench/'+(count-1)+'?q='+encodeURIComponent('đặc biệt'));
  console.log(count,'synchronous input ms, median / max',samples[6],samples.at(-1));
  if(!process.argv.includes('--baseline')){
   assert.deepEqual(await results.boundingBox(),bounds);
   assert.equal(await page.evaluate(()=>window.dashboardDates),dates);
   assert.ok(page.workers().length);
   await page.locator('.search-modes button').nth(2).click();
   await expect(results.locator('.search-empty')).toBeVisible();
   await page.locator('.search-modes button').nth(1).click();
   await expect(results.locator('a')).toHaveCount(1);
   await input.fill('zzzzz');
   await expect(results.locator('.search-empty')).toBeVisible();
   await input.fill('cà phê');
   await expect(results.locator('a')).toHaveCount(15);
   await page.keyboard.press('Escape');
   await expect(input).toHaveCount(0);
   await expect.poll(()=>page.workers().length).toBe(0);
   if(count===1000){
    await page.locator('.sidebar .folder-label[href="/folders/menu"]').first().click({button:'right'});
    await page.getByRole('menuitem',{name:/Search in folder/}).click();
    await input.fill('đặc biệt');
    await expect(results.locator('.search-empty')).toBeVisible();
    await page.locator('.search-scope button').click();
    await expect(results.locator('a')).toHaveText(/Document 999/);
    await page.keyboard.press('Escape');
    await expect(input).toHaveCount(0);
    await page.evaluate(()=>{window.Worker=class {constructor(){throw Error('Worker unavailable');}};});
    await page.keyboard.press('Control+k');
    await input.fill('đặc biệt');
    await expect(results.locator('a')).toHaveText(/Document 999/);
   }
  }
  assert.deepEqual(errors,[]);
  await page.close();
 }
}finally{
 await browser?.close();
 if(server&&server.exitCode===null){server.kill();await new Promise(resolve=>server.once('exit',resolve));}
 await rm(root,{recursive:true,force:true});
}
