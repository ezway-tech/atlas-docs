# Atlas Docs

**Keep your project docs organized, readable, and close to your code.**

Atlas Docs is a local documentation library for browsing, editing, and searching project knowledge. Keep guides, API references, database schemas, and attachments together in a browser interface — with the library stored on your own machine.

[Website](https://atlasdocs.ezway.tech/) · [GitHub](https://github.com/ezway-tech/atlas-docs) · [npm](https://www.npmjs.com/package/atlas-docs) · [Donate](https://atlasdocs.ezway.tech/donate/)

![Atlas Docs with a folder tree, document reader, and table of contents](https://raw.githubusercontent.com/ezway-tech/atlas-docs/main/guides/assets/originals/overview.png)

*The Example project (Little Café content). First launch prepares one durable Example project in Projects.*

## What's new in 6.9.0

- Explore interactive DBML database diagrams with a searchable table list, a mini map, and links between the source and diagram.
- Convert supported SQL schemas to DBML and export SQL for six database engines.
- Preview new documents as you type, keep separate drafts for each format, and find HTML source from its preview.
- Merge data cells, group headers, and enter multiline text in Smart Tables.

[User guide](https://github.com/ezway-tech/atlas-docs/blob/main/guides/user-guide.md#interactive-database-diagrams) · [Release notes](https://github.com/ezway-tech/atlas-docs/releases/tag/v6.9.0)

## What's new in 6.8.1

- Standard is the default at 100%. Choose Compact at 91% to fit more content, Large at 114%, or Extra large at 127%.
- The new scale applies across Projects, Workspace, Help, and the editor. Compact keeps small icon buttons easy to click.
- Atlas keeps your selected size and color settings. Use **Utilities → Appearance → Reset** to return to Standard.

## What's new in 6.8.0

- Edit every Markdown document in Source, Visual, Split Source, or Split Visual. The split preview keeps its scroll position while you type. Open a wider Edit block dialog when a block needs source edits.
- Manage secrets in Secret Manager. The Access Tokens screen shows permissions and expiry, with search and revocation. Viewing a secret opens a wider dialog.
- When Check for updates needs a manual step, copy the npm or Docker command directly from the update dialog.
- On Docker and WSL, automatic vault backup can use the existing registry volume when the backup mount is read-only. The original backup files stay in place. Keep the same Compose project and volumes when you recreate the container.
- Storage & cleanup reports duplicate or unresolved database references and protects attachments used by recoverable Trash entries. Atlas removes repeated navigation preferences on write and retains existing history copies.

## What's new in 6.7.1

- Choose **Save** to save a document and return to reading. Press **Ctrl+S** to save and keep editing.
- If a save fails or you type more while Atlas saves, the editor stays open with your draft.
- To add a **Smart Table**, use the button next to **Insert resource** in the Markdown formatting toolbar.

## What's new in 6.7.0

- Schedule daily or weekly backups in **Backup & restore**. Atlas checks while the project is open and keeps the last seven scheduled ZIPs. Preview a ZIP before restoring it into an empty library.
- In traditional libraries, open **Storage & cleanup → Trash** to recover deleted documents, empty folders and attachments within 30 days. Scan for duplicate files and possible broken links before cleanup.
- Pin important revisions in document history to keep them when Atlas trims older versions.
- In Smart Tables, choose a page size for long results. Use the three-dot menu to manage views and export CSV.

## What's new in 6.6.1

- Select the magnifying glass beside **Topics** to search the project in the same dialog as the top bar. The sidebar no longer opens a separate filter field.
- Contents settings now explain that the two selectors control which heading levels appear in the table of contents.

## What's new in 6.6.0

- Build a **Smart Table** in Markdown. Calculate totals with formulas, filter rows and save a view in your browser. Switch from a grid to a calendar, Kanban board or chart without copying the data.
- Keep key columns visible and expand a row for details. Try **Smart Table** and **Expandable Table** in the Example project under **Start here**.
- Edit CSV, TSV and supported XLSX cells in the file preview. Saving changes the shared attachment wherever it appears. Choose **Copy · Markdown** for a separate table.
- In **Split**, click a preview block to find its source or a source line to find its preview. Turn off **Sync scrolling** to read each side independently.
- Open source directly from a preview header. The contents panel keeps your selected heading highlighted during a jump, and shortcut groups appear only in the All tab.
- In **Secret Manager → Vault options (⋯) → Access Tokens**, create a read-only or full-access token for a local user or agent. Set `ATLAS_TOKEN` in the CLI environment and keep this project open in Atlas on the original local port. Use `atlas-docs secret status --json` to check access.

Back up your project before updating. Managed startup checks registered projects for table upgrades. Keep the upgrade backups and include `.atlas-sheet-history` in filesystem backups.

[Table upgrade and recovery guide](https://github.com/ezway-tech/atlas-docs/blob/main/guides/operations.md#smart-table-upgrades)

## Secret Manager in 6.5.0

- Open **Utilities → Secret Manager** to store credentials in a separate encrypted vault for each local project. Search by key or filter by category and tags.
- Choose **Insert reference** in Source to link an entry from Markdown. A reference such as `[[secret:demo]]` stores the ID in the document. Open it in Atlas to view the value after unlocking.
- Use `atlas-docs secret --help` for terminal access. Export an encrypted vault before moving a project. Document ZIP exports contain references only.
- Atlas checks the backup on writable unlock and saves up to ten encrypted versions per project path after changes. Keep a copy on another device. You need the master password used for that version.

![Secret Manager with sample project entries](https://raw.githubusercontent.com/ezway-tech/atlas-docs/main/guides/assets/originals/secret-manager.png)

[Watch the demo](https://github.com/ezway-tech/atlas-docs/releases/download/v6.5.0/atlas-docs-demo.webm) · [Backup locations and recovery](https://github.com/ezway-tech/atlas-docs/blob/main/guides/operations.md#secret-storage-and-cli)

## Features

- Read and write Markdown with Source, Visual, Split Source, and Split Visual modes
- Live D2 and Mermaid diagrams, plus OpenAPI and SQL viewers
- Preview Draw.io, spreadsheets, notebooks, maps, and 3D models from attachments
- Search documents and comments, browse folders, pin favorites, and use a table of contents
- Comments, attachments, and revision history saved through the app
- Light and dark themes, customizable keyboard shortcuts, and UI languages: English, Vietnamese, Simplified Chinese, Spanish, and Japanese

![Atlas Docs visual editor with formatting tools and Source, Visual, Split Source, and Split Visual modes](https://raw.githubusercontent.com/ezway-tech/atlas-docs/main/guides/assets/originals/editing.png)

## Get started

No source checkout or local Node.js install is required. You only need Docker with Docker Compose.

Upgrading an existing installation? Read **Updating** before replacing your Compose file.

Save the following as `compose.yaml` (or copy [`docker-compose.hub.yml`](https://github.com/ezway-tech/atlas-docs/blob/main/docker-compose.hub.yml) from the repository):

```yaml
services:
  atlas-docs:
    image: &atlas-image ezwaytechvn/atlas-docs:${ATLAS_DOCS_VERSION:-6.9.0}
    depends_on:
      vault-setup:
        condition: service_completed_successfully
    ports:
      - "127.0.0.1:${ATLAS_DOCS_PORT:-17430}:3000"
    environment:
      ATLAS_LIBRARIES_ROOT: /libraries
      ATLAS_DOCS_LIBRARIES_DIR: /libraries
      ATLAS_DOCS_REGISTRY_DIR: /atlas-registry
      ATLAS_DOCS_ALLOWED_ROOTS: /libraries
      ATLAS_DOCS_UPGRADE_BACKUP_DIR: /upgrade-backups
      ATLAS_DOCS_VAULT_BACKUP_DIR: /vault-backups
      NODE_ENV: production
    volumes:
      - atlas-docs-vault-backups:/vault-backups
      - atlas-docs-libraries:/libraries
      - atlas-docs-registry:/atlas-registry
      - atlas-docs-upgrade-backups:/upgrade-backups
    restart: unless-stopped

  vault-setup:
    image: *atlas-image
    user: "0:0"
    network_mode: none
    volumes:
      - atlas-docs-vault-backups:/vault-backups
      - ${ATLAS_DOCS_VAULT_BACKUP_HOST:-./.atlas-vault-backups}:/legacy:ro
    entrypoint:
      - node
      - -e
      - |
        const fs = require('node:fs');
        const dest = '/vault-backups';
        fs.chownSync(dest, 1000, 1000);
        fs.chmodSync(dest, 0o700);
        process.setgroups([]);
        process.setgid(1000);
        process.setuid(1000);
        // Keep imports outside the ten rotating copies. Never replace a previous import.
        for (const dir of fs.readdirSync('/legacy', { withFileTypes: true })) {
          if (!dir.isDirectory() || !/^[a-zA-Z0-9_-]+-[a-f0-9]{24}$/.test(dir.name)) continue;
          const source = '/legacy/' + dir.name;
          const archive = dest + '/legacy/' + dir.name;
          fs.mkdirSync(archive, { recursive: true, mode: 0o700 });
          for (const file of fs.readdirSync(source, { withFileTypes: true })) {
            if (!file.isFile() || !/^atlas-vault-[0-9]{13}-[a-f0-9]{64}\.backup\.json$/.test(file.name)) continue;
            const target = archive + '/' + file.name;
            if (fs.existsSync(target)) continue;
            const tmp = dest + '/.import-' + require('node:crypto').randomUUID();
            try {
              fs.copyFileSync(source + '/' + file.name, tmp, fs.constants.COPYFILE_EXCL);
              fs.linkSync(tmp, target);
            } finally {
              fs.rmSync(tmp, { force: true });
            }
          }
        }

volumes:
  atlas-docs-vault-backups:
  atlas-docs-libraries:
  atlas-docs-registry:
  atlas-docs-upgrade-backups:
```

Start:

```sh
docker compose up -d
```

Open **http://127.0.0.1:17430**. Override the host port with `ATLAS_DOCS_PORT`. Pin a release with `ATLAS_DOCS_VERSION` when using the repository Compose file.

> **Local use:** Atlas Docs does not provide authentication for its write API. Keep the localhost port binding shown above; do not expose the app directly to the internet or an untrusted network.

### Different host port

Create a `.env` next to `compose.yaml`:

```dotenv
ATLAS_DOCS_PORT=17431
```

Run `docker compose up -d` again, then open **http://127.0.0.1:17431**. The container listen port remains `3000`.

### One Projects workflow

npm, source, and Docker all open Projects. First launch creates only Example; create or open your own project from that screen. Example edits and the project list survive container recreation when all standard volumes are retained. Optional `ATLAS_OPEN_LIBRARY` selects an existing project without disabling switching.

Upgrading from the old `/data` configuration requires removing `DATA_DIR` and mounting the old complete library under `/libraries/<project>`. Nothing is moved or deleted automatically. Follow the [migration instructions](https://github.com/ezway-tech/atlas-docs/blob/main/guides/operations.md#upgrade-from-the-old-fixed-data-layout).

## Before an agent generates documents

Create the project in Atlas **before** adding documents. Atlas creates the required database and storage folders:

```text
/libraries/my-project/       # Selected project inside the container
  db.json                    # Required metadata; created and managed by Atlas
  uploads/                   # Attachments managed by Atlas
  history/                   # Revisions managed by Atlas
  docs/
    overview/
      getting-started.md     # Agent-authored document, added after initialization
```

Check container readiness, then confirm these paths exist. An agent must not hand-author `db.json` or create `docs/` before initialization: a directory with `docs/` but no database is refused. Preserve existing files and use the [agent guide's initialization and recovery steps](https://github.com/ezway-tech/atlas-docs/blob/main/guides/agent-guide.md#initialize-before-writing). The guide is also available as [raw Markdown](https://raw.githubusercontent.com/ezway-tech/atlas-docs/main/guides/agent-guide.md); use the matching release tag instead of `main` when needed.

The default Compose uses a **named volume**, not a host `./data` directory. For a host agent, configure a bind mount to the confirmed library root or use authorized access inside the container. Do not write to a guessed host folder. Select the individual project root under the mounted allowed roots, not `/libraries` itself.

Write supported files under `docs/<folder>/` (at most ten folder levels). Atlas discovers them without database registration. Stop the container before bulk disk edits, restart it, and verify the documents appear. Add the agent-guide link and the exact library path to the source project's `AGENTS.md`; agents do not automatically discover sibling instructions.

## Your library stays with you

- **`/libraries`** stores individual projects with documents, attachments, comments, settings, and revision history.
- **`/atlas-registry`** stores the project list and Example identity.
- **`/upgrade-backups`** stores full library backups created during schema upgrades.
- **`/vault-backups`** stores encrypted vault backups.
- ZIP export and restore are available in the app under **Utilities → Backup & restore**. Restore requires an empty target library.

Keep all four volumes when replacing or updating the container. Do not run `docker compose down -v` unless you intend to delete the library volumes.

On Linux bind mounts, if the app cannot write, `chown` host directories to UID **1000** (the image `node` user).

## Updating

This Compose file uses the named volume `atlas-docs-vault-backups` at `/vault-backups`. The setup container sets permissions on this volume, then runs as UID 1000 to copy old encrypted snapshots. Atlas continues to run as the unprivileged node user.

**Existing installations can keep their Compose file.** Update the image and recreate the container with the same project name and volumes. If the image tag is pinned, set `ATLAS_DOCS_VERSION` to a release that includes the fallback. Atlas keeps using a writable `/vault-backups`. If access is denied or the mount is read-only, Atlas uses `/atlas-registry/vault-backups` on the existing registry volume. The server logs the switch. Readable old snapshots are copied into its `legacy` folder outside the ten rotating copies. Originals are untouched. Incomplete imports are retried at startup. Keep both storage locations, including after a permissions change.

If you choose to adopt the new Compose file, keep the same project name, volumes and old host path (`ATLAS_DOCS_VAULT_BACKUP_HOST`, default `./.atlas-vault-backups`). Setup mounts that folder read-only and copies missing snapshots to `/vault-backups/legacy`. Earlier registry backups stay on the registry volume.

Run `docker compose cp atlas-docs:/vault-backups ./vault-export` to copy the primary folder. For fallback copies, also run `docker compose cp atlas-docs:/atlas-registry/vault-backups ./registry-vault-export`. Include these folders in off-device backups. Project ZIPs omit secrets. Never use `docker compose down -v` to upgrade.

Back up all volumes first. Change the image tag to the release you want (or set `ATLAS_DOCS_VERSION`), then:

```sh
docker compose pull
docker compose up -d
```

Use a version tag such as `6.9.0` for predictable updates, or `latest` to follow the latest published image.

An older image may not support a library upgraded by a newer release. If the library schema changed, rolling back also requires a compatible backup.

Readiness: the image HEALTHCHECK calls `GET /api/health`.

## Learn more

Built-in Help is available from the app (Guides, release notes, version details).

- [Source and documentation](https://github.com/ezway-tech/atlas-docs)
- [Report an issue](https://github.com/ezway-tech/atlas-docs/issues)
- [Image tags](https://hub.docker.com/r/ezwaytechvn/atlas-docs/tags)

Atlas Docs is open-source software released under the **MIT License**.
