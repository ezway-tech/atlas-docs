# Atlas Docs

**Keep your project docs organized, readable, and close to your code.**

[![npm version](https://img.shields.io/npm/v/atlas-docs.svg)](https://www.npmjs.com/package/atlas-docs)
[![Docker Image Version](https://img.shields.io/docker/v/ezwaytechvn/atlas-docs?label=docker)](https://hub.docker.com/r/ezwaytechvn/atlas-docs)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Atlas Docs turns local Markdown, API definitions, and structured files into a browsable project library. Read, edit, search, and connect your documents in one workspace, with images, comments, and revision history alongside the content.

[Website](https://atlasdocs.ezway.tech/) · [Features](#features) · [Quick start](#quick-start) · [Documentation](#documentation) · [Donate](https://atlasdocs.ezway.tech/donate/)

![Atlas Docs with a folder tree, document reader, and table of contents](https://raw.githubusercontent.com/ezway-tech/atlas-docs/main/guides/assets/originals/overview.png)

*The Example project (Little Café content). Managed source opens Example or a recent project; new user projects start empty.*

## What's new in 6.9.0

- Explore interactive database diagrams with a searchable table list, a mini map, and navigation between DBML source and the diagram.
- Convert supported SQL schemas to DBML and export SQL for six database engines.
- Preview new documents as you type, keep drafts when switching formats, and jump from an HTML preview to its source.
- Merge data cells, group column headers, and write multiline text in Smart Tables.

[Interactive database diagrams](guides/user-guide.md#interactive-database-diagrams) · [Release notes](CHANGELOG.md#690--2026-12-28)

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

## Why Atlas Docs?

For the published npm package, see [Atlas Docs with npm](guides/npm.md). For the Docker Hub image, see [Docker Hub image](guides/operations.md#docker-hub-image-end-users). The source-checkout instructions below remain available for development.

Project knowledge often spreads across setup notes, architecture documents, API specs, and database schemas. Atlas Docs gives those files a shared place to browse and maintain.

- **Find the context you need.** Browse by topic, follow related documents, or search across the library.
- **Make technical docs easier to read.** View diagrams, API endpoints, and SQL schemas alongside your written explanations.
- **Keep the files on your machine.** Store each project in its own library folder and use Atlas Docs alongside your application repository.

## Features

### Organize once, find it again

Group documents into folders, pin frequent destinations, and jump through an article using its table of contents. Search documents, folders, and comments across the library or within one folder. Links between documents and incoming references help you follow the bigger picture.

### Read more than Markdown

Write explanations with Markdown tables, images, and D2 or Mermaid diagrams. Browse OpenAPI definitions with an endpoint viewer. Read highlighted SQL and open DBML for an interactive diagram of tables and relationships. Keep YAML and JSON reference files in the same library. Open **Example → File viewers** to try the hybrid AWS diagram, Draw.io, spreadsheets, notebooks, maps, and 3D models. The [agent guide](guides/agent-guide.md#choose-a-format-for-the-reader) includes copyable examples.

![A D2 diagram connecting the Little Café store to AWS over a site-to-site VPN](guides/assets/d2-hybrid.png)

### Write in the mode that fits

Use **Source** or **Visual** to edit Markdown. Choose **Split Source** or **Split Visual** to see the rendered draft beside the editor.

![Atlas Docs visual editor with formatting tools and Source, Visual, Split Source, and Split Visual modes](https://raw.githubusercontent.com/ezway-tech/atlas-docs/main/guides/assets/originals/editing.png)

*Editing a document in the Little Café sample library.*

Visual keeps complex Markdown such as tables and diagrams in separate blocks. Use **Edit block** to change the original syntax. Structured files use source editing and their corresponding view.

### Keep supporting material close

Upload and reuse images and attachments from the resource library. Preview media, see where a resource is used, and insert it into a document. Crop or annotate an image during the insertion workflow to make a screenshot or explanation clearer.

### Add context and revisit changes

Attach comments to selected passages. Inspect saved revisions, compare changes, and restore an earlier version when needed. Export a ZIP backup to preserve the library, including attachments and metadata.

![Atlas Docs document history with saved revisions and a restore action](https://raw.githubusercontent.com/ezway-tech/atlas-docs/main/guides/assets/originals/history.png)

*Reviewing an earlier revision in the Little Café sample library.*

History records changes saved through the app; direct file edits do not create revisions. Retention is limited, so use backups for long-term recovery. Backup restore requires an empty library. See [history and recovery details](guides/operations.md#history).

The interface also includes **light and dark themes**, **customizable keyboard shortcuts**, and **five languages**: Vietnamese, English, Simplified Chinese, Spanish, and Japanese. Change these under **Utilities**; choosing a language does not translate or change your documents. Guides and demo content are in English.

## Quick start

Requires Node.js **22.12 or newer** for npm and source runs.

**Published package (no checkout):**

```sh
npx atlas-docs@latest
```

Or install globally: `npm install -g atlas-docs`, then `atlas-docs`. Resolves a library from flags/env/config/recent/`./atlas-docs-data`, or opens the Projects screen. Default URL http://127.0.0.1:17430 (see [npm guide](guides/npm.md)).

**Docker Hub image (no checkout):** copy [`docker-compose.hub.yml`](docker-compose.hub.yml), then `docker compose -f docker-compose.hub.yml up -d`. Default URL http://127.0.0.1:17430. The standard Compose persists projects, registry, and upgrade backups. See [Docker operations and migration](guides/operations.md#docker).

**From this repository:**

```powershell
npm run setup
npm run dev
```

Open http://127.0.0.1:3000. All installations open Projects with one durable Example on first launch. Create or open your own project; Atlas initializes its database and storage folders. An existing repository `data/` stays listed if valid. For production, use `npm run build`, then `npm start`.

Or build from source with Docker:

```powershell
docker compose up -d --build
```

Source Compose persists `./libraries`, `./atlas-registry`, `./.atlas-docs-upgrade-backups`, and the `atlas-docs-vault-backups` volume, and exposes http://127.0.0.1:3000.

**Run locally:** there is no login on the write API; keep the application local.

**Want to explore first?** Follow the [Little Café demo instructions](guides/operations.md#keep-existing-data-and-try-the-demo-separately) to try documents, diagrams, attachments, and history in a separate empty library without changing your existing data.

## Use alongside your project

**Initialize the library before an agent writes documents.** `docs/` alone is not an Atlas Docs library. Atlas creates `db.json`, `docs/`, `uploads/`, and `history/`; the agent then writes content under `docs/<folder>/`. Do not ask the agent to invent or patch `db.json`. Follow the [initialization and recovery steps](guides/agent-guide.md#initialize-before-writing).

This example uses a source checkout with the confirmed project folder at `atlas-docs/data/`. Managed source, npm, and Docker may use a different root; confirm it first.

```text
workspace/
  my-product/                 # Your application source
    AGENTS.md                 # Points agents to the documentation instructions
  atlas-docs/
    AGENTS.md                 # Entry point for agents
    guides/                   # Instructions about Atlas Docs itself
    data/                     # Library root: select this in Atlas
      db.json                 # Required metadata, created by Atlas
      uploads/                # Attachments managed by Atlas
      history/                # Revisions managed by Atlas
      docs/                   # Agent writes project documents here
        overview/
        architecture/
        features/
        api/
        operations/
```

Write project documents under `data/docs/`, not `guides/`. Follow the [agent guide](guides/agent-guide.md) for file rules, a document template, and instructions to add to your project's AGENTS.md. Agents working in a sibling repository should not be assumed to discover this repository's instructions automatically.

## Where your data lives

Each library folder holds `docs/`, `uploads/`, `history/`, and `db.json`.

- **Managed source / npm multi-project:** Example and new projects live under the machine application-data libraries directory (override with `ATLAS_DOCS_LIBRARIES_DIR`). Recent entries use a separate registry (`ATLAS_DOCS_REGISTRY_DIR`). An existing repository `data/` library, if present, remains listed.
- **Docker:** individual projects live under `/libraries`; persist `/atlas-registry`, `/upgrade-backups`, and `/vault-backups` as well. Fixed mode is removed in version 6; see the [migration instructions](guides/operations.md#upgrade-from-the-old-fixed-data-layout).

See [operations](guides/operations.md) for a separate documentation repository and full backup instructions.

## Documentation

- [User guide](guides/user-guide.md) — Reading, organizing, editing, attachments, comments, and history.
- [Agent guide](guides/agent-guide.md) — Maintaining project documentation from source evidence.
- [Operations](guides/operations.md) — Installation, demo, Docker, backups, limits, and troubleshooting.
- [Architecture](guides/architecture.md) — Source layout, storage, and rendering.
- [Agent entry point](AGENTS.md) — Rules for agents working in this repository.

**Help is also built in.** Open **Help → Guides** in the top bar to read the English guide in a new tab without closing your draft. It includes local search, a table of contents, and light/dark themes, without relying on an external documentation service. The Help menu also includes release notes, version and update details, and **Support the project**, which opens the [donation page](https://atlasdocs.ezway.tech/donate/).

## Source layout

- `app/src/app/`: Next.js routes, layout, styles, and HTTP API.
- `app/src/components/`: workspace, editors, viewers, and dialogs.
- `app/src/lib/`: file storage, metadata, history, backup, and validation.
- `app/src/library/`: shared library initialization, locking, migration, and recovery.
- `app/src/cli/`: terminal commands for the npm installation.
- `scripts/`: build and setup tools, tests, templates, and fixtures.
- `examples/little-cafe/`: sample content used for the durable Example project and `npm run seed:demo`; [demo image prompts](guides/demo-image-prompts.md) are documented under `guides/`.

## Development

Run `npm run check` for TypeScript and storage checks. Run `npm run build` to verify the production build. The [operations guide](guides/operations.md) lists all commands, integration test prerequisites, and the separate backup load test. Tests should use temporary libraries, not your working data.
