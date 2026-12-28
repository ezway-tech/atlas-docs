'use client';
import React, { Fragment, useMemo, useState, useRef } from 'react';
import { useReactTable, getCoreRowModel, getSortedRowModel, type SortingState } from '@tanstack/react-table';
import { csvFormatRows, tsvFormatRows, tsvParseRows, csvParseRows } from 'd3-dsv';
import {
  Check,
  Save,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  Upload,
  Download,
  Copy,
  ClipboardPaste,
  BookMarked,
  GripVertical,
  GripHorizontal,
  Merge,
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
import { tableMerges, visibleMerges } from '../lib/smart-merges';
import { Button, Checkbox, IconButton, Input, Textarea } from './ui/controls';
import { Select } from './ui/select';
import { DropdownMenu, MenuItem, MenuSeparator } from './ui/patterns';
import { ConfirmDialog } from './ui/dialog';
import { Tooltip } from './Tooltip';
import { SecretButton } from './SecretManager';
import { useViewState } from './ViewMemory';
import { useLocale } from './LocaleProvider';
import ExpandablePreview from './ExpandablePreview';
import { TableAction } from './TableAction';
import TableLayouts from './TableLayouts';
import TableChart from './TableChart';
import SmartMergeDialog from './SmartMergeDialog';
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
export type TablePosition = { top: number; page: number; left: number };
type Props = {
  resume?: TablePosition;
  sourceLine?: number;
  data: TableData;
  save?: (next: TableData, position: TablePosition) => Promise<void>;
  tables?: TableData[];
  rendered?: React.ReactNode[][];
  external?: boolean;
  documentTable?: boolean;
};
import { tableModes as modes } from '../lib/expandable-table';
const numeric = /^[\p{Sc}]?\s*([+-]?\d+(?:[.,]\d+)?)\s*([\p{L}%\p{Sc}]*)$/u;
const protect = (s: string) => (/^[\s]*[=+@-]/.test(s) && !Number.isFinite(Number(s)) ? "'" + s : s);
function move<T>(items: T[], from: number, to: number) {
  const result = items.slice();
  if (from >= 0 && to >= 0) result.splice(to, 0, ...result.splice(from, 1));
  return result;
}
// Saving a Markdown document remounts every table. Keep only one draft open per document.
const DraftContext = React.createContext<{ active?: string; setActive: React.Dispatch<React.SetStateAction<string | undefined>> } | null>(null);
export function TableDraftScope({ children }: { children: React.ReactNode }) {
  const [active, setActive] = useState<string>();
  return <DraftContext.Provider value={{ active, setActive }}>{children}</DraftContext.Provider>;
}

export default function SmartTable({ sourceLine, data: original, save: write, tables, rendered, external, documentTable, resume }: Props) {
  const scope = React.useContext(DraftContext);
  const owner = React.useId();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<TableData>();
  const data = draft ?? original;
  const save = editing ? write : undefined;
  const setActive = scope?.setActive;
  React.useEffect(() => () => {
    setActive?.(current => current === owner ? undefined : current);
  }, [owner, setActive]);
  const toolbar = useRef<HTMLSpanElement>(null);
  const embed = () => toolbar.current?.closest<HTMLElement>('.source-embed');
  const position = () => ({
    top: embed()?.getBoundingClientRect().top ?? 0,
    page: current,
    left: embed()?.querySelector('.xt-scroll')?.scrollLeft ?? 0,
  });
  // Markdown remounts embedded previews after loading the updated document's view settings.
  React.useLayoutEffect(() => {
    const block = embed();
    const reader = block?.closest<HTMLElement>('.reader');
    if (!resume || !block || !reader) return;
    reader.scrollTop += block.getBoundingClientRect().top - resume.top;
    const scroll = block.querySelector('.xt-scroll');
    if (scroll) scroll.scrollLeft = resume.left;
  }, [resume]);
  const { t, locale, lowerText } = useLocale(),
    x = (key: string) => t('xt.' + key);
  const zoom = usePreviewZoom();
  const [panel, setPanel] = useState(''),
    [query, search] = useState(''),
    [filter, select] = useState('*');
  const [page, setPage] = useState(resume?.page ?? 0),
    [size, setSize] = useViewState('pageSize', 50);
  const [edit, setEdit] = useState<{ mode: Mode; id?: string }>();
  const [merging, setMerging] = useState(false);
  const [inline, start] = useState<{ row: Row; col: Column; value: string }>();
  const [opened, open] = useState<string[]>([]),
    [selected, choose] = useState<string[]>([]);
  const [error, warn] = useState(''),
    [busy, lock] = useState(false),
    [deleting, ask] = useState(false);
  React.useEffect(() => {
    if (!draft && (!inline || inline.value === (inline.row.cells[inline.col.id] || ''))) return;
    const block = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener('beforeunload', block);
    return () => window.removeEventListener('beforeunload', block);
  }, [inline, draft]);
  const [history, remember] = useState<TableData[]>([]);
  const [name, rename] = useState('');
  const clip = useRef<HTMLInputElement>(null);
  const { columns, rows } = data;
  const merges = useMemo(() => tableMerges(data), [data]);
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
  const all = tables?.map(table => table === original ? data : table) ?? [data];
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
  const originalRows = new Map(original.rows.map((r, i) => [r.id, i])),
    originalColumns = new Map(original.columns.map((c, i) => [c.id, i])),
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
    warn('');
    remember(undo ? history.slice(0, -1) : [...history.slice(-9), data]);
    const clean = next.cellMerges || next.headerGroups ? { ...next, ...tableMerges(next) } : next;
    setDraft(next === original ? undefined : clean);
    choose([]);
    start(undefined);
  };
  const apply = (next: TableData, undo = false) => void commit(next, undo).catch((e) => warn(e.message));
  const withCell = (row: Row, col: Column, v: string) => ({
    ...data, rows: rows.map(r => r === row ? { ...r, cells: { ...r.cells, [col.id]: v } } : r),
  });
  const change = (row: Row, col: Column, v: string) => apply(withCell(row, col, v));
  function finish() {
    setActive?.(undefined);
    setEditing(false);
    setDraft(undefined);
    remember([]);
    choose([]);
    start(undefined);
    setPanel('');
    warn('');
  }
  async function saveDraft() {
    if (!save || busy) return;
    const next = inline ? withCell(inline.row, inline.col, inline.value) : data;
    if (!validTable(next)) return warn(x('invalid'));
    lock(true);
    try {
      if (next !== original) await save(next, position());
      finish();
    } catch (error) {
      warn((error as Error).message);
    } finally {
      lock(false);
    }
  }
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
    if (inline?.row === r && inline.col === c) {
      const props = {
        autoFocus: true,
        'aria-label': c.name,
        value: inline.value,
        onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => start({ ...inline, value: e.target.value }),
        onKeyDown: (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
          e.stopPropagation();
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Escape') start(undefined);
          if (e.key === 'Enter' && !(c.type === 'text' && e.shiftKey)) {
            e.preventDefault();
            change(r, c, inline.value);
          }
        },
      };
      return (
        <div className="st-tools" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
          {c.type === 'text' ? <Textarea rows={inline.value.includes('\n') ? 2 : 1} {...props} /> : <Input {...props} />}
          <IconButton label={t('common.apply')} onClick={() => change(r, c, inline.value)}>
            <Check size={15} />
          </IconButton>
          <IconButton label={t('common.cancel')} onClick={() => start(undefined)}>
            <X size={15} />
          </IconButton>
        </div>
      );
    }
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
    const ri = originalRows.get(r.id), ci = originalColumns.get(c.id);
    const content = c.type === 'text' && ri !== undefined && ci !== undefined && original.rows[ri].cells[c.id] === s
      ? rendered?.[ri]?.[ci] ?? v
      : v;
    return c.type === 'text' && /[\r\n]/.test(s) ? <span className="st-multiline">{content}</span> : content;
  }
  function selection(id: string) {
    choose(selected.includes(id) ? selected.filter((k) => k !== id) : [...selected, id]);
  }
  const dragging = useRef<{ axis: 'rows' | 'columns'; id: string } | null>(null);
  const canMoveRows = selectable && !sorting.length;
  function reorder(axis: 'rows' | 'columns', id: string, target: string) {
    if (!selectable || busy || inline || (axis === 'rows' && !canMoveRows)) return;
    const from = data[axis].findIndex(item => item.id === id);
    const to = data[axis].findIndex(item => item.id === target);
    if (from < 0 || to < 0 || from === to) return;
    apply(axis === 'rows'
      ? { ...data, rows: move(rows, from, to) }
      : { ...data, columns: move(columns, from, to) });
  }
  function dropTarget(axis: 'rows' | 'columns', target: string) {
    return {
      onDragOver(e: React.DragEvent) {
        if (dragging.current?.axis === axis) e.preventDefault();
      },
      onDrop(e: React.DragEvent) {
        const source = dragging.current;
        if (source?.axis !== axis) return;
        e.preventDefault();
        dragging.current = null;
        reorder(axis, source.id, target);
      },
    };
  }
  function grip(axis: 'rows' | 'columns', id: string, label: string, items: { id: string }[]) {
    const row = axis === 'rows';
    const Icon = row ? GripVertical : GripHorizontal;
    const hint = t('workspace.tree.dragReorder');
    return (
      <Tooltip content={hint}>
        <IconButton
          size="sm"
          className="st-grip"
          label={hint + ' · ' + label}
          disabled={busy || !!inline}
          draggable={!busy && !inline}
          onDragStart={e => {
            dragging.current = { axis, id };
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('application/x-atlas-' + axis, id);
          }}
          onDragEnd={() => { dragging.current = null; }}
          onKeyDown={e => {
            const keys = row ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight'];
            if (!keys.includes(e.key)) return;
            e.preventDefault();
            e.stopPropagation();
            const next = items[items.findIndex(item => item.id === id) + (e.key === keys[0] ? -1 : 1)];
            if (next) reorder(axis, id, next.id);
          }}
        >
          <Icon size={16} />
        </IconButton>
      </Tooltip>
    );
  }
  const controls = (r: Row) => (
    <div className="xt-actions">
      <Tooltip content={t('common.edit')}>
        <IconButton size="sm" label={t('common.edit') + ' #' + (rowIndex.get(r)! + 1)} className="xt-edit" onClick={() => setEdit({ mode: 'edit', id: r.id })}>
          <Pencil size={15} />
        </IconButton>
      </Tooltip>
      {selectable && (
        <Tooltip content={t('common.delete')}>
          <IconButton size="sm" label={t('common.delete') + ' #' + (rowIndex.get(r)! + 1)} className="xt-delete" onClick={() => setEdit({ mode: 'delete', id: r.id })}>
            <Trash2 size={15} />
          </IconButton>
        </Tooltip>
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
    const { headers, cells } = visibleMerges(
      mode === 'grid' || expand ? merges : { cellMerges: [], headerGroups: [] },
      list.map(row => row.id), cols.map(column => column.id), pin, expand ? opened : [],
    );
    const headerRows = headers.size ? 2 : undefined;
    const leadingCols = Number(canMoveRows) + Number(expand) + Number(selectable);
    const trailingCol = !!save && !expand;
    const heading = (c: Column, rowSpan?: number) => {
      const order = sorting.find(s => s.id === c.id);
      return (
        <th
          key={c.id}
          scope="col"
          rowSpan={rowSpan}
          className={pin === c.id ? 'st-pin' : ''}
          style={columnStyle(c)}
          aria-sort={order ? (order.desc ? 'descending' : 'ascending') : 'none'}
          {...dropTarget('columns', c.id)}
        >
          {selectable && grip('columns', c.id, c.name, cols)}
          {c.type === 'secret' ? c.name : (
            <Button className="xt-sort" onClick={(e) => {
              const prev = e.shiftKey ? sorting.filter(s => s.id !== c.id) : [];
              update({ sorting: order?.desc ? prev : [...prev, { id: c.id, desc: !!order }] });
            }}>
              {c.name}
              {!order ? <ArrowUpDown size={14} /> : order.desc ? <ArrowDown size={14} /> : <ArrowUp size={14} />}
            </Button>
          )}
        </th>
      );
    };
    return (
      <table>
        {headerRows && <>
          {leadingCols > 0 && <colgroup span={leadingCols} />}
          {cols.map(c => {
            const group = headers.get(c.id);
            return !group || group.columns[0] === c.id ? <colgroup key={c.id} span={group?.columns.length} /> : null;
          })}
          {trailingCol && <colgroup />}
        </>}
        <thead className={headerRows ? 'st-grouped-headers' : undefined}>
          <tr>
            {canMoveRows && <th className="st-control" rowSpan={headerRows} aria-label={t('workspace.tree.dragReorder')} />}
            {expand && <th className="st-control" rowSpan={headerRows} aria-label={x('toggle')} />}
            {selectable && (
              <th className="st-select" rowSpan={headerRows}>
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
              const group = headers.get(c.id);
              if (!group) return heading(c, headerRows);
              return group.columns[0] === c.id ? <th key={c.id} className="st-header-group" scope="colgroup" colSpan={group.columns.length}>{group.label}</th> : null;
            })}
            {trailingCol && <th className="st-control" rowSpan={headerRows} aria-label={t('common.edit')} />}
          </tr>
          {headerRows && <tr>{cols.filter(c => headers.has(c.id)).map(c => heading(c))}</tr>}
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
                  {...dropTarget('rows', r.id)}
                  onClick={(e) => {
                    if (expand && !window.getSelection()?.toString() && !(e.target as Element).closest('input,a,button,label')) flip();
                  }}
                >
                  {canMoveRows && (
                    <td className="st-control st-row-grip">
                      {grip('rows', r.id, '#' + (rowIndex.get(r)! + 1), list)}
                    </td>
                  )}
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
                  {cols.map((c) => {
                    const span = cells.get(r.id)?.get(c.id);
                    if (span && (span.rows[0] !== r.id || span.columns[0] !== c.id)) return null;
                    return (
                      <td
                        key={c.id}
                        rowSpan={span && span.rows.length > 1 ? span.rows.length : undefined}
                        colSpan={span && span.columns.length > 1 ? span.columns.length : undefined}
                        className={pin === c.id ? 'st-pin' : ''}
                        data-type={c.type}
                        data-align={c.align}
                        style={columnStyle(c)}
                        tabIndex={save ? 0 : undefined}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && e.target === e.currentTarget) {
                            e.preventDefault();
                            begin(r, c);
                          }
                        }}
                        onDoubleClick={() => begin(r, c)}
                      >
                        {cell(r, c)}
                      </td>
                    );
                  })}
                  {save && !expand && (
                    <td className="st-control">
                      <Tooltip content={t('common.edit')}>
                      <IconButton
                        label={t('common.edit') + ' #' + (rowIndex.get(r)! + 1)}
                        onClick={() => setEdit({ mode: 'edit', id: r.id })}
                      >
                        <Pencil size={14} />
                      </IconButton>
                      </Tooltip>
                    </td>
                  )}
                </tr>
                {expand && isOpen && (
                  <tr>
                    <td className="xt-detail" colSpan={cols.length + 1 + Number(selectable) + Number(canMoveRows)}>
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
    </>
  );
  const endActions = (
    <span className="st-end-actions" ref={node => { if (node?.closest('.source-embed')) toolbar.current = node; }}>
      {save && history.length > 0 && (
        <Tooltip content={t('imageEditor.undo')}>
          <IconButton label={t('imageEditor.undo')} disabled={busy || !!inline} onClick={() => apply(history.at(-1)!, true)}>
            <Undo2 size={16} />
          </IconButton>
        </Tooltip>
      )}
      {write && (editing ? (
        <>
          <Button size="sm" variant="ghost" disabled={busy} onClick={finish}>{t('common.cancel')}</Button>
          <Button size="sm" variant="primary" disabled={busy} onClick={saveDraft}>
            <Save size={15} />{t('common.save')}
          </Button>
        </>
      ) : (
        <Tooltip content={x('editTable')}>
          <IconButton label={x('editTable')} disabled={!!scope?.active} onClick={() => {
            setActive?.(owner);
            setEditing(true);
          }}>
            <Pencil size={16} />
          </IconButton>
        </Tooltip>
      ))}
    </span>
  );
  const view = (
    <div
      className="xt st"
      aria-busy={busy}
      inert={busy}
      onPaste={(e) => {
        if (selectable && !(e.target as Element).closest('input,textarea')) {
          e.preventDefault();
          addRows(e.clipboardData.getData('text/plain'), 'tsv', true);
        }
      }}
    >
      <div className="st-toolbar">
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
        <div className="preview-header-actions st-table-actions">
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
          {selectable && (
            <Tooltip content={x('config')}>
              <IconButton label={x('config')} aria-haspopup="dialog" onClick={() => setEdit({ mode: 'config' })}>
                <Settings2 size={16} />
              </IconButton>
            </Tooltip>
          )}
          {selectable && documentTable && (
            <Tooltip content={x('mergeCells')}>
              <IconButton label={x('mergeCells')} aria-haspopup="dialog" disabled={!!inline} onClick={() => setMerging(true)}>
                <Merge size={16} />
              </IconButton>
            </Tooltip>
          )}
          <DropdownMenu align="end" trigger={
            <IconButton label={x('more')}><Ellipsis size={17} /></IconButton>
          }>
            <MenuItem onSelect={() => navigator.clipboard.writeText(tsvFormatRows(exportRows())).catch(e => warn(e.message))}>
              <Copy size={16} />{x('copy')}
            </MenuItem>
            {selectable && (
              <MenuItem onSelect={() => navigator.clipboard.readText().then(s => addRows(s, 'tsv', true)).catch(e => warn(e.message))}>
                <ClipboardPaste size={16} />{x('paste')}
              </MenuItem>
            )}
            <MenuItem onSelect={download}><Download size={16} />{x('export')} CSV</MenuItem>
            {selectable && (
              <MenuItem onSelect={() => clip.current?.click()}><Upload size={16} />{x('import')} CSV / TSV</MenuItem>
            )}
            <MenuSeparator />
            <MenuItem onSelect={() => toggle('views')}><BookMarked size={16} />{x('views')}</MenuItem>
          </DropdownMenu>
          {selectable && (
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
          )}
        </div>
      </div>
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
      {panel === 'views' && (
        <div className="st-panel">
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
            <IconButton label={t('common.close')} onClick={() => setPanel('')}>
              <X size={15} />
            </IconButton>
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
          <Tooltip content={t('common.delete')}>
            <IconButton size="sm" label={t('common.delete')} className="xt-delete" onClick={() => ask(true)}>
              <Trash2 size={15} />
            </IconButton>
          </Tooltip>
          <Button onClick={() => choose([])}>{t('common.cancel')}</Button>
        </div>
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
      {sorted.length > 25 &&
        ['grid', 'expandable', 'matrix', 'gallery', 'transpose', 'record'].includes(mode) && (
          <div className="st-tools st-pager">
            <label>
              {x('pageSize')}
              <Select
                label={x('pageSize')}
                value={String(size)}
                options={[25, 50, 100, 500].map(n => ({ label: String(n), value: String(n) }))}
                onValueChange={v => { setPage(0); setSize(+v); }}
              />
            </label>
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
          draft
          save={commit}
          close={() => {
            setEdit(undefined);
            setPending(undefined);
          }}
        />
      )}
      {save && merging && <SmartMergeDialog data={data} apply={apply} close={() => setMerging(false)} />}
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
