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

Prefer the existing Atlas components for buttons, dialogs, menus and tooltips. Use the shared Tooltip for hover and keyboard-focus hints; avoid native HTML title tooltips. Group panel tips and gesture instructions behind a help button that opens the shared Dialog on activation. Keep accessible names and expanded state on the controls themselves.

Use the shared preview header for tables, code, diagrams and media. Place the content label on the left and preview actions on the right. Keep column headings inside the table.
