import { csvParseRows, tsvParseRows } from 'd3-dsv';

export type TableData = { labels: string[]; rows: string[][] };
export function readData(name: string, text: string): TableData | null {
  try {
    if (/\.json$/i.test(name)) {
      const items = JSON.parse(text);
      if (
        !Array.isArray(items) ||
        !items.length ||
        !items.every((row) => row && typeof row === 'object' && !Array.isArray(row))
      )
        return null;
      const labels = Array.from(new Set(items.flatMap((row) => Object.keys(row))));
      if (labels.length < 2 || items.length * labels.length > 200000) return null;
      return {
        labels,
        rows: items.map((row) =>
          labels.map((key) => {
            const v = Object.hasOwn(row, key) ? row[key] : null;
            return v == null || typeof v === 'object' ? '' : String(v);
          }),
        ),
      };
    }
    if (/\.[ct]sv$/i.test(name)) {
      const [labels, ...rows] = (/\.csv$/i.test(name) ? csvParseRows : tsvParseRows)(text);
      if (labels?.length > 1 && rows.length && rows.every((row) => row.length === labels.length))
        return { labels, rows };
    }
  } catch {
    /* Keep the normal source viewer available while typing. */
  }
  return null;
}

export function numeric(value: string) {
  const s = value.trim();
  return /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s) ? Number(s) : NaN;
}
export const kinds = ['bar', 'line', 'area', 'pie', 'scatter', 'heatmap', 'radar', 'treemap', 'sankey'];
type Point = { x: string | number; y: number; group: string; index: number };
export function makeChart({ labels, rows }: TableData, kind: string, x: number, y: number, g: number) {
  const grouped = kind === 'heatmap' || kind === 'sankey';
  if (new Set(labels).size !== labels.length || x === y || !rows.length || (grouped && (g < 0 || g >= labels.length || g === x || g === y)))
    return null;
  const values: Point[] = rows.map((r, index) => ({
    x: kind === 'scatter' ? numeric(r[x]) : r[x].trim(),
    y: numeric(r[y]),
    group: grouped ? r[g].trim() : '',
    index,
  }));
  if (
    values.some(
      (p) =>
        !Number.isFinite(p.y) ||
        p.x === '' ||
        (kind === 'scatter' && !Number.isFinite(p.x)) ||
        (grouped && !p.group),
    )
  )
    return null;
  if (
    ['pie', 'radar', 'treemap', 'sankey'].includes(kind) &&
    (values.some((p) => p.y < 0) || !values.some((p) => p.y > 0))
  )
    return null;
  if (kind !== 'scatter' && new Set(values.map((p) => JSON.stringify([p.x, p.group]))).size !== values.length)
    return null;
  const base = { width: 480, height: 280, padding: 10 };
  const caption = labels[y] + ' · ' + labels[x] + (grouped ? ' → ' + labels[g] : '');
  const vega = { ...base, $schema: 'https://vega.github.io/schema/vega/v6.json', title: caption };
  if (kind === 'sankey') return flow(vega, values);
  const tip = { signal: "datum.x + ' · ' + datum.y" };
  const field = (field: string) => ({ field });
  if (kind === 'treemap') {
    return {
      ...vega,
      data: [
        {
          name: 'tree',
          values: [{ id: 'root' }, ...values.map((p) => ({ ...p, id: String(p.index), parent: 'root' }))],
          transform: [
            { type: 'stratify', key: 'id', parentKey: 'parent' },
            {
              type: 'treemap',
              field: 'y',
              size: [480, 280],
              paddingInner: 2,
              as: ['left', 'top', 'right', 'bottom', 'depth', 'children'],
            },
          ],
        },
        { name: 'tiles', source: 'tree', transform: [{ type: 'filter', expr: 'datum.depth === 1' }] },
      ],
      scales: [
        {
          name: 'color',
          type: 'ordinal',
          domain: { data: 'tiles', field: 'x' },
          range: { scheme: 'tableau10' },
        },
      ],
      marks: [
        {
          type: 'rect',
          from: { data: 'tiles' },
          encode: {
            enter: {
              x: field('left'),
              y: field('top'),
              x2: field('right'),
              y2: field('bottom'),
              fill: { scale: 'color', field: 'x' },
              tooltip: tip,
            },
          },
        },
        {
          type: 'text',
          interactive: false,
          from: { data: 'tiles' },
          encode: {
            enter: {
              x: { signal: 'datum.left+6' },
              y: { signal: 'datum.top+17' },
              text: tip,
              limit: { signal: 'max(1,datum.right-datum.left-12)' },
              opacity: { signal: 'datum.bottom-datum.top>20 && datum.right-datum.left>30 ? 1 : 0' },
              fill: { value: 'white' },
            },
          },
        },
      ],
    };
  }
  if (kind === 'radar') {
    if (values.length < 3) return null;
    const max = values.reduce((m, p) => Math.max(m, p.y), 0);
    const points = values.map((p) => {
      const angle = (2 * Math.PI * p.index) / values.length,
        dx = Math.sin(angle),
        dy = -Math.cos(angle);
      return {
        ...p,
        a: 240 + 105 * dx,
        b: 140 + 105 * dy,
        u: 240 + (105 * dx * p.y) / max,
        v: 140 + (105 * dy * p.y) / max,
        l: 240 + 123 * dx,
        t: 140 + 123 * dy,
      };
    });
    const from = { data: 'points' };
    return {
      ...vega,
      data: [{ name: 'points', values: points }],
      marks: [
        {
          type: 'rule',
          from,
          encode: {
            enter: {
              x: { value: 240 },
              y: { value: 140 },
              x2: field('a'),
              y2: field('b'),
              stroke: { value: '#94a3b8' },
            },
          },
        },
        {
          type: 'line',
          from,
          encode: {
            enter: {
              x: field('u'),
              y: field('v'),
              interpolate: { value: 'linear-closed' },
              stroke: { value: '#0d9488' },
              fill: { value: '#14b8a6' },
              fillOpacity: { value: 0.28 },
            },
          },
        },
        {
          type: 'symbol',
          from,
          encode: { enter: { x: field('u'), y: field('v'), fill: { value: '#0d9488' }, tooltip: tip } },
        },
        {
          type: 'text',
          from,
          encode: {
            enter: {
              x: field('l'),
              y: field('t'),
              text: tip,
              align: { value: 'center' },
              limit: { value: 150 },
              fill: { value: '#6486ac' },
              tooltip: tip,
            },
          },
        },
      ],
    };
  }
  const category = {
    field: 'x',
    title: labels[x],
    type: kind === 'scatter' ? 'quantitative' : 'nominal',
    sort: null,
  };
  const amount = { field: 'y', title: labels[y], type: 'quantitative' };
  const group = { field: 'group', title: labels[g], type: 'nominal' };
  const common = { ...base, $schema: 'https://vega.github.io/schema/vega-lite/v6.json', data: { values } };
  const tooltip = grouped ? [category, group, amount] : [category, amount];
  if (kind === 'pie')
    return { ...common, mark: 'arc', encoding: { theta: amount, color: category, tooltip } };
  if (kind === 'heatmap')
    return { ...common, mark: 'rect', encoding: { x: category, y: group, color: amount, tooltip } };
  const trend = kind === 'line' || kind === 'area';
  return {
    ...common,
    mark: { type: kind === 'scatter' ? 'circle' : kind, ...(trend ? { point: true } : {}), color: '#0d9488' },
    encoding: {
      x: category,
      y: amount,
      tooltip,
      ...(trend ? { order: { field: 'index', type: 'quantitative' } } : {}),
    },
  };
}

