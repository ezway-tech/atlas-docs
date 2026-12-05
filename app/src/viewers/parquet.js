import { parquetReadObjects, parquetMetadataAsync, parquetSchema } from 'hyparquet';
import { compressors } from 'hyparquet-compressors';
import { element, grid, hostControls, scrollShell } from './dom';

export async function render({ bytes: file }) {
  const metadata = await parquetMetadataAsync(file);
  const schema = parquetSchema(metadata);
  const columns = schema.children.map((c) => c.element.name);
  const total = Number(metadata.num_rows);
  let mode = 'browse';

  function syncUi() {
    hostControls({
      actions: [
        { id: 'browse', label: 'Browse', pressed: mode === 'browse' },
        { id: 'schema', label: 'Schema', pressed: mode === 'schema' },
      ],
      onAction: (id) => {
        if (id === 'browse' || id === 'schema') {
          mode = id;
          renderView();
        }
      },
    });
  }

  async function rows(start, end) {
    const items = await parquetReadObjects({
      file,
      metadata,
      compressors,
      rowStart: start,
      rowEnd: Math.min(total, end),
    });
    return items.map((row) => columns.map((c) => row[c]));
  }

  function renderSchema(host) {
    host.bar.classList.add('is-hidden');
    const box = element('div', null, host.body);
    box.className = 'schema-panel';
    const head = element('div', null, box);
    head.className = 'schema-summary';
    element('strong', 'Parquet schema', head);
    element(
      'span',
      `${columns.length} columns · ${total.toLocaleString()} rows · ${metadata.row_groups?.length || 1} row group(s)`,
      head,
    );

    const wrap = element('div', null, box);
    wrap.className = 'viewer-table-wrap';
    const tbl = element('table', null, wrap);
    const th = tbl.createTHead().insertRow();
    for (const h of ['Column', 'Physical type', 'Converted / Logical', 'Repetition']) element('th', h, th);
    const tb = tbl.createTBody();
    for (const child of schema.children) {
      const el = child.element;
      const tr = tb.insertRow();
      tr.insertCell().textContent = el.name;
      tr.insertCell().textContent = String(el.type || 'GROUP');
      tr.insertCell().textContent = String(
        el.converted_type || (el.logical_type ? JSON.stringify(el.logical_type) : '—'),
      );
      tr.insertCell().textContent = String(el.repetition_type || 'OPTIONAL');
    }
  }

  function renderView() {
    document.body.replaceChildren();
    syncUi();
    const host = scrollShell();
    if (mode === 'schema') {
      renderSchema(host);
      return;
    }
    grid(
      columns,
      async (offset, count, term) => {
        if (!term) return { rows: await rows(offset, offset + count), total };
        const matches = [];
        let matchedTotal = 0;
        for (let i = 0; i < total; i += 2048) {
          for (const row of await rows(i, i + 2048)) {
            if (
              row.some((cell) =>
                String(cell ?? '')
                  .toLowerCase()
                  .includes(term.toLowerCase()),
              )
            ) {
              if (matchedTotal >= offset && matches.length < count) matches.push(row);
              matchedTotal++;
            }
          }
        }
        return { rows: matches, total: matchedTotal };
      },
      host,
      { sortable: false },
    );
  }

  renderView();
}
