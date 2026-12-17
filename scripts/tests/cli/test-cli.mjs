import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {initializeFolder} from '../../../app/src/library/folder-project.mjs';
import * as vault from '../../../app/src/library/vault.mjs';
import {startSession, requestSession} from '../../../app/src/cli/commands/secret-session.mjs';

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, readFile, writeFile, readdir, rm, symlink, realpath} from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import net from 'node:net';
import {AUTO_PORT_LAST, DEFAULT_PORT, parseOptions} from '../../../app/src/cli/options.mjs';
import {resolveListenPort} from '../../../app/src/cli/start.mjs';
import {installAgentKit} from '../../../app/src/library/agent-kit.mjs';

function holdPort(port) {
  const server = net.createServer();
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

test('options resolve caller paths, precedence, and invalid input', () => {
  const cwd = path.resolve('some project');
  const defaults = parseOptions([], {}, cwd);
  assert.equal(defaults.dataDir, path.join(cwd, 'atlas-docs-data'));
  assert.equal(defaults.port, DEFAULT_PORT);
  assert.equal(defaults.portExplicit, false);
  assert.equal(parseOptions([], {DATA_DIR: 'env'}, cwd).dataDir, path.join(cwd, 'env'));
  const chosen = parseOptions(['--data-dir', 'tài liệu', '--port', '3200', '--no-open'], {DATA_DIR: 'env'}, cwd);
  assert.equal(chosen.dataDir, path.join(cwd, 'tài liệu'));
  assert.equal(chosen.port, 3200);
  assert.equal(chosen.portExplicit, true);
  assert.equal(chosen.open, false);
  const sameDefault = parseOptions(['--port', String(DEFAULT_PORT)], {}, cwd);
  assert.equal(sameDefault.port, DEFAULT_PORT);
  assert.equal(sameDefault.portExplicit, true);
  for (const args of [['--port', '0'], ['--port', '65536'], ['--port', '1.2'], ['--port'], ['--data-dir'], ['--bad']]) assert.throws(() => parseOptions(args));
});

test('resolveListenPort auto-falls back and respects explicit --port', async () => {
  const held = [];
  const logs = [];
  try {
    // A local Atlas instance may already occupy the default port.
    try {held.push(await holdPort(DEFAULT_PORT));}
    catch (error) {if (error.code !== 'EADDRINUSE') throw error;}
    const next = await resolveListenPort({port: DEFAULT_PORT, portExplicit: false}, message => logs.push(message));
    assert.equal(next, DEFAULT_PORT + 1);
    assert.match(logs.join('\n'), new RegExp(`Port ${DEFAULT_PORT} busy; using ${DEFAULT_PORT + 1}`));

    await assert.rejects(
      () => resolveListenPort({port: DEFAULT_PORT, portExplicit: true}),
      /Choose another --port/,
    );

    for (let port = DEFAULT_PORT + 1; port <= AUTO_PORT_LAST; port++) held.push(await holdPort(port));
    await assert.rejects(
      () => resolveListenPort({port: DEFAULT_PORT, portExplicit: false}),
      new RegExp(`Cannot listen on 127\\.0\\.0\\.1:${DEFAULT_PORT}-${AUTO_PORT_LAST}`),
    );
  } finally {
    await Promise.all(held.map(server => new Promise(resolve => server.close(resolve))));
  }
});

test('guide upgrades preserve personal rules, edited guides and unknown files', async () => {
  const temp = await mkdtemp(path.join(tmpdir(), 'atlas-guide-test-'));
  try {
    const kit = path.join(temp, 'kit'), library = path.join(temp, 'library');
    await mkdir(path.join(kit, 'guides'), {recursive: true});
    const writeKit = async (version, content) => {
      await writeFile(path.join(kit, 'guides/test.md'), content);
      await writeFile(path.join(kit, 'library-AGENTS.md'), 'standard instructions');
      await writeFile(path.join(kit, 'manifest.json'), JSON.stringify({version, files: {'guides/test.md': createHash('sha256').update(content).digest('hex')}}));
    };
    await writeKit('1', 'original');
    await installAgentKit(library, kit, () => {});
    await writeFile(path.join(library, 'AGENTS.md'), 'personal rules');
    await writeFile(path.join(library, '.atlas/guides/test.md'), 'my changes');
    await writeFile(path.join(library, '.atlas/custom.txt'), 'custom');
    await writeKit('2', 'updated');
    await installAgentKit(library, kit, () => {});
    assert.equal(await readFile(path.join(library, 'AGENTS.md'), 'utf8'), 'personal rules');
    assert.equal(await readFile(path.join(library, '.atlas/guides/test.md'), 'utf8'), 'updated');
    assert.equal(await readFile(path.join(library, '.atlas/custom.txt'), 'utf8'), 'custom');
    const backups = await readdir(path.join(library, '.atlas/backups'));
    assert.equal(backups.length, 1);
    assert.equal(await readFile(path.join(library, '.atlas/backups', backups[0], 'guides/test.md'), 'utf8'), 'my changes');
    await installAgentKit(library, kit, () => {});
    assert.equal((await readdir(path.join(library, '.atlas/backups'))).length, 1);
    await writeFile(path.join(kit, 'manifest.json'), JSON.stringify({files: {'../escape': 'bad'}}));
    await assert.rejects(() => installAgentKit(library, kit), /Invalid agent-kit path/);
  } finally { await rm(temp, {recursive: true, force: true}); }
});

test('managed directory links cannot redirect writes', async () => {
  const temp = await mkdtemp(path.join(tmpdir(), 'atlas-guide-link-'));
  try {
    await mkdir(path.join(temp, 'library'));
    await mkdir(path.join(temp, 'outside'));
    await mkdir(path.join(temp, 'kit'));
    await writeFile(path.join(temp, 'kit/manifest.json'), '{"files":{}}');
    await symlink(
      path.join(temp, 'outside'),
      path.join(temp, 'library/.atlas'),
      process.platform === 'win32' ? 'junction' : 'dir',
    );
    await assert.rejects(
      () => installAgentKit(path.join(temp, 'library'), path.join(temp, 'kit')),
      /symbolic link/,
    );
    assert.deepEqual(await readdir(path.join(temp, 'outside')), []);
  } finally {
    await rm(temp, {recursive: true, force: true});
  }
});

const secretCli = fileURLToPath(new URL('../../../app/src/cli/atlas-docs.mjs', import.meta.url));
test(
  'agent sessions isolate projects, enforce approvals and preserve vault revisions',
  {timeout: 45000},
  async (t) => {
    const dir = await realpath(await mkdtemp(path.join(tmpdir(), 'atlas-agent-')));
    const servers = [];
    const old = {...process.env};
    t.after(async () => {
      for (const s of servers) await s.close();
      for (const k of ['ATLAS_DOCS_REGISTRY_DIR', 'ATLAS_DOCS_VAULT_BACKUP_DIR']) {
        if (old[k] === undefined) delete process.env[k];
        else process.env[k] = old[k];
      }
      await rm(dir, {recursive: true, force: true, maxRetries: 3});
    });
    process.env.ATLAS_DOCS_REGISTRY_DIR = path.join(dir, 'registry');
    process.env.ATLAS_DOCS_VAULT_BACKUP_DIR = path.join(dir, 'copies');
    const password = 'test phrase only';
    const root = path.join(dir, 'dự án');
    const second = path.join(dir, 'other');
    const approvals = [];
    let accept = false;
    async function start(project, write, read, ttl) {
      const key = await vault.unlock(project, password);
      const s = await startSession(
        project,
        key,
        {write, read},
        async (msg) => {
          approvals.push(msg);
          return accept;
        },
        ttl,
      );
      servers.push(s);
      return s;
    }
    for (const p of [root, second]) {
      await mkdir(p);
      await initializeFolder(p);
      (await vault.initialize(p, password)).key.fill(0);
    }
    async function call(args, exit = 0, input = '', cwd = root) {
      const child = spawn(process.execPath, [secretCli, 'secret', ...args], {cwd, windowsHide: true});
      let out = '',
        err = '';
      child.stdout.setEncoding('utf8').on('data', (c) => (out += c));
      child.stderr.setEncoding('utf8').on('data', (c) => (err += c));
      child.stdin.on('error', () => {});
      child.stdin.end(input);
      const code = await new Promise((resolve, reject) => {
        child.on('close', resolve);
        child.on('error', reject);
      });
      assert.equal(code, exit, JSON.stringify({args, out, err}));
      if (args[0] === 'run') return {out, err};
      assert.equal(err, '');
      const result = JSON.parse(out);
      assert.equal(result.ok, exit === 0);
      return result.data ?? result.error;
    }
    assert.equal((await call(['status', '--json'])).unlocked, false);
    assert.equal((await call(['list', '--json'], 3)).code, 'VAULT_LOCKED');
    const first = await start(root, true, true);
    const other = await start(second, false, false);
    await assert.rejects(start(root, true, true), /conflict/);
    assert.equal((await call(['status', '--json'])).permissions.write, true);
    const value = 'private-sample\n第二行';
    const input = JSON.stringify({key: 'payment', tags: 'api, ops', category: 'Development', value});
    await call(['add', '--stdin', '--json'], 2, '{');
    await call(['add', '--stdin', '--json', '--dry-run'], 0, input);
    assert.deepEqual(await call(['list', '--json']), []);
    const {id} = await call(['add', '--stdin', '--json'], 0, input);
    const [row] = await call([
      'search',
      'pay',
      '--tag',
      'ops',
      '--tag',
      'API',
      '--category',
      'development',
      '--json',
    ]);
    assert.equal(row.id, id);
    assert.equal('value' in row, false);
    assert.equal((await call(['ref', 'payment', '--json'])).ref, '[[secret:' + id + ']]');
    assert.equal((await call(['get', id, '--json'])).value, value);
    assert.deepEqual(await call(['list', '--project', second, '--json']), []);
    await call(['get', id, '--project', second, '--json'], 4);
    await call(['add', '--stdin', '--project', second, '--json'], 4, input);
    await call(['edit', id, '--stdin', '--json'], 2, '{"tags":"x"}');
    const ui = await vault.unlock(root, password);
    await vault.save(root, ui, {...(await vault.get(root, ui, id)), tags: 'changed'});
    await call(['edit', id, '--stdin', '--json'], 6, JSON.stringify({revision: row.revision, tags: 'old'}));
    const [updated] = await call(['list', '--json']);
    await call(
      ['edit', id, '--stdin', '--json'],
      0,
      JSON.stringify({revision: updated.revision, tags: 'new'}),
    );
    const run = [
      'run',
      '--env',
      'EXAMPLE=' + id,
      '--',
      process.execPath,
      '-e',
      'process.stdout.write(process.env.EXAMPLE.includes("\\n")?"ok":"bad");process.stderr.write("err");process.exitCode=7',
    ];
    await call(['run', '--non-interactive', ...run.slice(1)], 4);
    assert.equal(approvals.length, 0);
    await call(run, 4);
    await call(['delete', id, '--json'], 4);
    assert.equal(approvals.length, 2);
    assert.ok(approvals.every((msg) => !msg.includes('private-sample')));
    accept = true;
    assert.deepEqual(await call(run, 7), {out: 'ok', err: 'err'});
    await call(['add', '--stdin', '--json'], 0, input);
    await call(['get', 'payment', '--json'], 6);
    await call(['delete', id, '--dry-run', '--non-interactive', '--json']);
    await call(['delete', id, '--json']);
    await call(['get', id, '--json'], 5);
    await vault.changePassword(root, ui, password, 'different test password');
    await call(['list', '--json'], 3);
    await first.done;
    assert.equal((await call(['lock', '--project', second, '--json'])).unlocked, false);
    await other.done;
    const registry = process.env.ATLAS_DOCS_REGISTRY_DIR;
    process.env.ATLAS_DOCS_REGISTRY_DIR = path.join(second, 'registry');
    await assert.rejects(start(second, false, false), /denied/);
    process.env.ATLAS_DOCS_REGISTRY_DIR = registry;
    const short = await start(second, false, false, 500);
    const expiresAt = short.status().expiresAt;
    const status = await requestSession(second, {op: 'status'});
    assert.equal(status.data.expiresAt, expiresAt);
    await short.done;
    assert.equal(await requestSession(second, {op: 'status'}), null);
  },
);
