import '../helpers/environment.mjs';
import assert from 'node:assert/strict';
import {mkdtemp,rm,mkdir,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {loadTs} from '../helpers/load-ts.mjs';
import {prepareLibrary} from '../../../app/src/library/prepare.mjs';
import {countDocsTree} from '../../../app/src/library/summarize.mjs';

const root=await mkdtemp(path.join(os.tmpdir(),'atlas-depth-'));
process.env.DATA_DIR=root;
try {
  await prepareLibrary({libraryRoot:root,allowInit:true,holdLock:false});
  const store=await loadTs('src/lib/store.ts');
  let parent='';
  for(const name of 'abcdefghij')parent=await store.createFolder(parent,name,null);
  assert.equal(parent,'a/b/c/d/e/f/g/h/i/j');
  await assert.rejects(store.createFolder(parent,'k',null),/pathInvalid|Invalid folder path/);
  assert.throws(()=>store.safeDoc(parent+'/k/note'));
  await store.createDoc(parent,'Note');
  const id=parent+'/note';
  await store.saveDoc(id,'# Ten');
  assert.equal((await store.getDoc(id)).raw,'# Ten');
  assert.deepEqual((await store.listDocs()).map(d=>d.id),[id]);
  const extra=path.join(root,'docs',parent,'k');
  await mkdir(extra);
  await writeFile(path.join(extra,'outside.md'),'Ignored');
  const tree=await countDocsTree(path.join(root,'docs'));
  assert.equal(tree.folders.length,10);
  assert.deepEqual(tree.files,[id]);
  await store.deleteDoc(id);
  assert.equal(await store.getDoc(id),null);
  console.log('Folder depth checks passed');
} finally {await rm(root,{recursive:true,force:true});}
