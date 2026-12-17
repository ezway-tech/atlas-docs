import * as core from '../../app/src/library/index.mjs';
import { upgradeRegistered, upgradeProject } from '../../app/src/lib/table-upgrade.mjs';
import path from 'node:path';

const [action, location] = process.argv.slice(2);
if (action === 'upgrade') {
  const report = await upgradeRegistered(core);
  console.table(report);
  console.log(path.join(core.resolveRegistryDir(), 'table-upgrades', 'report.json'));
  if (report.some((r) => r.status === 'error')) process.exitCode = 1;
} else if ((action === 'restore' || action === 'retry') && location) {
  const root = core.canonicalize(path.resolve(location));
  if (!(await core.loadUserRegistry()).libraries.some((item) => item.path === root))
    throw Error('Project not registered');
  await core.assertWithinAllowedRoots(root, core.resolveAllowedRoots(), { mustExist: true });
  const lock = await core.acquireLibraryLock(root, 'smart-tables');
  try {
    console.log(
      await upgradeProject(core, root, { restore: action === 'restore', retry: action === 'retry' }),
    );
  } finally {
    await lock.release();
  }
} else throw Error('Use upgrade, restore <project> or retry <project>');
