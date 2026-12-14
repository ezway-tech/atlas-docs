import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, readFile, writeFile, readdir, symlink, rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {previewFolderImport, importFolderCopy, ensureDemoLibrary, initEmptyLibrary} from '../../../app/src/library/index.mjs';

test('folder preview and copy preserve source bytes, explain skipped files, and reject stale previews', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'atlas-folder-copy-'));
  try {
    const source = path.join(root, 'source'), parentDir = path.join(root, 'libraries');
    await mkdir(path.join(source, 'guide'), {recursive: true});
    const deep = 'a/b/c/d/e/f/g/h/i/j';
    await mkdir(path.join(source, deep), {recursive:true});
    await writeFile(path.join(source, deep, 'note.md'), '# Ten');
    await writeFile(path.join(source, 'welcome.md'), '# Hello');
    await writeFile(path.join(source, 'guide', 'api.yaml'), 'openapi: 3.0.0');
    await writeFile(path.join(source, 'photo.png'), 'untouched');
    const options = {source, parentDir, name: 'Copy', allowedRoots: [root]};
    const preview = await previewFolderImport(options);
    assert.equal(preview.files.length, 3);
    assert.deepEqual(preview.skipped, [{path: 'photo.png', reason: 'format'}]);
    assert.equal(preview.files.find(f => f.path === 'welcome.md').target, 'documents/welcome.md');
    await assert.rejects(readFile(path.join(preview.destination, 'db.json')), {code: 'ENOENT'});
    await writeFile(path.join(source, 'welcome.md'), '# Changed');
    await assert.rejects(importFolderCopy({...options, fingerprint: preview.fingerprint}), /changed/);
    const fresh = await previewFolderImport(options);
    const created = await importFolderCopy({...options, fingerprint: fresh.fingerprint});
    assert.equal(await readFile(path.join(created.root, 'docs/documents/welcome.md'), 'utf8'), '# Changed');
    assert.equal(await readFile(path.join(created.root, 'docs', deep, 'note.md'), 'utf8'), '# Ten');
    assert.equal(await readFile(path.join(source, 'welcome.md'), 'utf8'), '# Changed');
    assert.deepEqual((await readdir(source)).sort(), ['a', 'guide', 'photo.png', 'welcome.md']);
    await assert.rejects(importFolderCopy({...options, fingerprint: fresh.fingerprint}), /already exists/);
    await assert.rejects(previewFolderImport({...options, parentDir: source, name: 'nested'}), /outside/);
    await assert.rejects(previewFolderImport({...options, allowedRoots: [parentDir]}));
  } finally {await rm(root, {recursive: true, force: true});}
});

test('empty folders, invalid names, deep trees and junctions cannot become hidden imports', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'atlas-folder-skip-'));
  try {
    const source = path.join(root, 'source');
    await mkdir(path.join(source, 'a/b/c/d/e/f/g/h/i/j/k'), {recursive: true});
    await writeFile(path.join(source, 'a/b/c/d/e/f/g/h/i/j/k/hidden.md'), 'skip');
    await writeFile(path.join(source, 'UPPER.md'), 'skip');
    await symlink(path.join(source, 'a'), path.join(source, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
    const options = {source, name: 'Copy', parentDir: path.join(root, 'copies'), allowedRoots: [root]};
    const preview = await previewFolderImport(options);
    assert.equal(preview.files.length, 0);
    assert.ok(preview.skipped.some(f => f.reason === 'link'));
    assert.ok(preview.skipped.some(f => f.path === 'a/b/c/d/e/f/g/h/i/j/k/'));
    await assert.rejects(importFolderCopy({...options, fingerprint: preview.fingerprint}), /No supported/);
    await assert.rejects(readdir(path.join(root, 'copies')), {code: 'ENOENT'});
    await writeFile(path.join(source, 'db.json'), 'broken');
    await assert.rejects(previewFolderImport(options), /Atlas library/);
  } finally {await rm(root, {recursive: true, force: true});}
});

test('demo is reused and keeps edits', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'atlas-demo-reuse-'));
  try {
    const env = {ATLAS_DOCS_REGISTRY_DIR: path.join(root, 'registry'), ATLAS_DOCS_LIBRARIES_DIR: path.join(root, 'libraries')};
    let seeds = 0;
    const options = {env, allowedRoots: [root], seed: async target => {seeds++; await initEmptyLibrary(target);}};
    const first = await ensureDemoLibrary(options);
    await writeFile(path.join(first.path, 'docs', 'edited.md'), 'keep');
    const second = await ensureDemoLibrary(options);
    assert.equal(first.path, second.path);
    assert.equal(seeds, 1);
    assert.equal(await readFile(path.join(second.path, 'docs', 'edited.md'), 'utf8'), 'keep');
  } finally {await rm(root, {recursive: true, force: true});}
});

test('folder import leaves ignored paths out of the preview and copy', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'atlas-ignore-copy-'));
  t.after(() => rm(root, {recursive:true, force:true}));
  const source = path.join(root, 'source');
  await mkdir(path.join(source, 'private'), {recursive:true});
  await writeFile(path.join(source, '.atlasignore'), 'private/\n*.sql\n');
  await writeFile(path.join(source, 'welcome.md'), 'public');
  await writeFile(path.join(source, 'private/hidden.md'), 'private');
  await writeFile(path.join(source, 'hidden.sql'), 'private');
  const options = {source, parentDir:path.join(root,'copies'), name:'Copy', allowedRoots:[root]};
  const preview = await previewFolderImport(options);
  assert.deepEqual(preview.files.map(f => f.path), ['welcome.md']);
  assert.deepEqual(preview.skipped, []);
  const copy = await importFolderCopy({...options, fingerprint:preview.fingerprint});
  assert.deepEqual(await readdir(path.join(copy.root,'docs')), ['documents']);
  assert.deepEqual(await readdir(path.join(copy.root,'docs/documents')), ['welcome.md']);
});
