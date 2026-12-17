import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { csvParseRows, tsvParseRows } from 'd3-dsv';
import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile, stat, realpath, rename, unlink, mkdir } from 'node:fs/promises';
import path from 'node:path';
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
function check(valid) {
  if (!valid) throw Error('unsafe');
}
function unpack(bytes) {
  const book = XLSX.read(bytes, { type: 'buffer', cellStyles: true, cellNF: true, cellFormula: true });
  const sheets = book.SheetNames.map((name) => {
    const sheet = book.Sheets[name];
    const range = XLSX.utils.decode_range(sheet['!ref'] || 'A1');
    check((range.e.r + 1) * (range.e.c + 1) <= 200000);
    return {
      name,
      rows: XLSX.utils
        .sheet_to_json(sheet, { header: 1, raw: false, defval: '', blankrows: true })
        .map((row) => row.map(String)),
    };
  });
  return { book, sheets };
}
export function inspectSheet(bytes, ext) {
  if (ext === '.xlsx') return unpack(bytes).sheets;
  check(['.csv', '.tsv'].includes(ext));
  const str = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  return [{ name: ext.slice(1).toUpperCase(), rows: (ext === '.csv' ? csvParseRows : tsvParseRows)(str) }];
}
function csvPatch(bytes, ext, rows, old) {
  const sep = ext === '.csv' ? ',' : '\t',
    str = bytes.toString('utf8'),
    bom = str.startsWith('\ufeff') ? '\ufeff' : '';
  const raw = str.slice(bom.length),
    eol = raw.match(/\r\n|\r|\n/)?.[0] || '\n';
  const source = [];
  let record = [],
    quoted = false,
    start = 0;
  for (let i = 0; i <= raw.length; i++) {
    const c = raw[i];
    if (c === '"') quoted = !quoted;
    if (quoted || !(c === sep || c === '\r' || c === '\n' || i === raw.length)) continue;
    record.push(raw.slice(start, i));
    if (c !== sep) {
      source.push(record);
      record = [];
      if (c === '\r' && raw[i + 1] === '\n') i++;
    }
    start = i + 1;
  }
  check(!quoted && rows.length && rows.every((r) => r.length === rows[0].length));
  const safe = new Set(old.flat().filter((v) => /^\s*[=+@-]/.test(v)));
  const text = rows
    .map((r, i) =>
      r
        .map((s, j) => {
          if (s === old[i]?.[j] && source[i]?.[j] != null) return source[i][j];
          check(!/^\s*[=+@-]/.test(s) || Number.isFinite(Number(s)) || safe.has(s));
          return s.includes(sep) || /["\r\n]/.test(s) || source[i]?.[j]?.startsWith('"')
            ? '"' + s.replaceAll('"', '""') + '"'
            : s;
        })
        .join(sep),
    )
    .join(eol);
  return Buffer.from(bom + text + (/[\r\n]$/.test(raw) ? eol : ''));
}
async function excelPatch(bytes, name, rows) {
  const { book, sheets } = unpack(bytes);
  const sheet = book.Sheets[name],
    index = book.SheetNames.indexOf(name),
    old = sheets[index].rows;
  check(!sheet['!merges']?.length && rows.length === old.length);
  const zip = await JSZip.loadAsync(bytes, { checkCRC32: true });
  check(!Object.keys(zip.files).some((k) => /signature|vbaProject|externalLink|calcChain/i.test(k)));
  const xml = await zip.file('xl/workbook.xml').async('string');
  const rel = await zip.file('xl/_rels/workbook.xml.rels').async('string');
  const id = xml.match(/<sheet\s[^>]+>/g)?.[index]?.match(/r:id="([^"]+)"/)?.[1];
  check(id);
  const file = rel
    .match(/<Relationship\s[^>]+>/g)
    ?.find((v) => v.includes('Id="' + id + '"'))
    ?.match(/Target="([^"]+)"/)?.[1];
  check(file && /^(?:\/xl\/)?worksheets\/sheet\d+\.xml$/.test(file));
  const key = file.startsWith('/') ? file.slice(1) : 'xl/' + file;
  let source = await zip.file(key).async('string');
  check(!/<(?:sheetProtection|dataValidations|tableParts|pivotTable|autoFilter)\b/.test(source));
  // Cached formula results cannot be trusted after an input changes.
  for (const s of Object.values(book.Sheets)) check(!Object.values(s).some((c) => c?.f || c?.F));
  const range = XLSX.utils.decode_range(sheet['!ref']);
  const changes = new Map();
  rows.forEach((r, i) => {
    check(r.length === old[i].length);
    r.forEach((v, j) => {
      if (v === old[i][j]) return;
      const address = XLSX.utils.encode_cell({ r: range.s.r + i, c: range.s.c + j });
      const c = sheet[address];
      check(c && !c.l && !c.c && !c.r && v.length <= 32767 && !/[\x00-\x08\x0b-\x1f]/.test(v));
      changes.set(address, { v, c });
    });
  });
  check(changes.size);
  source = source.replace(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, (full, attrs, body) => {
    const address = attrs.match(/\br="([A-Z]+\d+)"/)?.[1],
      patch = changes.get(address);
    if (!patch) return full;
    changes.delete(address);
    const { v, c } = patch;
    check(body && /^\s*(?:<v>[^<]*<\/v>|<is>\s*<t[^>]*>[^<]*<\/t>\s*<\/is>)\s*$/.test(body));
    if (c.t === 'n') {
      check(
        /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(v) &&
          Number.isFinite(+v) &&
          String(+v) === v &&
          (!c.z || c.z === 'General' || /^[0#.,]+$/.test(c.z)),
      );
      return '<c' + attrs + '><v>' + v + '</v></c>';
    }
    check(c.t === 's' || c.t === 'str');
    check(!/\bt="s"/.test(attrs));
    return (
      '<c' +
      attrs.replace(/\s+t="[^"]*"/, '') +
      ' t="inlineStr"><is><t xml:space="preserve">' +
      v.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;') +
      '</t></is></c>'
    );
  });
  check(!changes.size);
  zip.file(key, source);
  const result = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  const after = await JSZip.loadAsync(result, { checkCRC32: true });
  for (const [k, f] of Object.entries(zip.files))
    if (!f.dir)
      check(digest(await f.async('nodebuffer')) === digest(await after.file(k).async('nodebuffer')));
  return result;
}
export async function patchSheet(bytes, ext, name, rows) {
  const sheets = inspectSheet(bytes, ext);
  const changed = sheets.find((s) => s.name === name);
  check(
    changed &&
      Array.isArray(rows) &&
      rows.every((r) => Array.isArray(r) && r.every((s) => typeof s === 'string')),
  );
  const result =
    ext === '.xlsx' ? await excelPatch(bytes, name, rows) : csvPatch(bytes, ext, rows, changed.rows);
  changed.rows = rows;
  check(JSON.stringify(inspectSheet(result, ext)) === JSON.stringify(sheets));
  return result;
}
export async function sheetRequest(file, root, input, update) {
  try {
    const ext = path.extname(file).toLowerCase();
    check(
      file.startsWith(root + path.sep) &&
        (await realpath(file)) === file &&
        (await stat(file)).size <= 16 * 1024 * 1024,
    );
    const bytes = await readFile(file),
      version = digest(bytes);
    if (input === undefined) return Response.json({ version, sheets: inspectSheet(bytes, ext) });
    if (input.version !== version) return Response.json({ errorKey: 'errors.doc.changed' }, { status: 409 });
    const next = await patchSheet(bytes, ext, input.name, input.rows);
    check(next.length <= 16 * 1024 * 1024);
    const backup = path.join(root, '.atlas-sheet-history');
    await mkdir(backup, { recursive: true });
    check((await realpath(backup)) === backup);
    const snapshot = path.join(backup, randomUUID() + ext);
    await writeFile(snapshot, bytes, { flag: 'wx', flush: true });
    check(digest(await readFile(snapshot)) === version);
    const tmp = file + '.' + randomUUID();
    try {
      await writeFile(tmp, next, { flag: 'wx', flush: true, mode: (await stat(file)).mode });
      check(digest(await readFile(tmp)) === digest(next) && digest(await readFile(file)) === version);
      await rename(tmp, file);
      try {
        await update?.(next.length);
      } catch (e) {
        if (digest(await readFile(file)) === digest(next)) {
          await writeFile(tmp, bytes, { flag: 'wx' });
          await rename(tmp, file);
        }
        throw e;
      }
    } finally {
      await unlink(tmp).catch(() => {});
    }
    return Response.json({ version: digest(next), sheets: inspectSheet(next, ext) });
  } catch {
    return Response.json({ errorKey: 'xt.invalidFile' }, { status: 422 });
  }
}
