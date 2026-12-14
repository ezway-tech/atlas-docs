import { read, utils } from 'xlsx';
import { hostControls, rowGrid, scrollShell } from './dom';

export function render({ bytes, text, name, sheetView }) {
  const csv = /\.[ct]sv$/i.test(name);
  const book = csv
    ? read(text, { type: 'string', raw: true, FS: /\.tsv$/i.test(name) ? '\t' : ',' })
    : read(bytes, { type: 'array' });

  const views = new Map();
  if (sheetView) views.set(sheetView.sheet, sheetView);
  function show(sheetName) {
    document.body.replaceChildren();
    const host = scrollShell();
    if (book.SheetNames.length > 1) {
      hostControls({
        select: {
          label: 'Sheet',
          value: sheetName,
          options: book.SheetNames.map((n) => ({ value: n, label: n })),
        },
        onSelect: (v) => show(v),
      });
    }
    const sheet = book.Sheets[sheetName];
    const rows = utils.sheet_to_json(sheet, { header: 1, raw: false, defval: '' });
    const formulaMap = new Map();
    if (!csv && sheet) {
      for (const [addr, cell] of Object.entries(sheet)) {
        if (!addr.startsWith('!') && cell && cell.f) {
          const decoded = utils.decode_cell(addr);
          if (decoded.r >= 1) formulaMap.set(`${decoded.r - 1}:${decoded.c}`, cell.f);
        }
      }
    }
    rowGrid(rows, host, {
      view: views.get(sheetName),
      onView(view) {
        views.set(sheetName,view);
        parent.postMessage({action:'sheetView',sheet:sheetName,...view},'*');
      },
      getFormula: formulaMap.size
        ? (rIdx, cIdx) => formulaMap.get(`${rIdx}:${cIdx}`) || ''
        : undefined,
    });
  }
  show(book.SheetNames.includes(sheetView?.sheet)?sheetView.sheet:book.SheetNames[0]);
}
