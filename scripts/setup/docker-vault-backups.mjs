import * as fs from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {existsSync} from 'node:fs';

async function checkWritable(dir) {
  await fs.mkdir(dir, {recursive: true, mode: 0o700});
  if (!(await fs.lstat(dir)).isDirectory()) throw Error('Invalid backup directory');
  const probe = await fs.mkdtemp(path.join(dir, '.write-test-'));
  await fs.rmdir(probe);
}

async function importSnapshots(source, destination) {
  const archive = path.join(destination, 'legacy');
  for (const dir of await fs.readdir(source, {withFileTypes: true})) {
    if (!dir.isDirectory() || !/^[a-zA-Z0-9_-]+-[a-f0-9]{24}$/.test(dir.name)) continue;
    const from = path.join(source, dir.name);
    const to = path.join(archive, dir.name);
    try {
      for (const folder of [archive, to]) {
        await fs.mkdir(folder, {recursive: true, mode: 0o700});
        if (!(await fs.lstat(folder)).isDirectory()) throw Error('Invalid archive directory');
      }
      for (const file of await fs.readdir(from, {withFileTypes: true})) {
        if (!file.isFile() || !/^atlas-vault-\d{13}-[a-f0-9]{64}\.backup\.json$/.test(file.name)) continue;
        const target = path.join(to, file.name);
        if (existsSync(target)) continue;
        const tmp = path.join(to, '.import-' + randomUUID());
        try {
          await fs.copyFile(path.join(from, file.name), tmp, fs.constants.COPYFILE_EXCL);
          await fs.chmod(tmp, 0o600);
          // Only publish complete files. Another process may have imported this copy.
          await fs.link(tmp, target);
        } catch (error) {
          if (error.code !== 'EEXIST') console.warn('Vault backup import incomplete. Keeping the original. Retry on restart.', error.code);
        } finally {
          await fs.rm(tmp, {force: true});
        }
      }
    } catch (error) {
      console.warn('Cannot import a vault backup folder. Keeping originals. Retry on restart.', error.code);
    }
  }
}

// Older Compose files bind a host folder owned by root. Never change its ownership.
export async function configureVaultBackups({migrate = true} = {}) {
  const source = process.env.ATLAS_DOCS_VAULT_BACKUP_DIR;
  if (source !== '/vault-backups') return;
  try {
    await checkWritable(source);
    return;
  } catch (error) {
    if (!['EACCES', 'EPERM', 'EROFS'].includes(error.code)) {
      console.warn('Cannot check the vault backup directory.', error.code);
      return;
    }
  }
  const dest = path.join(process.env.ATLAS_DOCS_REGISTRY_DIR || '/atlas-registry', 'vault-backups');
  try {
    await checkWritable(dest);
  } catch (error) {
    console.warn('Cannot write to either vault backup directory. Export an encrypted backup manually.', error.code);
    return;
  }
  process.env.ATLAS_DOCS_VAULT_BACKUP_DIR = dest;
  console.warn('Cannot write to /vault-backups. Using the registry volume for vault backups:', dest);
  if (migrate) {
    try {
      await importSnapshots(source, dest);
    } catch (error) {
      console.warn('Cannot read old vault backups. Keeping originals. Retry on restart.', error.code);
    }
  }
}
