# User guide

[Documentation home](../README.md) · [Agent guide](agent-guide.md) · [Operations](operations.md)

Atlas Docs organizes a local document library. The interface supports Vietnamese, English, Simplified Chinese, Spanish, and Japanese. Choose a language from **Utilities → Language**; the browser stores that choice in a cookie and does not rewrite library files. Appearance settings (size and color palette) live under **Utilities → Appearance** on Projects and the workspace, and on the **Appearance** button in Help. This guide uses English feature names. Start with the [installation instructions](operations.md#install-and-run) if the app is not running.


Use the **?** button in the folder tree or comments panel to open its tips. Press **Escape** to return to the workspace.

Use **Extend downward** on a Markdown preview to see more of it in the page at the current zoom. Use **Restore preview height** to return to the original height. **View fullscreen** fills the browser viewport. Press **Escape** to return. Where the hand button is available, turn it on to drag through scrollable content, including long tables and embedded HTML. Turn it off to use links and controls again. Use the table view selector to read each row as labeled fields or swap rows and columns. Grid view keeps the column headers visible. On Markdown tables with a single header row and no merged cells, use **Columns** to hide fields or show them all. **Search & filter** searches all columns, including hidden ones. Select a column and enter a second phrase to narrow the matching rows. Use **Sort** to order the matching rows by a column, or select **Original order** to undo sorting. These settings carry over to fullscreen and other table views without editing the document. Code previews offer line wrapping, and Mermaid diagrams can fit the available width.

Hold the middle mouse button and drag to move a diagram. Drag with the left button to select text labels, including in a zoomed or fullscreen view. Labels rendered as part of an image cannot be selected.

### Remember a preview

In a Markdown article, open the bookmark menu on a preview. **Save current view** takes a snapshot. **Auto-save changes** keeps it up to date and starts off by default. **Stop auto-saving** keeps the latest view. **Set as default for this type** applies to other previews of that type in the project the next time they open. A saved block takes priority. **Reset this view** removes the block settings and applies the type default, if any. **Remove type default** removes the shared preset for future opens.

Views remember zoom, extended height and available display options such as code wrapping, diagram fit and source or split mode. Markdown tables remember visible columns, the column filter, sorting and layout. The general search box stays temporary. CSV and Excel previews remember their grid filter, sort and active sheet where available. Fullscreen, hand mode and scroll offsets are temporary.

Atlas stores these choices in IndexedDB in this browser profile for this site and project. Anyone using the same browser profile can see saved filters. Clearing site data removes them. Views do not change the Markdown file or travel with project backups. Atlas matches blocks by content and uses column names and nearby headings for tables. Substantial edits or duplicate blocks can prevent a match. After Atlas detects a missing block or document, it keeps the settings for 30 days and removes them on a later project visit.

## Manage projects

A traditional Atlas library is one folder that holds `docs/`, `uploads/`, `history/`, and `db.json`. The first launch prepares the sample **Example** project. Later launches prepare your most recent valid project, but you enter the workspace only after choosing a project. The home page opens the separate Projects screen. Select a project to load the workspace. Reloading a workspace or opening a document link keeps that page.

Use the **Project · name** control in the top bar to leave the workspace and open the separate **Projects** page. Unsaved changes must be saved first or discarded through the confirmation dialog. The Projects page uses the same top bar style as the workspace (brand on the left; Help and Utilities on the right). Bundled Help also uses that top bar, with Back to library and Appearance controls; guide text stays in English. The page uses a list on the left and project details on the right. It shows a project count and a search box for name or path. **Example** is first, then your other projects in the order you set. Drag non-Example rows to rearrange that order (saved on this machine). Select a project to review its path, status, and a short summary (topics, folders, documents, comments, assets, and schema version). Then use **Open project**. Double-click a row also opens it. **Browse for project** uses the operating-system folder dialog on a personal desktop. In Docker or other environments without a local desktop, browse stays inside the storage mounts the app is allowed to see.

### Open an existing document folder

1. From **Projects**, choose **Browse for project** and select the folder containing your files. Atlas creates its metadata in that folder. Your files keep their names and locations.
2. Use the same workspace as Example. Expand your project in the sidebar and select a document. Markdown, SQL and OpenAPI have dedicated previews. Other supported text formats show their source. Other files stay in their original locations.
3. Choose **Edit**, change the text, then **Save**. The original file changes on disk. Use **History** to review and restore an earlier version. If an external edit conflicts with a draft, copy your draft, reload the document and reconcile the edits before saving.

![Select Browse for project on the Projects screen](assets/open-existing-folder.png)

![Select Getting started.md in the original folder tree](assets/folder-project-tree.png)

![Save your changes to the original file](assets/folder-project-edit.png)

Projects shows a read-only badge even when that project is open. Read-only folders and folders with another application's database can be viewed. Projects with damaged Atlas metadata need recovery from a known backup. **Remove from list** forgets the location. Disk deletion and traditional library ZIP import are disabled for in-place folders. To back up this layout, close Atlas and back up the whole folder, including hidden revision files. To restore, open a separate restored copy.

**Missing locations (N)** stays as one summary line below the list. Select **Manage** to open a compact, scrollable dialog with search by name or path. Each row has a menu to **Choose location again** or **Remove from list** (with confirmation). **Remove all missing entries** asks for confirmation and only removes missing entries from the list. Removing from the list does not delete files on disk. If Example cannot be prepared, its row shows an unavailable status and error details.

Each project's menu contains **Open in Explorer** and **Copy path**, with rename, **Remove from list**, and **Delete project folder** for your registered projects (not Example, and not the project open in this session). Both remove and delete ask for confirmation. **Remove from list** only updates the registry. **Delete project folder** permanently deletes that folder on disk, then removes the registry entry. **Open in Explorer** reveals that project in the local file manager on desktop launches. All supported installations use Projects and allow switching. Docker persists projects under `/libraries`, with a separate persistent registry and upgrade-backup volume.


## Create your first document

1. Create a folder with **New topic** and choose **New document** in the folder's actions.
2. Enter the **Title**, choose the **Document type**, and confirm the **Folder**. The dialog opens at 95% of the screen with Markdown selected.
3. Edit the source on the left and check the live preview on the right. Drag the divider or focus it and press the arrow keys to resize the panes. On a narrow screen, switch between **Source** and **Preview**.
4. Choose **Create** to save the current format and open the document. Switching between Markdown, YAML, SQL, DBML, JSON and HTML keeps each draft until you create a document or discard the drafts.

New projects begin empty. The built-in **Example** project already includes the sample Little Café documents. Start at **Start here → Welcome to Little Café → Explore Atlas Docs**. Your own projects and Example do not overwrite each other.

For **HTML**, select text in either pane to highlight the matching source or rendered text. Use **Select to find source** to locate the HTML for a preview element such as an image or button.

## Projects

Atlas Docs keeps the app separate from your data. Each project is a folder you choose. One running app serves one project and holds its lock. Use the project name in the top bar to open the project manager, switch projects, rename a display name, remove an entry from the list (files on disk are not deleted), or delete a project folder from disk after confirmation.

Opening a project from the UI does not rewrite `atlas-docs.config.json`. Project-aware CLI users still bind a path with `atlas-docs library use`.

For two projects at once, start two CLI processes with different `--data-dir` and `--port` values. See [npm usage](npm.md#library-location).

## Organize your library

![Atlas Docs in English with library navigation and reading panels highlighted](assets/overview.png)

The numbered outlines locate the library navigation and the reading side panel. Use the tree to open an article, then its contents to jump to a heading.


Use folder actions to create a **Subfolder**, change **Rename / cover**, or choose an icon. A traditional library supports up to ten folder levels. Opening a document expands its parent folders. Use **Collapse all** to close all branches. Drag the grip beside a folder or document and drop it above or below another item with the same parent. Folders and documents can be mixed. The row menu also has **Move up** and **Move down**. Open a document row menu to rename its display label, copy its link, or pin it. Renaming the label preserves its file name and links. Drag the right-panel tabs (**Contents** / **Comments**) to reorder them on this browser. You can also drag the sidebar section headers (Hidden / Pinned / Topics) and items in the Pinned or Hidden lists.

This browser remembers which desktop panels, sidebar sections and folders you left open in each project. It also remembers the last tab you selected (**Contents** or **Comments**). On smaller screens, panels start closed and you can open them without changing your desktop layout.

Use **Pin** for frequent destinations and **Hide from sidebar** to reduce clutter. Hidden folders remain in the library and can be shown again from the dashboard. Hiding is not access control or deletion. A folder must be empty before it can be deleted.

### Ignore files and folders

Create one `.atlasignore` file at the project root, next to `db.json`. For a folder opened directly, use the folder you opened. Save the file as UTF-8 and reload Atlas after changing it. Use Git ignore patterns with forward slashes, one per line.

```text
# Skip every directory named private
private/
# Skip draft files except this one
*.draft.md
!public.draft.md
# Skip one file in a traditional library
/docs/topic/notes.md
```

Paths start at the project root. A leading slash anchors a pattern there. To keep a file inside a directory, exclude the contents with `drafts/*` and then add `!drafts/keep.md`. Atlas skips an excluded directory without looking inside it.

Ignored files stay on disk. Atlas leaves them out of browsing, search, direct access and folder imports. Remove a rule and reload to see them again. Traditional library ZIP exports omit ignored documents and their revisions. Back them up separately. Shared uploads and database records can still be in the ZIP. Atlas may pause media cleanup when it cannot check all references.

## Read and navigate

Open **Help** in the top bar for **Guides**, **Release notes**, **Version & updates**, and **Support the project**. Guides, release notes, and support open a new tab, so your current draft stays open. Support is no longer in the library sidebar.

The Atlas Docs logo opens the [project website](https://atlasdocs.ezway.tech/). To support development, open **Help → Support the project** or visit the [donation page](https://atlasdocs.ezway.tech/donate/).

The running version appears next to the Atlas Docs brand. When a newer stable version is available, that chip highlights lightly. Open it (or **Help → Version & updates**) to update, open **What's new** on GitHub for the latest release notes, or choose **Skip this version** to hide the highlight until a newer release appears. Local **Help → Release notes** shows the changelog bundled with the version you already run. Development mode shows **Development** and does not check for updates. A failed check is shown as unavailable, not as up to date.

A verified global npm installation started by the Atlas Docs CLI can use **Update and restart**. Save or discard drafts first, confirm the restart, and wait for the page to reconnect. If automatic installation is unavailable or fails, use **Copy** beside the manual update command. The recovery command restores the previous version. For Docker, select your Compose file or source build. For the standard Docker Hub setup, set the displayed version in the original `.env` file, then run the Compose command in the same folder. Keep all volumes. See [update instructions](operations.md#update-an-installation).

Open a document from the library tree. Use **Contents** to jump to headings. **Contents settings** controls the **From level** and **To level** range. The default is H1–H3; select H6 as the upper level to include deeply nested sections. Raising the upper level opens branches containing newly included headings. Saved preferences may change the range.

Follow document links and inspect incoming links to related articles. Open images or diagrams to inspect them at a larger size. Markdown can include tables and Mermaid diagrams; OpenAPI files have an endpoint viewer, SQL files have a syntax-highlighted code viewer, and YAML/JSON can be read as source. A displayed API definition does not mean a live API service is supplied.

### Interactive database diagrams

In the Example project, open **Ordering → The ordering app** and follow the **DBML diagram** link to try it.

Choose **Edit** on a DBML file to change its source. Use **Split** to see the diagram as you type, then choose **Save** to update the file.

In reading mode, open a DBML file to see the code on the left and the diagram on the right. Drag the divider to resize the panes, or use the arrow at the divider to hide or show the code. At narrow widths the panes stack. The code starts locked. Unlock the code to try changes in the diagram preview. Locking it again keeps those changes on screen and blocks typing. Changes made in this preview are temporary. The status bar shows table and group counts and any syntax issues.

Find a table in the code pane and choose it to focus the diagram. Select text in Monaco and use **Find in diagram** from the context menu. On the diagram, right-click a table, field or relationship and choose **Go to source**. Use the arrow at the top right of the diagram to see schemas and DBML groups together. All sections start expanded. Search by table, schema or group name and show or hide entire sections or individual tables.

Scroll to move vertically. Hold Ctrl (Command on macOS) and scroll to zoom. Drag the empty canvas with the left button to select tables or with the middle button to pan. Drag a table header to move it. Drag the group name or the empty space on its header to move the whole group. Only the chevron collapses or expands a group. You can also focus the table or group name and use the arrow keys to move it.

Choose the palette on a table header to pick a color or enter a six-digit HEX value such as `#316896`. Choose **Apply** to use it on the table and mini map, or **Reset** to follow the theme. Table colors are saved in this browser with the diagram layout.

Use **Auto arrange** next to **Line style** in the preview header to arrange groups in columns or rows. **Restore original layout** returns to the positions and group states in the document. Atlas remembers positions, collapsed groups, line style and mini map visibility in this browser for each library, document and diagram. These settings do not change the DBML file.

Use **Line style** next to **Export SQL** to choose rounded, square, curved or straight connections. Lines may bend around tables. Hover over a connection or focus it with the keyboard to see the relationship at both ends. A crow’s foot marks the many end. **1** means exactly one and **0..1** means zero or one. The many end defaults to `0..*` because a required foreign key alone does not require every parent to have a child. If your model requires at least one, right-click the line and choose `Set … to 1..*` for that end. This display setting stays in your browser. Moving dots travel from the parent key to the foreign key unless reduced motion is enabled. Drag the mini map at the bottom right to pan, or scroll over it to zoom. Use **Mini map** to hide or show it.

Choose **Save as DBML** on a SQL document to create a separate design while keeping the SQL file. Choose **Export SQL** in DBML to review and download PostgreSQL, MySQL, SQL Server, Oracle, SQLite or Snowflake DDL.

## File previews

Open a file from an in-place project tree or select an upload in Resources. Use the preview header to expand it or download the original. Text files also offer Source and Split. In Markdown, insert a supported file from Resources or reference a file beside the document:

```artifact
{"name":"sales.csv","src":"sales.csv"}
```

- HTML runs inline scripts in an isolated frame. Local stylesheets, scripts and images can be resolved in folder projects. SVG opens as an image.
- DOCX displays pages with a heading outline sidebar, search, page navigation, and zoom controls. XLSX, CSV and TSV display searchable, sortable tables with column stats and Excel formula inspection. PPTX renders slides directly in the browser with slide titles, speaker notes, and a thumbnail grid overview.
- JSON, YAML and XML display expandable trees with path copy and table view for arrays of records. SQLite supports table browsing, schema inspection, and an interactive SQL query console. Parquet supports column schema inspection, filtering, and paging.
- Mermaid, PlantUML, Graphviz, BPMN, Draw.io, Excalidraw and XMind run directly in the browser with pan/zoom, node search, inspector panels, and SVG or PNG export.
- Jupyter displays saved cells with a heading outline, code/output toggles, and code copy. Vega and Vega-Lite support chart interaction and image export.
- MP4, WebM, MP3 and WAV use the media player. Playback depends on browser codec support. Rotate glTF, GLB or STL models by dragging, switch wireframe/grid/camera presets, or double-click to reset. GeoJSON displays a searchable feature list, local geometry, and feature properties.

## Secret Manager

Atlas checks for an encrypted backup when you unlock a writable vault and saves a copy after changes. It keeps up to ten versions outside the project. Older versions may contain deleted entries and require an earlier password. If a backup warning appears, export an encrypted copy manually. See [backup locations](operations.md#secret-storage-and-cli).

![Secret Manager showing sample credentials by category](assets/originals/secret-manager.png)

Open **Utilities → Secret Manager** in a local workspace. Choose a master password of at least 12 characters. Use the eye button to show or hide a password. Use **Lock** when you leave. The vault locks after 15 minutes without vault activity. Switching projects or reloading the page also requires another unlock.

While unlocked, choose **Vault options → Create recovery code** and confirm your master password. This locks the vault and replaces any previous code. Save the code outside the vault. You can view it once for five minutes. Anyone with the code can reset the password.

Choose **Forgot password?** to enter your code and set a new password. Unlock again and create a new code. Changing or resetting the password invalidates the code for the current vault. If you have no code, you can restore an encrypted backup in another project without a vault if you remember its original password. This only restores entries saved in that backup.

Open **Vault options (⋯) → Access Tokens**, name the token, choose read only or full access and set an expiration. Choose **Create token** and copy it now. Share it through a secure channel. The recipient sets `ATLAS_TOKEN` on this machine. Keep the project running in Atlas. Locking the UI leaves tokens active. Search the **Active tokens** table by name. Check the permissions and expiration before choosing **Revoke** to stop access. Choose **All entries** to return to Secret Manager. See [access tokens](operations.md#access-tokens).

On the Secret Manager page, search by key or open **Filters**. Search for one category and select any number of tags. Entries must match every selected tag. Use **Clear filters** to keep your search and remove the selections. Select a card to view an entry. Use the pencil to edit it or the trash icon to delete it.

Choose **Add entry**, give it a **Key** and choose **Text** or **File**. Text preserves line breaks and spaces. File accepts one file of any format up to 10 MB. Atlas encrypts its original name, size, type and contents. Open the entry or its reference and choose **Download** to save an unencrypted copy. Use **Edit** to replace a file without changing its references. Leave the file picker empty to keep the existing file.

Use **Category** and comma-separated **Tags** to group entries. Both are optional and encrypted. A category never creates a folder.

In the source editor, choose **Insert reference**, select an entry and insert its reference. To copy a reference, open the entry and select **Entry actions** (⋯) → **Copy reference**. Use `[[secret:demo]]` in Markdown, a table cell or the visible text of an HTML preview. Use the ID from Atlas. Changing a key or category keeps the same ID. Opening a reference displays an Atlas dialog. Embedded scripts do not receive secret values. Copying a value places it on the system clipboard. Clipboard history may retain it.

Open **Vault options** (⋯) to change the master password or choose **Export encrypted vault** to save a separate backup. The document ZIP contains references only. To restore the vault, open Secret Manager in an initialized project without a vault, choose **Restore vault**, and enter the password used when you made the backup. Full filesystem backups include the hidden `.atlas-vault` folder. Deleting a project from disk also deletes its vault.

## Project dictionary

Open **Utilities → Project dictionary** to find, add, edit, or delete terms. Each term has a name and definition. Add aliases such as abbreviations, a topic, a usage example, or a related document when helpful. Multiple terms can share an alias. Search by name, alias, or definition. Combine a topic filter with **Without a linked document** to find entries to complete. Use **Recently updated** to see recent edits first. Older entries without an update date appear last in this view.

Select text while reading Markdown and choose **Look up term** to open quick search on **Terms**. Results start collapsed. Expand a term to see its definition, aliases, usage example, and related document when available. If nothing matches, choose **Search documents** to keep the same query. Press Escape to return to the article. Read-only projects support lookup.

## Search

Open **Search** in the header and type in the dialog. **All** searches terms, folders, documents, and comments. Choose **Documents** or **Terms** to narrow the results. Exact term names and aliases appear first. Use **Search in folder** from a folder's actions to narrow the scope, then **Search all** to clear it. Use the find-in-document command for the current article.

Default library search is Ctrl+K on Windows/Linux or Command+K on macOS. Shortcuts are customizable; inspect **Utilities → Keyboard shortcuts** for your actual bindings.

## Write and edit

![Visual editor showing the mode selector and editable content](assets/editing.png)

Choose **Edit**. Each Markdown document remembers its last mode.

- **Source** edits the Markdown text.
- **Visual** edits text and formatting directly. For tables, diagrams, checklists, code and other special blocks, choose **Edit block** to change the original Markdown. Choose **Apply** to update the draft or **Cancel** to discard that block edit.
- **Split Source** shows the Markdown and a live preview.
- **Split Visual** shows the visual editor and a live preview.

Both split modes refresh the preview 300 ms after you pause typing. Switching modes does not rewrite the document. Changes to a block leave the source of other blocks intact.

In either split mode, click a preview paragraph or heading to find its place in the editor. In Split Source, you can also click a preview table row to find its source or click a source line to find the matching preview block. **Sync scrolling** links the two panes by default. Turn it off to scroll separately. Clicks still work. The browser remembers this choice. Use the search button in Split to locate text in both panes. The contents panel and comments can also take you to a passage.

Atlas keeps your place as you move between reading, editing and previewing a document. Visual mode follows the nearest top-level block. History follows the corresponding line or change when you switch views.

For SQL tables and columns, OpenAPI operations and Mermaid flowchart nodes, select an item and use **Go to source**. In Split Source you can click a SQL entry or a flowchart node directly. Controls that expand an API operation keep their normal action. When a precise location is unavailable, use the source button to reach the enclosing block.

Choose **Save** to save and return to reading. Press **Ctrl+S** to save and keep editing. Before closing an edited document, resolve any unsaved-change prompt deliberately.

Use relative links such as `[System overview](../architecture/system-overview.md)` for another document that exists. Use **Insert resource** for registered attachments. The [agent guide](agent-guide.md) explains file-level conventions if you edit outside the app.

### Interactive charts

Open **Example → Start here → Try interactive charts**. Above a simple Markdown table, choose **Table view → Chart**. For CSV, TSV or a JSON array of records, choose **Chart** in the preview header. Select the chart type and columns. Markdown table filters and sorting apply to the chart. File charts use the original rows.

Use plain numbers with a decimal point and put units in the column heading. Use unique labels for bars, lines and areas. Scatter needs two numeric columns. Heatmap and Sankey need two distinct categories and one value per pair. Pie, treemap, radar and Sankey need nonnegative values with a positive total. Radar needs at least three labels.

Hover for details or use the preview zoom controls. **Copy Markdown** copies the plotted data and chart as a snapshot. Paste it into **Source** and save to display it for everyone. The snapshot does not follow later changes to the table. Place several charts under separate headings for a dashboard.

### Live D2 diagrams

Write a fenced `d2` block in a Markdown page and choose **Edit → Split**. Atlas renders it locally as you type. Open **Example → File viewers → AWS architecture with D2** for a working example with bundled AWS icons. Use **Fit** or expand the preview to inspect a large diagram. Drag across a label with the left mouse button and press **Ctrl+C** (or **Command+C** on macOS) to copy it. Hold the middle mouse button to move the diagram.

### Smart Table

Open **Example → Start here → Smart Table** for thirteen working views. In a Markdown document, choose **Edit**, then **Smart Table** in the formatting toolbar. Save the table settings, then choose **Save** in the document header. Choose the table pencil to start editing. In Grid, double-click a cell or focus it and press Enter. Press Enter to apply the cell to the draft or Escape to cancel the cell edit. Use the row pencil to edit a whole row. Check rows to duplicate or delete them. Drag the six dots on a column or an unsorted row to move it. Undo reverses the last draft change. Choose **Save** on the table to write all changes or **Cancel** to discard the draft. Finish one table before editing another in the same document. Use Columns to hide, pin or resize fields. Shift-click headings to sort by several fields.

Use Search & filter to add conditions and combine them with AND or OR. Use the three-dot menu beside the table tools to copy rows, export CSV or manage saved views. In paginated views with more than 25 results, choose the page size below the table. In edit mode you can also paste data or import CSV or TSV. Saved views stay in the current browser and project. Switch between Grid, Expandable, Read by row, Swap rows and columns, Tree, Grouped, Kanban, Gallery, Calendar, Timeline, Chart, Pivot and Matrix. In Tree, match the parent field to a name in the first column. In Matrix, use checkbox fields for permission examples. A permission example does not control actual access.

In a Text cell, press **Shift+Enter** to start a new line. Press **Enter** to apply an inline edit. To merge cells in a Markdown document, choose the table pencil and then **Merge cells**. Pick the first and last rows and columns for a data range, or open **Group headers** to give adjacent columns a shared heading. Apply each merge, then choose **Done** and save the table. Grid and Expandable show merges when the whole range is visible and adjacent in its original order. A merge shows the upper-left value. **Split cells** shows the other values again.

Choose Formula as a column type. Enter `=[Units]*[Price]`, `=SUM(A1:A10)` or `=SUM(Sales!D1:D3)`. Row 1 is the first data row in storage order. Linked tables must be in the same document. Enter the target table name in the linked record column options. Separate status and choice options with commas. Secret values are excluded from calculations and exports.

For a CSV, TSV or XLSX attachment, open **Smart Table** on the file preview. Saving updates the original file for every document that uses it. Excel editing is limited to supported existing cells in simple workbooks. Workbooks with formulas, unsupported formats or dependencies are protected. Use **Copy · Markdown** to download a separate Atlas table. Check imported data before saving.

### Expandable tables

Open **Example → Start here → Expandable Table** to try the three sample tables. Select a row to show its details. Search across fields or select one column to filter. Select a heading to sort, reverse the order, then restore the original order. Secrets are excluded from search and sorting.

In a Markdown document, choose **Edit → Smart Table** in the formatting toolbar. Name the table, add columns, and choose **Main** or **Details** for each field. Keep at least one main column. Use full HTTP or HTTPS links. Save the configuration to append the table to the document, then choose **Save** in the document header.

In reading mode, choose **Add row**, expand a row and choose **Edit** or **Delete**, or use **Edit rows** to work on all rows together. Save to update the document and its history. Use **Configure table** to rename or reorder columns. Clear a column before changing its type. Use a **Secret Manager** field for passwords. Choosing an entry saves only its reference. Ordinary text fields are public document content.

## Images and attachments

![Resource picker with the available demo attachments](assets/insert-resource.png)

Open the highlighted resource picker, then select a file to inspect or insert.

![Image editor with Crop, Draw, and Save and insert highlighted](assets/edit-image.png)

1. Crop the image if needed.
2. Draw an annotation.
3. Save and insert the edited copy into the draft.


Open **Utilities → Attachments**. Search files, switch grid/list views, and use **Filters** to narrow by type, source, or usage. Choose **Custom order** to drag files into a saved sequence used by the library and pickers. Preview images, play supported audio/video, download files, and inspect where a resource is used.

To insert an image while editing, choose **Insert resource**, select or upload the resource, and insert it. Pasting an image opens an image workflow. Save the document after inserting it.

There are two different image-editing outcomes:

- **Edit image** in the resource library overwrites the existing image; references to that resource use the changed image.
- **Draw / edit** from the document insertion flow, followed by **Save and insert**, creates an edited copy and inserts it into the draft.

The image editor includes cropping, drawing, text, and undo/redo. For cropping, select a rectangle and use **Apply crop**. Inspect the result before saving. To remove unused resources, use the cleanup preview described below rather than guessing from filenames.

## Comments and version history

![History dialog for the Latte recipe](assets/history.png)

The highlighted history dialog lets you choose a revision and inspect changes before restoring.


Select a passage and add a comment, or use **Write a comment**. Quoted text helps connect the comment to its context. Comments can be edited or deleted through their controls.

Open **History** to inspect revisions and compare changes. Restoring a revision replaces current document content; review the selected revision and resolve any unsaved draft before confirming. A changed save captures the prior content, while an identical save creates no revision.

History is limited, not permanent archival storage. Direct edits on disk do not create app revisions. See [history policy](operations.md#history) for retention and [backup instructions](operations.md#backup-and-restore) for full-library recovery.

## Back up and manage storage

![Backup and restore dialog](assets/backup.png)

Create a ZIP from the highlighted backup dialog. Restore only into an empty library.

![Storage and cleanup dialog](assets/storage.png)

Review storage, then scan files in the highlighted dialog before selecting anything for cleanup.


Open **Utilities → Backup & restore**. On **Create a backup**, choose **Download backup** to export a ZIP. To restore into an empty library, open **Restore data**, choose or drop a ZIP, select **Preview**, review the files, then select **Restore data** and confirm. To keep local copies, choose daily or weekly automatic backup. Atlas checks while the project is open and keeps seven ZIPs in `.atlas-backups/`. Copy them to another disk too. Use a separate data directory to test recovery. Do not erase the working library just to enable import.

Open **Utilities → Storage & cleanup** to review storage use. Use **Refresh** for fresh statistics, then **Scan files** to preview cleanup candidates. Review each reason, count, and size before confirming deletion. History references and recent uploads are protected. Save drafts before cleaning. Check the scan for duplicate attachments, empty folders, large files and possible broken links. Use **Trash** within 30 days to recover items. Restore parent folders first. Pin important versions in document history to keep them during pruning.

For limits, recovery, and failure cases, read [operations](operations.md). Copying only Markdown files does not preserve comments, attachments, or app history.

## Appearance, language, and shortcuts

Open **Utilities → Appearance** (or **Appearance** in Help) to adjust **Size** and **Color** independently:

- **Size**: choose **Compact (91%)**, **Standard (100%)**, **Large (114%)**, or **Extra large (127%)**. Standard is the default and sets the 100% reference. Choose Compact to fit more content on screen. Size scales interface text, reading and editor text, icons, buttons, spacing, and row heights together, while keeping browser zoom, diagram pan/zoom, and imported images at their original ratio and coordinates.
- **Color**: choose **Light**, **Dark**, or **System**. In **System** mode, pick separate day (light) and night (dark) palettes so Atlas Docs follows your operating system automatically. Light palettes include **Atlas Light** and **Ivory**; dark palettes include **Atlas Navy**, **Graphite**, and **Warm Dark**. Each option previews text, links, and a selected row, and takes effect right away across Projects, the workspace, and Help.

Use **Utilities → Language** to choose an interface language (stored in the browser only). Open **Utilities → Keyboard shortcuts** to view and customize shortcuts rather than assuming the defaults in this guide still apply. Panel controls let you show or hide navigation and the reading side panel.
