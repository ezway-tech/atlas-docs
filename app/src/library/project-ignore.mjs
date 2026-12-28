import path from 'node:path';
import {lstat, readFile} from 'node:fs/promises';
import ignore from 'ignore';

// Each scan gets one snapshot. Do not follow a project symlink to an external rules file.
export async function projectIgnore(root) {
  const file = path.join(root, '.atlasignore');
  let source = '';
  try {
    if (!(await lstat(file)).isFile()) throw Error('.atlasignore must be a regular file.');
    source = await readFile(file, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const rules = ignore({ignorecase: process.platform === 'win32'}).add(source.replace(/^\uFEFF/, ''));
  let skipped = false;
  function matches(relative, directory = false) {
    if (!relative || !rules.ignores(relative + (directory ? '/' : ''))) return false;
    skipped = true;
    return true;
  }
  // Traditional libraries omit .md in IDs and used to append .md to every observed copy.
  const document = id => matches('docs/' + id + (/\.(json|sql|dbml|ya?ml|html)$/i.test(id) ? '' : '.md'));
  function libraryEntry(relative, directory = false) {
    if (relative === 'docs' || relative.startsWith('docs/')) return matches(relative, directory);
    if (!relative.startsWith('history/')) return false;
    const observed = relative.startsWith('history/observed/');
    const key = relative.slice(observed ? 'history/observed/'.length : 'history/'.length);
    if (directory) return matches('docs/' + key, true);
    return document(observed ? key.replace(/\.md$/, '') : path.posix.dirname(key));
  }
  return {matches, document, libraryEntry, get skipped() { return skipped; }};
}
