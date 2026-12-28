# Architecture

[Documentation home](../README.md) · [Agent guide](agent-guide.md) · [Operations](operations.md)

Atlas Docs is a local Next.js application. React components provide the workspace; Node.js route handlers read and write a file-backed library. The interface is localized (vi, en, zh-Hans, es, ja) through message catalogs and a browser locale cookie; document content stays as authored. There is no authenticated multi-user write boundary; run it locally.

## Source map

| Location | Responsibility |
| --- | --- |
| `app/src/library/` | Shared library logic: path resolve, inspect, schema, lock, migrate, full backup, agent-kit, update check (no Next.js, no terminal UI) |
| `app/src/cli/` | Argument parsing, prompts, browser open, command router (`start`, `library`, `doctor`, `update`) |
| `app/src/app/` | Next.js layout, page routes, CSS, and catch-all API route |
| `app/src/components/Workspace.tsx` | Main library navigation, reading, editing, search, and dialogs |
| `app/src/components/` | Markdown/OpenAPI/SQL viewers, visual/source editors, resource library, history and utility dialogs |
| `app/src/lib/store.ts` | Catalog scanning, folder/document operations, metadata access, revisions, and in-process write coordination |
| `app/src/lib/runtime-prepare.ts` | Loads `core` and runs the shared prepare pipeline when the server starts |
| `app/src/lib/data-root.ts` | Resolve the active library root for the app process |
| `app/src/library/user-registry.mjs` | Machine-local recent libraries (outside library folders) |
| `app/src/library/fs-policy.mjs` | Allowed roots and folder browse containment |
| `app/src/cli/start.mjs` | Supervises child runtimes; serializes update and library switch |
| `app/src/lib/backup.ts` | ZIP import/export; import stages go through core schema checks |
| `app/src/lib/asset-references.ts` | Reference scanning and cleanup eligibility |
| `app/src/lib/` | Shared types, history/backup policies, asset validation, parsing, and shortcuts |
| `app/src/lib/i18n/` | Locale detection, message catalogs, formatting helpers, and API error keys |
| `app/src/middleware.ts` | Sets the `atlas-locale` cookie from Accept-Language on first visit |
| `scripts/setup/` | Library bootstrap and demo seeding |
| `scripts/tests/app/` | App tests and browser fixtures |
| `examples/little-cafe/` | Sample content for the durable Example project and `seed:demo` |
| `scripts/templates/` | Library `AGENTS.md` template and agent-kit composition inputs |
| `scripts/build/` | Release packaging, Help preparation, agent-kit composer, and process helper |
| `scripts/tests/` | App, library, CLI, and package tests; shared test helpers |

Paths in this table are relative to the repository root. The root package forwards npm commands into `app/`; dependencies are installed there.

All development tools live under `scripts/`. Node tools outside the app resolve dependencies through `scripts/dependencies.mjs`; no root dependency installation is needed. Tests are grouped into `app`, `library`, `cli`, and `package`, with shared helpers. New test builds, bundles, reports, and Help captures go under `app/test-results/`. Older ignored build caches may remain locally; they are not source folders.

The npm distribution packages `bin/`, `core/`, `runtime/`, `demo/`, and `agent-kit/`. All launchers use Projects with a durable Example. Docker persists `/libraries`, `/atlas-registry`, and `/upgrade-backups`; it bundles the same agent-kit as npm. Schema-upgrade backups stay outside each project. See [npm usage](npm.md) and [operations](operations.md).

Source, CLI, and Docker run a supervisor parent that spawns one child runtime per open project. Switching projects stops the child, releases the lock, and starts a new child with a fixed `DATA_DIR` — it does not mutate `DATA_DIR` inside a running Next process or restart the whole container for the usual switch path. A project folder is the parent that contains `docs/`, `uploads/`, `history/`, and `db.json` (do not select `docs/` alone).

## Versions

