import '../helpers/environment.mjs';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {loadTs} from '../helpers/load-ts.mjs';
import {emptyDatabase,assertDatabaseShape} from '../../../app/src/library/schema.mjs';
import {folderLayout} from '../../../app/src/library/folder-project.mjs';

const {findTerms}=await loadTs('src/lib/term-search.ts');
const {folderWorkspaceRequest}=await loadTs('src/lib/folder-workspace-api.ts');
const legacy={id:'a',name:'Authentication',definition:'Uses SSO',docId:''};
const signOn={...legacy,id:'b',name:'Single sign-on',aliases:['SSO'],topic:'Identity'};
const alternate={...signOn,id:'c',name:'Shared service',topic:'Operations'};
const partial={...legacy,id:'d',name:'SSO configuration'};
const terms=[legacy,partial,signOn,alternate];
const ranked=findTerms(terms,'  sSo ',s=>s.toLowerCase(),(a,b)=>a.localeCompare(b));
assert.deepEqual(ranked.map(hit=>hit.term.id),['c','b','d','a']);

const {createIndex}=await loadTs('src/lib/quick-search.ts');
const docs=Array.from({length:20},(_,i)=>({
 id:(i<19?'food/':'foodie/')+i,title:'Meal '+i,description:'',category:'food',text:i>=18?'Cà phê':'Tea'
}));
const index=createIndex({locale:'vi',docs,folders:[{title:'Food',path:'food'},{title:'Coffee',path:'food/drinks'}]});
index.update({terms,comments:[{content:'Cà phê',quote:'',docId:'food/18'}]});
const search=(query,mode='all',scope=null)=>index.search({query,mode,scope});
assert.equal(search('').docs.length,15);
assert.deepEqual(search('cà').docs.map(d=>d.index),[18,19]);
assert.deepEqual(search('cà phê','all','food').docs.map(d=>d.index),[18]);
assert.equal(search('CÀ PHÊ','all','food').comments.length,1);
assert.deepEqual(search('','all','food').folders,[0,1]);
assert.equal(search('Cà phê','docs').comments.length,0);
assert.equal(search('Cà phê','docs').docs[0].jump,true);
assert.equal(search('Meal 18').docs[0].jump,false);
assert.equal(search('Meal','terms').docs.length,0);
assert.deepEqual(search('SSO').terms.map(hit=>terms[hit.index].id),['c','b','d','a']);
assert.equal(search('SSO','all','food').terms.length,0);
index.update({comments:[],terms:[]});
assert.equal(search('SSO').terms.length,0);
assert.equal(search('cà').comments.length,0);

const root=await mkdtemp(path.join(tmpdir(),'atlas-glossary-'));
try{
  for(const [project,entries] of [['first',terms],['second',[legacy]]]){
    const folder=path.join(root,project);
    await mkdir(folder);
    const db={...emptyDatabase(2),layout:folderLayout,terms:entries};
    assertDatabaseShape(db);
    await writeFile(path.join(folder,'db.json'),JSON.stringify(db));
    const request=method=>folderWorkspaceRequest(folder,true,['terms'],{method,nextUrl:new URL('http://localhost/api/terms')});
    assert.deepEqual(await (await request('GET')).json(),entries);
    assert.equal((await request('PATCH')).status,403);
  }
}finally{await rm(root,{recursive:true,force:true});}
console.log('PASS: alias ranking, legacy terms, read-only lookup and project isolation');
