import path from 'node:path';
import {loadCore} from './load-core';
import {isManagerMode} from './library-capabilities';

type PrepareResult = {
  folderMode?: boolean;
  readOnly?: boolean;
  root: string | null;
  lock: {release: () => Promise<void>} | null;
};

declare global {
  // eslint-disable-next-line no-var
  var __atlasPrepare: Promise<PrepareResult> | undefined;
}

/** Prepare the active library once per process; holds the cross-process lock while the server runs. */
export function ensureLibraryPrepared(): Promise<PrepareResult> {
  if (!globalThis.__atlasPrepare) {
    globalThis.__atlasPrepare = (async () => {
      try {
        if (isManagerMode()) {
          return {root: null, lock: null};
        }
        const core = await loadCore();
        // Opaque keys — Next must not inline these as undefined in the server bundle.
        const keys = JSON.parse(
          '["DATA_DIR","ATLAS_APP_VERSION","ATLAS_DOCS_MIGRATE_YES","ATLAS_AGENT_KIT","ATLAS_DOCS_UPGRADE_BACKUP_DIR"]',
        ) as string[];
        const dataDir = process.env[keys[0]];
        const root = dataDir
          ? core.canonicalize(path.resolve(dataDir))
          : core.resolveAppDataRoot(process.env, process.cwd());

        const appVersion = process.env[keys[1]] || '';
        const migrateYes = process.env[keys[2]] === '1' || process.env[keys[2]] === 'true';
        const agentKitPath = process.env[keys[3]] || null;
        const backupDir = process.env[keys[4]];
        const backupParentDir = backupDir ? core.canonicalize(path.resolve(backupDir)) : undefined;

        const result = await core.prepareLibrary({
          libraryRoot: root,
          appVersion,
          allowInit: true,
          allowMigrate: true,
          autoConfirmMigrate: migrateYes,
          agentKitPath,
          backupParentDir,
          holdLock: true,
          log: console.log,
        });

        const unlock = () => {
          result.lock?.releaseSync?.();
        };
        process.once('exit', unlock);
        process.once('SIGINT', unlock);
        process.once('SIGTERM', unlock);

        // Only a managed app startup may sweep the registry. Fixed DATA_DIR
        // processes (including isolated test builds) never touch other projects.
        if(process.env.ATLAS_CLI_MANAGED==='1'&&!result.importInterrupted){
          try{
            const {upgradeRegistered}=await import('./table-upgrade.mjs');
            const results=await upgradeRegistered(core,result.readOnly?{skipRoot:root}:{heldRoot:root});
            for(const item of results)if(item.status!=='current')console.log('[Smart Table]',item);
          }catch(error){console.error('[Smart Table] Could not finish registry scan',error)}
        }
        return {root: result.root, lock: result.lock, folderMode: result.readOnly || result.inspection?.db?.layout === core.folderLayout, readOnly: !!result.readOnly};
      } catch (error) {
        globalThis.__atlasPrepare = undefined;
        console.error('[Atlas Docs] Library prepare failed:', error);
        throw error;
      }
    })();
  }
  return globalThis.__atlasPrepare;
}
