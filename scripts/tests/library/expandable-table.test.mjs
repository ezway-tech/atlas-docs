import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { readTable, tableFence, validTable } from '../../../app/src/lib/expandable-table.ts';

const data = {
  title: 'Apps',
  columns: [
    { id: 'name', name: 'Name', type: 'text', detail: false },
    { id: 'key', name: 'Password', type: 'secret', detail: true },
  ],
  rows: [{ id: 'a', cells: { name: '[[Wiki]]', key: '[[secret:demo]]' } }],
};

test('patch only the selected block, retaining wiki links and CRLF', () => {
  const fence = tableFence(data, '\r\n');
  const before = '[[Wiki]]\r\n' + fence + '\r\n';
  const body = before + fence + '\r\nEnd';
  const start = before.split('\n').length;
  const block = readTable(body, start, start + fence.split('\n').length - 1);
  assert.deepEqual(block.data, data);
  assert.equal(
    block.replace({ ...data, title: 'Edited' }),
    before + fence.replace('Apps', 'Edited') + '\r\nEnd',
  );
});

test('reject malformed blocks, duplicate IDs, raw secrets and unsafe links', () => {
  assert.equal(readTable('```expandable-table\n{\n```', 1, 3), null);
  assert.equal(validTable({ ...data, rows: [...data.rows, ...data.rows] }), false);
  assert.equal(validTable({ ...data, rows: [{ id: 'x', cells: { key: 'password' } }] }), false);
  assert.equal(
    validTable({
      ...data,
      columns: [{ ...data.columns[0], type: 'url' }],
      rows: [{ id: 'x', cells: { name: 'javascript:alert()' } }],
    }),
    false,
  );
});

test('all sample tables have valid fields', async () => {
  const raw = await readFile(
    new URL('../../../examples/little-cafe/docs/start/expandable-table.md', import.meta.url),
    'utf8',
  );
  const blocks = [...raw.matchAll(/```expandable-table\r?\n([\s\S]*?)```/g)];
  assert.equal(blocks.length, 3);
  for (const [, json] of blocks) assert.ok(validTable(JSON.parse(json)));
});
