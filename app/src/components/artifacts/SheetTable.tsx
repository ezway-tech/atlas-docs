'use client';
import { useState, useEffect } from 'react';
import { atlasJson } from '@/lib/atlas-client';
import type { TableData } from '@/lib/expandable-table';
import { serialize } from '@/lib/smart-codec.mjs';
import { Button } from '../ui/controls';
import { Select } from '../ui/select';
import { useLocale } from '../LocaleProvider';
import SmartTable from '../SmartTable';

type Book = { version: string; sheets: { name: string; rows: string[][] }[] };
export default function SheetTable({ src, name, close }: { src: string; name: string; close: () => void }) {
  const { t } = useLocale();
  const [book, set] = useState<Book>(),
    [index, select] = useState(0),
    [error, warn] = useState('');
  const url = src + (src.includes('?') ? '&' : '?') + 'smart=1';
  useEffect(() => {
    if (!/^\/api\/(media|docs\/project)\//.test(url)) {
      warn(t('xt.invalidFile'));
      return;
    }
    let active = true;
    atlasJson<Book>(url, { cache: 'no-store' })
      .then((b) => {
        if (active) set(b);
      })
      .catch(() => warn(t('xt.invalidFile')));
    return () => {
      active = false;
    };
  }, [url, t]);
  const sheet = book?.sheets[index],
    head = sheet?.rows[0] || [];
  const regular = head.length && sheet?.rows.every((r) => r.length === head.length);
  const columns = head.map((name, i) => ({
    id: 'c' + i,
    name: name || '#' + (i + 1),
    type: 'text' as const,
    detail: i >= 3,
  }));
  const data: TableData = {
    title: name,
    columns,
    rows:
      sheet?.rows
        .slice(1)
        .map((r, i) => ({ id: 'r' + i, cells: Object.fromEntries(columns.map((c, j) => [c.id, r[j]])) })) ||
      [],
  };
  const save = async (next: TableData) => {
    if (!book || !sheet) return;
    const rows = [
      next.columns.map((c) => {
        const i = columns.findIndex((old) => old.id === c.id);
        return columns[i]?.name === c.name ? head[i] : c.name;
      }),
      ...next.rows.map((r) => next.columns.map((c) => r.cells[c.id] || '')),
    ];
    try {
      set(
        await atlasJson<Book>(url, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', 'x-atlas-library-api': '1' },
          body: JSON.stringify({ version: book.version, name: sheet.name, rows }),
        }),
      );
    } catch (e) {
      throw Error(t((e as { errorKey?: string }).errorKey || 'xt.invalidFile'));
    }
  };
  function copy() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([serialize(data) + '\n'], { type: 'text/markdown' }));
    a.download = name + '.md';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  }
  return (
    <div className="markdown-body">
      <div className="st-tools">
        <Button onClick={close}>{t('common.close')}</Button>
        {book && (
          <Select
            label={name}
            value={String(index)}
            options={book.sheets.map((s, i) => ({ label: s.name, value: String(i) }))}
            onValueChange={(v) => select(+v)}
          />
        )}
        {!!regular && <Button onClick={copy}>{t('xt.copy')} · Markdown</Button>}
      </div>
      {error || (book && !regular ? t('xt.invalidFile') : null)}
      {!!regular && <SmartTable key={index} data={data} save={save} external={/\.xlsx$/i.test(name)} />}
    </div>
  );
}
