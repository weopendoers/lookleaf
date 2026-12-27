# Lookleaf PWA

## Before every task

Read and follow the OpenDoers workspace `AGENTS.md` first, then `docs/software-development-principles.md` and `docs/engineering.md` in the workspace root. They apply throughout planning, design, development, review, testing, release, maintenance and retirement. Then read the [plan](docs/plan.md) and [work record](WORK.md).

Never open `projects/health/menumoir/apps/ios/`.

## Project rules

- **Keep it small.** Two tabs, Chat and Journal, plus Settings. Anything outside the [plan](docs/plan.md) goes to its Later list, not into the code.
- **Self-contained.** Adapt code from Hair Stills and the public Menumoir PWA by copying it here. Share no modules, storage names, credentials, build steps or runtime dependencies with them. Treat both as read-only.
- **Works without an account or AI.** Capture, Journal, backup and restore must work locally and offline.
- **Paid requests start from a user action.** Never retry one automatically. Never bundle a provider key.
- **AI talks about clothes, not bodies.** No comments on weight, shape or attractiveness, and no overall score.
- Use English for the interface, code, docs and commits. Use fictional data and pictures of fictional or licensed adults. Never commit real photos, journals or keys.
- Keep versions in 0.x until the owner declares a launch.

## Working together

- One lead splits the work, reviews, integrates and reports to the owner. Developers work on branches, one writer per file set.
- Authors never approve their own work. A fresh session reviews each package before it is merged, and rechecks the corrections.
- Blind testers use only the running app. Never give them code, the plan or earlier findings.
- Every change ships with tests. Interface behavior is tested in a real browser at 390 px and on desktop. Screens follow the [design](docs/design.md).
- On the owner’s Mac, use only the Codex / ChatGPT in-app browser. Do not launch Playwright there. Follow the [browser checks](docs/release.md#browser-checks) in permitted environments. Only the lead starts a run, one at a time with at most two workers. Others run `npm run verify` and list needed browser checks.
- Update [WORK.md](WORK.md) and commit after each meaningful step, so anyone can resume.
- Local commits are fine. Pushes, pull requests, deployment, access changes and paid services need the owner's authorization for the task.

## AI testing

Read `OPENAI_API_KEY` from the local environment in test scripts only. Never print, store or commit it, and never enter it in a page. The owner approved the cost of normal testing. Use a low-cost model for routine checks and the default model for final quality checks. Record each run's purpose, model and cost in `docs/ai-costs.md`. Automated tests use a mock provider.
