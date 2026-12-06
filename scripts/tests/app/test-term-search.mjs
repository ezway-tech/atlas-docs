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
