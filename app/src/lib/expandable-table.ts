export const tableModes = [
  'grid',
  'expandable',
  'record',
  'transpose',
  'chart',
  'tree',
  'grouped',
  'kanban',
  'gallery',
  'calendar',
  'timeline',
  'pivot',
  'matrix',
];
export const types = [
  'text',
  'number',
  'url',
  'notes',
  'secret',
  'currency',
  'percent',
  'date',
  'datetime',
  'checkbox',
  'status',
  'tag',
  'select',
  'multi',
  'email',
  'image',
  'file',
  'document',
  'relation',
  'formula',
  'progress',
  'rating',
] as const;
export type Column = {
  id: string;
  name: string;
  type: (typeof types)[number];
  align?: string | null;
  options?: string;
  detail: boolean;
};
export type Row = { id: string; cells: Record<string, string> };
export type CellMerge = { rows: string[]; columns: string[] };
export type HeaderGroup = { columns: string[]; label: string };
export type TableData = {
  id?: string;
  mode?: string;
  title: string;
  columns: Column[];
  rows: Row[];
  cellMerges?: CellMerge[];
  headerGroups?: HeaderGroup[];
};

const validId = (id: unknown) =>
  typeof id === 'string' && /^[\w-]{1,80}$/.test(id) && !(id in Object.prototype);
const unique = (items: { id: string }[]) =>
  Array.isArray(items) &&
  items.every((item) => validId(item.id)) &&
  new Set(items.map((item) => item.id)).size === items.length;

export function validTable(data: TableData) {
  const { title, columns, rows } = data;
  if (
    typeof title !== 'string' ||
    !title.trim() ||
    !unique(columns) ||
    !unique(rows) ||
    !columns.some((c) => !c.detail)
  )
    return false;
  if (
    !columns.every(
      (c) =>
        typeof c.name === 'string' &&
        c.name.trim() &&
        types.includes(c.type) &&
        typeof c.detail === 'boolean' &&
        (c.options === undefined || typeof c.options === 'string') &&
        (c.type !== 'currency' || !c.options || /^[A-Z]{3}$/.test(c.options)),
    )
  )
    return false;
  const byId = new Map(columns.map((c) => [c.id, c.type]));
  return rows.every(
    (row) =>
      row.cells &&
      typeof row.cells === 'object' &&
      !Array.isArray(row.cells) &&
      Object.entries(row.cells).every(([key, value]) => {
        const type = byId.get(key);
        if (!type || typeof value !== 'string') return false;
        if (!value) return true;
        if (type === 'secret') return /^\[\[secret:[\w-]{1,80}\]\]$/.test(value);
        if (type === 'checkbox') return ['true', 'false'].includes(value);
        if (type === 'date' || type === 'datetime') return Number.isFinite(Date.parse(value));
        if (type === 'rating' || type === 'progress')
          return Number(value) >= 0 && Number(value) <= (type === 'rating' ? 5 : 100);
        if (type === 'email') return /^[^@\s]+@[^@\s]+$/.test(value);
        if (['number', 'currency', 'percent'].includes(type))
          return !!value.trim() && Number.isFinite(Number(value));
        if (type === 'url') return /^https?:\/\//i.test(value) && URL.canParse(value);
        return true;
      }),
  );
}

export function tableFence(data: TableData, eol = '\n') {
  if (!validTable(data)) throw Error('Invalid table');
  return ['```expandable-table', JSON.stringify(data, null, 2).replaceAll('\n', eol), '```'].join(eol);
}

// Wiki expansion can change offsets, but never line numbers. Read the original lines.
export function readTable(body: string, start: number, end: number) {
  const lines = body.split('\n');
  if (!/^```expandable-table[ \t]*\r?$/.test(lines[start - 1]) || !/^```[ \t]*\r?$/.test(lines[end - 1]))
    return null;
  try {
    const data: TableData = JSON.parse(lines.slice(start, end - 1).join('\n'));
    if (!validTable(data)) return null;
    const replace = (next: TableData) => {
      const eol = lines[start - 1].endsWith('\r') ? '\r\n' : '\n';
      return [
        ...lines.slice(0, start - 1),
        tableFence(next, eol) + (lines[end - 1].endsWith('\r') ? '\r' : ''),
        ...lines.slice(end),
      ].join('\n');
    };
    return { data, replace };
  } catch {
    return null;
  }
}
