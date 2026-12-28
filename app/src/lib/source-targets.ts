import { LineCounter, parseDocument, isMap, isScalar } from 'yaml';

export function endpointLocations(source: string) {
  const counter = new LineCounter(),
    targets = new Map<string, { line: number; col: number }>();
  try {
    const doc = parseDocument(source, { lineCounter: counter });
    const paths = doc.get('paths', true);
    if (isMap(paths))
      for (const { key, value } of paths.items) {
        if (!isScalar(key) || !isMap(value)) continue;
        for (const operation of value.items) {
          if (isScalar(operation.key) && operation.key.range) {
            targets.set(
              String(operation.key.value).toUpperCase() + ' ' + key.value,
              counter.linePos(operation.key.range[0]),
            );
          }
        }
      }
  } catch {
    /* Incomplete drafts have no reliable endpoint. */
  }
  return targets;
}

// Use SQL tokens to locate identifiers because the PostgreSQL AST omits their offsets.
export function sqlLocations(source: string) {
  const targets = new Map<string, { line: number; col: number }>();
  const tokens = source.matchAll(
    /--[^\n]*|\/\*[\s\S]*?\*\/|'(?:''|[^'])*'|"(?:""|[^"])*"|`[^`]*`|\[[^\]]+\]|[\w$\u0080-\uffff]+|[().,;]/g,
  );
  let depth = 0,
    table = '',
    prefix = '',
    next = false,
    line = 1,
    start = 0;
  for (const token of tokens) {
    const word = token[0],
      at = token.index!;
    while (start < at) {
      const end = source.indexOf('\n', start);
      if (end < 0 || end >= at) break;
      line++;
      start = end + 1;
    }
    if (/^(-|\/|')/.test(word)) continue;
    const id = word.replace(/^["`\[]|["`\]]$/g, '').replaceAll('""', '"');
    if (word === ';') {
      table = prefix = '';
      depth = 0;
      continue;
    }
    if (!depth && word !== '(') {
      if (table && word !== '.' && prefix.endsWith('.')) table += '.'+id;
      else if (
        /^create\s+(?:(?:temporary|unlogged)\s+)?table\s+(?:if not exists )?$/i.test(prefix) &&
        !/^if$/i.test(word)
      )
        table = id;
      if (table && (id === table || table.endsWith('.'+id))) targets.set(table, { line, col: at - start + 1 });
      prefix += word === '.' ? '.' : word + ' ';
      continue;
    }
    if (word === '(') {
      depth++;
      next = depth === 1;
      continue;
    }
    if (word === ')') {
      depth--;
      continue;
    }
    if (depth === 1 && table) {
      if (next) targets.set(table + '\0' + id, { line, col: at - start + 1 });
      next = word === ',';
    }
  }
  return targets;
}

export function mermaidLine(code: string, node: Element) {
  const id = node.getAttribute('data-id') || node.id.match(/(?:^|-)flowchart-(.+)-\d+$/)?.[1];
  if (!id) return;
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const ref = new RegExp('(?:^|[^\\w])' + escaped + '(?=$|[^\\w])');
  const declaration = new RegExp('(?:^|[^\\w])' + escaped + '\\s*[[({]');
  const lines = code.split('\n').map((s) => (s.trim().startsWith('%%') ? '' : s));
  const i = lines.findIndex((s) => declaration.test(s));
  return (i < 0 ? lines.findIndex((s) => ref.test(s)) : i) + 1 || undefined;
}
