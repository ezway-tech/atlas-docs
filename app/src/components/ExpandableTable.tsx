'use client';
import { Fragment, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ArrowUp,
  ArrowDown,
  Pencil,
  Plus,
  Settings2,
  Trash2,
  Table2,
  KeyRound,
  Check,
  Search,
  ArrowUpDown,
  X,
} from 'lucide-react';
import { useLocale } from './LocaleProvider';
import { Button, Input, Textarea, IconButton, Field } from './ui/controls';
import { UtilityHeader } from './ui/utility-header';
import { Dialog, ConfirmDialog } from './ui/dialog';
import { Tooltip } from './Tooltip';
import { Select } from './ui/select';
import { SecretButton, openSecrets } from './SecretManager';
import ExpandablePreview from './ExpandablePreview';
import { types, validTable, type TableData, type Row, type Column } from '../lib/expandable-table';
import './expandable-table.css';

type Save = (data: TableData) => Promise<void>;
const uid = () => crypto.randomUUID();
const newRow = (): Row => ({ id: uid(), cells: {} });
function useLabels() {
  const { t } = useLocale();
  return (key: string) => t('xt.' + key);
}

export function InsertTable({ insert }: { insert: Save }) {
  const x = useLabels();
  const [data, set] = useState<TableData>();
  return (
    <>
      <Tooltip content={x('title')}>
        <IconButton
          label={x('title')}
          onClick={() =>
            set({
              title: x('title'),
              columns: [
                { id: uid(), name: x('name'), type: 'text', detail: false },
                { id: uid(), name: x('notes'), type: 'notes', detail: true },
              ],
              rows: [],
            })
          }
        >
          <Table2 size={17} />
        </IconButton>
      </Tooltip>
      {data && <Editor initial={data} mode="config" save={insert} close={() => set(undefined)} />}
    </>
  );
}

