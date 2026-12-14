import '../helpers/environment.mjs';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {loadTs} from '../helpers/load-ts.mjs';
import {prepareLibrary} from '../../../app/src/library/prepare.mjs';

const root=await mkdtemp(path.join(os.tmpdir(),'atlas-ignore-library-'));
process.env.DATA_DIR=root;
try {
  await prepareLibrary({libraryRoot:root,allowInit:true,holdLock:false});
  const store=await loadTs('src/lib/store.ts');
  const {listDataFiles}=await loadTs('src/lib/backup.ts');
  const {history}=await loadTs('src/lib/extras.ts');
  const {collectReferences}=await loadTs('src/lib/asset-references.ts');
  const {storageStats}=await loadTs('src/lib/storage-stats.ts');
  await store.createFolder('','Topic',null);
  await store.createFolder('','Private',null);
  await store.createDoc('topic','Note');
  await store.createDoc('topic','Data','json');
  await store.saveDoc('topic/note','kept');
  assert.equal((await history('topic/note')).length,1);
  const config=path.join(root,'.atlasignore');
  await writeFile(config,'/docs/private/\n/docs/topic/note.md\n*.json\n');
  assert.deepEqual(await store.listDocs(),[]);
  assert.equal((await collectReferences()).uncertain,true);
  const stats=await storageStats(true);
  assert.equal(stats.documents.files+stats.history.files+stats.observed.files,0);
  assert.deepEqual((await store.listFolders()).map(f=>f.path),['topic']);
  assert.deepEqual((await listDataFiles(root)).map(f=>f.rel),['db.json']);
  assert.equal(await store.getDoc('topic/note'),null);
  await assert.rejects(history('topic/note'));
  await assert.rejects(store.deleteDoc('topic/note'));
  await assert.rejects(store.saveDoc('topic/note','changed'));
  await assert.rejects(store.createDoc('private','New'));
  await assert.rejects(store.deleteFolder('private'));
  assert.equal(await readFile(path.join(root,'docs/topic/note.md'),'utf8'),'kept');
  await rm(config);
  assert.equal((await collectReferences()).uncertain,false);
  assert.equal((await store.listDocs()).length,2);
  assert.equal((await history('topic/note')).length,1);
} finally {
  await rm(root,{recursive:true,force:true});
}

const folder=await mkdtemp(path.join(os.tmpdir(),'atlas-ignore-workspace-'));
try {
  const {folderWorkspaceRequest}=await loadTs('src/lib/folder-workspace-api.ts');
  const request=(segments,query='')=>folderWorkspaceRequest(folder,true,segments,{
    method:'GET',nextUrl:new URL('http://localhost/?'+query)
  });
  await writeFile(path.join(folder,'page.html'),'private');
  await writeFile(path.join(folder,'image.png'),'private');
  await writeFile(path.join(folder,'keep.md'),'public');
  await writeFile(path.join(folder,'.atlasignore'),'*.html\n*.png');
  const docs=await (await request(['docs'])).json();
  assert.deepEqual(docs.map(d=>d.id),['project/keep.md']);
  await assert.rejects(request(['docs','project','page.html'],'bytes'),/Unavailable/);
  assert.equal((await request(['folder-image','project','image.png'])).status,404);
  await rm(path.join(folder,'.atlasignore'));
  assert.equal((await request(['docs','project','page.html'],'bytes')).status,200);
} finally {
  await rm(folder,{recursive:true,force:true});
}
console.log('PASS: .atlasignore in libraries and in-place folders');
