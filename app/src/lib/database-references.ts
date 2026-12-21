import type {DB} from './types';

const orderKey = /^(docs|folders|mixed):/;
const strings = (items: unknown): items is string[] =>
  Array.isArray(items) && items.every(item => typeof item === 'string');

// Both catalog and sidebar rank by the last occurrence. Pin lists use the first.
export function compactReferences(db: DB) {
  for (const key of ['pinnedFolders', 'hiddenFolders'] as const) {
    const list = db.settings[key];
    if (strings(list)) db.settings[key] = [...new Set(list)];
  }
  for (const [key, list] of Object.entries(db.navigationOrder)) {
    if (!orderKey.test(key) || !strings(list)) continue;
    if (!list.length) delete db.navigationOrder[key];
    else if (new Set(list).size !== list.length)
      db.navigationOrder[key] = [...new Set([...list].reverse())].reverse();
  }
}

// A folder and a Markdown document may have exactly the same ID.
export function detachNode(db: DB, kind: 'doc' | 'folder', id: string) {
  const parent = id.split('/').slice(0, -1).join('/');
  const pin = kind === 'doc' ? 'doc:' + id : id;
  db.settings.pinnedFolders = db.settings.pinnedFolders.filter(item => item !== pin);
  if (kind === 'folder')
    db.settings.hiddenFolders = db.settings.hiddenFolders.filter(item => item !== id);
  for (const [key, value] of [[kind + 's:' + parent, id], ['mixed:' + parent, kind + ':' + id]]) {
    const list = db.navigationOrder[key];
    if (strings(list)) db.navigationOrder[key] = list.filter(item => item !== value);
  }
}

// Missing targets may be temporarily offline, ignored or in Trash. Never prune
// metadata from a catalog snapshot. Report identifiers only, not user content.
export function auditReferences(db: DB, docs: Set<string>, folders: Set<string>, complete: boolean) {
  const issues = new Set<string>();
  function duplicates(field: string, items: string[]) {
    const counts = new Map<string, number>();
    for (const item of items) counts.set(item, (counts.get(item) ?? 0) + 1);
    for (const [item,count] of counts) if (count > 1) issues.add(field + ' · ' + item + ' ×' + count);
  }
  duplicates('assets.id', db.assets.map(a => a.id.toLowerCase()));
  duplicates('assets.storedName', db.assets.map(a => a.storedName.toLowerCase()));
  duplicates('comments.id', db.comments.map(c => c.id).filter(Boolean));
  duplicates('terms.id', (db.terms ?? []).map(t => t.id));
  for (const [key, items] of Object.entries(db.navigationOrder)) {
    if (!orderKey.test(key)) continue;
    if (!strings(items)) { issues.add('navigationOrder · ' + key); continue; }
    duplicates(key, items);
    if (!complete) continue;
    const parent = key.slice(key.indexOf(':') + 1);
    if (parent && !folders.has(parent)) issues.add('navigationOrder → ' + key);
    for (const item of items) {
      const mixed = key.startsWith('mixed:');
      const doc = mixed ? item.startsWith('doc:') : key.startsWith('docs:');
      const id = mixed ? item.replace(/^(doc|folder):/, '') : item;
      if (!(doc ? docs : folders).has(id) || id.split('/').slice(0,-1).join('/') !== parent ||
          (mixed && id === item)) issues.add(key + ' → ' + item);
    }
  }
  for (const field of ['pinnedFolders','hiddenFolders'] as const) {
    const items = db.settings[field];
    if (!strings(items)) continue;
    duplicates(field, items);
    if (complete) for (const item of items) {
      const doc = field === 'pinnedFolders' && item.startsWith('doc:');
      if (!(doc ? docs.has(item.slice(4)) : folders.has(item))) issues.add(field + ' → ' + item);
    }
  }
  if (complete) {
    duplicates('folders.path', db.folders.map(f => f.path));
    for (const f of db.folders) if (!folders.has(f.path)) issues.add('folders → ' + f.path);
    for (const id of Object.keys(db.docTitles ?? {})) if (!docs.has(id)) issues.add('docTitles → ' + id);
    for (const c of db.comments) if (!docs.has(c.docId)) issues.add('comments → ' + c.docId);
    for (const t of db.terms ?? []) if (t.docId && !docs.has(t.docId)) issues.add('terms → ' + t.docId);
  }
  return [...issues];
}
