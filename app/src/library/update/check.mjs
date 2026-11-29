import {readFile, writeFile, mkdir} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {detectInstallMethod} from './detect.mjs';
import {stableVersion} from './npm.mjs';

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

function cacheFile() {
  return process.env.ATLAS_DOCS_UPDATE_CACHE || path.join(os.homedir(), '.cache', 'atlas-docs', 'update-check.json');
}

export function updateCheckDisabled(env = process.env) {
  if (env.ATLAS_DOCS_NO_UPDATE_CHECK === '1' || env.ATLAS_DOCS_NO_UPDATE_CHECK === 'true') return true;
  if (env.CI === 'true' || env.CI === '1') return true;
  return false;
}

async function readCache(file = cacheFile()) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

async function writeCache(data, file = cacheFile()) {
  await mkdir(path.dirname(file), {recursive: true});
  await writeFile(file, `${JSON.stringify(data, null, 2)}\n`);
}

/**
 * Fetch latest stable version from the npm registry. Never sends library paths.
 */
export async function fetchLatestVersion(packageName = 'atlas-docs', {timeoutMs = 2500} = {}) {
  const url = `https://registry.npmjs.org/${encodeURIComponent(packageName)}/latest`;
  const response = await fetch(url, {signal: AbortSignal.timeout(timeoutMs), headers: {accept: 'application/json'}});
  if (!response.ok) throw new Error(`Registry HTTP ${response.status}`);
  const body = await response.json();
  if (!stableVersion(body.version)) throw Error('Registry returned an invalid stable version');
  return {
    version: body.version,
    node: body.engines?.node || null,
  };
}

async function fetchDockerVersion() {
  const tags = 'https://hub.docker.com/v2/repositories/ezwaytechvn/atlas-docs/tags';
  const signal = AbortSignal.timeout(10000);
  async function get(url) {
    const response = await fetch(url, {signal, headers: {accept: 'application/json'}});
    if (!response.ok) throw Error('Docker Hub HTTP ' + response.status);
    return response.json();
  }
  const {digest} = await get(tags + '/latest');
  if (!/^sha256:[a-f0-9]{64}$/.test(digest)) throw Error('Docker Hub returned no latest digest');
  for (let page = 1; ; page++) {
    const listing = await get(tags + '/?page_size=100&page=' + page);
    const matches = listing.results.filter(tag => tag.digest === digest && stableVersion(tag.name));
    if (matches.length) {
      const version = matches.reduce((best, tag) => isNewerVersion(tag.name, best) ? tag.name : best, matches[0].name);
      return {version, node: null};
    }
    if (!listing.next) throw Error('Docker latest has no matching stable version tag');
  }
}

export function isNewerVersion(latest, current) {
  const parse = v => String(v).replace(/^v/, '').split('.').map(n => parseInt(n, 10) || 0);
  const a = parse(latest);
  const b = parse(current);
  for (let i = 0; i < 3; i++) {
    if ((a[i] || 0) > (b[i] || 0)) return true;
    if ((a[i] || 0) < (b[i] || 0)) return false;
  }
  return false;
}

export async function checkForUpdate(packageRoot, currentVersion, {force = false, env = process.env, cachePath = cacheFile()} = {}) {
  const install = await detectInstallMethod(packageRoot, env);
  const packageName = install.packageName || 'atlas-docs';

  const channel = install.method === 'docker' ? 'docker' : 'npm';
  if (!stableVersion(currentVersion)) return {skipped: true, reason: 'version', currentVersion, install};
  if (updateCheckDisabled(env)) {
    return {skipped: true, reason: 'disabled', currentVersion, install};
  }

  if (!force) {
    const cached = await readCache(cachePath);
    if (cached && (cached.channel ?? 'npm') === channel && cached.packageName === packageName && stableVersion(cached.latestVersion) && Date.now() - cached.checkedAt < CACHE_TTL_MS) {
      return {
        skipped: false,
        cached: true,
        currentVersion,
        latestVersion: cached.latestVersion,
        nodeRequirement: cached.nodeRequirement,
        updateAvailable: isNewerVersion(cached.latestVersion, currentVersion),
        install,
      };
    }
  }

  try {
    const latest = channel === 'docker' ? await fetchDockerVersion() : await fetchLatestVersion(packageName);
    await writeCache({
      channel,
      packageName,
      latestVersion: latest.version,
      nodeRequirement: latest.node,
      checkedAt: Date.now(),
    }, cachePath);
    return {
      skipped: false,
      cached: false,
      currentVersion,
      latestVersion: latest.version,
      nodeRequirement: latest.node,
      updateAvailable: isNewerVersion(latest.version, currentVersion),
      install,
    };
  } catch (error) {
    return {
      skipped: true,
      reason: 'network',
      error: error.message,
      currentVersion,
      install,
    };
  }
}

export function updateAdvice(install, latestVersion, packageName = 'atlas-docs') {
  const v = latestVersion || 'latest';
  switch (install.method) {
    case 'npm-global':
      return {
        canAuto: true,
        command: `npm install -g ${packageName}@${v}`,
        note: 'Stop Atlas Docs before updating. Uses the npm global prefix of this install.',
      };
    case 'npx':
      return {
        canAuto: false,
        command: `npx ${packageName}@${v}`,
        note: 'npx cache is not modified in place. Run the exact version above.',
      };
    case 'project':
      return {
        canAuto: false,
        command: null,
        note: 'This looks like a project dependency. Use the package manager and lockfile already in that project (for example npm/pnpm/yarn).',
      };
    case 'source':
      return {
        canAuto: false,
        command: null,
        note: 'Source checkout: pull or download the release, run npm run setup && npm run build, then npm start. Do not npm install -g.',
      };
    case 'docker':
      return {
        canAuto: false,
        command: null,
        note: 'Docker: rebuild/pull the image and recreate the container. Keep the same volume.',
      };
    default:
      return {
        canAuto: false,
        command: null,
        note: 'Could not detect the install method confidently. Update using the same method you used to install. Data libraries are not modified by package updates.',
      };
  }
}
