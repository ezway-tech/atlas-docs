'use client';
import React, { useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { Button, Input, IconButton } from './ui/controls';
import { Select } from './ui/select';
import { Collapsible } from './ui/patterns';
import { useLocale } from './LocaleProvider';
import type { Column, Row } from '../lib/expandable-table';
type Props = {
  sourceLine:(r:Row)=>number|undefined;
  mode: string;
  rows: Row[];
  columns: Column[];
  fields: Column[];
  options: Record<string, string>;
  update: (v: Record<string, string>) => void;
  value: (r: Row, c: Column) => string;
  cell: (r: Row, c: Column) => React.ReactNode;
  edit?: (r: Row) => void;
  change?: (r: Row, c: Column, v: string) => void;
  grid: (rows: Row[]) => React.ReactNode;
};
export default function TableLayouts({
  sourceLine,
  mode,
  rows,
  columns,
  fields,
  options,
  update,
  value,
  cell,
  edit,
  change,
  grid,
}: Props) {
  const { t, locale } = useLocale(),
    x = (s: string) => t('xt.' + s);
  const [fold, setFold] = useState<string[]>([]),
    [source, show] = useState<string[]>([]);
  const [date, setDate] = useState(''),
    [period, setPeriod] = useState('month');
  const pick = (k: string, def: number) =>
    fields.find((c) => c.id === options[k]) || fields[def] || fields[0];
  const selector = (k: string, c: Column) => (
    <label>
      {x(k)}
      <Select
        label={x(k)}
        value={c.id}
        options={fields.map((f) => ({ label: f.name, value: f.id }))}
        onValueChange={(v) => update({ ...options, [k]: v })}
      />
    </label>
  );
  if (!fields.length) return <p>{x('empty')}</p>;
  const title = fields[0],
    group = pick(
      'group',
      fields.findIndex((c) => c.type === 'status') < 0 ? 1 : fields.findIndex((c) => c.type === 'status'),
    ),
    metric = pick(
      'value',
      Math.max(
        0,
        fields.findIndex((c) => ['number', 'currency', 'formula'].includes(c.type)),
      ),
    ),
    other = pick('parent', 2);
  const aggregate = options.aggregate || 'COUNT';
  const agg = (
    <Select
      label={x('aggregate')}
      value={aggregate}
      options={['COUNT', 'SUM', 'AVERAGE', 'MIN', 'MAX'].map((value) => ({ value, label: value }))}
      onValueChange={(v) => update({ ...options, aggregate: v })}
    />
  );
  function compute(items: Row[]) {
    if (aggregate === 'COUNT') return items.length;
    const nums = items
      .map((r) => value(r, metric))
      .filter((s) => s.trim())
      .map(Number)
      .filter(Number.isFinite);
    if (!nums.length) return '—';
    const sum = nums.reduce((a, b) => a + b, 0);
    return aggregate === 'SUM'
      ? sum
      : aggregate === 'AVERAGE'
        ? +(sum / nums.length).toFixed(3)
        : nums.reduce((a, b) => (aggregate === 'MAX' ? Math.max(a, b) : Math.min(a, b)));
  }
  const card = (r: Row) => (
    <section
      className="st-card"
      key={r.id} data-source-line={sourceLine(r)}
      draggable={!!change && mode === 'kanban'}
      onDragStart={(e) => e.dataTransfer.setData('application/x-atlas-row', r.id)}
    >
      {columns.map((c) => (
        <div key={c.id}>
          <small>{c.name}</small>
          <div>{cell(r, c)}</div>
        </div>
      ))}
      {edit && (
        <Button size="sm" onClick={() => edit(r)}>
          {t('common.edit')}
        </Button>
      )}
    </section>
  );
  if (mode === 'gallery') return <div className="st-gallery">{rows.map(card)}</div>;
  if (mode === 'record')
    return (
      <div className="st-record record-list">
        {rows.map((r) => (
          <section key={r.id} data-source-line={sourceLine(r)} className="st-card">
            <dl>
              {columns.map((c) => (
                <div key={c.id}>
                  <dt>{c.name}</dt>
                  <dd>{cell(r, c)}</dd>
                </div>
              ))}
            </dl>
            {edit && (
              <Button size="sm" onClick={() => edit(r)}>
                {t('common.edit')}
              </Button>
            )}
          </section>
        ))}
      </div>
    );
  if (mode === 'transpose')
    return (
      <table>
        <tbody>
          {columns.map((c) => (
            <tr key={c.id}>
              <th scope="row">{c.name}</th>
              {rows.map((r) => (
                <td key={r.id} data-source-line={sourceLine(r)}>{cell(r, c)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    );
  if (mode === 'calendar' || mode === 'timeline') {
    const dates = fields.filter((c) => c.type.startsWith('date'));
    const start = pick('date', fields.indexOf(dates[0])),
      end = pick('end', fields.indexOf(dates[1] || start));
    const day = 86400000,
      iso = (n: number) => new Date(n).toISOString().slice(0, 10);
    const time = (r: Row, c: Column) => Date.parse(value(r, c).slice(0, 10));
    const list = rows.filter((r) => Number.isFinite(time(r, start)));
    const controls = (
      <div className="st-tools">
        {selector('date', start)}
        {mode === 'timeline' && selector('end', end)}
      </div>
    );
    if (!list.length)
      return (
        <>
          {controls}
          <p>{x('date')} · YYYY-MM-DD</p>
        </>
      );
    const min = list.reduce((m, r) => Math.min(m, time(r, start)), Infinity);
    if (mode === 'timeline') {
      const last = (r: Row) => Math.max(time(r, start), time(r, end) || time(r, start));
      const max = list.reduce((m, r) => Math.max(m, last(r)), min),
        span = max - min + day;
      return (
        <>
          {controls}
          <div className="st-tools">
            {iso(min)} — {iso(max)}
          </div>
          {list.map((r) => (
            <div key={r.id} data-source-line={sourceLine(r)} className="st-track">
              <Button onClick={() => edit?.(r)}>{value(r, title)}</Button>
              <div>
                <div
                  style={{
                    marginLeft: ((time(r, start) - min) * 100) / span + '%',
                    width: ((last(r) - time(r, start) + day) * 100) / span + '%',
                  }}
                />
                {iso(time(r, start))} – {iso(last(r))}
              </div>
            </div>
          ))}
        </>
      );
    }
    const current = new Date(date || iso(min)),
      year = current.getUTCFullYear(),
      month = current.getUTCMonth();
    const first =
      period === 'month'
        ? Date.UTC(year, month, 1)
        : +current - (period === 'week' ? ((current.getUTCDay() + 6) % 7) * day : 0);
    const length =
      period === 'day' ? 1 : period === 'week' ? 7 : new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const shift = (n: number) =>
      setDate(iso(period === 'month' ? Date.UTC(year, month + n, 1) : first + n * length * day));
    return (
      <>
        <div className="st-tools st-calendar-tools">
          {selector('date', start)}
          <Select
            label={x('calendar')}
            value={period}
            options={['day', 'week', 'month'].map((value) => ({ value, label: x(value) }))}
            onValueChange={setPeriod}
          />
          <div className="st-date-nav">
            <IconButton label={t('storage.pager.prev')} onClick={() => shift(-1)}>
              <ChevronLeft size={16} />
            </IconButton>
            <Input
              type="date"
              aria-label={x('date')}
              value={iso(+current)}
              onChange={(e) => setDate(e.target.value)}
            />
            <IconButton label={t('storage.pager.next')} onClick={() => shift(1)}>
              <ChevronRight size={16} />
            </IconButton>
          </div>
        </div>
        <div className={'st-calendar ' + period}>
          {Array.from({ length }, (_, i) => {
            const d = first + i * day;
            return (
              <div
                key={i}
                style={{
                  gridColumn:
                    !i && period === 'month' ? 1 + ((new Date(first).getUTCDay() + 6) % 7) : undefined,
                }}
              >
                <small>
                  {new Date(d).toLocaleDateString(locale, {
                    weekday: 'short',
                    day: 'numeric',
                    timeZone: 'UTC',
                  })}
                </small>
                {list
                  .filter((r) => time(r, start) === d)
                  .map((r) => (
                    <Button key={r.id} data-source-line={sourceLine(r)} size="sm" onClick={() => edit?.(r)}>
                      {value(r, title)}
                    </Button>
                  ))}
              </div>
            );
          })}
        </div>
      </>
    );
  }
  if (mode === 'tree') {
    const key = pick('parent', 1);
    const parent = new Map(rows.map((r) => [value(r, title), r.id]));
    const children = new Map<string, Row[]>();
    for (const r of rows) {
      const p = parent.get(value(r, key)) || '';
      if (!children.has(p)) children.set(p, []);
      children.get(p)!.push(r);
    }
    const visited = new Set<string>();
    function branch(r: Row, depth: number, hidden = false): React.ReactNode {
      if (visited.has(r.id) || depth > 128) return null;
      visited.add(r.id);
      const kids = children.get(r.id) || [],
        closed = fold.includes(r.id);
      return (
        <React.Fragment key={r.id}>
          {!hidden && (
            <div data-source-line={sourceLine(r)} className="st-tools st-branch" style={{ paddingInlineStart: depth * 18 }}>
              {kids.length ? (
                <IconButton
                  label={x('toggle')}
                  aria-expanded={!closed}
                  onClick={() => setFold(closed ? fold.filter((s) => s !== r.id) : [...fold, r.id])}
                >
                  {closed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
                </IconButton>
              ) : (
                <span className="st-spacer" />
              )}
              {cell(r, title)}
              {edit && (
                <Button size="sm" onClick={() => edit(r)}>
                  {t('common.edit')}
                </Button>
              )}
            </div>
          )}
          {kids.map((k) => branch(k, depth + 1, hidden || closed))}
        </React.Fragment>
      );
    }
    return (
      <>
        <div className="st-tools">{selector('parent', key)}</div>
        {[...(children.get('') || []), ...rows].map((r) => branch(r, 0))}
      </>
    );
  }
  const groups = new Map<string, Row[]>();
  if (mode === 'kanban') group.options?.split(',').forEach((v) => groups.set(v.trim(), []));
  for (const r of rows) {
    const k = value(r, group);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(r);
  }
  if (mode === 'kanban')
    return (
      <>
        <div className="st-tools">{selector('group', group)}</div>
        <div className="st-lanes">
          {Array.from(groups, ([key, list]) => (
            <div
              key={key}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                const r = rows.find((r) => r.id === e.dataTransfer.getData('application/x-atlas-row'));
                if (r && group.type !== 'formula') change?.(r, group, key);
              }}
            >
              <strong>
                {key || '—'} · {list.length}
              </strong>
              {list.map(card)}
            </div>
          ))}
        </div>
      </>
    );
  const tools = (
    <div className="st-tools">
      {selector('group', group)}
      {mode === 'pivot' && selector('parent', other)}
      {selector('value', metric)}
      {agg}
    </div>
  );
  if (mode === 'grouped')
    return (
      <>
        {tools}
        {Array.from(groups, ([k, list]) => (
          <Collapsible
            key={k}
            className="st-group"
            defaultOpen
            summary={<><span>{k || '—'}</span><small>{aggregate} {compute(list)}</small></>}
          >
            {grid(list)}
          </Collapsible>
        ))}
      </>
    );
  const axis = Array.from(new Set(rows.map((r) => value(r, other))));
  const drill = rows.filter((r) => source.includes(r.id));
  return (
    <>
      {tools}
      <table>
        <thead>
          <tr>
            <th>{group.name}</th>
            {axis.map((k) => (
              <th key={k}>{k || '—'}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from(groups, ([k, list]) => (
            <tr key={k}>
              <th scope="row">{k || '—'}</th>
              {axis.map((a) => {
                const slice = list.filter((r) => value(r, other) === a);
                return (
                  <td key={a}>
                    <Button disabled={!slice.length} onClick={() => show(slice.map((r) => r.id))}>
                      {compute(slice)}
                    </Button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {!!drill.length && (
        <>
          <strong>{x('source')}</strong>
          {grid(drill)}
        </>
      )}
    </>
  );
}
