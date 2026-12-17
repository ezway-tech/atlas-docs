import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import * as v from '../../../app/src/library/vault.mjs';
import { initializeFolder, listFolderFiles } from '../../../app/src/library/folder-project.mjs';
import { editExternal, promptRecord } from '../../../app/src/cli/commands/secret.mjs';

const password = 'test phrase only';
const entry = {
  id: 'test',
  key: 'Payment',
  category: 'ops/cloud',
  tags: 'cloud',
  value: 'sample-plaintext\nsecond line',
};
async function fixture(t) {
  const backups = await fs.mkdtemp(path.join(os.tmpdir(), 'atlas-vault-copies-'));
  process.env.ATLAS_DOCS_VAULT_BACKUP_DIR = backups;
  t.after(() => fs.rm(backups, { recursive: true, force: true }));
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'atlas-vault-test-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await initializeFolder(root);
  return root;
}
test('Automatic copies survive project loss, rotate and restore with the current password', async (t) => {
  const root = await fixture(t);
  const backups = process.env.ATLAS_DOCS_VAULT_BACKUP_DIR;
  const session = await v.initialize(root, password);
  const [folder] = await fs.readdir(backups);
  const dir = path.join(backups, folder);
  await v.unlock(root, password, true);
  assert.equal((await fs.readdir(dir)).length, 1);
  await fs.writeFile(path.join(dir, (await fs.readdir(dir))[0]), 'broken');
  await v.unlock(root, password, true);
  assert.equal((await fs.readdir(dir)).length, 2);
  for (let i = 0; i < 11; i++) await v.save(root, session, { ...entry, id: 'item' + i });
  await v.save(root, session, await v.get(root, session, 'item0'), true);
  await v.changePassword(root, session, password, password + '2');
  assert.equal(session.backupFailed, false);
  const files = (await fs.readdir(dir)).sort();
  assert.equal(files.length, 10);
  await fs.rm(root, { recursive: true, force: true });
  const raw = await fs.readFile(path.join(dir, files.at(-1)), 'utf8');
  assert.ok(!raw.includes('sample-plaintext'));
  const dest = await fixture(t);
  const restored = await v.restore(dest, password + '2', JSON.parse(raw));
  assert.equal((await v.get(dest, restored, 'item10')).value, entry.value);
  await assert.rejects(v.get(dest, restored, 'item0'), /missing/);
});
test('Encrypted records, stable IDs, stale revisions and flat category storage', async (t) => {
  const root = await fixture(t);
  const s = await v.initialize(root, password);
  await v.save(root, s, entry);
  const file = path.join(root, '.atlas-vault', 'test.secret.json');
  const raw = await fs.readFile(file, 'utf8');
  assert.doesNotMatch(raw, /sample-plaintext|Payment|cloud/);
  assert.deepEqual((await listFolderFiles(root)).files, []);
  const first = await v.get(root, s, entry.id);
  assert.deepEqual(first.value, entry.value);
  assert.equal((await v.list(root, s))[0].value, undefined);
  await fs.rename(file, path.join(root, '.atlas-vault', 'renamed.secret.json'));
  await assert.rejects(v.save(root, s, first), /conflict/);
  const moved = await v.get(root, s, entry.id);
  assert.equal(moved.category, entry.category);
  await v.save(root, s, { ...moved, category: '../dev/app' });
  await assert.rejects(v.save(root, s, moved, true), /conflict/);
  await assert.rejects(v.save(root, s, { ...entry, folder: 'bad' }), /invalid/);
  await assert.rejects(v.save(root, s, { ...entry, fields: [] }), /invalid/);
  assert.equal((await v.list(root, s))[0].category, '../dev/app');
  assert.deepEqual((await fs.readdir(path.join(root, '.atlas-vault'))).sort(), [
    'renamed.secret.json',
    'vault.json',
  ]);
  await assert.rejects(fs.stat(path.join(root, 'dev')), /ENOENT/);
  const target = path.join(root, '.atlas-vault', 'renamed.secret.json');
  const bad = JSON.parse(raw);
  bad.data = 'AAAA' + bad.data.slice(4);
  await fs.writeFile(target, JSON.stringify(bad));
  await assert.rejects(v.list(root, s), /auth/);
});
test('Wrong password, password rotation, protected backup and restore', async (t) => {
  const root = await fixture(t),
    dest = await fixture(t);
  const s = await v.initialize(root, password);
  await v.save(root, s, entry);
  await assert.rejects(v.unlock(root, 'incorrect'), /auth/);
  await v.changePassword(root, s, password, password + '2');
  await assert.rejects(v.list(root, s), /locked/);
  await assert.rejects(v.unlock(root, password), /auth/);
  const next = await v.unlock(root, password + '2');
  const data = await v.backup(root, next);
  assert.doesNotMatch(JSON.stringify(data), /sample-plaintext|Payment|cloud/);
  await assert.rejects(v.restore(root, password + '2', data), /conflict/);
  const restored = await v.restore(dest, password + '2', data);
  const row = await v.get(dest, restored, entry.id);
  assert.deepEqual(row, { ...entry, revision: row.revision });
  assert.deepEqual((await fs.readdir(path.join(dest, '.atlas-vault'))).sort(), [
    'test.secret.json',
    'vault.json',
  ]);
  await v.save(dest, restored, row, true);
  assert.deepEqual(await v.list(dest, restored), []);
});
test('Default CLI field prompts hide values without creating a temporary JSON file', async (t) => {
  const dir = await fixture(t);
  const tmp = process.env.TEMP;
  const tmpdir = process.env.TMPDIR;
  try {
    process.env.TEMP = dir;
    process.env.TMPDIR = dir;
    const answers = ['', '', '', 'private line', '', '..', 'last line', '.'];
    const record = await promptRecord(structuredClone(entry), async (prompt, hidden) => {
      const value = answers.shift();
      if (value === 'private line') assert.equal(hidden, true);
      return value;
    });
    assert.equal(record.value, 'private line\n\n.\nlast line');
    assert.deepEqual(await fs.readdir(dir), ['db.json']);
  } finally {
    if (tmp === undefined) delete process.env.TEMP;
    else process.env.TEMP = tmp;
    if (tmpdir === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = tmpdir;
  }
});
test('External editor requires consent, validates, handles nonzero exit and cleans up', async (t) => {
  const dir = await fixture(t);
  const script = path.join(dir, 'editor.cjs'),
    marker = path.join(dir, 'marker');
  const previous = process.env.VISUAL;
  t.after(() => {
    if (previous) process.env.VISUAL = previous;
    else delete process.env.VISUAL;
  });
  process.env.VISUAL = '"' + process.execPath + '" "' + script + '"';
  const ask = async (question) => (question.startsWith('Type') ? 'EDIT' : 'n');
  assert.equal(await editExternal(entry, async () => ''), undefined);
  for (const body of [
    'process.exit(1)',
    "fs.writeFileSync(file,'{')",
    "fs.writeFileSync(file,JSON.stringify({...JSON.parse(fs.readFileSync(file)),key:'Edited'}))",
  ]) {
    await fs.writeFile(
      script,
      "const fs=require('fs'),file=process.argv[2];fs.writeFileSync(" +
        JSON.stringify(marker) +
        ',file);' +
        body,
    );
    const result = await editExternal(entry, ask);
    assert.equal(result?.key, body.includes('Edited') ? 'Edited' : undefined);
    await assert.rejects(fs.stat(await fs.readFile(marker, 'utf8')), /ENOENT/);
  }
});

test('File secrets validate binary data, keep metadata private and survive restore', async (t) => {
  const root = await fixture(t);
  const session = await v.initialize(root, password);
  const bytes = Buffer.alloc(10 * 1024 * 1024, 0xff);
  const file = { name: 'private-key.p12', size: bytes.length, type: 'application/x-pkcs12' };
  const record = { ...entry, file, value: bytes.toString('base64') };
  for (const patch of [{ name: '../key' }, { size: bytes.length + 1 }, { type: 1 }]) {
    assert.throws(() => v.validateRecord({ ...record, file: { ...file, ...patch } }), /invalid/);
  }
  assert.throws(() => v.validateRecord({ ...record, file: { ...file, size: 1 }, value: '!!!!' }), /invalid/);
  v.validateRecord({ ...record, file: { ...file, size: 0 }, value: '' });
  await v.save(root, session, record);
  assert.equal(session.backupFailed, false);
  const [summary] = await v.list(root, session);
  assert.ok(!('file' in summary) && !('value' in summary));
  const raw = await fs.readFile(path.join(root, '.atlas-vault', 'test.secret.json'), 'utf8');
  assert.doesNotMatch(raw, /private-key|x-pkcs12/);
  const archive = await v.backup(root, session);
  const dest = await fixture(t);
  const restored = await v.restore(dest, password, archive);
  const result = await v.get(dest, restored, record.id);
  assert.deepEqual(result.file, file);
  assert.ok(Buffer.from(result.value, 'base64').equals(bytes));
});

test('Recovery rotates codes, preserves entries and revokes old sessions', async t => {
  const root = await fixture(t);
  const session = await v.initialize(root, password);
  await v.save(root, session, entry);
  await assert.rejects(v.createRecoveryCode(root, session, 'wrong'), /auth/);
  const first = await v.createRecoveryCode(root, session, password);
  await assert.rejects(v.list(root, session), /locked/);
  const renewed = await v.unlock(root, password);
  const { code } = await v.createRecoveryCode(root, renewed, password);
  const active = await v.unlock(root, password);
  assert.ok(!JSON.stringify(await v.backup(root, active)).includes(code));
  const next = password + '-new';
  await assert.rejects(v.recoverPassword(root, first.code, next), /auth/);
  await assert.rejects(v.recoverPassword(root, code, 'short'), /invalid/);
  await v.recoverPassword(root, code, next);
  await assert.rejects(v.list(root, active), /locked/);
  await assert.rejects(v.recoverPassword(root, code, password), /auth/);
  await assert.rejects(v.unlock(root, password), /auth/);
  assert.equal((await v.get(root, await v.unlock(root, next), entry.id)).value, entry.value);
});
