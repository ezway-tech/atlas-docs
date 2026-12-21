#!/bin/sh
# Run under Linux/WSL with Docker Compose. Only disposable projects and volumes.
set -eu
cd "$(dirname "$0")/../../.."
tmp=$(mktemp -d)
project="vault-test-$(basename "$tmp" | tr -dc 'a-z0-9')-$$"
export ATLAS_DOCS_VAULT_BACKUP_HOST="$tmp/old"
mkdir "$tmp/old"
compose() { docker compose -p "$project" -f docker-compose.hub.yml "$@"; }
cleanup() {
  compose down -v
  rm -rf "$tmp"
}
trap cleanup EXIT
docker compose -f docker-compose.yml config -q
compose run --rm -T vault-setup
compose run --rm -T --no-deps -v "$PWD/app/src/library:/test-core:ro" -v "$tmp/old:/old" --entrypoint node atlas-docs --input-type=module <<'JS'
import * as v from '/test-core/vault.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';
assert.equal(process.getuid(), 1000);
fs.mkdirSync('/tmp/project');
const session = await v.initialize('/tmp/project', 'example test password');
assert.equal(session.backupFailed, false);
process.env.ATLAS_DOCS_VAULT_BACKUP_DIR = '/root/denied';
const blocked = await v.unlock('/tmp/project', 'example test password', true);
assert.equal(blocked.backupFailed, true);
assert.equal(blocked.backupAccessDenied, true);
process.env.ATLAS_DOCS_VAULT_BACKUP_DIR = '/old';
await v.save('/tmp/project', session, { id:'example', key:'Example', value:'restore me', category:'test', tags:'test' });
assert.equal(session.backupFailed, false);
JS
original=$(find "$tmp/old" -name '*.backup.json' -type f)
test -f "$original"
digest=$(sha256sum "$original")
# The 6.7.1 bind mount may be readable but owned by root. Simulate it read-only.
docker run --rm -i --network none -v "$tmp/old:/vault-backups:ro" \
  -v "$PWD/scripts/setup:/setup:ro" --entrypoint node "$(compose config --images atlas-docs | head -1)" --input-type=module <<'JS'
import {configureVaultBackups} from '/setup/docker-vault-backups.mjs';
import * as v from '/app/core/vault.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const fallback = '/atlas-registry/vault-backups';
for (const migrate of [true, true, false]) {
  process.env.ATLAS_DOCS_VAULT_BACKUP_DIR = '/vault-backups';
  await configureVaultBackups({migrate});
  assert.equal(process.env.ATLAS_DOCS_VAULT_BACKUP_DIR, fallback);
}
const base = fallback + '/legacy';
const copies = fs.readdirSync(base, {recursive:true}).filter(n=>n.endsWith('.backup.json'));
assert.equal(copies.length, 1);
fs.mkdirSync('/tmp/restored');
const session = await v.restore('/tmp/restored','example test password',JSON.parse(fs.readFileSync(base+'/'+copies[0])));
assert.equal((await v.get('/tmp/restored',session,'example')).value, 'restore me');
assert.equal(session.backupFailed, false);
console.log('Image-only fallback, import, retry and restore passed');
JS
test "$digest" = "$(sha256sum "$original")"
compose run --rm -T vault-setup
test "$digest" = "$(sha256sum "$original")"
# Simulate a conflicting copy on a subsequent upgrade.
echo conflict > "$original"
compose run --rm -T vault-setup
compose run --rm -T --no-deps --entrypoint node atlas-docs --input-type=module <<'JS'
import * as v from '/app/core/vault.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const base = '/vault-backups/legacy';
const copies = fs.readdirSync(base, {recursive:true}).filter(n=>n.endsWith('.backup.json'));
assert.equal(copies.length, 1);
fs.mkdirSync('/tmp/restored');
const session = await v.restore('/tmp/restored','example test password',JSON.parse(fs.readFileSync(base+'/'+copies[0])));
assert.equal((await v.get('/tmp/restored',session,'example')).value, 'restore me');
assert.equal(session.backupFailed, false);
console.log('Vault volume, upgrade, repeat import and restore passed');
JS
