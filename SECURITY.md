# Atlas Docs security policy

## Report a vulnerability

Open the repository's [Security tab](https://github.com/ezway-tech/atlas-docs/security). If **Report a vulnerability** is available, use it to send a private report.

If the button is missing, open a public issue asking only for a private security contact. Wait for a maintainer to provide a private channel before sharing details. Keep reproduction steps, logs and affected files out of public issues and pull requests.

In the private report, include the Atlas Docs version, installation method (npm, Docker or source), operating system, expected behavior and potential impact. Use a small example with fictional data. Remove credentials, personal paths and private content.

## Versions and deployment

Include the exact affected version or commit even if you cannot reproduce the problem on the latest release. This policy makes no commitment to backport fixes to older versions.

Atlas Docs is designed for local use. Its write API has no user login. Keep the server bound to the loopback interface and avoid exposing it to the internet or a shared network. See the [operations guide](guides/operations.md) for local and Docker setup.
