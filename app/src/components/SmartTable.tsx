'use client';
import React, { Fragment, useMemo, useState, useRef } from 'react';
import { useReactTable, getCoreRowModel, getSortedRowModel, type SortingState } from '@tanstack/react-table';
import { csvFormatRows, tsvFormatRows, tsvParseRows, csvParseRows } from 'd3-dsv';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Pencil,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Search,
  Settings2,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { type Column, type Row, type TableData, validTable } from '../lib/expandable-table';
import { newId } from '../lib/smart-codec.mjs';
import { peekAtlasSession } from '@/lib/atlas-client';
import { withMediaSession } from '@/lib/media-url';
import { resolver } from '../lib/smart-formulas';
import { Button, Checkbox, IconButton, Input } from './ui/controls';
import { Select } from './ui/select';
import { ConfirmDialog } from './ui/dialog';
import { Tooltip } from './Tooltip';
import { SecretButton } from './SecretManager';
import { useViewState } from './ViewMemory';
import { useLocale } from './LocaleProvider';
import ExpandablePreview from './ExpandablePreview';
import { TableAction } from './TableAction';
import TableLayouts from './TableLayouts';
import TableChart from './TableChart';
import { Editor, type Mode } from './ExpandableTable';
import { PreviewZoomStage, usePreviewZoom } from './PreviewZoom';

