# Agent instructions

## Choose the task

- **Maintain a user's project documentation:** read [guides/agent-guide.md](guides/agent-guide.md), then the source project's own instructions and relevant code. Write to the confirmed library's `docs/` directory (confirm the selected project; do not assume repository `data/`).
- **Develop Atlas Docs:** read [guides/architecture.md](guides/architecture.md) and [guides/operations.md](guides/operations.md). Inspect the affected implementation and run checks appropriate to the change.
- **Explain the app:** consult [guides/user-guide.md](guides/user-guide.md) and verify behavior against source. Distinguish source inspection from executed verification.

## Shared rules

For project documents, apply [Choose a format for the reader](guides/agent-guide.md#choose-a-format-for-the-reader) to each section. Never default to tables or Mermaid. For quantitative comparisons or trends, follow [Charts from verified data](guides/agent-guide.md#charts-from-verified-data). Use a `vega-lite` fence for an immediately visible chart and verify values and units.

Keep guides and project documentation in simple English. Preserve existing user data and unrelated edits. `guides/` explains Atlas Docs; `data/docs/` holds user content. Do not replace one with the other.

Confirm the active data root before writing. Do not seed a nonempty library, delete data to permit import, or edit metadata/history/uploads by hand to simulate app operations. Avoid concurrent edits to the same document in the browser and on disk. Direct file edits do not create app history.

Before generating documents, verify that Atlas has initialized the confirmed library (`db.json`, `docs/`, `uploads/`, and `history/`). Follow [initialization and recovery](guides/agent-guide.md#initialize-before-writing) if it has not. Do not create `docs/` first or invent `db.json` to bypass an unrecognized-folder error.

Prefer updating existing documentation over adding duplicates. Check links and paths. Do not describe planned features as implemented. Report what changed and which checks actually ran. Use temporary libraries for tests; never use the working library as a test fixture.

Do not modify a sibling source repository just because this repository sits beside it. Follow the user's task scope and that repository's instructions. For documentation-only changes, check content and links; builds and runtime tests are unnecessary unless behavior is in question.

## Shared UI components

Apply these rules to every new or changed Atlas screen and component, including pages, navigation, sidebars, panels, toolbars, forms, lists, cards, tables, editors, previews, menus and dialogs.

### Reuse and visual style

- Before changing UI, inspect the closest existing screen and [Atlas UI components](app/src/components/ui/README.md). Use the same component and interaction for the same task across the app. Prefer the Atlas wrappers around Radix. Extend an existing variant or extract a shared component when a pattern repeats.
- Use the theme and size settings in [appearance.css](app/src/app/appearance.css) and the shared styles in [ui.css](app/src/app/ui.css) and [globals.css](app/src/app/globals.css). Match typography, spacing, control heights, borders, corner radii and shadows. Avoid local copies of shared styles and fixed colors that bypass the theme.
- Use Lucide icons for app actions. Keep the same icon, localized label and action order wherever an action repeats. Use the existing translation catalogs for all user-facing text.
- Match the layout of comparable screens. Keep headings and context on the left and related actions on the right. Reuse existing search, filter, sort, pagination and selection patterns. Keep row actions in a consistent position.

### Proportions and alignment

- Judge each control against the text, icons and spacing around it. Use compact variants for repeated row actions and secondary tools. A single oversized button should never set the height of a dense row. Keep touch targets easy to tap and scale labels, icons and padding together.
- Align related fields, selectors and actions along the same row when space allows. Use consistent column widths across repeated rows. Keep labels distinct from values. For example, line up the filter column, operator, value and remove button.
- Adapt to the width of the panel or dialog. On narrow screens, wrap related controls together in a predictable order. Keep primary actions reachable and avoid unnecessary vertical scrolling, clipped labels and isolated buttons.
- Group toolbar actions by purpose. Place settings and optional tools at the trailing edge. Use a chevron that reflects the open state for expandable content and an ellipsis for a menu of commands.

### Controls and behavior

- Use `Tabs` to switch between views or tasks, `ToggleGroup` for a short set of visible choices, `Select` for a longer list of values, `DropdownMenu` for commands and `Collapsible` for optional details.
- Use shared buttons and fields. Give the main action clear priority, keep secondary actions quieter and reserve danger styling for destructive actions. Use `ConfirmDialog` when confirmation is needed.
- Use `FilePicker` for single-file selection. Keep the native input hidden and support keyboard selection, drag and drop, replacement and removal. Apply the format and size rules of the task.
- Keep labels, hints and validation errors next to their fields. Handle loading, empty results, errors, disabled controls and success feedback consistently. Prevent duplicate submissions and preserve drafts on failure.
- Use `Tooltip` for hover and keyboard-focus hints. Avoid native HTML title tooltips. Keep accessible names and expanded state on the controls themselves. Group panel tips and gesture instructions behind a help button that opens the shared `Dialog`.
- Use the shared preview header for tables, code, diagrams and media. Place the content label on the left and preview actions on the right. Keep column headings inside the table.

### Source navigation

- Use the shared source navigation context for document previews. Map rendered items to their original source positions, including after filtering or sorting. Keep Markdown positions relative to the body and apply the front matter offset once in the workspace.
- Keep clicks on links, controls, selections and drag gestures independent. Use **Go to source** when a click already has a purpose. Fall back to the enclosing block when an exact position is unavailable.
- Keep scroll synchronization optional. Programmatic scrolling must not feed back into the other pane or move the text cursor. Test both directions and mode changes.

### UI verification

- Trace shared components and styles to the screens that use them. When a layout looks unstyled, check that the app and UI test fixture load the required CSS in the right order. Verify the production build when CSS loading is in question.
- Open every affected menu, submenu, popover, dialog, collapsed section and advanced option. Switch through the available tabs and view modes. Check nested flows such as opening an editor from a menu and a file picker from the editor.
- Inspect rendered screens or screenshots on desktop and at 390 px wide, including 130% UI scale, light and dark themes and long translated labels. Check proportions, alignment, spacing and wrapping. Keep popups inside the viewport and horizontal scrolling inside content that needs it.
- Test pointer and keyboard interaction. Check visible focus, Enter, Space, Escape and focus return. When one popup opens another, focus must move into the new popup. Check that tooltips do not obscure fields or actions.
- Run relevant UI tests with temporary libraries. Add regression checks for reproducible issues such as clipped menus, overflowing forms or an expand button that changes state without changing the layout. Report what you opened, which tests ran and what remains unverified.

### Utility dialogs

Use Backup & restore, Storage & cleanup and Secret Manager as examples. Reuse the Atlas components in `app/src/components/ui/` and the theme tokens. Keep shared layout rules in `utility-modal.css`.

- Use `Dialog` with a direct child `div.modal.utility-modal`. The standard width is 760 px. Add `utility-compact` for short tasks such as unlocking or viewing one entry (580 px). Both widths follow the UI scale. Keep confirmations in `ConfirmDialog`.
- Let content set the height. Keep 24 px of space around the dialog and 24 px of inner padding at standard scale. At 700 px or narrower, use 12 px outside and 16 px inside. Keep long content scrollable and actions reachable.
- Use `UtilityHeader` with a Lucide icon, localized title, optional actions and the close button. Put the main action last in a right-aligned `utility-footer`. Keep busy, Escape, focus return and unsaved-change behavior intact.
- For independent tasks, add `utility-tabbed` to the dialog and use `Tabs` with `className="utility-tabs"`. Keep restore confirmation separate from file selection.
