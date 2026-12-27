# Releasing Lookleaf

Lookleaf runs on Cloudflare Pages at `https://lookleaf.weopendoers.org`: static files and two small Functions for Google sign-in. GitHub checks every pull request and every push to `main`. The owner, `jaaack-wang`, starts each release by hand for one commit on `main`.

See the [last recorded deployment and open checks](../WORK.md#release-record). A successful push check does not publish the site.

## Browser checks

On the owner’s Mac use only the Codex / ChatGPT in-app browser, including local previews. Leave checks it cannot perform blocked for the owner. Keep CI emulation and real phone checks separate.

On other computers where browser automation is authorized, only the lead starts a run. Check memory and swap first. Allow one run per machine with at most two workers. Never bypass the [run lock](../browser/one-run.mjs). The suite uses simulated Drive on phone and desktop layouts, with installed Chrome or Playwright’s Chromium if `LOOKLEAF_BROWSER_CHANNEL` is empty.

```bash
npm ci --prefix browser --ignore-scripts
npm test --prefix browser
```

Before pushing a layout change, also run `LOOKLEAF_TEST_FONT=Verdana npm test --prefix browser` in a permitted environment to catch wider fonts. For a manual preview, `LOOKLEAF_TEST_FONT=Arial npm start` changes only the test build’s text font. The large backup check, `node browser/large-backup.mjs 200 3`, needs the app running and also launches an external browser. Use it only where automation is allowed.

## Set up once

1. **GitHub**, `weopendoers/lookleaf`: create the environment `production`, allow only the branch `main`, and add the values below. Required checks on `main` are not set up. So a failed check does not stop a merge. The release workflow runs all tests itself.
2. **Cloudflare**: create a Pages project with direct upload and the production branch `main`, without a Git connection. Add the domain `lookleaf.weopendoers.org`. If Cloudflare wants a first upload before it takes the domain, see [First upload by hand](#first-upload-by-hand).
3. **Cloudflare**, production settings of the project: `GOOGLE_CLIENT_ID` as plain text and `GOOGLE_CLIENT_SECRET` as an encrypted secret. Leave both out of previews.
4. **Google**: the web client needs exactly the redirect address `https://lookleaf.weopendoers.org/oauth-return` and only the permission `drive.file`.
5. **Cloudflare**: send the project's `pages.dev` address to `https://lookleaf.weopendoers.org` with a Bulk Redirect. A journal made at another address stays there, and Google sign-in does not work there. A `_redirects` file cannot do this.

| GitHub `production` | Name | Value |
| --- | --- | --- |
| Variable | `GOOGLE_CLIENT_ID` | `563580427258-e5mjddc06muu7i4kb93383vj8tcplfgk.apps.googleusercontent.com`, which is public |
| Variable | `CLOUDFLARE_ACCOUNT_ID` | the 32 characters of the account |
| Variable | `CLOUDFLARE_PROJECT_NAME` | the name of the Pages project |
| Secret | `CLOUDFLARE_API_TOKEN` | a token that may only edit Cloudflare Pages in this account |

The Google secret belongs only in Cloudflare. The release sees that it exists and never its value.

## Release

1. Look at the commit on `main`: its checks, and changes to data, privacy, costs or permissions.
2. **Actions → Verify and release Lookleaf → Run workflow**, branch `main`, and paste the full commit SHA. This is the approval.
3. The workflow runs all unit and browser tests, builds the commit with Node 24, checks the project, uploads once and compares the live site. It stops before the upload if anything differs, and whenever `main` has moved on.
4. Open the live app on a phone and a computer with fictional data: a look, a backup, a reload while offline, and Google sign-in with a test account. No automatic check can tell whether the Google secret is right.
5. Record the run, the commit, the checksums and both deployment IDs from the last line of the job.

A first release says that nothing is live yet. All other checks are the same.

## Check a site yourself

The [site checker](../.github/deploy/check.mjs) rebuilds an exact commit. It uploads nothing and needs no password. Remote checks require a Google client. A historical build without Google can be checked locally without that client, but cannot pass the remote check or preserve sign-in.

```bash
GOOGLE_CLIENT_ID=563580427258-e5mjddc06muu7i4kb93383vj8tcplfgk.apps.googleusercontent.com npm run check:site -- https://lookleaf.weopendoers.org COMMIT
```

It compares the bytes, type and headers of every file, `/privacy` included. It checks that the offline copy is the whole app, that a canceled sign-in returns to the app and that `/oauth/session` refuses GET. At another address, such as `http://127.0.0.1:47655` after `npm start`, it says what it could not check. A local build without the client ID is checked without it.

## First upload by hand

Push the commit first. Then prepare a new folder from it:

```bash
GOOGLE_CLIENT_ID=563580427258-e5mjddc06muu7i4kb93383vj8tcplfgk.apps.googleusercontent.com node .github/deploy/release.mjs prepare ../lookleaf-upload COMMIT
```

It prints the Wrangler command to run in that folder. Use the version from `.github/deploy/package-lock.json` and keep `--commit-hash`, because the next release looks at it. Dragging files into the Cloudflare page leaves out the sign-in Functions. Afterwards, check the site as above.

## Go back or repair

**Repair forward if you can.** Revert or fix the change on `main`, raise the version, and release that commit.

Compare `compatibility` in [the build](../build.mjs) with `FORMAT` in the [journal reader](../src/journal/model.mjs). A test keeps them equal. Cloudflare shows the number in the deployment message. The release refuses a lower number than the live version.

| Candidate | Decision |
| --- | --- |
| Lower format | Stop. Updated devices refuse the downgrade. Repair forward. |
| Same format, incompatible reader or missing sign-in | Stop. A format number alone cannot establish recovery. |
| Same format and service configuration | Test the exact candidate below before considering rollback. |

1. Reconcile the live deployment and commit in Cloudflare first. Even a timed-out upload can be live. Record the target deployment, commit and Google configuration. If any are unknown, pause before replacing the site.
2. On an isolated device, save a fictional journal in the affected version. Include photos, changed settings and a backup. Open it with the candidate, including offline, then edit, reopen, restore and compare it. Check sync in isolation. Stop on rejection, loss, or missing evidence.
3. Test any newly synced setting specifically. Readers from `18d3874` through `ca7461d` reject it even in format 1. The risk begins when the new field is written. See [format changes](data.md#changing-the-format).
4. For an authorized rollback that passes these checks, use **Rollback to this deployment** in Cloudflare. [Check the site](#check-a-site-yourself) against that commit and verify sign-in. Repair `main` and run the same data checks before releasing a fix.

Never ask people to clear their browser data. That deletes journals that are not in Drive or a backup.

## What the checks cost

A pull request runs only the browser tests of the screens it changes. Shared code runs all of them, and documents none. `.github/deploy/affected.mjs` holds that list. A release always runs everything.

Three machines share the browser tests, and a release waits for all of them. To change their number, edit `part` in the workflow.
