import {htmlStarter} from './html-document';
import type {DocKind} from './types';

export function slug(title: string) {
  return title.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 65) || 'untitled';
}

export function documentStarter(kind: DocKind, title: string) {
  if (kind === 'html') return htmlStarter(title);
  if (kind === 'yaml') return `openapi: 3.0.3\ninfo:\n  title: ${JSON.stringify(title)}\n  version: "1.0.0"\npaths:\n  /example:\n    get:\n      summary: Ví dụ\n      responses:\n        "200":\n          description: OK\n`;
  if (kind === 'dbml') return 'Table example {\n  id integer [pk]\n  name text [not null]\n}\n';
  if (kind === 'sql') {
    const name = slug(title).replaceAll('-', '_');
    const table = /^[a-z][a-z0-9_]*$/.test(name) ? name : 'example';
    return `CREATE TABLE ${table} (\n  id INTEGER PRIMARY KEY,\n  name TEXT NOT NULL\n);\n`;
  }
  if (kind === 'json') return `{\n  "name": ${JSON.stringify(title)},\n  "version": "1.0.0"\n}\n`;
  return `---\ntitle: ${JSON.stringify(title)}\ndescription: ""\n---\n\n# ${title}\n`;
}
