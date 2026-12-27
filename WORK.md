# Work record

Updated 2026-12-27.

## Release record

- **Last recorded deployment:** `b702083`, since 2026-12-27, at lookleaf.weopendoers.org (Cloudflare deployment `0ac425d7`), version 0.1.0, data format 1, with Google sign-in. Before it: `298b69b`, deployment `d2ec7cdc`.
- **Checks of `b702083`:** GitHub passes, all jobs. On a Mac: 398 unit tests, and all 680 browser tests on `321ed42` (674 passed, 6 skipped). After that the app changed in one sentence of the folder question. An independent review of `321ed42` says yes. The live files match the release. On GitHub, “adds a photo and replaces another” failed once on `e264165`, with the same app code, and passed on `b702083`. 24 repeats on a Mac passed. The cause is not proven.
- **Google, live site, test account:** sign-in, first journal, sync, folders and files in Drive, a question to AI, deletion (gone from Drive and its Trash), encrypted photos and back to ordinary ones all work, also on a real phone. A Lookleaf folder can be moved into the OpenDoers folder of another OpenDoers app, and sync goes on. Restoring a backup there is still open.
- **Second blind round:** Chloe, Denise and Theo on `12c5e39`. Their findings are fixed and merged on `lead/next`, with a faster sync: changes from another device show within about 20 seconds. The independent review of `703e395` and `f6374cd` says yes. Its findings 2 to 5 and 7 to 9 are fixed after it, read by the lead only.
- **Known:** ratings from before the new instructions stay as they are, so an older trend can show a small step that is not in the clothes (review finding 1). There are hardly any such trends yet.
- **Not tested:** HEIC photos from the library of a real phone, screen readers.

## Source and next checks

- **Maintenance, 2026-12-27.** Kept the test cleanup, a regression test for edits during a simulated Drive upload and plan clarifications on offline access and local settings. Withdrew the app binding and sync changes to keep the shipped files identical. All 399 tests passed with the original app code. All 177 build files matched the baseline byte for byte. The earlier candidate passed a local demo check at 390 and 1280 CSS px with separate drafts after switching chats. No deployment.
- **Chat tests, 2026-12-27.** Removed the unused page argument from `secondTab` and all seven calls. Syntax checks and a simulated browser context passed. First Google setup and real multi-tab behavior remain unverified in this review.
- **OpenDoers folder:** a first journal with Google [asks once](docs/data.md#google-drive) whether the person also uses Hair Stills or Menumoir, because Google hides the folder those apps made. The owner chose this over one Google Cloud project for all apps. Not yet tried with the real Google.
- **Documentation review, 2026-12-26.** [Rollback checks](docs/release.md#go-back-or-repair) now include sign-in and old readers. The format 1 validators at `18d3874` and `ca7461d` accepted a fictional control journal but rejected it with one unknown setting. The validators at `298b69b` and `e264165` accepted both. This tests the reader only.
- **Next:** keep colors local while devices or recovery still need the [earlier readers](docs/data.md#changing-the-format).
- **Lead:** the owner’s planning session. Follow the [browser rules](docs/release.md#browser-checks).

This repository became public on 2026-12-27 with a new history. Commits named above are from the private history before it.