type Mode = 'config' | 'batch' | 'add' | 'edit' | 'delete';
function Editor({
  initial,
  mode,
  id,
  save,
  close,
}: {
  initial: TableData;
  mode: Mode;
  id?: string;
  save: Save;
  close: () => void;
}) {
  const { t } = useLocale(),
    x = useLabels();
  const [data, set] = useState(() =>
    mode === 'add' ? { ...initial, rows: [...initial.rows, newRow()] } : initial,
  );
  const { rows, columns } = data;
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [confirm, ask] = useState<{ discard?: boolean; run: () => void }>();
  const heading = useRef<HTMLHeadingElement>(null);
  const body = useRef<HTMLDivElement>(null);
  function addRow() {
    set({ ...data, rows: [...rows, newRow()] });
    requestAnimationFrame(() => {
      const last = body.current?.querySelector('.xt-record:last-child');
      last?.scrollIntoView({ block: 'nearest' });
      last?.querySelector<HTMLElement>('.xt-cell :is(input,textarea,button)')?.focus();
    });
  }
  const dirty = data !== initial;
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const cancel = () => (dirty ? ask({ discard: true, run: close }) : close());
  const commit = async (next: TableData) => {
    if (!validTable(next)) {
      setError(x('invalid'));
      return;
    }
    setBusy(true);
    try {
      await save(next);
      close();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  const remove = (id: string) => ({ ...data, rows: rows.filter((r) => r.id !== id) });
  const patch = (c: Column, values: Partial<Column>) =>
    set({ ...data, columns: columns.map((col) => (col === c ? { ...col, ...values } : col)) });
  function move(index: number, delta: number) {
    const next = columns.slice();
    next.splice(index + delta, 0, ...next.splice(index, 1));
    set({ ...data, columns: next });
  }
  function drop(c: Column) {
    set({
      ...data,
      columns: columns.filter((col) => col !== c),
      rows: rows.map((r) => {
        const cells = { ...r.cells };
        delete cells[c.id];
        return { ...r, cells };
      }),
    });
  }
  function input(row: Row, c: Column) {
    const value = row.cells[c.id] || '';
    const change = (v: string) =>
      set((prev) => ({
        ...prev,
        rows: prev.rows.map((r) => (r.id === row.id ? { ...r, cells: { ...r.cells, [c.id]: v } } : r)),
      }));
    const props = {
      value,
      'aria-label': c.name,
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => change(e.target.value),
    };
    if (c.type === 'secret')
      return (
        <div className="xt-secret">
          <Button className="xt-secret-trigger" onClick={() => openSecrets({ insert: change })}>
            {value ? <Check size={15} /> : <KeyRound size={15} />}
            {x('choose')}
          </Button>
          {value && (
            <Tooltip content={x('clear')}>
              <IconButton label={x('clear')} onClick={() => change('')}>
                <X size={16} />
              </IconButton>
            </Tooltip>
          )}
        </div>
      );
    return c.type === 'notes' ? (
      <Textarea rows={2} {...props} />
    ) : (
      <Input
        {...props}
        type={c.type === 'url' ? 'url' : 'text'}
        inputMode={c.type === 'number' ? 'decimal' : undefined}
      />
    );
  }
  const title = mode === 'edit' || mode === 'delete' ? t('common.' + mode) : x(mode);
  const shown = mode === 'batch' ? rows : mode === 'add' ? rows.slice(-1) : rows.filter((r) => r.id === id);
  return (
    <Dialog title={title} busy={busy} onOpenChange={cancel} priority={400} initialFocus={heading}>
      <div
        className={`modal utility-modal xt-editor${mode === 'delete' ? ' utility-compact' : ''}`}
        data-ui-block-shortcuts=""
      >
        <UtilityHeader
          headingRef={heading}
          icon={Table2}
          title={`${title} · ${initial.title}`}
          busy={busy}
          onClose={cancel}
        />
        <div className="xt-body" ref={body}>
          <fieldset disabled={busy} className="xt-fields">
            {mode === 'delete' ? (
              x('remove')
            ) : mode === 'config' ? (
              <>
                <Field label={x('title')}>
                  <Input value={data.title} onChange={(e) => set({ ...data, title: e.target.value })} />
                </Field>
                {columns.map((c, i) => (
                  <div className="xt-column" key={c.id}>
                    <Input
                      aria-label={x('name')}
                      value={c.name}
                      onChange={(e) => patch(c, { name: e.target.value })}
                    />
                    <Select
                      label={x('type')}
                      value={c.type}
                      options={types.map((value) => ({ value, label: x(value) }))}
                      disabled={busy || rows.some((r) => !!r.cells[c.id])}
                      onValueChange={(type) => patch(c, { type: type as Column['type'] })}
                    />
                    <Select
                      disabled={busy}
                      label={x('detail')}
                      value={c.detail ? 'detail' : 'main'}
                      options={['main', 'detail'].map((value) => ({ value, label: x(value) }))}
                      onValueChange={(v) => patch(c, { detail: v === 'detail' })}
                    />
                    <div className="xt-tools">
                      <IconButton label={x('up')} disabled={!i} onClick={() => move(i, -1)}>
                        <ArrowUp size={16} />
                      </IconButton>
                      <IconButton
                        label={x('down')}
                        disabled={i === columns.length - 1}
                        onClick={() => move(i, 1)}
                      >
                        <ArrowDown size={16} />
                      </IconButton>
                      <IconButton
                        label={t('common.delete')}
                        disabled={columns.length === 1}
                        onClick={() => ask({ run: () => drop(c) })}
                      >
                        <Trash2 size={16} />
                      </IconButton>
                    </div>
                  </div>
                ))}
                <Button
                  variant="secondary"
                  onClick={() =>
                    set({
                      ...data,
                      columns: [...columns, { name: '', id: uid(), type: 'text', detail: true }],
                    })
                  }
                >
                  <Plus size={15} />
                  {x('column')}
                </Button>
              </>
            ) : (
              <>
                {shown.map((row, i) => (
                  <div className="xt-record" key={row.id}>
                    {mode === 'batch' && (
                      <div className="xt-row-heading">
                        <strong>#{i + 1}</strong>
                        <Tooltip content={t('common.delete')}>
                          <IconButton
                            label={t('common.delete')}
                            onClick={() => ask({ run: () => set(remove(row.id)) })}
                          >
                            <Trash2 size={16} />
                          </IconButton>
                        </Tooltip>
                      </div>
                    )}
                    {columns.map((c) => (
                      <div className="xt-cell" data-type={c.type} key={c.id}>
                        <span>{c.name}</span>
                        {input(row, c)}
                      </div>
                    ))}
                  </div>
                ))}
                {mode === 'batch' && !shown.length && <p>{x('empty')}</p>}
              </>
            )}
          </fieldset>
        </div>
        {error && <div role="alert">{error}</div>}
        <footer className="utility-footer">
          {mode === 'batch' && (
            <Button className="xt-add" variant="secondary" disabled={busy} onClick={addRow}>
              <Plus size={15} />
              {x('add')}
            </Button>
          )}
          <Button variant="ghost" disabled={busy} onClick={cancel}>
            {t('common.cancel')}
          </Button>
          <Button
            variant={mode === 'delete' ? 'danger' : 'primary'}
            disabled={busy}
            onClick={() => commit(mode === 'delete' ? remove(id!) : data)}
          >
            {t(mode === 'delete' ? 'common.delete' : 'common.save')}
          </Button>
        </footer>
        {confirm && (
          <ConfirmDialog
            title={confirm.discard ? t('dialogs.discardEdit.title') : t('common.delete')}
            danger
            onCancel={() => ask(undefined)}
            onConfirm={() => {
              ask(undefined);
              confirm.run();
            }}
          >
            {confirm.discard ? t('dialogs.discardEdit.body') : x('remove')}
          </ConfirmDialog>
        )}
      </div>
    </Dialog>
  );
}

function display(row: Row, c: Column) {
  const value = row.cells[c.id];
  if (!value) return '—';
  if (c.type === 'secret') return <SecretButton reference={value.slice(9, -2)} />;
  if (c.type === 'url')
    return (
      <a target="_blank" rel="noreferrer" href={value}>
        {value}
      </a>
    );
  return value;
}

export default function ExpandableTable({ data, save }: { data: TableData; save?: Save }) {
  const x = useLabels(),
    { t, lowerText, compareText } = useLocale();
  const [edit, setEdit] = useState<{ mode: Mode; id?: string }>();
  const [opened, setOpened] = useState<string[]>([]);
  const [query, search] = useState(''),
    [filter, setFilter] = useState('*');
  const [sort, order] = useState({ key: '', dir: 1 });
  const main = data.columns.filter((c) => !c.detail),
    details = data.columns.filter((c) => c.detail);
  const fields = data.columns.filter((c) => c.type !== 'secret');
  const needle = lowerText(query.trim());
  const rows = data.rows.filter(
    (r) =>
      !needle ||
      fields.some(
        (c) => (filter === '*' || filter === c.id) && lowerText(r.cells[c.id] || '').includes(needle),
      ),
  );
  const sorted = fields.find((c) => c.id === sort.key);
  if (sorted)
    rows.sort((a, b) => {
      const l = a.cells[sorted.id] || '',
        r = b.cells[sorted.id] || '';
      return sort.dir * (sorted.type === 'number' ? Number(l) - Number(r) : compareText(l, r));
    });
  const toggle = (id: string) =>
    setOpened((prev) => (prev.includes(id) ? prev.filter((k) => k !== id) : [...prev, id]));
  const actions = save && (
    <>
      <Button className="preview-action-btn" onClick={() => setEdit({ mode: 'add' })}>
        <Plus size={15} />
        {x('add')}
      </Button>
      <Button className="preview-action-btn" onClick={() => setEdit({ mode: 'batch' })}>
        <Pencil size={15} />
        {x('batch')}
      </Button>
      <Tooltip content={x('config')}>
        <IconButton label={x('config')} onClick={() => setEdit({ mode: 'config' })}>
          <Settings2 size={16} />
        </IconButton>
      </Tooltip>
    </>
  );
  return (
    <>
      <ExpandablePreview title={data.title} actions={actions} inlineResizable pauseInline>
        {() => (
          <div className="xt">
            <div className="xt-toolbar">
              <div className="xt-search">
                <Search size={16} aria-hidden="true" />
                <Input
                  type="search"
                  aria-label={t('common.search')}
                  placeholder={t('common.search')}
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
              </div>
              <Select
                label={x('all')}
                value={filter}
                options={[
                  { value: '*', label: x('all') },
                  ...fields.map((c) => ({ value: c.id, label: c.name })),
                ]}
                onValueChange={setFilter}
              />
              <small>
                {rows.length} / {data.rows.length}
              </small>
            </div>
            <div className="xt-scroll">
              <table>
                <thead>
                  <tr>
                    <th aria-label={x('toggle')} />
                    {main.map((c) => (
                      <th
                        key={c.id}
                        aria-sort={sort.key === c.id ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}
                      >
                        {c.type === 'secret' ? (
                          c.name
                        ) : (
                          <Button
                            className="xt-sort"
                            onClick={() =>
                              order(
                                sort.key !== c.id
                                  ? { key: c.id, dir: 1 }
                                  : sort.dir === 1
                                    ? { key: c.id, dir: -1 }
                                    : { key: '', dir: 1 },
                              )
                            }
                          >
                            {c.name}
                            {sort.key !== c.id ? (
                              <ArrowUpDown size={14} />
                            ) : sort.dir === 1 ? (
                              <ArrowUp size={14} />
                            ) : (
                              <ArrowDown size={14} />
                            )}
                          </Button>
                        )}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const open = opened.includes(r.id);
                    return (
                      <Fragment key={r.id}>
                        <tr
                          className="xt-summary"
                          data-open={open}
                          onClick={(e) => {
                            if (!(e.target as Element).closest('a,button')) toggle(r.id);
                          }}
                        >
                          <td>
                            <IconButton label={x('toggle')} aria-expanded={open} onClick={() => toggle(r.id)}>
                              {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                            </IconButton>
                          </td>
                          {main.map((c) => (
                            <td key={c.id}>{display(r, c)}</td>
                          ))}
                        </tr>
                        {open && (
                          <tr>
                            <td className="xt-detail" colSpan={main.length + 1}>
                              <dl>
                                {details.map((c) => (
                                  <Fragment key={c.id}>
                                    <dt>{c.name}</dt>
                                    <dd>{display(r, c)}</dd>
                                  </Fragment>
                                ))}
                              </dl>
                              {save && (
                                <div className="xt-actions">
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="xt-edit"
                                    onClick={() => setEdit({ mode: 'edit', id: r.id })}
                                  >
                                    <Pencil size={14} />
                                    {t('common.edit')}
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="xt-delete"
                                    onClick={() => setEdit({ mode: 'delete', id: r.id })}
                                  >
                                    <Trash2 size={14} />
                                    {t('common.delete')}
                                  </Button>
                                </div>
                              )}
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {!rows.length && <p>{x('empty')}</p>}
          </div>
        )}
      </ExpandablePreview>
      {edit && save && <Editor initial={data} {...edit} save={save} close={() => setEdit(undefined)} />}
    </>
  );
}
