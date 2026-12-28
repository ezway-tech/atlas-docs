'use client';

import { useRef, useState } from 'react';
import { Merge, Split } from 'lucide-react';
import type { TableData } from '../lib/expandable-table';
import { overlapsMerge, sharesIds, tableMerges } from '../lib/smart-merges';
import { useLocale } from './LocaleProvider';
import { Button, Field, Input } from './ui/controls';
import { Dialog } from './ui/dialog';
import { Tabs } from './ui/patterns';
import { Select } from './ui/select';
import { UtilityHeader } from './ui/utility-header';

type Option = { value: string; label: string };

function range(options: Option[], first: string, last: string) {
  const start = options.findIndex(option => option.value === first);
  const end = last ? options.findIndex(option => option.value === last) : start;
  return start < 0 || end < 0 ? [] : options.slice(Math.min(start, end), Math.max(start, end) + 1).map(option => option.value);
}

export default function SmartMergeDialog({ data, apply, close }: {
  data: TableData;
  apply: (next: TableData) => void;
  close: () => void;
}) {
  const { t } = useLocale();
  const x = (key: string) => t('xt.' + key);
  const [tab, setTab] = useState('cells');
  const [firstRow, setFirstRow] = useState('');
  const [lastRow, setLastRow] = useState('');
  const [firstColumn, setFirstColumn] = useState('');
  const [lastColumn, setLastColumn] = useState('');
  const [groupLabel, setGroupLabel] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const firstField = useRef<HTMLButtonElement>(null);
  const { cellMerges, headerGroups } = tableMerges(data);
  const headingTab = tab === 'headers';
  const columns = data.columns.map(column => ({ value: column.id, label: column.name }));
  const firstText = data.columns.find(column => column.type === 'text');
  const rows = data.rows.map((row, i) => {
    const text = firstText ? (row.cells[firstText.id] || '').trim().replace(/\s+/g, ' ') : '';
    return { value: row.id, label: `#${i + 1}${text && !text.includes('[[secret:') ? ' · ' + (text.length > 48 ? text.slice(0, 47) + '…' : text) : ''}` };
  });
  const selectedColumns = range(columns, firstColumn, lastColumn);
  const selectedRows = range(rows, firstRow, lastRow);
  const merge = { rows: selectedRows, columns: selectedColumns };
  const overlap = headingTab
    ? headerGroups.some(group => sharesIds(group.columns, selectedColumns))
    : cellMerges.some(other => overlapsMerge(merge, other));
  const valid = headingTab
    ? selectedColumns.length > 1 && !!groupLabel.trim()
    : selectedRows.length * selectedColumns.length > 1;
  const labels = (options: Option[], ids: string[]) => {
    const label = (id: string) => options.find(option => option.value === id)?.label;
    return ids.length === 1 ? label(ids[0]) : `${label(ids[0])} – ${label(ids.at(-1)!)}`;
  };
  function add() {
    if (!valid || overlap) return;
    apply(headingTab
      ? { ...data, headerGroups: [...headerGroups, { label: groupLabel.trim(), columns: selectedColumns }] }
      : { ...data, cellMerges: [...cellMerges, merge] });
    setFirstRow('');
    setLastRow('');
    setFirstColumn('');
    setLastColumn('');
    setGroupLabel('');
    firstField.current?.focus();
  }
  const panel = (headers: boolean) => (
    <div className="st-merge-panel">
      {!headers && <p className="utility-note">{x('mergePreserves')}</p>}
      <div className="st-merge-fields">
        {!headers && <>
          <Field label={x('mergeFirstRow')}>
            <Select ref={firstField} label={x('mergeFirstRow')} value={firstRow} options={rows} onValueChange={setFirstRow} disabled={!rows.length} />
          </Field>
          <Field label={x('mergeLastRow')}>
            <Select label={x('mergeLastRow')} value={lastRow || firstRow} options={rows} onValueChange={setLastRow} disabled={!rows.length} />
          </Field>
        </>}
        <Field label={x('mergeFirstColumn')}>
          <Select ref={headers ? firstField : undefined} label={x('mergeFirstColumn')} value={firstColumn} options={columns} onValueChange={setFirstColumn} />
        </Field>
        <Field label={x('mergeLastColumn')}>
          <Select label={x('mergeLastColumn')} value={lastColumn || firstColumn} options={columns} onValueChange={setLastColumn} />
        </Field>
      </div>
      {headers && <Field label={x('mergeHeaderLabel')}>
        <Input value={groupLabel} onChange={event => setGroupLabel(event.target.value)} />
      </Field>}
      {overlap && <p role="status" className="utility-note">{x('mergeOverlap')}</p>}
      <ul className="st-merge-list">
        {headers ? headerGroups.map(group => (
          <li key={group.columns[0]}>
            <span><strong>{group.label}</strong> · {labels(columns, group.columns)}</span>
            <Button size="sm" variant="secondary" onClick={() => {
              apply({ ...data, headerGroups: headerGroups.filter(other => other !== group) });
              firstField.current?.focus();
            }}><Split size={15} />{x('splitCells')}</Button>
          </li>
        )) : cellMerges.map(other => (
          <li key={other.rows[0] + ':' + other.columns[0]}>
            <span>{labels(rows, other.rows)} · {labels(columns, other.columns)}</span>
            <Button size="sm" variant="secondary" onClick={() => {
              apply({ ...data, cellMerges: cellMerges.filter(item => item !== other) });
              (firstField.current?.disabled ? heading.current : firstField.current)?.focus();
            }}><Split size={15} />{x('splitCells')}</Button>
          </li>
        ))}
      </ul>
    </div>
  );
  return (
    <Dialog title={x('mergeCells')} initialFocus={heading} onOpenChange={open => { if (!open) close(); }}>
      <div className="modal utility-modal utility-tabbed">
        <UtilityHeader icon={Merge} title={x('mergeCells')} headingRef={heading} onClose={close} />
        <Tabs label={x('mergeCells')} className="utility-tabs" value={tab} onValueChange={value => {
          setTab(value);
          setFirstColumn('');
          setLastColumn('');
        }} items={[
          { value: 'cells', label: x('mergeBody'), content: panel(false) },
          { value: 'headers', label: x('mergeHeaders'), content: panel(true) },
        ]} />
        <footer className="utility-footer">
          <Button variant="ghost" onClick={close}>{t('common.done')}</Button>
          <Button variant="primary" disabled={!valid || overlap} onClick={add}>
            <Merge size={16} />{x(headingTab ? 'mergeHeaders' : 'mergeCells')}
          </Button>
        </footer>
      </div>
    </Dialog>
  );
}
