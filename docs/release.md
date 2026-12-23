# Releasing YellowDogxy

These workflows reject 3.0.1 and earlier versions. Before starting, check that there is no pending submission, staged item or unrelated draft. Never use a real release as a test.

## Choose the operation

For a new release, open **Actions → Release → Run workflow**. Select the source branch, enter the version once as `X.Y.Z` without `v`, and choose a mode. Use three decimal components from 0 to 65535 without leading zeros. The version must increase from the source manifest. [Chrome compares version components numerically](https://developer.chrome.com/docs/extensions/reference/manifest/version).

| Mode | Source | Result after the GitHub Release |
| --- | --- | --- |
| `github-only` | Selected branch | Stops. No store configuration or Google token is needed. |
| `staged` | `main` | Sends `STAGED_PUBLISH` for review. After approval, check the version and publish manually in the Developer Dashboard. |
| `publish` (default) | `main` | Sends `DEFAULT_PUBLISH` for review. Approval triggers publication with the existing visibility and rollout settings. |

All three modes **write to GitHub**. The [Release workflow](../.github/workflows/release.yml) builds once from the dispatch SHA with `bun run release`. A separate job checks the ZIP, commits only the version change with the source ref and ZIP SHA-256, pushes the branch and `vX.Y.Z` tag together without force, then creates the GitHub Release with `yellow-dogxy-X.Y.Z.zip`. The selected branch replaces the old free-form `git_ref`. Runs from tags are rejected.

Both store modes use the same [Chrome Web Store workflow](../.github/workflows/chrome-web-store.yml). A green run reports the observed state. `PENDING_REVIEW` still requires approval. `STAGED` awaits manual launch. Only `PUBLISHED` confirms publication. The workflow requests review, leaves rollout unchanged, and stops on any existing submission. It never cancels or promotes an existing version.

## Configuration

The [store script](../yellow-dogxy-extension/scripts/chrome_web_store.js) uses two Actions secrets. Check them against the same YellowDogxy listing in the [Developer Dashboard](https://chrome.google.com/webstore/devconsole/). The linked account may manage several extensions. Before the first store request the script validates both formats and compares the SHA-256 of `publishers/{publisherId}/items/{itemId}` (no newline) with the pinned YellowDogxy target. It checks the returned item on every response. A transfer to a different publisher requires verifying the new owner and reviewing this pin.

| Actions secret | Current scope | Dashboard value |
| --- | --- | --- |
| `CWS_PUBLISHER_ID` | Organization, shared with this repository | Publisher → Settings → Publisher ID (UUID) |
| `CWS_EXTENSION_ID` | Repository | YellowDogxy → Package → Item ID (32 lowercase letters from `a` to `p`) |

Release passes [only these named secrets](https://docs.github.com/en/actions/how-tos/reuse-automations/reuse-workflows) to the store workflow. Independent retries use the same secrets directly. Only the final store step receives the IDs. There are no fallback IDs, and `github-only` needs neither secret.

The workflows use the following existing Google configuration. Check the authentication and submission steps on each run to confirm access and the store result.

| Setting | Existing value |
| --- | --- |
| Cloud project with Chrome Web Store API enabled | `yellowdogxy-cws-publish` (project number `914117330272`) |
| Service account linked to the store publisher | `cws-publisher@yellowdogxy-cws-publish.iam.gserviceaccount.com` |
| Workload Identity Federation provider | `projects/914117330272/locations/global/workloadIdentityPools/github-actions-cws/providers/github-actions` |
| Trust boundary for service account impersonation | `gsmlg-dev/yellow-dogxy`, repository ID `950999001`, owner ID `65638344`, `refs/heads/main` |

These Google identifiers are in the workflow. No service account JSON, OAuth client secret, refresh token, PAT or additional GitHub secret is needed. The store job requests a 300-second impersonated OAuth access token scoped to `https://www.googleapis.com/auth/chromewebstore`. The [Google auth action](https://github.com/google-github-actions/auth) creates no credential file. Only the submission step receives the access token.

Review repository rules before enabling releases. Allow the pinned actions and the built-in `GITHUB_TOKEN` to create the release commit, tag and Release under existing protection rules. The package job has `contents: read`. Only the GitHub release job has `contents: write`. The store job has `contents: read` and `id-token: write`. Protect `main`, release tags and changes to workflows and release scripts. The supplied cloud condition trusts the repository and ref, so review every job on `main` that can request OIDC.

## Retry and recovery

1. Check the failed step, the GitHub Release and the Developer Dashboard. Keep the dashboard free of manual uploads or changes during a run. GitHub release writes and store jobs share a concurrency group. That lock cannot exclude another API client or a dashboard user.
2. If the Release exists and no store submission or uncertain upload is outstanding, use **Actions → Chrome Web Store → Run workflow** on `main`. Enter the existing version and explicitly check `staged` or `publish`. This also works after a `github-only` release from `main`. It downloads the exact named Release asset without building, committing, tagging or creating a Release.
3. A retry checks that the release tag is in current `main` history, both manifests still match, and the tagged release commit records `refs/heads/main` and the original SHA-256. It requires a published, non-prerelease GitHub Actions release, one matching bot-uploaded asset, the same GitHub asset digest and file hash, a valid ZIP and a matching root MV3 manifest. Off-branch releases and superseded versions are ineligible. Never move the tag or replace the ZIP to bypass a check.

[v3.0.2](https://github.com/gsmlg-dev/yellow-dogxy/releases/tag/v3.0.2) predates the commit digest. Its ZIP was compared byte for byte with the artifact from [Release run 51272599493](https://github.com/gsmlg-dev/yellow-dogxy/actions/runs/51272599493). For this version alone, the script pins the tag commit, Release ID, main target, asset ID and SHA-256 in place of the commit metadata. All other checks still apply.

To submit an existing verified release from the CLI, run `gh workflow run chrome-web-store.yml --ref main -f version=X.Y.Z -f mode=publish` in this repository, replacing `X.Y.Z` with the release version. This uploads the package and requests automatic publication after review. Use `mode=staged` for a manual launch.

| Failure | Safe next action |
| --- | --- |
| Branch/tag push or GitHub Release creation failed | Inspect the remote branch, tag, Release and original build artifact. A successful push can precede a failed Release creation. Resolve that partial release before attempting a new version. |
| OIDC or HTTP 401/403 | Check repository and owner IDs, ref, WIF trust, existing impersonation grant, STS and IAM Credentials API availability, publisher association and both IDs. Keep the trust boundary intact. |
| Existing submission, policy issue, absent public baseline or equal/newer store version | Stop and inspect the dashboard. Any submitted revision blocks the job, including a rejected or cancelled one. Resolve it manually. Launch approved staged versions in the dashboard. |
| Upload timeout, missing version, validation warning or uncertain publish result | Check the exact draft, submission and published version first. Do not blindly upload again. Resolve warnings in the dashboard. If already pending, wait. If staged, use the dashboard. |

### API limits

The [v2 upload method](https://developer.chrome.com/docs/webstore/api/reference/rest/v2/media/upload) receives raw ZIP bytes. The workflow polls [fetchStatus](https://developer.chrome.com/docs/webstore/api/reference/rest/v2/publishers.items/fetchStatus) for a bounded time on [IN_PROGRESS](https://developer.chrome.com/docs/webstore/api/reference/rest/v2/UploadState). An asynchronous upload normally omits `crxVersion`. A later `SUCCEEDED` only describes the last asynchronous upload. Without an exact upload version the job stops **before submission** and the draft requires manual inspection. A recent successful async upload blocks another upload while its status is visible (up to 24 hours).

Status exposes published and submitted versions. It does not identify an unsubmitted draft or its digest. [Publish](https://developer.chrome.com/docs/webstore/api/reference/rest/v2/publishers.items/publish) acts on the item and accepts no expected version or hash. Check for unrelated drafts before starting. Even with status checks before upload and submission, concurrent external edits cannot be ruled out. A second publish of a staged item can take it live. The job sends at most one publish request, blocks on warnings and checks the returned state and version via status. A failed readback can mean the submission already succeeded.

See the [store API guide](https://developer.chrome.com/docs/webstore/using-api), [service account setup](https://developer.chrome.com/docs/webstore/service-accounts), [GitHub OIDC documentation](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-google-cloud-platform) and [Google deployment federation documentation](https://cloud.google.com/iam/docs/workload-identity-federation-with-deployment-pipelines).

## Local verification

With the existing workspace dependencies, Node.js, Bun, Bash, `zip` and `unzip`, run `bun run --cwd yellow-dogxy-extension test` or `bun run test`. The release tests use temporary ZIPs, simulated GitHub responses and a fake store transport. They never request tokens or contact the store. Local tests do not validate GitHub permissions, OIDC, review or publication.