| Concept | Where | Notes |
| --- | --- | --- |
| App SemVer | `app/package.json` (single source) | PATCH compatible fixes; MINOR compatible features; MAJOR breaking changes |
| `schemaVersion` | Integer field in `db.json` | Current value **1**. Independent of app SemVer |
| Agent-kit | `.atlas/manifest.json` | Tracks app version and checksums of managed guide files |
| ZIP backup format | `atlas-manifest.json` `version` | Archive format (still **1**); not a substitute for `schemaVersion` |

## Library open pipeline

Every entry point (npm CLI server, source bootstrap + runtime, Docker) uses `core` prepare in this order:

1. Resolve the library path.
2. Inspect read-only (`missing` / `empty` / `ready` / `legacy` / `newer` / `unknown` / `interrupted`).
3. Acquire the cross-process lock (`.atlas-docs.lock`).
4. Recover a safe interrupted migration when possible; import journal recovery stays in the app store.
5. Init or migrate only when allowed and confirmed.
6. Sync agent-kit when a kit path is configured.
7. Start serving; open the browser from the CLI after health checks.

The server process owns the lock for its lifetime. A second Atlas Docs process on the same canonical library path is refused. The lock coordinates Atlas Docs processes only; it does not block external editors. Runtime session headers (`X-Atlas-Runtime`, `X-Atlas-Library`) prevent a previous browser tab from reading or writing after a library switch reuses the same listen port.

## Data model

Each child runtime receives the selected project root as internal `DATA_DIR`. Public launchers reject the obsolete `DATA_DIR` and fixed-mode configuration. Source/Docker accept `ATLAS_OPEN_LIBRARY`; npm accepts `--data-dir` or project config. These select a project without disabling switching.

| Library path | Contents |
| --- | --- |
| `docs/` | User Markdown, YAML, SQL, DBML, JSON, and HTML files, grouped in folders |
| `db.json` | `schemaVersion`, assets, folders, comments, navigation order, and settings |
| `uploads/` | Attachment bytes referenced by asset IDs |
| `history/` | Revision content and metadata; legacy observed-content copies, if present |

## Request and save flow

1. The workspace requests documents, folders, settings, and other library data through `/api/` routes.
2. The API validates inputs and delegates to storage or feature modules. Viewers render the resulting document according to its format.
3. Saving changed content through the app captures the previous content as a revision, writes the replacement through a temporary file, applies history limits, and invalidates the catalog entry. Saving identical content creates no revision.
4. Direct filesystem edits are found by later scans but bypass revision creation and server write coordination. Reload the browser to request fresh data.

Metadata writes also use in-process queues inside one server. Cross-process exclusivity for open/migrate is the file lock above.

## Rendering and editing

Markdown supports headings, tables, links, images, Mermaid, and embedded structured content. Dedicated components render OpenAPI and DBML. Monaco displays highlighted SQL. Source, Split, and Preview handle complex Markdown; the visual editor is gated when its round trip could lose syntax. See the [user guide](user-guide.md) for workflows.

### Database diagrams

SQL files and SQL fences use Monaco. DBML files and DBML fences use the interactive diagram component. The local POST /api/erd handler checks the runtime and library headers and accepts text only. It reads DDL with the DBML parser or the SQLite parser, returns a serializable schema, and generates DDL on request. The renderer binds each relationship to column handles. A DBML document keeps Atlas view metadata and logical references in a versioned comment. The normal document API handles conflicts and history. Logical references are excluded from exported DDL.

## Backup and recovery boundaries

