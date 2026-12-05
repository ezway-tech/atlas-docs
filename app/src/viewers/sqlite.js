import init from 'sql.js/dist/sql-asm.js';
import { grid, select, toolbar } from './dom';
export async function render({ bytes }) {
  const SQL = await init(),
    db = new SQL.Database(new Uint8Array(bytes));
  const tables =
    db
      .exec("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")[0]
      ?.values.flat() || [];
  if (!tables.length) {
    document.body.textContent = 'No tables';
    return;
  }
  const quote = (s) => '"' + s.replaceAll('"', '""') + '"';
  function show(table) {
    document.body.replaceChildren();
    const bar = toolbar();
    select(tables, show, bar).value = table;
    const columns = db.exec('PRAGMA table_info(' + quote(table) + ')')[0].values.map((row) => row[1]);
    grid(columns, (offset, count, term) => {
      const where = term
        ? ' WHERE ' +
          columns.map((c) => 'instr(lower(CAST(' + quote(c) + ' AS TEXT)),lower(?)) > 0').join(' OR ')
        : '';
      const args = term ? columns.map(() => term) : [];
      return (
        db.exec('SELECT * FROM ' + quote(table) + where + ' LIMIT ? OFFSET ?', [...args, count, offset])[0]
          ?.values || []
      );
    }, bar);
  }
  show(tables[0]);
}
