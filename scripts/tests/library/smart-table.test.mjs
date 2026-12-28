import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtemp, readFile, writeFile, rm, mkdir } from 'node:fs/promises';
import { appRequire } from '../../dependencies.mjs';
import { seedDemo } from '../../setup/seed-demo.mjs';
import * as core from '../../../app/src/library/index.mjs';
import { upgradeMarkdown, scanTables, serialize } from '../../../app/src/lib/smart-codec.mjs';
import { resolver } from '../../../app/src/lib/smart-formulas.ts';
import { validTable } from '../../../app/src/lib/expandable-table.ts';
import { tableMerges, visibleMerges } from '../../../app/src/lib/smart-merges.ts';
import { upgradeProject, upgradeRegistered } from '../../../app/src/lib/table-upgrade.mjs';
import { patchSheet, inspectSheet } from '../../../app/src/lib/smart-files.mjs';

test('GFM, links, secrets, CRLF and fenced examples survive migration', () => {
  const raw = [
    '---',
    'title: Test',
    '---',
    '',
    '| x | y |',
    '|---|---|',
    '| [Tea](tea.md) | a\\|b |',
    '| [[secret:id]] | `test` |',
    '',
    '```md',
    'a|b',
    '-|-',
    'x|y',
    '```',
  ].join('\r\n');
  const u = upgradeMarkdown(raw);
  assert.equal(u.count, 1);
  assert.equal(upgradeMarkdown(u.raw).raw, u.raw);
  const block = scanTables(u.raw)[0];
  assert.equal(block.data.rows[0].cells.c0, '[Tea](tea.md)');
  assert.equal(block.data.rows[0].cells.c1, 'a\\|b');
  assert.ok(block.replace(block.data).includes('[[secret:id]]'));
});
test('all layouts, structured refs, cross-table A1, lazy IF, cycles', async () => {
  const doc = await readFile(
    new URL('../../../examples/little-cafe/docs/start/smart-table.md', import.meta.url),
    'utf8',
  );
  const tables = scanTables(doc, true).map((t) => t.data);
  assert.equal(new Set(tables.map((t) => t.mode)).size, 13);
  for (const d of tables) {
    assert.ok(validTable(d));
    assert.equal(scanTables(serialize(d)).length, 1);
  }
  const f = resolver(tables),
    s = tables[2];
  assert.equal(f(s, s.rows[0], s.columns[1]), '102');
  assert.equal(f(s, s.rows[0], s.columns[3]), 'Met');
  for (const [expr, result] of [
    ['=IF(1,3,1/0)', '3'],
    ['=B1', '#CYCLE!'],
    ['=SUM(A10:B13)', '#REF!'],
    ['=LOOKUP("Tea",Sales!A1:A3,Sales!C1:C3)', '3'],
  ]) {
    s.rows[0].cells.c1 = expr;
    assert.equal(resolver(tables)(s, s.rows[0], s.columns[1]), result);
  }
});
test('Smart Table preserves merged ranges and multiline text when saving', () => {
  const raw = '| Region | Office | Contact |\r\n|---|---|---|\r\n| West | Calgary | Alice |\r\n| East | Victoria | Bob |';
  const block = scanTables(raw, true)[0];
  const { data } = block;
  const cellMerge = { rows: ['r0', 'r1'], columns: ['c0'] };
  const headerGroup = { label: 'Contact info', columns: ['c1', 'c2'] };
  data.cellMerges = [cellMerge];
  data.headerGroups = [headerGroup];
  data.rows[0].cells.c2 = 'Alice\nDesk 5';
  const saved = scanTables(block.replace(data), true)[0].data;
  const merges = tableMerges(saved);
  assert.deepEqual(merges, { cellMerges: [cellMerge], headerGroups: [headerGroup] });
  assert.equal(saved.rows[0].cells.c2, 'Alice\nDesk 5');
  assert.equal(saved.rows[1].cells.c0, 'East');
  const visible = visibleMerges(merges, ['r0', 'r1'], ['c0', 'c1', 'c2'], '', []);
  assert.deepEqual(visible.cells.get('r1').get('c0'), cellMerge);
  assert.deepEqual(visible.headers.get('c2'), headerGroup);
  for (const rowIds of [['r1', 'r0'], ['r0'], ['r1']]) {
    assert.equal(visibleMerges(merges, rowIds, ['c0', 'c1', 'c2'], '', []).cells.size, 0);
  }
  assert.equal(visibleMerges(merges, ['r0', 'r1'], ['c0', 'c1', 'c2'], '', ['r0']).cells.size, 0);
  assert.equal(visibleMerges(merges, ['r0', 'r1'], ['c0', 'c2'], '', []).headers.size, 0);
  assert.equal(tableMerges({ ...saved, rows: saved.rows.slice(1) }).cellMerges.length, 0);
});
test('automatic registry pass, lock, verified backup, rollback and restore', async () => {
  const tmp = await mkdtemp(path.join(tmpdir(), 'smart-test-'));
  const root = path.join(tmp, 'lib'),
    env = { ATLAS_DOCS_REGISTRY_DIR: path.join(tmp, 'registry'), ATLAS_DOCS_ALLOWED_ROOTS: tmp };
  try {
    await seedDemo(root);
    await core.ensureRegistered(root, { env });
    const docs = (await core.listFolderFiles(path.join(root, 'docs'))).files
      .filter((f) => f.path.endsWith('.md'))
      .map((f) => path.join(root, 'docs', f.path));
    const read = () => Promise.all(docs.map((f) => readFile(f, 'utf8')));
    const before = await read();
    const lock = await core.acquireLibraryLock(root, 'test');
    try {
      assert.equal((await upgradeRegistered(core, { env }))[0].status, 'library.locked');
    } finally {
      await lock.release();
    }
    await assert.rejects(
      upgradeProject(core, root, {
        env,
        afterWrite: () => {
          throw Error('simulated interruption');
        },
      }),
      /simulated/,
    );
    assert.deepEqual(await read(), before);
    const result = await upgradeProject(core, root, { env, retry: true });
    assert.equal(result.count, 7);
    await core.verifyFullBackup(result.backup);
    assert.equal((await upgradeRegistered(core, { env }))[0].status, 'current');
    await upgradeProject(core, root, { env, restore: true });
    assert.deepEqual(await read(), before);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});
test('CSV preserves BOM, quotes and CRLF; Excel checks other sheets and rejects formulas', async () => {
  const original = Buffer.from('\ufeffName,Qty\r\n"Coffee, milk",3\r\n');
  const next = await patchSheet(original, '.csv', 'CSV', [
    ['Name', 'Qty'],
    ['Coffee, milk', '9'],
  ]);
  assert.equal(next.toString(), original.toString().replace('3', '9'));
  await assert.rejects(
    patchSheet(original, '.csv', 'CSV', [
      ['Name', 'Qty'],
      ['=1+1', '2'],
    ]),
  );
  const X = appRequire('xlsx'),
    book = X.utils.book_new();
  X.utils.book_append_sheet(
    book,
    X.utils.aoa_to_sheet([
      ['Name', 'Qty'],
      ['Latte', 4],
    ]),
    'Sales',
  );
  X.utils.book_append_sheet(book, X.utils.aoa_to_sheet([['Other'], [9]]), 'Notes');
  const bytes = () => X.write(book, { type: 'buffer', bookType: 'xlsx' });
  const out = await patchSheet(bytes(), '.xlsx', 'Sales', [
    ['Name', 'Qty'],
    ['Latte', '7'],
  ]);
  assert.equal(inspectSheet(out, '.xlsx')[0].rows[1][1], '7');
  book.Sheets.Notes.A2.f = '2+7';
  await assert.rejects(
    patchSheet(bytes(), '.xlsx', 'Sales', [
      ['Name', 'Qty'],
      ['Latte', '8'],
    ]),
  );
});

test('in-place project backs up Markdown and recovers an unfinished journal, respecting ignored paths', async () => {
  const tmp = await mkdtemp(path.join(tmpdir(), 'table-folder-'));
  const root = path.join(tmp, 'work'),
    env = { ATLAS_DOCS_REGISTRY_DIR: path.join(tmp, 'registry') };
  try {
    await mkdir(root);
    const raw = 'Header | Value\n---|---\nA | B\n';
    await writeFile(path.join(root, 'README.md'), raw);
    await writeFile(path.join(root, 'private.md'), raw);
    await writeFile(path.join(root, '.atlasignore'), 'private.md\n');
    const prepared = await core.prepareLibrary({ libraryRoot: root, appVersion: 'test', holdLock: false });
    assert.equal(prepared.inspection.db.layout, core.folderLayout);
    const result = await upgradeProject(core, root, { env });
    assert.equal(result.count, 1);
    assert.equal(await readFile(path.join(root, 'private.md'), 'utf8'), raw);
    assert.equal(await readFile(path.join(result.backup, 'README.md'), 'utf8'), raw);
    const marker = path.join(
      core.resolveRegistryDir(env),
      'table-upgrades',
      core.libraryIdentityKey(root),
      'state.json',
    );
    const journal = JSON.parse(await readFile(marker, 'utf8'));
    await writeFile(marker, JSON.stringify({ ...journal, status: 'writing' }));
    assert.equal((await upgradeProject(core, root, { env })).status, 'restored');
    assert.equal(await readFile(path.join(root, 'README.md'), 'utf8'), raw);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});