// Allocate the same pixels per unit on both sides of a two-stage flow.
function flow(base: { $schema: string }, values: Point[]) {
  const total = values.reduce((sum, p) => sum + p.y, 0);
  const nodes: { name: string; left: number; top: number; bottom: number; sum: number }[] = [];
  const count = Math.max(new Set(values.map((p) => p.x)).size, new Set(values.map((p) => p.group)).size);
  const gap = Math.min(10, 80 / count),
    scale = (280 - gap * (count - 1)) / total;
  function side(left: number, key: 'x' | 'group') {
    const sums = new Map<string, number>(),
      offsets = new Map<string, number>();
    for (const p of values) {
      const name = String(p[key]);
      sums.set(name, (sums.get(name) ?? 0) + p.y);
    }
    let top = (gap * (count - sums.size)) / 2;
    for (const [name, sum] of sums) {
      const bottom = top + sum * scale;
      nodes.push({ name, left, top, bottom, sum });
      offsets.set(name, top);
      top = bottom + gap;
    }
    return (name: string, h: number) => {
      const start = offsets.get(name)!;
      offsets.set(name, start + h);
      return start + h / 2;
    };
  }
  const start = side(96, 'x'),
    end = side(374, 'group');
  const links = values.map((p) => {
    const h = p.y * scale,
      a = start(String(p.x), h),
      b = end(p.group, h);
    return { ...p, h, path: `M106,${a} C240,${a} 240,${b} 374,${b}` };
  });
  return {
    ...base,
    data: [
      { name: 'links', values: links },
      { name: 'nodes', values: nodes },
    ],
    marks: [
      {
        type: 'path',
        from: { data: 'links' },
        encode: {
          enter: {
            path: { field: 'path' },
            stroke: { value: '#14b8a6' },
            strokeWidth: { field: 'h' },
            strokeOpacity: { value: 0.5 },
            tooltip: { signal: "datum.x+' → '+datum.group+' · '+datum.y" },
          },
        },
      },
      {
        type: 'rect',
        from: { data: 'nodes' },
        encode: {
          enter: {
            x: { field: 'left' },
            width: { value: 10 },
            y: { field: 'top' },
            y2: { field: 'bottom' },
            fill: { value: '#0d9488' },
            tooltip: { signal: "datum.name+' · '+datum.sum" },
          },
        },
      },
      {
        type: 'text',
        from: { data: 'nodes' },
        encode: {
          enter: {
            text: { field: 'name' },
            x: { signal: 'datum.left<200?90:390' },
            align: { signal: "datum.left<200?'right':'left'" },
            y: { signal: '(datum.top+datum.bottom)/2' },
            limit: { value: 90 },
            fill: { value: '#6486ac' },
          },
        },
      },
    ],
  };
}
