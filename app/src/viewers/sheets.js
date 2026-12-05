import { read, utils } from 'xlsx';
import { select, rowGrid, toolbar } from './dom';
export function render({ bytes, text, name }) {
  const csv = /\.[ct]sv$/i.test(name);
  const book = csv
    ? read(text, { type: 'string', raw: true, FS: /\.tsv$/i.test(name) ? '\t' : ',' })
    : read(bytes, { type: 'array' });
  function show(sheetName) {
    document.body.replaceChildren();
    const bar = toolbar();
    if (book.SheetNames.length > 1) {
      const tabs = select(book.SheetNames, show, bar);
      tabs.value = sheetName;
    }
    rowGrid(utils.sheet_to_json(book.Sheets[sheetName], { header: 1, raw: false, defval: '' }), bar);
  }
  show(book.SheetNames[0]);
}
