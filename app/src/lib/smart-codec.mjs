import { unified } from 'unified';
import parse from 'remark-parse';
import gfm from 'remark-gfm';
const parser = unified().use(parse).use(gfm);
const marker = '<!--atlas-table:1 ';
const suffix = ' -->';
export function newId() {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
function note(data) {
  const { rows, ...config } = data;
  return (
    marker +
    JSON.stringify({ ...config, ids: rows.map((r) => r.id) })
      .replaceAll('-', '\\u002d')
      .replaceAll('<', '\\u003c')
      .replaceAll('>', '\\u003e') +
    suffix
  );
}
function protect(s) {
  return s
    .replace(/(\\*)\|/g, (_, slashes) => slashes + (slashes.length % 2 ? '' : '\\') + '|')
    .replace(/\r\n|\n|\r/g, '&#10;');
}
export function serialize(data, eol = '\n') {
  const line = (values) => '| ' + values.map(protect).join(' | ') + ' |';
  const { columns, rows } = data;
  const values = [columns.map((c) => c.name), ...rows.map((r) => columns.map((c) => r.cells[c.id] ?? ''))];
  const literals = {};
  // Keep exceptional values (line breaks, spaces, literal pipes) lossless.
  values.forEach((row, i) =>
    row.forEach((s, j) => {
      if (protect(s).trim() !== s) literals[i + ':' + j] = s;
    }),
  );
  return [
    line(values[0]),
    line(columns.map((c) => ({ left: ':---', right: '---:', center: ':---:' })[c.align] || '---')),
    ...values.slice(1).map(line),
    '',
    note({ ...data, id: data.id || newId(), literals }),
  ].join(eol);
}
function textOf(raw, cell) {
  const nodes = cell.children;
  if (!nodes.length) return '';
  return raw.slice(nodes[0].position.start.offset, nodes.at(-1).position.end.offset);
}
function ordinary(raw, node, end) {
  const start = node.position.start.offset;
  const next = raw.slice(end).match(/^((?:\r?\n[> \t]*){1,2})<!--atlas-table:1 (.*?) -->[ \t]*(?=\r?\n|$)/);
  let config = next ? JSON.parse(next[2]) : null;
  const { ids = [], literals = {}, ...opts } = config || {};
  const n = node.children[0].children.length;
  const values = node.children.map((row, i) =>
    Array.from({ length: n }, (_, j) => {
      const s = row.children[j] ? textOf(raw, row.children[j]) : '';
      const original = literals[i + ':' + j];
      return typeof original === 'string' && protect(original).trim() === s ? original : s;
    }),
  );
  if (node.children.some((r) => r.children.length > n))
    throw Error('Extra Markdown cells at line ' + node.position.start.line);
  if (config && (opts.columns.length !== n || ids.length !== values.length - 1))
    throw Error('Table shape changed at line ' + node.position.start.line);
  const columns = values[0].map((name, i) => ({
    ...opts.columns?.[i],
    id: opts.columns?.[i]?.id || 'c' + i,
    name: name || '#' + (i + 1),
    align: node.align[i],
    type: opts.columns?.[i]?.type || 'text',
    detail: opts.columns?.[i]?.detail ?? i >= 3,
  }));
  const rows = values.slice(1).map((values, i) => ({
    id: ids[i] || 'r' + i,
    cells: Object.fromEntries(columns.map((c, j) => [c.id, values[j]])),
  }));
  return {
    start,
    end: end + (next?.[0].length || 0),
    line: node.position.start.line,
    managed: !!config,
    kind: 'table',
    data: { title: 'Table', mode: 'grid', ...opts, columns, rows },
  };
}
export function scanTables(raw, strict = false) {
  const found = [];
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const tree = parser.parse(raw);
  function* blocks(parent) {
    for (const node of parent.children) {
      if (node.type === 'table' || node.type === 'code') yield node;
      else if (node.children) yield* blocks(node);
    }
  }
  for (const node of blocks(tree)) {
    const { start, end } = node.position;
    try {
      let block;
      if (node.type === 'table') block = ordinary(raw, node, end.offset);
      else if (node.type === 'code' && node.lang === 'expandable-table') {
        const data = JSON.parse(node.value);
        block = {
          start: start.offset,
          end: end.offset,
          line: start.line,
          managed: false,
          kind: 'expandable-table',
          data: { mode: 'expandable', ...data },
        };
      } else continue;
      const prefix = raw.slice(start.offset - start.column + 1, start.offset);
      const indent = prefix.replace(/(?:[-+*]|\d+[.)])(?=\s)/g, (s) => ' '.repeat(s.length));
      if (!/^[> \t]*$/.test(indent)) continue;
      block.indent = indent;
      const replace = (next) => {
        const value = serialize(next, eol);
        const check = scanTables(value, true)[0];
        if (!check || !sameCells(next, check.data)) throw Error('Cannot preserve table values');
        return raw.slice(0, block.start) + value.split(eol).join(eol + indent) + raw.slice(block.end);
      };
      found.push({ ...block, replace });
    } catch (e) {
      if (strict) throw e;
    }
  }
  return found;
}
function sameCells(a, b) {
  return (
    a.rows.length === b.rows.length &&
    a.columns.length === b.columns.length &&
    a.columns.every(
      (c, j) =>
        c.name === b.columns[j].name &&
        c.id === b.columns[j].id &&
        c.type === b.columns[j].type &&
        c.detail === b.columns[j].detail,
    ) &&
    a.rows.every(
      (r, i) =>
        r.id === b.rows[i].id &&
        a.columns.every((c) => (r.cells[c.id] ?? '') === (b.rows[i].cells[c.id] ?? '')),
    )
  );
}
export function upgradeMarkdown(raw) {
  const meta = /^\ufeff?---\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(raw)?.[0] || '';
  const body = raw.slice(meta.length),
    eol = body.includes('\r\n') ? '\r\n' : '\n';
  if (!body.includes('|') && !body.includes('expandable-table')) return { raw, count: 0 };
  const blocks = scanTables(body, true);
  let cursor = 0,
    out = '',
    count = 0;
  for (const b of blocks) {
    if (b.managed) continue;
    if (
      b.kind === 'expandable-table' &&
      (!Array.isArray(b.data.rows) ||
        !Array.isArray(b.data.columns) ||
        b.data.rows.some((r) =>
          Object.keys(r.cells).some((key) => !b.data.columns.some((c) => c.id === key)),
        ))
    )
      throw Error('Unmapped table fields');
    const data = { ...b.data, id: newId() };
    out += body.slice(cursor, b.start);
    out +=
      b.kind === 'table'
        ? body.slice(b.start, b.end) + eol + b.indent + eol + b.indent + note(data)
        : serialize(data, eol)
            .split(eol)
            .join(eol + b.indent);
    count++;
    cursor = b.end;
  }
  if (!count) return { raw, count };
  out += body.slice(cursor);
  const after = scanTables(out, true);
  if (
    after.length !== blocks.length ||
    !blocks.every((b, i) => after[i].managed && sameCells(b.data, after[i].data))
  )
    throw Error('Table integrity check failed');
  return { raw: meta + out, count };
}
