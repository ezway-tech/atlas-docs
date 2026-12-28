'use client';
import { useEffect, useRef, useState } from 'react';
import { ArrowUp, ArrowDown, Plus, Copy, Trash2, Table2, KeyRound, Check, X } from 'lucide-react';
import { useLocale } from './LocaleProvider';
import { Button, Checkbox, Input, Textarea, IconButton, Field } from './ui/controls';
import { UtilityHeader } from './ui/utility-header';
import { Dialog, ConfirmDialog } from './ui/dialog';
import { Tooltip } from './Tooltip';
import { Select } from './ui/select';
import { openSecrets } from './SecretManager';

import { newId as uid } from '../lib/smart-codec.mjs';
import {
  tableModes,
  types,
  validTable,
  type TableData,
  type Row,
  type Column,
} from '../lib/expandable-table';

type Save = (data: TableData) => Promise<void>;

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
      <Tooltip content="Smart Table">
        <IconButton
          label="Smart Table"
          onClick={() =>
            set({
              title: 'Smart Table',
              mode: 'grid',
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

export type Mode = 'config' | 'batch' | 'add' | 'edit' | 'delete';
export function Editor({
  draft = false,
  tables = [],
  initial,
  mode,
  id,
  save,
  close,
}: {
  draft?: boolean;
  tables?: TableData[];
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
    if (c.type === 'checkbox')
      return (
        <Checkbox
          aria-label={c.name}
          checked={value === 'true'}
          onChange={(e) => change(String(e.target.checked))}
        />
      );
    if (c.type === 'relation') {
      const target = tables.find((t) => t.id === c.options || t.title === c.options);
      if (target)
        return (
          <Select
            label={c.name}
            value={value || '*'}
            options={[
              { value: '*', label: '—' },
              ...target.rows.map((r) => ({
                value: r.id,
                label: target.columns[0].type === 'secret' ? r.id : r.cells[target.columns[0].id] || r.id,
              })),
            ]}
            onValueChange={(v) => change(v === '*' ? '' : v)}
          />
        );
    }
    const options = Array.from(
      new Set(
        c.options
          ?.split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    );
    if (options.length && ['select', 'status', 'tag'].includes(c.type))
      return (
        <Select
          label={c.name}
          value={value || '*'}
          options={[
            { value: '*', label: '—' },
            ...options.filter((v) => v !== '*').map((v) => ({ value: v, label: v })),
          ]}
          onValueChange={(v) => change(v === '*' ? '' : v)}
        />
      );
    if (options.length && c.type === 'multi')
      return (
        <div className="xt-options">
          {options.map((v) => (
            <label key={v}>
              <Checkbox
                checked={value.split(',').includes(v)}
                onChange={(e) =>
                  change(
                    e.target.checked
                      ? [value, v].filter(Boolean).join(',')
                      : value
                          .split(',')
                          .filter((s) => s !== v)
                          .join(','),
                  )
                }
              />
              {v}
            </label>
          ))}
        </div>
      );
    return c.type === 'notes' || c.type === 'text' ? (
      <Textarea rows={c.type === 'notes' || value.includes('\n') ? 2 : 1} {...props} />
    ) : (
      <Input
        {...props}
        type={
          c.type === 'datetime'
            ? 'datetime-local'
            : ['date', 'url', 'email'].includes(c.type)
              ? c.type
              : 'text'
        }
        placeholder={c.type === 'formula' ? '=SUM(A1:A3)' : undefined}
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
          title={mode === 'config' ? title : `${title} · ${initial.title}`}
          busy={busy}
          onClose={cancel}
        />
        <div className="xt-body" ref={body}>
          <fieldset disabled={busy} className="xt-fields">
            {mode === 'delete' ? (
              x('remove')
            ) : mode === 'config' ? (
              <>
                <div className="xt-general">
                  <Field label="Smart Table">
                    <Input value={data.title} onChange={(e) => set({ ...data, title: e.target.value })} />
                  </Field>
                  <Field label={t('view.mode')}>
                    <Select
                      label={t('view.mode')}
                      value={data.mode || 'grid'}
                      options={tableModes.map((value) => ({
                        value,
                        label:
                          value === 'chart'
                            ? t('chart.title')
                            : ['grid', 'record', 'transpose'].includes(value)
                              ? t('view.' + value)
                              : x(value),
                      }))}
                      onValueChange={(v) => set({ ...data, mode: v })}
                    />
                  </Field>
                </div>
                <div className="xt-column-heading" aria-hidden="true">
                  <span>{x('name')}</span>
                  <span>{x('type')}</span>
                  <span>{x('main')} / {x('detail')}</span>
                </div>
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
                      disabled={busy || (c.type === 'secret' && rows.some((r) => !!r.cells[c.id]))}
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
                      <Tooltip content={x('duplicate')}>
                        <IconButton
                          label={x('duplicate')}
                          onClick={() => {
                            const id = uid();
                            set({
                              ...data,
                              columns: [...columns, { ...c, id, name: c.name + ' (2)' }],
                              rows: rows.map((r) => ({
                                ...r,
                                cells: { ...r.cells, [id]: r.cells[c.id] || '' },
                              })),
                            });
                          }}
                        >
                          <Copy size={15} />
                        </IconButton>
                      </Tooltip>
                      <Tooltip content={x('up')}>
                        <IconButton label={x('up')} disabled={!i} onClick={() => move(i, -1)}>
                          <ArrowUp size={16} />
                        </IconButton>
                      </Tooltip>
                      <Tooltip content={x('down')}>
                        <IconButton
                          label={x('down')}
                          disabled={i === columns.length - 1}
                          onClick={() => move(i, 1)}
                        >
                          <ArrowDown size={16} />
                        </IconButton>
                      </Tooltip>
                      <Tooltip content={t('common.delete')}>
                        <IconButton
                          label={t('common.delete')}
                          disabled={columns.length === 1}
                          onClick={() => ask({ run: () => drop(c) })}
                        >
                          <Trash2 size={16} />
                        </IconButton>
                      </Tooltip>
                    </div>
                    {['status', 'select', 'tag', 'multi', 'relation', 'currency'].includes(c.type) && (
                      <Input
                        className="xt-column-options"
                        aria-label={x('options')}
                        placeholder={
                          c.type === 'relation'
                            ? 'Table ID / name'
                            : c.type === 'currency'
                              ? 'USD, VND, EUR …'
                              : 'A, B, C'
                        }
                        value={c.options || ''}
                        onChange={(e) => patch(c, { options: e.target.value })}
                      />
                    )}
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
            {t(mode === 'delete' ? 'common.delete' : draft ? 'common.apply' : 'common.save')}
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
