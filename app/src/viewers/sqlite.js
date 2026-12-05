import init from 'sql.js/dist/sql-asm.js';
import { element, grid, hostControls, rowGrid, scrollShell } from './dom';

export async function render({ bytes }) {
  const SQL = await init(),
    db = new SQL.Database(new Uint8Array(bytes));
  const objects =
    db
      .exec(
        "SELECT name, type, sql FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY type, name",
      )[0]
      ?.values || [];
  if (!objects.length) {
    document.body.textContent = 'No tables';
    return;
  }
  const tables = objects.map((row) => String(row[0]));
  const quote = (s) => '"' + s.replaceAll('"', '""') + '"';

  let currentTable = tables[0];
  let viewMode = 'browse';

  function syncControls() {
    hostControls({
      select: {
        label: 'Table',
        value: currentTable,
        options: objects.map(([n, tp]) => ({
          value: String(n),
          label: tp === 'view' ? `${n} (view)` : String(n),
        })),
      },
      actions: [
        { id: 'browse', label: 'Browse', pressed: viewMode === 'browse' },
        { id: 'schema', label: 'Schema', pressed: viewMode === 'schema' },
        { id: 'query', label: 'SQL Query', pressed: viewMode === 'query' },
      ],
      onSelect: (v) => {
        currentTable = v;
        renderView();
      },
      onAction: (id) => {
        if (['browse', 'schema', 'query'].includes(id)) {
          viewMode = id;
          renderView();
        }
      },
    });
  }

  function renderBrowse(host) {
    const columns =
      db.exec('PRAGMA table_info(' + quote(currentTable) + ')')[0]?.values.map((row) => String(row[1])) || [];
    grid(
      columns,
      (offset, count, term, sort) => {
        const where = term
          ? ' WHERE ' +
            columns.map((c) => 'instr(lower(CAST(' + quote(c) + ' AS TEXT)),lower(?)) > 0').join(' OR ')
          : '';
        const args = term ? columns.map(() => term) : [];
        const orderBy =
          sort && columns[sort.col]
            ? ' ORDER BY ' + quote(columns[sort.col]) + (sort.dir === 'desc' ? ' DESC' : ' ASC')
            : '';
        const total = Number(
          db.exec('SELECT COUNT(*) FROM ' + quote(currentTable) + where, args)[0]?.values?.[0]?.[0] ?? 0,
        );
        const rows =
          db.exec('SELECT * FROM ' + quote(currentTable) + where + orderBy + ' LIMIT ? OFFSET ?', [
            ...args,
            count,
            offset,
          ])[0]?.values || [];
        return { rows, total };
      },
      host,
    );
  }

  function renderSchema(host) {
    host.bar.classList.add('is-hidden');
    const infoRows = db.exec('PRAGMA table_info(' + quote(currentTable) + ')')[0]?.values || [];
    const count = db.exec('SELECT COUNT(*) FROM ' + quote(currentTable))[0]?.values?.[0]?.[0] ?? 0;
    const fkRows = db.exec('PRAGMA foreign_key_list(' + quote(currentTable) + ')')[0]?.values || [];
    const idxRows = db.exec('PRAGMA index_list(' + quote(currentTable) + ')')[0]?.values || [];
    const sqlDef = objects.find((o) => String(o[0]) === currentTable)?.[2] || '';

    const box = element('div', null, host.body);
    box.className = 'schema-panel';

    const head = element('div', null, box);
    head.className = 'schema-summary';
    element('strong', currentTable, head);
    element('span', `${infoRows.length} columns · ${Number(count).toLocaleString()} rows`, head);

    const wrap = element('div', null, box);
    wrap.className = 'viewer-table-wrap';
    const tbl = element('table', null, wrap);
    const th = tbl.createTHead().insertRow();
    for (const h of ['#', 'Column', 'Type', 'Null', 'Key', 'Default']) element('th', h, th);
    const tb = tbl.createTBody();
    for (const r of infoRows) {
      const tr = tb.insertRow();
      tr.insertCell().textContent = String(r[0]);
      tr.insertCell().textContent = String(r[1]);
      tr.insertCell().textContent = String(r[2] || 'ANY');
      tr.insertCell().textContent = r[3] ? 'NOT NULL' : 'NULL';
      tr.insertCell().textContent = r[5] ? 'PK' : '';
      tr.insertCell().textContent = r[4] != null ? String(r[4]) : '';
    }

    if (fkRows.length) {
      element('h4', 'Foreign keys', box).className = 'schema-subhead';
      const fkWrap = element('div', null, box);
      fkWrap.className = 'viewer-table-wrap';
      const fkTbl = element('table', null, fkWrap);
      const fh = fkTbl.createTHead().insertRow();
      for (const h of ['Column', 'References table', 'References column']) element('th', h, fh);
      const fb = fkTbl.createTBody();
      for (const f of fkRows) {
        const tr = fb.insertRow();
        tr.insertCell().textContent = String(f[3]);
        tr.insertCell().textContent = String(f[2]);
        tr.insertCell().textContent = String(f[4]);
      }
    }

    if (idxRows.length) {
      element('h4', 'Indexes', box).className = 'schema-subhead';
      const list = element('ul', null, box);
      list.className = 'schema-list';
      for (const idx of idxRows) {
        element('li', `${idx[1]}${idx[2] ? ' (UNIQUE)' : ''}`, list);
      }
    }

    if (sqlDef) {
      element('h4', 'DDL', box).className = 'schema-subhead';
      element('pre', String(sqlDef), box).className = 'schema-ddl';
    }
  }

  function renderQuery(host) {
    host.bar.classList.add('is-hidden');
    const wrap = element('div', null, host.body);
    wrap.className = 'sql-console';

    const editorRow = element('div', null, wrap);
    editorRow.className = 'sql-editor-box';
    const ta = element('textarea', null, editorRow);
    ta.className = 'sql-textarea';
    ta.rows = 4;
    ta.value = `SELECT * FROM ${quote(currentTable)} LIMIT 50;`;
    ta.setAttribute('aria-label', 'SQL query');

    const ctrl = element('div', null, editorRow);
    ctrl.className = 'sql-editor-actions';
    const runBtn = element('button', 'Run (Ctrl+Enter)', ctrl);
    runBtn.className = 'ui-button btn primary ui-size-sm';
    const msg = element('span', '', ctrl);
    msg.className = 'sql-msg';

    const out = element('div', null, wrap);
    out.className = 'sql-out';

    function execute() {
      out.replaceChildren();
      msg.textContent = '';
      const q = ta.value.trim();
      if (!q) return;
      try {
        const t0 = performance.now();
        const res = db.exec(q);
        const ms = (performance.now() - t0).toFixed(1);
        if (!res.length) {
          msg.textContent = `Query executed in ${ms} ms (0 rows returned).`;
          return;
        }
        const first = res[0];
        msg.textContent = `${first.values.length} rows in ${ms} ms`;
        const resHost = scrollShell(out);
        rowGrid([first.columns, ...first.values], resHost);
      } catch (err) {
        msg.textContent = err.message;
        msg.classList.add('is-error');
      }
    }

    runBtn.onclick = () => {
      msg.classList.remove('is-error');
      execute();
    };
    ta.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        msg.classList.remove('is-error');
        execute();
      }
    });
    execute();
  }

  function renderView() {
    document.body.replaceChildren();
    syncControls();
    const host = scrollShell();
    if (viewMode === 'schema') renderSchema(host);
    else if (viewMode === 'query') renderQuery(host);
    else renderBrowse(host);
  }

  renderView();
}
