# Demo

“Try the demo” opens the normal app without an account, a password or a key. It shows a fictional journal: 12 looks over the last two months, two rated trends, one finished conversation and one finished picture.

## How it works

- `app.tryDemo()` in [app.mjs](../src/app/app.mjs) loads `src/demo/`, makes a new sample journal and calls the same `open()` as for a real one. The start screen needs nothing else.
- [journal.mjs](../src/demo/journal.mjs) makes the journal with the normal edit functions. The dates count back from today, and the newest look is from yesterday.
- [vault.mjs](../src/demo/vault.mjs) has the same functions as an open vault but keeps everything in memory. A test compares the two lists of functions, so a new one cannot be forgotten.
- Drive is always off, there is no pass for a refresh, and the demo neither sends to other tabs nor listens to them. The automatic lock does not run.
- Colors chosen in the demo are shown but not kept (`trial` in [theme.js](../src/theme.js)).
- History entries of the demo are marked. They never open a screen in a real journal, and Back from the first screen leaves the demo.

A screen asks `app.demo` only where something needs a journal of one's own: the OpenAI key in Chat, Trends and Settings, Drive, Backup, and Password. There it shows `demoNote()` with “Start my journal”. That leads to “Create your journal”, or to the start where Google sign-in is offered, because there is a choice. Settings has no “Delete journal” in the demo, because that works on the browser and would delete a real journal. A new function that works on the browser and not on the open vault needs the same care. AI requests always need a key. The demo has none and offers no place to enter one, so nothing goes to OpenAI.

## What it never does

It stores nothing, reads or changes no real journal in this browser, and sends nothing to OpenAI or Google. A reload, “Leave demo”, “Start my journal” or closing the page ends it, and everything changed in it is gone. `browser/tests/demo.spec.mjs` checks this.

## Pictures

The 13 pictures show one fictional adult and are made by AI. Nobody real is in them.

| Pictures | Made with | When |
| --- | --- | --- |
| jeans, striped, camel, blazer | made by AI on 2026-12-26 for our blind tests. The model was not recorded with them | 2026-12-26 |
| the other nine | `scripts/demo/pictures.mjs`: `gpt-image-2.6-sunburst` changed the clothes in “jeans”, with the app's own instructions. $0.48, see [costs](ai-costs.md) | 2026-12-27 UTC |

`scripts/demo/small.mjs` makes the copies of 768 × 1024 pixels, together about 850 KB, and writes their list. A picture loads when it is shown for the first time in a demo. They are not part of the copy for offline use (`onlineOnly` in `build.mjs`), so the demo needs a connection.

The strip at the top says all the time that the pictures are made by AI. Only the try-on result also has the mark “Made by AI” on it, as in every journal. The looks stand for photos that a person took. With the mark, Trends would leave them out.