type Rule = { id: string; op: string; text: string };
type Settings = {
  mode: string;
  hidden: string[];
  headers?: string[];
  sorting: SortingState;
  rules: Rule[];
  any: boolean;
  opts: Record<string, string>;
  widths: Record<string, number>;
  pin: string;
};
type Props = {
  revert?: () => Promise<void>;
  sourceLine?: number;
  data: TableData;
  save?: (next: TableData) => Promise<void>;
  tables?: TableData[];
  rendered?: React.ReactNode[][];
  external?: boolean;
};
import { tableModes as modes } from '../lib/expandable-table';
const numeric = /^[\p{Sc}]?\s*([+-]?\d+(?:[.,]\d+)?)\s*([\p{L}%\p{Sc}]*)$/u;
const protect = (s: string) => (/^[\s]*[=+@-]/.test(s) && !Number.isFinite(Number(s)) ? "'" + s : s);
function move<T>(items: T[], from: number, to: number) {
  const result = items.slice();
  if (from >= 0 && to >= 0) result.splice(to, 0, ...result.splice(from, 1));
  return result;
}
export default function SmartTable({ sourceLine, data, save, tables, rendered, external, revert }: Props) {
  const { t, locale, lowerText } = useLocale(),
    x = (key: string) => t('xt.' + key);
  const zoom = usePreviewZoom();
  const [panel, setPanel] = useState(''),
    [query, search] = useState(''),
    [filter, select] = useState('*');
  const [page, setPage] = useState(0),
    [size, setSize] = useViewState('pageSize', 50);
  const [edit, setEdit] = useState<{ mode: Mode; id?: string }>();
  const [inline, start] = useState<{ row: Row; col: Column; value: string }>();
  const [opened, open] = useState<string[]>([]),
    [selected, choose] = useState<string[]>([]);
  const [error, warn] = useState(''),
    [busy, lock] = useState(false),
    [deleting, ask] = useState(false);
  React.useEffect(() => {
    if (!inline || inline.value === (inline.row.cells[inline.col.id] || '')) return;
    const block = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener('beforeunload', block);
    return () => window.removeEventListener('beforeunload', block);
  }, [inline]);
  const [history, remember] = useState<TableData[]>([]);
  const [name, rename] = useState('');
  const clip = useRef<HTMLInputElement>(null);
  const { columns, rows } = data;
  const secretColumns = useMemo(() => new Set(columns.filter((c) => {
    if (c.type === 'secret') return true;
    if (c.type !== 'text' || !rendered) return false;
    // Markdown references can also appear in otherwise ordinary text columns.
    let found = false;
    for (const row of rows) {
      const value = row.cells[c.id]?.trim();
      if (!value) continue;
      if (!/^\[\[secret:[\w-]{1,80}\]\]$/.test(value)) return false;
      found = true;
    }
    return found;
  })), [columns, rows, rendered]);
  const all = tables || [data];
  const [oldMode] = useViewState('mode', data.mode || 'grid');
  const [storedSettings, set] = useViewState<Settings>('smart', {
    mode: modes.includes(oldMode) ? oldMode : 'grid',
    hidden: [],
    sorting: [],
    rules: [],
    any: false,
    opts: {},
    widths: {},
    pin: '',
  });
  const [views, store] = useViewState<{ name: string; settings: Settings }[]>('savedTables', []);
  // Plain Markdown assigns positional IDs. Resolve saved fields by name after reordering.
  const settings = useMemo(() => {
    if (data.id || !rendered || !columns.every((c, i) => c.id === 'c' + i)) return storedSettings;
    const headers = columns.map((c) => c.name);
    const previous = storedSettings.headers;
    if (!previous || (previous.length === headers.length && headers.every((h, i) => h === previous[i])))
      return { ...storedSettings, headers };
    const keys = (names: string[]) => {
      const occurrences = new Map<string, number>();
      return names.map((name) => {
        const n = occurrences.get(name) ?? 0;
        occurrences.set(name, n + 1);
        return JSON.stringify([name, n]);
      });
    };
    const current = new Map(keys(headers).map((key, i) => [key, columns[i].id]));
    const ids = new Map(keys(previous).map((key, i) => ['c' + i, current.get(key)]));
    const field = (id: string) => ids.get(id) ?? '';
    return {
      ...storedSettings,
      headers,
      hidden: storedSettings.hidden.map(field).filter(Boolean),
      sorting: storedSettings.sorting.map((s) => ({ ...s, id: field(s.id) })).filter((s) => s.id),
      rules: storedSettings.rules.map((q) => ({ ...q, id: field(q.id) })).filter((q) => q.id),
      pin: field(storedSettings.pin),
      widths: Object.fromEntries(
        Object.entries(storedSettings.widths)
          .filter(([id]) => field(id))
          .map(([id, w]) => [field(id), w]),
      ),
      opts: Object.fromEntries(
        Object.entries(storedSettings.opts).map(([k, v]) => [k, k === 'aggregate' ? v : field(v)]),
      ),
    };
  }, [storedSettings, columns, data.id, rendered]);
  const update = (patch: Partial<Settings>) => {
    setPage(0);
    set({ ...settings, ...patch });
  };
  const { hidden, sorting, opts, mode, rules, any, pin, widths } = settings;
  const fields = columns.filter((c) => c.type !== 'secret');
  const shown = columns.filter((c) => !hidden.includes(c.id));
  if (!shown.length) shown.push(columns[0]);
  const main = shown.filter((c) => !c.detail);
  const visible =
    mode === 'expandable'
      ? main.length && main.length < shown.length
        ? main
        : shown.slice(0, Math.max(1, Math.min(3, shown.length - 1)))
      : shown;
  const details = shown.filter((c) => !visible.includes(c));
  const conditions = rules.length || !fields.length ? rules : [{ id: fields[0].id, op: '∋', text: '' }];
  const [lastSort, setLastSort] = useState('');
  const sortRows =
    sorting.length || !fields.length
      ? sorting
      : [{ id: fields.find((c) => c.id === lastSort)?.id ?? fields[0].id, desc: false }];
  const options = fields.map((c) => ({ label: c.name, value: c.id }));
  const calc = useMemo(() => resolver(all), [data, tables]);
  const colIndex = new Map(columns.map((c, i) => [c, i])),
    rowIndex = new Map(rows.map((r, i) => [r, i]));
  function value(r: Row, c: Column) {
    const s = r.cells[c.id] || '';
    if (c.type === 'secret' || s.includes('[[secret:')) return '';
    if (c.type === 'formula') return calc(data, r, c);
    if (c.type === 'relation') {
      const target = all.find((t) => t.id === c.options || t.title === c.options);
      const related = target?.rows.find((row) => row.id === s);
      return related && target ? calc(target, related, target.columns[0]) : s ? '#REF!' : '';
    }
    return s;
  }
  const needle = lowerText(query.trim());
  const filtered = rows.filter((r) => {
    if (
      needle &&
      !fields.some((c) => (filter === '*' || c.id === filter) && lowerText(value(r, c)).includes(needle))
    )
      return false;
    const ok = rules
      .filter((q) => q.text && fields.some((c) => c.id === q.id))
      .map((q) => {
        const s = lowerText(value(r, fields.find((c) => c.id === q.id)!)),
          v = lowerText(q.text);
        const d = s && Number.isFinite(+s) && Number.isFinite(+v) ? +s - +v : s.localeCompare(v);
        return q.op === '='
          ? s === v
          : q.op === '≠'
            ? s !== v
            : q.op === '>'
              ? d > 0
              : q.op === '<'
                ? d < 0
                : s.includes(v);
      });
    return !ok.length || (any ? ok.some(Boolean) : ok.every(Boolean));
  });
  const collator = useMemo(() => new Intl.Collator(locale, { numeric: true, sensitivity: 'base' }), [locale]);
  const table = useReactTable<Row>({
    data: filtered,
    columns: fields.map((c) => ({
      id: c.id,
      accessorFn: (r: Row) => value(r, c),
      sortingFn: (a: { original: Row }, b: { original: Row }) => {
        const l = value(a.original, c),
          r = value(b.original, c),
          m = l.match(numeric),
          n = r.match(numeric);
        if (m && n && m[2] === n[2]) return Number(m[1].replace(',', '.')) - Number(n[1].replace(',', '.'));
        return collator.compare(l, r);
      },
    })),
    state: { sorting },
    getRowId: (r) => r.id,
    autoResetPageIndex: false,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });
  const sorted = table.getRowModel().rows.map((r) => r.original);
  const current = Math.min(page, Math.max(0, Math.ceil(sorted.length / size) - 1));
  const slice = sorted.slice(current * size, (current + 1) * size);
  const toggle = (key: string) => setPanel(panel === key ? '' : key);
  const selectable = !!save && !external;
  const selectedRows = sorted.filter((r) => selected.includes(r.id));
  const targets = selectedRows.length ? selectedRows : sorted;
  const commit = async (next: TableData, undo = false) => {
    if (!save || busy) return;
    if (!validTable(next)) throw Error(x('invalid'));
    lock(true);
    warn('');
    try {
      await save(next);
      remember(undo ? history.slice(0, -1) : [...history.slice(-9), data]);
      choose([]);
      start(undefined);
    } finally {
      lock(false);
    }
  };
  const apply = (next: TableData, undo = false) => void commit(next, undo).catch((e) => warn(e.message));
  const change = (row: Row, col: Column, v: string) =>
    apply({ ...data, rows: rows.map((r) => (r === row ? { ...r, cells: { ...r.cells, [col.id]: v } } : r)) });
  function addRows(raw: string, delimiter = 'tsv', header = false) {
    const parsed = (delimiter === 'csv' ? csvParseRows : tsvParseRows)(raw);
    if (header && parsed[0]?.every((v, i) => v === fields[i]?.name)) parsed.shift();
    if (!parsed.length || parsed.some((a) => a.length > fields.length)) return warn(x('invalid'));
    const extra = parsed.map((a) => ({
      id: newId(),
      cells: Object.fromEntries(a.map((v, i) => [fields[i].id, v])),
    }));
    setEdit(undefined);
    setPending({ ...data, rows: [...rows, ...extra] });
  }
  const [pending, setPending] = useState<TableData>();

  const exportRows = () => [
    fields.map((c) => protect(c.name)),
    ...targets.map((r) => fields.map((c) => protect(value(r, c)))),
  ];
  function download() {
    const href = URL.createObjectURL(
      new Blob(['\ufeff', csvFormatRows(exportRows())], { type: 'text/csv;charset=utf-8' }),
    );
    const a = document.createElement('a');
    a.href = href;
    a.download = data.title + '.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(href), 2000);
  }
  function begin(r: Row, c: Column) {
    if (!save || busy) return;
    if (['secret', 'relation', 'select', 'multi', 'checkbox', 'status', 'notes'].includes(c.type))
      setEdit({ mode: 'edit', id: r.id });
    else start({ row: r, col: c, value: r.cells[c.id] || '' });
  }
  function cell(r: Row, c: Column): React.ReactNode {
    const s = r.cells[c.id] || '',
      v = value(r, c);
    if (inline?.row === r && inline.col === c)
      return (
        <div className="st-tools" onClick={(e) => e.stopPropagation()}>
          <Input
            autoFocus
            aria-label={c.name}
            value={inline.value}
            onChange={(e) => start({ ...inline, value: e.target.value })}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Escape') start(undefined);
              if (e.key === 'Enter') change(r, c, inline.value);
            }}
          />
          <IconButton label={t('common.save')} onClick={() => change(r, c, inline.value)}>
            <Check size={15} />
          </IconButton>
          <IconButton label={t('common.cancel')} onClick={() => start(undefined)}>
            <X size={15} />
          </IconButton>
        </div>
      );
    if (c.type === 'secret') return s ? <SecretButton reference={s.slice(9, -2)} /> : '—';
    if (c.type === 'checkbox')
      return (
        <Checkbox
          aria-label={c.name + ' ' + (rowIndex.get(r)! + 1)}
          disabled={!save || busy}
          checked={s === 'true'}
          onChange={(e) => change(r, c, String(e.target.checked))}
        />
      );
    if (!s) return '—';
    if (c.type === 'progress')
      return (
        <>
          <progress max={100} value={+s} /> {s}%
        </>
      );
    if (c.type === 'rating') return '★'.repeat(Math.min(5, Math.max(0, Math.floor(+s))));
    if (c.type === 'percent') return s + '%';
    if (c.type === 'currency')
      return Number(s).toLocaleString(locale, {
        style: 'currency',
        currency: /^[A-Z]{3}$/.test(c.options || '') ? c.options : 'USD',
      });
    if (c.type === 'email') return <a href={'mailto:' + s}>{s}</a>;
    if (c.type === 'document') return <a href={'/docs/' + s.replace(/^\/docs\//, '')}>{s}</a>;
    if (['image', 'file', 'url'].includes(c.type) && /^(https?:\/\/|\/api\/media\/)/i.test(s))
      return (
        <a href={withMediaSession(s, peekAtlasSession() || {})} target="_blank" rel="noreferrer">
          {c.type === 'image' ? (
            <img
              src={withMediaSession(s, peekAtlasSession() || {})}
              loading="lazy"
              alt={c.name}
              referrerPolicy="no-referrer"
            />
          ) : (
            s
          )}
        </a>
      );
    if (['status', 'tag', 'select', 'multi'].includes(c.type))
      return (
        <span
          className="st-badge"
          style={
            { '--h': Array.from(s).reduce((a, b) => a + b.charCodeAt(0), 0) % 360 } as React.CSSProperties
          }
        >
          {s}
        </span>
      );
    return c.type === 'text' ? (rendered?.[rowIndex.get(r)!]?.[colIndex.get(c)!] ?? v) : v;
  }
  function selection(id: string) {
    choose(selected.includes(id) ? selected.filter((k) => k !== id) : [...selected, id]);
  }
  function reorder(r: Row, e: React.DragEvent) {
    const id = e.dataTransfer.getData('application/x-atlas-record');
    if (id && selectable)
      apply({
        ...data,
        rows: move(
          rows,
          rows.findIndex((a) => a.id === id),
          rows.indexOf(r),
        ),
      });
  }
  const controls = (r: Row) => (
    <div className="xt-actions">
      <Button
        variant="ghost"
        size="sm"
        className="xt-edit"
        onClick={() => setEdit({ mode: 'edit', id: r.id })}
      >
        <Pencil size={14} />
        {t('common.edit')}
      </Button>
      {selectable && (
        <Button
          variant="ghost"
          size="sm"
          className="xt-delete"
          onClick={() => setEdit({ mode: 'delete', id: r.id })}
        >
          <Trash2 size={14} />
          {t('common.delete')}
        </Button>
      )}
    </div>
  );
  function columnStyle(c: Column): React.CSSProperties {
    const textAlign =
      c.align === 'center' || c.align === 'right' || c.align === 'left'
        ? c.align
        : c.type === 'checkbox'
          ? 'center'
          : undefined;
    if (secretColumns.has(c)) {
      return { minWidth: widths[c.id] ?? '6.5em', width: '1%', textAlign: textAlign ?? 'center' };
    }
    return { minWidth: widths[c.id], textAlign };
  }
  function grid(list: Row[]) {
    const expand = mode === 'expandable';
    const checked = selectable ? list.filter((r) => selected.includes(r.id)).length : 0;
    const cols = pin
      ? [...visible.filter((c) => c.id === pin), ...visible.filter((c) => c.id !== pin)]
      : visible;
    return (
      <table>
        <thead>
          <tr>
            {expand && <th className="st-control" aria-label={x('toggle')} />}
            {selectable && (
              <th className="st-select">
                <Checkbox
                  aria-label={x('selectRows')}
                  ref={(node) => {
                    if (node) node.indeterminate = checked > 0 && checked < list.length;
                  }}
                  checked={checked > 0 && checked === list.length}
                  onChange={(e) => choose(e.target.checked ? list.map((r) => r.id) : [])}
                />
              </th>
            )}
            {cols.map((c) => {
              const order = sorting.find((s) => s.id === c.id);
              return (
                <th
                  key={c.id}
                  className={pin === c.id ? 'st-pin' : ''}
                  style={columnStyle(c)}
                  aria-sort={order ? (order.desc ? 'descending' : 'ascending') : 'none'}
                  draggable={selectable}
                  onDragStart={(e) => e.dataTransfer.setData('application/x-atlas-field', c.id)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    const id = e.dataTransfer.getData('application/x-atlas-field');
                    if (id && selectable)
                      apply({
                        ...data,
                        columns: move(
                          columns,
                          columns.findIndex((a) => a.id === id),
                          columns.indexOf(c),
                        ),
                      });
                  }}
                >
                  {c.type === 'secret' ? (
                    c.name
                  ) : (
                    <Button
                      className="xt-sort"
                      onClick={(e) => {
                        const prev = e.shiftKey ? sorting.filter((s) => s.id !== c.id) : [];
                        update({ sorting: order?.desc ? prev : [...prev, { id: c.id, desc: !!order }] });
                      }}
                    >
                      {c.name}
                      {!order ? (
                        <ArrowUpDown size={14} />
                      ) : order.desc ? (
                        <ArrowDown size={14} />
                      ) : (
                        <ArrowUp size={14} />
                      )}
                    </Button>
                  )}
                </th>
              );
            })}
            {save && !expand && <th className="st-control" aria-label={t('common.edit')} />}
          </tr>
        </thead>
        <tbody>
          {list.map((r) => {
            const isOpen = opened.includes(r.id),
              flip = () => open(isOpen ? opened.filter((k) => k !== r.id) : [...opened, r.id]);
            return (
              <Fragment key={r.id}>
                <tr
                  className={expand ? 'xt-summary' : ''}
                  data-source-line={sourceLine ? sourceLine+2+rowIndex.get(r)! : undefined}
                  data-open={isOpen}
                  draggable={selectable && !sorting.length && !inline}
                  onDragStart={(e) => e.dataTransfer.setData('application/x-atlas-record', r.id)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => reorder(r, e)}
                  onClick={(e) => {
                    if (expand && !(e.target as Element).closest('input,a,button,label')) flip();
                  }}
                >
                  {expand && (
                    <td className="st-control">
                      <IconButton label={x('toggle')} aria-expanded={isOpen} onClick={flip}>
                        {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                      </IconButton>
                    </td>
                  )}
                  {selectable && (
                    <td className="st-select">
                      <Checkbox
                        aria-label={'#' + (rowIndex.get(r)! + 1)}
                        checked={selected.includes(r.id)}
                        onChange={() => selection(r.id)}
                      />
                    </td>
                  )}
                  {cols.map((c) => (
                    <td
                      key={c.id}
                      className={pin === c.id ? 'st-pin' : ''}
                      data-type={c.type}
                      data-align={c.align}
                      style={columnStyle(c)}
                      tabIndex={save ? 0 : undefined}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && e.target === e.currentTarget) begin(r, c);
                      }}
                      onDoubleClick={() => begin(r, c)}
                    >
                      {cell(r, c)}
                    </td>
                  ))}
                  {save && !expand && (
                    <td className="st-control">
                      <IconButton
                        label={t('common.edit') + ' #' + (rowIndex.get(r)! + 1)}
                        onClick={() => setEdit({ mode: 'edit', id: r.id })}
                      >
                        <Pencil size={14} />
                      </IconButton>
                    </td>
                  )}
                </tr>
                {expand && isOpen && (
                  <tr>
                    <td className="xt-detail" colSpan={cols.length + 1 + Number(selectable)}>
                      <dl>
                        {details.map((c) => (
                          <Fragment key={c.id}>
                            <dt>{c.name}</dt>
                            <dd onDoubleClick={() => begin(r, c)}>{cell(r, c)}</dd>
                          </Fragment>
                        ))}
                      </dl>
                      {save && controls(r)}
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    );
  }
  const actions = (
    <>
      <Select
        label={t('view.mode')}
        options={modes.map((value) => ({
          value,
          label:
            value === 'chart'
              ? t('chart.title')
              : ['grid', 'record', 'transpose'].includes(value)
                ? t('view.' + value)
                : x(value),
        }))}
        value={mode}
        onValueChange={(mode) => update({ mode })}
      />
      {(['columns', 'filter', 'sort'] as const).map((key) => (
        <TableAction
          key={key}
          action={key}
          expanded={panel === key}
          label={
            t('view.' + (key === 'filter' ? 'searchFilter' : key)) +
            (key === 'columns' ? ' ' + shown.length + '/' + columns.length : '')
          }
          onClick={() => toggle(key)}
        />
      ))}
      {selectable && (
        <>
          <TableAction action="add" label={x('add')} onClick={() => setEdit({ mode: 'add' })} />
          <TableAction action="batch" label={x('batch')} onClick={() => setEdit({ mode: 'batch' })} />
        </>
      )}
    </>
  );
  const endActions = (
    <span className="st-end-actions">
      {selectable && (
        <Tooltip content={x('config')}>
          <IconButton label={x('config')} aria-haspopup="dialog" onClick={() => setEdit({ mode: 'config' })}>
            <Settings2 size={16} />
          </IconButton>
        </Tooltip>
      )}
      <Tooltip content={x('more')}>
        <IconButton label={x('more')} aria-expanded={panel === 'more'} onClick={() => toggle('more')}>
          {panel === 'more' ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
        </IconButton>
      </Tooltip>
    </span>
  );
  const view = (
    <div
      className="xt st"
      aria-busy={busy}
      onPaste={(e) => {
        if (selectable && !(e.target as Element).closest('input,textarea')) {
          e.preventDefault();
          addRows(e.clipboardData.getData('text/plain'), 'tsv', true);
        }
      }}
    >
      {(panel === 'filter' || mode === 'expandable') && (
        <div className="xt-toolbar">
          <div className="xt-search">
            <Search size={16} />
            <Input
              type="search"
              aria-label={t('view.searchTable')}
              placeholder={t('common.search')}
              value={query}
              onChange={(e) => {
                setPage(0);
                search(e.target.value);
              }}
            />
          </div>
          <Select
            label={x('all')}
            value={filter}
            options={[{ value: '*', label: x('all') }, ...options]}
            onValueChange={(id) => {
              setPage(0);
              select(id);
            }}
          />
          <small>
            {sorted.length} / {rows.length}
          </small>
        </div>
      )}
      {panel === 'filter' && (
        <div className="st-panel">
          {conditions.map((rule, i) => {
            const patch = (v: Partial<Rule>) =>
              update({ rules: conditions.map((q) => (q === rule ? { ...q, ...v } : q)) });
            return (
              <div key={i} className="st-tools st-rule">
                <Select
                  label={t('view.filterColumn')}
                  options={options}
                  value={rule.id}
                  onValueChange={(id) => patch({ id })}
                />
                <Select
                  label={t('view.contains')}
                  value={rule.op}
                  options={['∋', '=', '≠', '>', '<'].map((value) => ({
                    value,
                    label: value === '∋' ? t('view.contains') : value,
                  }))}
                  onValueChange={(op) => patch({ op })}
                />
                <Input
                  type="search"
                  aria-label={t('view.contains')}
                  value={rule.text}
                  onChange={(e) => patch({ text: e.target.value })}
                />
                <IconButton
                  label={t('common.delete')}
                  disabled={!rules.length}
                  onClick={() => update({ rules: rules.filter((q) => q !== rule) })}
                >
                  <X size={15} />
                </IconButton>
              </div>
            );
          })}
          <div className="st-tools">
            <Button onClick={() => update({ any: !any })}>{any ? 'OR' : 'AND'}</Button>
            <Button
              disabled={!fields.length}
              onClick={() => update({ rules: [...conditions, { id: fields[0].id, op: '∋', text: '' }] })}
            >
              + {t('view.filterColumn')}
            </Button>
            <Button
              onClick={() => {
                update({ rules: [] });
                search('');
                select('*');
              }}
            >
              {t('common.reset')}
            </Button>
          </div>
        </div>
      )}
      {panel === 'sort' && (
        <div className="st-panel">
          {sortRows.map((s, i) => {
            const setSort = (id: string, desc: boolean) => {
              setLastSort(id);
              update({ sorting: sortRows.map((q) => (q === s ? { id, desc } : q)) });
            };
            return (
              <div className="st-tools st-sort-rule" key={i}>
                <Select
                  label={t('view.sortColumn')}
                  options={options.filter((o) => o.value === s.id || !sorting.some((v) => v.id === o.value))}
                  value={s.id}
                  onValueChange={(id) => setSort(id, s.desc)}
                />
                {(['asc', 'desc'] as const).map((dir) => (
                  <Button
                    key={dir}
                    aria-pressed={!!sorting.length && s.desc === (dir === 'desc')}
                    onClick={() => setSort(s.id, dir === 'desc')}
                  >
                    {t('view.' + dir)}
                  </Button>
                ))}
                {!!sorting.length && (
                  <IconButton
                    label={t('common.delete')}
                    onClick={() => update({ sorting: sorting.filter((q) => q !== s) })}
                  >
                    <X size={15} />
                  </IconButton>
                )}
              </div>
            );
          })}
          <Button
            disabled={fields.length <= sortRows.length}
            onClick={() => {
              const f = fields.find((c) => !sortRows.some((v) => v.id === c.id));
              if (f) update({ sorting: [...sortRows, { id: f.id, desc: false }] });
            }}
          >
            + {t('view.sortColumn')}
          </Button>
          <Button onClick={() => update({ sorting: [] })}>{t('view.original')}</Button>
        </div>
      )}
      {panel === 'columns' && (
        <div className="st-panel">
          <Button onClick={() => update({ hidden: [] })}>{t('view.showAll')}</Button>
          {columns.map((c) => (
            <div className="st-tools st-column-option" key={c.id}>
              <label>
                <Checkbox
                  disabled={shown.length === 1 && shown.includes(c)}
                  checked={shown.includes(c)}
                  onChange={(e) =>
                    update({
                      hidden: e.target.checked ? hidden.filter((k) => k !== c.id) : [...hidden, c.id],
                    })
                  }
                />{' '}
                {c.name}
              </label>
              <Button aria-pressed={pin === c.id} onClick={() => update({ pin: pin === c.id ? '' : c.id })}>
                {x('pin')}
              </Button>
              <input
                aria-label={x('width') + ' ' + c.name}
                type="range"
                min={70}
                max={650}
                value={widths[c.id] || 120}
                onChange={(e) => update({ widths: { ...widths, [c.id]: +e.target.value } })}
              />
            </div>
          ))}
        </div>
      )}
      {panel === 'more' && (
        <div className="st-panel">
          <div className="st-tools">
            <Button onClick={download}>{x('export')} CSV</Button>
            <Button
              onClick={() =>
                navigator.clipboard.writeText(tsvFormatRows(exportRows())).catch((e) => warn(e.message))
              }
            >
              {x('copy')}
            </Button>
            {selectable && (
              <>
                <Button
                  onClick={() =>
                    navigator.clipboard
                      .readText()
                      .then((s) => addRows(s, 'tsv', true))
                      .catch((e) => warn(e.message))
                  }
                >
                  {x('paste')}
                </Button>
                <Button onClick={() => clip.current?.click()}>{x('import')} CSV / TSV</Button>
                <input
                  hidden
                  ref={clip}
                  type="file"
                  accept=".csv,.tsv"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) addRows(await f.text(), f.name.endsWith('.csv') ? 'csv' : 'tsv', true);
                    e.target.value = '';
                  }}
                />
              </>
            )}
            <Select
              label={x('value')}
              value={String(size)}
              options={[25, 50, 100, 500].map((n) => ({ label: String(n), value: String(n) }))}
              onValueChange={(v) => {
                setPage(0);
                setSize(+v);
              }}
            />
          </div>
          <div className="st-tools">
            <Input
              placeholder={x('views')}
              aria-label={x('views')}
              value={name}
              onChange={(e) => rename(e.target.value)}
            />
            <Button
              disabled={!name.trim()}
              onClick={() => {
                store([...views.filter((v) => v.name !== name), { name, settings }]);
                rename('');
              }}
            >
              {t('common.save')}
            </Button>
            {views.map((v) => (
              <Fragment key={v.name}>
                <Button onClick={() => update(v.settings)}>{v.name}</Button>
                <IconButton label={t('common.delete')} onClick={() => store(views.filter((q) => q !== v))}>
                  <X size={15} />
                </IconButton>
              </Fragment>
            ))}
          </div>
        </div>
      )}
      {!!selectedRows.length && (
        <div className="st-tools st-selection">
          <strong>{selectedRows.length}</strong>
          <Button
            onClick={() =>
              apply({ ...data, rows: [...rows, ...selectedRows.map((r) => ({ ...r, id: newId() }))] })
            }
          >
            {x('duplicate')}
          </Button>
          <Button className="xt-delete" onClick={() => ask(true)}>
            {t('common.delete')}
          </Button>
          <Button onClick={() => choose([])}>{t('common.cancel')}</Button>
        </div>
      )}
      {revert && (
        <Button
          disabled={busy}
          onClick={() => {
            lock(true);
            void revert()
              .catch((e) => warn(e.message))
              .finally(() => lock(false));
          }}
        >
          <Undo2 size={15} />
          {t('imageEditor.undo')}
        </Button>
      )}
      {!revert && !!history.length && (
        <Button onClick={() => apply(history.at(-1)!, true)}>
          <Undo2 size={15} />
          {t('imageEditor.undo')}
        </Button>
      )}
      {error && <div role="alert">{error}</div>}
      {!sorted.length ? (
        <p>{t('view.noRows')}</p>
      ) : mode === 'chart' ? (
        <TableChart
          table={{
            labels: fields.map((c) => c.name),
            rows: sorted.map((r) => fields.map((c) => value(r, c))),
          }}
          zoom={zoom}
        />
      ) : (
        <PreviewZoomStage
          mode="content"
          fluidContent
          onScaleChange={zoom.setScale}
          scale={zoom.scale}
          panMode={zoom.panMode}
        >
          <div className="xt-scroll markdown-table-scroll reading-table">
            {['grid', 'expandable', 'matrix'].includes(mode) ? (
              grid(slice)
            ) : (
              <TableLayouts
                sourceLine={r=>sourceLine ? sourceLine+2+rowIndex.get(r)! : undefined}
                mode={mode}
                rows={
                  ['calendar', 'timeline', 'tree', 'pivot', 'kanban', 'grouped'].includes(mode)
                    ? sorted
                    : slice
                }
                columns={shown}
                fields={fields}
                options={opts}
                update={(opts) => update({ opts })}
                value={value}
                cell={cell}
                edit={save ? (r) => setEdit({ mode: 'edit', id: r.id }) : undefined}
                change={save ? change : undefined}
                grid={grid}
              />
            )}
          </div>
        </PreviewZoomStage>
      )}
      {sorted.length > size &&
        ['grid', 'expandable', 'matrix', 'gallery', 'transpose', 'record'].includes(mode) && (
          <div className="st-tools st-pager">
            <IconButton
              label={t('storage.pager.prev')}
              disabled={!current}
              onClick={() => setPage(current - 1)}
            >
              <ChevronLeft size={16} />
            </IconButton>
            {current + 1} / {Math.ceil(sorted.length / size)}
            <IconButton
              label={t('storage.pager.next')}
              disabled={(current + 1) * size >= sorted.length}
              onClick={() => setPage(current + 1)}
            >
              <ChevronRight size={16} />
            </IconButton>
          </div>
        )}
    </div>
  );
  return (
    <>
      <ExpandablePreview
        title={data.title === 'Table' ? t('editor.format.table') : data.title}
        actions={actions}
        endActions={endActions}
        inlineResizable
        pauseInline
        zoom={zoom.handle}
      >
        {() => view}
      </ExpandablePreview>
      {save && (edit || pending) && (
        <Editor
          tables={all}
          initial={pending || data}
          mode={edit?.mode || 'batch'}
          id={edit?.id}
          save={commit}
          close={() => {
            setEdit(undefined);
            setPending(undefined);
          }}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title={t('common.delete')}
          danger
          onCancel={() => ask(false)}
          onConfirm={() => {
            ask(false);
            apply({ ...data, rows: rows.filter((r) => !selectedRows.includes(r)) });
          }}
        >
          {x('remove')} ({selectedRows.length})
        </ConfirmDialog>
      )}
    </>
  );
}
