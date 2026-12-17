import assert from 'node:assert/strict';
import {test} from 'node:test';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtemp,mkdir,writeFile,readFile,rm,cp,access} from 'node:fs/promises';
import {ensureDemoLibrary,initEmptyLibrary,assertDatabaseShape} from '../../../app/src/library/index.mjs';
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
    assert.equal(db.terms.length,9);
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

test('edition four adds expandable tables without restoring deleted pages or replacing edits',async()=>{
  const tmp=await mkdtemp(path.join(tmpdir(),'atlas-table-upgrade-'));
  try {
    const options={allowedRoots:[tmp],env:{ATLAS_DOCS_REGISTRY_DIR:path.join(tmp,'registry'),ATLAS_DOCS_LIBRARIES_DIR:path.join(tmp,'projects')},seed:seedDemo,updateExample};
    const {path:root}=await ensureDemoLibrary(options);
    const marker=path.join(tmp,'registry/demo-state/source.json');
    const previous=JSON.stringify({...JSON.parse(await readFile(marker,'utf8')),viewerEdition:4});
    const page=path.join(root,'docs/start/expandable-table.md');
    const charts=path.join(root,'docs/start/charts.md');
    await rm(charts);
    await rm(page);
    await writeFile(marker,previous);
    await ensureDemoLibrary(options);
    assert.match(await readFile(page,'utf8'),/```expandable-table/);
    await assert.rejects(access(charts),{code:'ENOENT'});
    await writeFile(page,'My table');
    await writeFile(marker,previous);
    await ensureDemoLibrary(options);
    assert.equal(await readFile(page,'utf8'),'My table');
  } finally {await rm(tmp,{recursive:true,force:true});}
});

test('edition three adds charts once without replacing user changes',async()=>{
  const tmp=await mkdtemp(path.join(tmpdir(),'atlas-chart-upgrade-'));
  try {
    const options={allowedRoots:[tmp],env:{ATLAS_DOCS_REGISTRY_DIR:path.join(tmp,'registry'),ATLAS_DOCS_LIBRARIES_DIR:path.join(tmp,'projects')},seed:seedDemo,updateExample};
    const {path:root}=await ensureDemoLibrary(options);
    const marker=path.join(tmp,'registry/demo-state/source.json');
    const state=JSON.parse(await readFile(marker,'utf8'));
    const page=path.join(root,'docs/start/charts.md');
    const previous=JSON.stringify({...state,viewerEdition:3});
    await writeFile(marker,previous);
    await writeFile(page,'My chart');
    await ensureDemoLibrary(options);
    assert.equal(await readFile(page,'utf8'),'My chart');
    await rm(page);
    await writeFile(marker,previous);
    await ensureDemoLibrary(options);
    assert.match(await readFile(page,'utf8'),/```vega-lite/);
    await rm(page);
    await ensureDemoLibrary(options);
    await assert.rejects(access(page),{code:'ENOENT'});
  }finally{await rm(tmp,{recursive:true,force:true});}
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

test('edition two upgrades to the current edition with bundled terms once and keeps custom terms',async()=>{
  const tmp=await mkdtemp(path.join(tmpdir(),'atlas-terms-upgrade-'));
  try {
    const options={allowedRoots:[tmp],env:{ATLAS_DOCS_REGISTRY_DIR:path.join(tmp,'registry'),ATLAS_DOCS_LIBRARIES_DIR:path.join(tmp,'projects')},seed:seedDemo,updateExample};
    const bundledDb=JSON.parse(await readFile(path.join(demoRoot,'db.json'),'utf8'));
    assertDatabaseShape(bundledDb);
    assert.equal(bundledDb.terms.length,9);
    assert.ok(bundledDb.terms.some(term=>term.docId===''));

    const {path:root}=await ensureDemoLibrary(options);
    const marker=path.join(tmp,'registry/demo-state/source.json');
    const state=JSON.parse(await readFile(marker,'utf8'));
    assert.equal(state.viewerEdition,6);

    // Existing terms may collide by name or by ID, even after a rename.
    const dbFile=path.join(root,'db.json');
    const customTerms=[
      {id:'custom-1',name:'espresso',definition:'My custom espresso note',docId:''},
      {id:'custom-2',name:'Pour-over',definition:'Manual brew option',docId:''},
      {...bundledDb.terms.find(term=>term.name==='Latte'),name:'My latte'},
    ];
    const currentDb=JSON.parse(await readFile(dbFile,'utf8'));
    await writeFile(dbFile,JSON.stringify({...currentDb,terms:customTerms},null,2));
    await writeFile(marker,JSON.stringify({...state,viewerEdition:2}));
    const editedPage=path.join(root,'docs/menu/latte.md');
    const editedAsset=path.join(root,'uploads',currentDb.assets[0].storedName);
    await writeFile(editedPage,'My recipe');
    await writeFile(editedAsset,'My replacement asset');

    await ensureDemoLibrary(options);
    const upgradedState=JSON.parse(await readFile(marker,'utf8'));
    assert.equal(upgradedState.viewerEdition,6);
    const upgradedDb=JSON.parse(await readFile(dbFile,'utf8'));
    assertDatabaseShape(upgradedDb);
    // Custom terms kept, colliding 'Espresso' not duplicated, remaining bundled terms merged.
    assert.equal(upgradedDb.terms.find(t=>t.id==='custom-1')?.definition,'My custom espresso note');
    assert.ok(upgradedDb.terms.some(t=>t.id==='custom-2'));
    assert.equal(upgradedDb.terms.filter(t=>t.name.toLowerCase()==='espresso').length,1);
    assert.deepEqual(upgradedDb.terms.slice(0,customTerms.length),customTerms);
    assert.equal(upgradedDb.terms.length,customTerms.length+bundledDb.terms.length-2);
    assert.deepEqual({...upgradedDb,terms:currentDb.terms},currentDb);
    assert.equal(await readFile(editedPage,'utf8'),'My recipe');
    assert.equal(await readFile(editedAsset,'utf8'),'My replacement asset');

    // Subsequent edits or deletions are preserved once upgraded.
    const edited={...upgradedDb,terms:upgradedDb.terms.filter(t=>t.name!=='Queued')
      .map(t=>t.name==='Microfoam'?{...t,definition:'My steaming notes'}:t)};
    await writeFile(dbFile,JSON.stringify(edited,null,2));
    await ensureDemoLibrary(options);
    assert.deepEqual(JSON.parse(await readFile(dbFile,'utf8')),edited);
  }finally{await rm(tmp,{recursive:true,force:true});}
});

test('edition one without terms upgrades to the current edition with both D2 page and terms',async()=>{
  const tmp=await mkdtemp(path.join(tmpdir(),'atlas-ed1-terms-'));
  try {
    const options={allowedRoots:[tmp],env:{ATLAS_DOCS_REGISTRY_DIR:path.join(tmp,'registry'),ATLAS_DOCS_LIBRARIES_DIR:path.join(tmp,'projects')},seed:seedDemo,updateExample};
    const {path:root}=await ensureDemoLibrary(options);
    const marker=path.join(tmp,'registry/demo-state/source.json');
    const state=JSON.parse(await readFile(marker,'utf8'));
    const dbFile=path.join(root,'db.json');
    const db=JSON.parse(await readFile(dbFile,'utf8'));
    delete db.terms;
    await writeFile(dbFile,JSON.stringify(db,null,2));
    await rm(path.join(root,'docs/viewers/aws-architecture.md'));
    await writeFile(marker,JSON.stringify({...state,viewerEdition:1}));

    await ensureDemoLibrary(options);
    assert.match(await readFile(path.join(root,'docs/viewers/aws-architecture.md'),'utf8'),/```d2/);
    const upgradedDb=JSON.parse(await readFile(dbFile,'utf8'));
    assert.equal(upgradedDb.terms.length,9);
  }finally{await rm(tmp,{recursive:true,force:true});}
});
