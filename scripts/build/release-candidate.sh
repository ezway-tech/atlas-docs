#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
rev=$(git rev-parse --verify HEAD)
v=$(git show "$rev:app/package.json" | node -p "JSON.parse(require('fs').readFileSync(0)).version")
[[ "$v" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
if git rev-parse --verify --quiet "refs/tags/v$v" >/dev/null; then
  echo "Version $v already tagged. Use a new version." >&2
  exit 1
fi
out=$(mktemp -d "$HOME/atlas-release-$v-XXXXXXXX")
echo "Building $rev in $out"
git archive "$rev" | tar -x -C "$out"
cd "$out"
export ATLAS_RELEASE_REVISION="$rev"
node - "$v" <<'NODE'
const fs=require('node:fs'), assert=require('node:assert/strict')
const v=process.argv[2], lock=require('./app/package-lock.json')
assert.equal(lock.version,v)
assert.equal(lock.packages[''].version,v)
for(const [file,marker] of Object.entries({
 'CHANGELOG.md':'## '+v+' —',
 'docker-compose.hub.yml':'ATLAS_DOCS_VERSION:-'+v+'}',
 'guides/operations.md':'ezwaytechvn/atlas-docs:'+v+'`',
 'guides/npm.md':'atlas-docs@'+v+' ',
 'guides/docker-hub-overview.md':'ATLAS_DOCS_VERSION:-'+v+'}',
 'README.md':"## What's new in "+v
})) assert.ok(fs.readFileSync(file,'utf8').includes(marker),file)
NODE
image=ezwaytechvn/atlas-docs:$v
docker compose -f docker-compose.hub.yml config --images | grep -Fx "$image"
docker build --label "org.opencontainers.image.revision=$rev" --label "org.opencontainers.image.version=$v" -f app/Dockerfile -t "$image" .
python3 scripts/tests/package/docker-projects.py "$image"
npm --prefix app ci --no-fund --no-audit
npm run check:distribution
npm run package:release
npm run test:package
npm run test:upgrade-artifacts
(cd dist && sha256sum -c "atlas-docs-$v.tgz.sha256")
printf '%s\n' "$rev" > dist/verified-revision
echo "Checked $v at $rev in $out/dist"
