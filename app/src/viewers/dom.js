export function element(tag, text, parent = document.body) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = String(text);
  parent.append(node);
  return node;
}
export function select(names, onChange) {
  const control = element('select');
  for (const name of names) element('option', name, control);
  control.onchange = () => onChange(control.value);
  return control;
}
export function grid(columns, load) {
  const filter = element('input');
  filter.placeholder = 'Filter rows';
  filter.type = 'search';
  const back = element('button', '←'),
    next = element('button', '→'),
    status = element('span');
  const table = element('table');
  let page = 0,
    turn = 0;
  async function refresh() {
    const current = ++turn;
    try {
      const rows = await load(page * 100, 101, filter.value);
      if (current !== turn) return;
      table.replaceChildren();
      const head = table.createTHead().insertRow();
      for (const col of columns) element('th', col, head);
      const body = table.createTBody();
      for (const row of rows.slice(0, 100)) {
        const tr = body.insertRow();
        for (const col of row) tr.insertCell().textContent = String(col ?? '');
      }
      back.disabled = !page;
      next.disabled = rows.length <= 100;
      status.textContent = String(page + 1);
    } catch (error) {
      status.textContent = error.message;
    }
  }
  back.onclick = () => {
    page--;
    refresh();
  };
  next.onclick = () => {
    page++;
    refresh();
  };
  filter.oninput = () => {
    page = 0;
    refresh();
  };
  refresh();
}
export function rowGrid(rows) {
  const [columns = [], ...data] = rows;
  grid(columns, (offset, count, term) =>
    data
      .filter((row) => !term || row.some((v) => String(v).toLowerCase().includes(term.toLowerCase())))
      .slice(offset, offset + count),
  );
}
export function tree(value, parent = document.body, depth = 0) {
  if (value === null || typeof value !== 'object') {
    element('span', String(value), parent);
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    if (child !== null && typeof child === 'object') {
      const details = element('details', null, parent);
      element('summary', key, details);
      const show = () => {
        if (details.childElementCount === 1) tree(child, details, depth + 1);
      };
      details.ontoggle = () => {
        if (details.open) show();
      };
      if (depth < 1) {
        details.open = true;
        show();
      }
    } else element('div', key + ' · ' + String(child), parent);
  }
}
export function xml(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw Error('Invalid XML');
  return doc;
}
