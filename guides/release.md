# Release checklist

Use one commit for GitHub, npm and Docker Hub. Keep the previous version available. Changes after a release need a new version, even for UI fixes.

1. Check access to all three services. Confirm the new version is unused. Update the app manifest and lock, Compose default, README, changelog and distribution guides. Commit the intended changes. Review the diff from the last tag. The script excludes uncommitted files.
2. In Linux or WSL with Node, Docker and Python, run `bash scripts/build/release-candidate.sh`. It exports HEAD to a fresh directory, checks versions, builds both artifacts and runs distribution, Docker, package and upgrade tests. Stop on failure. Keep the printed directory for retries.
3. Compare `dist/verified-revision` with HEAD. Test the changed UI in both builds. Tag that exact commit as `vX.Y.Z` and push the branch and tag atomically. Create a draft GitHub release with the tested tarball and its SHA-256 file.
4. Push the versioned Docker image and publish the tested tarball with `npm publish ./dist/atlas-docs-X.Y.Z.tgz --access public`. Update Docker latest from the same image and publish the GitHub draft. If a service fails, record which steps succeeded and retry the missing steps with the saved files.
5. Run `python3 scripts/build/verify-release.py X.Y.Z` from the repository after publication. Confirm a fresh registry install opens a temporary library. Only announce the release after all checks pass. Update the Docker Hub Overview using the [operations guide](operations.md#update-docker-hub-overview).
