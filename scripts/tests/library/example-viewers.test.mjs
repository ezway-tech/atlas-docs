import assert from 'node:assert/strict';
import {test} from 'node:test';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtemp,mkdir,writeFile,readFile,rm,cp,access} from 'node:fs/promises';
import {ensureDemoLibrary,initEmptyLibrary} from '../../../app/src/library/index.mjs';
import {seedDemo,updateExample,demoRoot,validateDemo} from '../../setup/seed-demo.mjs';

test('viewer edition resumes a partial installation and preserves subsequent edits and deletions',async()=>{
  const tmp=await mkdtemp(path.join(tmpdir(),'atlas-cafe-upgrade-'));
  try {
    const options={allowedRoots:[tmp],env:{ATLAS_DOCS_REGISTRY_DIR:path.join(tmp,'registry'),ATLAS_DOCS_LIBRARIES_DIR:path.join(tmp,'projects')}};
    const {path:root}=await ensureDemoLibrary({...options,seed:initEmptyLibrary});
    await mkdir(path.join(root,'docs/start'));
    const welcome=path.join(root,'docs/start/welcome.md');
    await writeFile(welcome,'My edited welcome');
    // Simulate interruption after publishing bytes but before adding the asset row.
    const upload='uploads/cafe0001-0000-4000-8000-000000000001.html';
    await cp(path.join(demoRoot,upload),path.join(root,upload));
    const upgrade={...options,seed:seedDemo,updateExample};
    await ensureDemoLibrary(upgrade);
    const db=JSON.parse(await readFile(path.join(root,'db.json'),'utf8'));
    assert.equal(new Set(db.assets.map(item=>item.id)).size,30);
    assert.equal(db.assets.length,30);
    assert.equal(await readFile(welcome,'utf8'),'My edited welcome');
    const page=path.join(root,'docs/viewers/web.md');
    await writeFile(page,'My notes');await rm(path.join(root,'docs/viewers/office.md'));
    await ensureDemoLibrary(upgrade);await ensureDemoLibrary(upgrade);
    assert.equal(await readFile(page,'utf8'),'My notes');
    await assert.rejects(access(path.join(root,'docs/viewers/office.md')),{code:'ENOENT'});
    assert.deepEqual(JSON.parse(await readFile(path.join(root,'db.json'),'utf8')),db);
  }finally{await rm(tmp,{recursive:true,force:true});}
});

test('bundled gallery covers 30 distinct resources and the welcome page links to it',async()=>{
  const files=await validateDemo(demoRoot),seen=new Set();
  const pages=files.filter(f=>f.startsWith('docs/viewers/'));assert.equal(pages.length,8);
  for(const page of pages){
    const source=await readFile(path.join(demoRoot,page),'utf8');
    for(const match of source.matchAll(/```artifact\s+(.*?)\s+```/gs)){
      const spec=JSON.parse(match[1]);assert.ok(spec.collapsed);assert.ok(!seen.has(spec.src));seen.add(spec.src);
    }
  }
  assert.equal(seen.size,30);
  assert.match(await readFile(path.join(demoRoot,'docs/start/welcome.md'),'utf8'),/\(file-viewers\.md\)/);
});

test('edition one gains the D2 page once and keeps deleted viewer pages deleted',async()=>{
  const tmp=await mkdtemp(path.join(tmpdir(),'atlas-d2-upgrade-'));
  try {
    const options={allowedRoots:[tmp],env:{ATLAS_DOCS_REGISTRY_DIR:path.join(tmp,'registry'),ATLAS_DOCS_LIBRARIES_DIR:path.join(tmp,'projects')},seed:seedDemo,updateExample};
    const {path:root}=await ensureDemoLibrary(options);
    const marker=path.join(tmp,'registry/demo-state/source.json');
    const state=JSON.parse(await readFile(marker,'utf8'));
    await writeFile(marker,JSON.stringify({...state,viewerEdition:1}));
    const page=path.join(root,'docs/viewers/aws-architecture.md');
    const office=path.join(root,'docs/viewers/office.md');
    await rm(page);await rm(office);
    await ensureDemoLibrary(options);
    assert.match(await readFile(page,'utf8'),/```d2/);
    await assert.rejects(access(office),{code:'ENOENT'});
    await writeFile(page,'My AWS notes');
    await ensureDemoLibrary(options);
    assert.equal(await readFile(page,'utf8'),'My AWS notes');
  }finally{await rm(tmp,{recursive:true,force:true});}
});
