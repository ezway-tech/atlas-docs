# Contributing to Atlas Docs

Please follow the [code of conduct](CODE_OF_CONDUCT.md). For a suspected vulnerability, use the [security policy](SECURITY.md).

## Report a problem or suggest a change

Search existing issues first. For a bug, describe the smallest example that reproduces it. For a feature, explain what you are trying to do and where you get stuck. See [accessibility](ACCESSIBILITY.md) for details that help us reproduce a barrier.

## Run from source

Use Node.js 22.12 or newer. From the repository root, run the following commands.

```sh
npm run setup
npm run dev
```

Open http://127.0.0.1:3000. The app can reopen a recent project. Before testing any edits, open **Projects** and create a temporary project in an empty folder. Use sample documents and keep personal libraries, uploads and backups out of Git.

## Check your changes

- For documentation, use simple English and verify links, paths and commands. App guides live in [guides](guides/). Documentation-only changes do not need a build.
- For app changes, run `npm run check`. For library or CLI changes, also run `npm run test:core` or `npm run test:cli` as appropriate.
- For UI changes, check keyboard navigation and focus. See the [operations guide](guides/operations.md) for browser setup and targeted tests.

Read the [architecture guide](guides/architecture.md) for the source map. Keep each pull request focused on one change. Explain how to verify it, list the checks you ran and mention any checks you skipped.
