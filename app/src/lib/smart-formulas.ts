import type { TableData, Row, Column } from './expandable-table';

type Value = string | number;
type Expr = () => Value | Value[];
const fail = (error: string): never => {
  throw Error(error);
};
const number = (v: Value) => (Number.isFinite(Number(v)) ? Number(v) : fail('#VALUE!'));
const single = (v: Value | Value[]) => (Array.isArray(v) ? fail('#VALUE!') : v);
const priority: Record<string, number> = {
  '=': 1,
  '<>': 1,
  '>': 1,
  '<': 1,
  '>=': 1,
  '<=': 1,
  '+': 2,
  '-': 2,
  '*': 3,
  '/': 3,
};
function calculate(input: string, ref: (s: string) => Value | Value[]) {
  const tokens =
    input
      .replace(/^=/, '')
      .trim()
      .match(
        /"(?:[^"]|"")*"|\[[^\]]+\]|(?:[\w.-]+!)?[A-Z]+\d+(?::[A-Z]+\d+)?|\d+(?:\.\d+)?|[A-Za-z]+|>=|<=|<>|\S/gi,
      ) || [];
  if (tokens.length > 512) fail('#LIMIT!');
  let i = 0;
  function take(t: string) {
    if (tokens[i++] !== t) fail('#ERROR!');
  }
  function atom(): Expr {
    const t = tokens[i++] || fail('#ERROR!');
    if (t === '(') {
      const inside = parse();
      take(')');
      return inside;
    }
    if (t === '-') {
      const right = atom();
      return () => -number(single(right()));
    }
    if (t.startsWith('"')) return () => t.slice(1, -1).replaceAll('""', '"');
    if (/^\d/.test(t) && !t.includes('!')) return () => Number(t);
    if (tokens[i] !== '(') return () => ref(t);
    take('(');
    const args: Expr[] = [];
    do {
      args.push(parse());
    } while (tokens[i] === ',' && i++);
    take(')');
    return () => {
      const fn = t.toUpperCase();
      if (fn === 'IF') return single(args[0]()) ? args[1]() : args[2]();
      if (fn === 'LOOKUP') {
        const [key, keys, values] = args.map((a) => a());
        if (Array.isArray(keys) && Array.isArray(values))
          return values[keys.findIndex((x) => String(x) === String(key))] ?? fail('#N/A');
        return fail('#REF!');
      }
      const values = args
        .flatMap((a) => a())
        .filter((v) => v !== '' && Number.isFinite(Number(v)))
        .map(Number);
      const sum = values.reduce((a, b) => a + b, 0);
      switch (fn) {
        case 'SUM':
          return sum;
        case 'COUNT':
          return values.length;
        case 'AVERAGE':
          return values.length ? sum / values.length : fail('#DIV/0!');
        case 'ROUND':
          return Number(values[0].toFixed(values[1] || 0));
        case 'MIN':
        case 'MAX':
          return values.reduce((a, b) => (fn === 'MIN' ? Math.min(a, b) : Math.max(a, b)));
        default:
          return fail('#NAME?');
      }
    };
  }
  function parse(min = 1): Expr {
    let left = atom();
    while (priority[tokens[i]] >= min) {
      const op = tokens[i++],
        a = left,
        b = parse(priority[op] + 1);
      left = () => {
        const x = single(a()),
          y = single(b());
        if (op === '=' || op === '<>') return Number((String(x) === String(y)) === (op === '='));
        const l = number(x),
          r = number(y);
        switch (op) {
          case '+':
            return l + r;
          case '-':
            return l - r;
          case '*':
            return l * r;
          case '/':
            return r ? l / r : fail('#DIV/0!');
          case '>':
            return +(l > r);
          case '<':
            return +(l < r);
          case '>=':
            return +(l >= r);
          default:
            return +(l <= r);
        }
      };
    }
    return left;
  }
  const result = parse();
  if (i !== tokens.length) fail('#ERROR!');
  return single(result());
}

export function resolver(tables: TableData[]) {
  const cache = new Map<Row, Map<string, string>>();
  const stack = new Set<string>();
  function read(table: TableData, row: Row, col: Column): string {
    if (!row || !col || col.type === 'secret') return fail('#REF!');
    const value = row.cells[col.id] || '';
    if (/\[\[secret:/.test(value)) return fail('#REF!');
    if (col.type !== 'formula') return value;
    if (!value) return '';
    const saved = cache.get(row)?.get(col.id);
    if (saved !== undefined) return saved;
    const id = JSON.stringify([tables.indexOf(table), row.id, col.id]);
    if (stack.has(id) || stack.size >= 64) return fail('#CYCLE!');
    stack.add(id);
    try {
      const result = calculate(value, (token) => {
        if (token.startsWith('[')) {
          const name = token.slice(1, -1);
          return read(
            table,
            row,
            table.columns.find((c) => c.name === name || c.id === name) ?? fail('#REF!'),
          );
        }
        const [qualifier, address] = token.includes('!') ? token.split('!') : ['', token];
        const target = qualifier
          ? (tables.find((t) => t.id === qualifier || t.title === qualifier) ?? fail('#REF!'))
          : table;
        function pos(s: string) {
          const m = /^([A-Z]+)([1-9]\d*)$/i.exec(s) ?? fail('#REF!');
          const x = Array.from(m[1].toUpperCase()).reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1,
            y = Number(m[2]) - 1;
          if (!target.columns[x] || !target.rows[y]) fail('#REF!');
          return { x, y };
        }
        const [start, end] = address.split(':'),
          a = pos(start);
        if (!end) return read(target, target.rows[a.y], target.columns[a.x]);
        const b = pos(end),
          values: string[] = [];
        if ((b.y - a.y + 1) * (b.x - a.x + 1) > 100000) fail('#LIMIT!');
        for (let y = a.y; y <= b.y; y++)
          for (let x = a.x; x <= b.x; x++) values.push(read(target, target.rows[y], target.columns[x]));
        return values;
      });
      if (!cache.has(row)) cache.set(row, new Map());
      cache.get(row)!.set(col.id, String(result));
      return String(result);
    } finally {
      stack.delete(id);
    }
  }
  return (table: TableData, row: Row, col: Column) => {
    try {
      return read(table, row, col);
    } catch (e) {
      return e instanceof Error && e.message.startsWith('#') ? e.message : '#ERROR!';
    }
  };
}
