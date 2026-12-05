import { read, utils } from 'xlsx';
import { select, rowGrid } from './dom';
export function render({ bytes, text, name }) {
  const csv = /\.[ct]sv$/i.test(name);
  const book = csv
    ? read(text, { type: 'string', raw: true, FS: /\.tsv$/i.test(name) ? '\t' : ',' })
    : read(bytes, { type: 'array' });
  function show(name) {
    document.body.replaceChildren();
    const tabs = select(book.SheetNames, show);
    tabs.value = name;
    rowGrid(utils.sheet_to_json(book.Sheets[name], { header: 1, raw: false, defval: '' }));
  }
  show(book.SheetNames[0]);
}