The vault API and CLI share the project lock and encrypted record format in `vault.mjs`. Vault writes create independent encrypted snapshots outside the project. A failed snapshot sets `backupFailed` on the response while the committed change remains saved. Document ZIPs keep references only. See [vault recovery](operations.md#secret-storage-and-cli).

ZIP export snapshots library data and includes a versioned archive manifest with hashes. Import validates an archive and runs the same schema checks/migrations as library open before changing the target. An import journal supports interrupted-import recovery. Schema upgrades use a separate full filesystem backup outside the library tree (not limited by the UI ZIP ceiling). See [operations](operations.md).

## Development verification

Use `npm run check` for type checking and storage tests, `npm run test:core` for shared library tests, and `npm run test:cli` for CLI/agent-kit checks. UI and integration scripts have prerequisites in [operations](operations.md). Use temporary libraries. Documentation changes alone require content/link verification, not a production build.

## Bundled Help

The workspace Help dropdown links to guides, bundled release notes from `CHANGELOG.md`, version/update controls, and project support. The logo opens the local workspace home. The version number opens the Atlas Docs releases page in a new tab. Skipping an update hides the highlight in this browser until a newer release. **What's new** links to the GitHub changelog for versions not yet installed. The running version is bundled from `app/package.json`, with the npm CLI supplying its installed package version at runtime. Development does not query the registry. Production checks share the 24-hour core cache; a manual refresh bypasses that cache but respects disabled checks.

`GET /api/update-status` reports the version, development flag, install method, check status, update capability, instructions, and any update operation. `POST /api/update` accepts only a same-origin request with `X-Atlas-Update: 1`; no package name, version, path, or command is accepted from the browser. A private IPC request asks the CLI parent to revalidate the latest stable version, npm global prefix, and Node requirement. Duplicate jobs are refused. The CLI stops the runtime before invoking npm, verifies the installed version, and launches a fresh CLI with the same library and port. Progress is stored in a private temporary directory outside the library and passed to the new process. The next runtime marks success only after readiness and version verification.

`/help` and `/help/[slug]` use a separate read-only layout. The client shell does not mount the library workspace for these routes. A fixed allowlist in `scripts/build/prepare-help.mjs` converts repository Markdown into a generated JSON bundle before dev/build/typecheck. Article text and its search index stay local; unknown slugs return 404. Relative guide links are mapped to Help routes and image paths to `/help-assets/`.

The prepare step also copies `guides/assets/` into generated public assets. Docker copies the Markdown sources before building; the existing public/static copy steps carry the images into the runtime image. Do not edit the generated JSON or public copies. Edit the Markdown or original assets, then rerun the prepare step/build.

## Project manager and folder picking

The source launcher reuses the CLI child supervisor with a source Next entry point. It does not mutate the active data root in a live process. All supported launchers allow project switching. After a successful project switch, reloading the workspace keeps the open project and does not reopen the project manager.

Managed startup opens the valid recent project when present; otherwise it ensures the durable **Example** project once and opens it. An existing repository `data/` library is registered in the project list and is not replaced by Example. Docker uses the same startup flow and persists Example identity in its registry.

On a local desktop (`ATLAS_LOCAL_DESKTOP=1`), `POST /api/libraries/pick-folder` opens a native OS folder dialog (mockable with `ATLAS_DOCS_PICK_FOLDER_MOCK` in tests). Without a desktop, the UI browses only within `ATLAS_DOCS_ALLOWED_ROOTS`. `POST /api/libraries/reveal` opens the active project folder, or a registered project selected by its registry ID, after path and access checks. It does not accept arbitrary paths or commands. Empty folders can be initialized in place after confirmation (`initialize-empty`); unknown folders are refused without conversion or copy. Missing registry paths can be relocated or removed from the list without deleting files.

The Example pointer lives in the machine registry under `demo-state/source.json`, outside user projects. Creation is serialized with a registry-side lock. A missing Example may be recreated in a new empty location; an invalid existing Example is not overwritten.

Preparing Example also registers it without changing the most recently opened project. The recent-project API resolves Example identity from that pointer, not its display name, and returns `isExample` and an explicit `exampleError` when unavailable. The project manager displays Example first, each current/recent project once, and missing locations in a collapsed section.

### Project selection routes

`/` redirects to `/projects`, which renders the project list without mounting Workspace or fetching document data. `/workspace` is the workspace home; document, folder, media, and Help routes keep their URLs. Shell loads Workspace dynamically only after validating the runtime session. Missing sessions and unacknowledged switch errors return to Projects. Selecting the current project acknowledges a recovered runtime without restarting it; switching projects waits for the new runtime before entering `/workspace`. Reloading workspace routes does not require selecting the project again.
