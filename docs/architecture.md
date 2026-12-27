# Architecture

Plain ES modules in the browser, no framework and no runtime packages. Small Cloudflare functions pass Google sign-in through. Read this with the [data contract](data.md).

## Modules

| Folder | Owns | May use |
| --- | --- | --- |
| `src/journal/` | the journal's shape, edits, merging and the live store. No browser storage or screens | – |
| `src/ai/` | requests to OpenAI: questions, ratings and pictures, their cost and their problems. It reads no journal and has no screens | – |
| `src/vault/` | encryption, IndexedDB, backup files, password and device unlock | journal |
| `src/drive/` | Google sign-in, folders, sync | journal, vault |
| `src/entry/` | everything before a journal is open | all of the above, and the page about data from Settings |
| `src/screens/<area>/` | screens while a journal is open | all of the above |
| `src/demo/` | the demo: a sample journal in memory, its pictures and the note for what needs a journal of one's own. See [demo](demo.md) | journal, vault |
| `src/app/` | start, open and lock, navigation, tabs, updates | everything |
| `src/ui.mjs`, `src/style.css`, `src/icons.css`, `src/device.mjs` | shared building blocks, see the [design](design.md), and what the browser means for keeping a journal | – |
| `src/theme.mjs`, `src/theme.js` | the [color themes](design.md#themes). The second runs in the head of each page, before anything is drawn | – |
| `src/check.js` | the message for browsers that are too old | nothing |
| `functions/` | the OAuth relay. It keeps nothing | – |
| `src/sw.js`, `build.mjs` | offline files and switching versions | – |

`src/vault/vault.mjs` opens, saves, locks and combines. The rest of the folder has one task per file: `header` (the journal as stored, and which photos stay), `combine`, `drafts`, `secrets`, `file` and `pack` (backups and Drive files), `passkey` and `new-password`, `crypto`, `contexts` and `database`.

A screen never touches IndexedDB, Drive or `localStorage` directly.

## Changing data

```js
await store.update((journal, clock) => changeLook(journal, clock, id, { liked: true }))
await store.update((journal, clock) => changeLook(journal, clock, id, { note, noteFrom: noteWhenOpened }))
await store.update((journal, clock) => addLook(journal, clock, look), { photos: new Map([[photo.id, blob]]), clearDraft: 'look' })
await store.update((journal, clock) => addMessage(…), { chatPhotos: [{ conversation, id, blob }], clearDraft: 'chat' })
```

`store.update` runs one change at a time on a copy, saves it encrypted and then tells every listener. The photos and `clearDraft` are part of the same save. If saving fails, nothing changes. If another save came first, the change runs again on the newer journal, so it must depend only on its arguments. `store.get()` is the current journal; never edit it. Write new edits in `src/journal/` as functions of `(journal, clock, …)`, so they can be tested without a browser.

`store.subscribe(listener, signal)` calls back with `here`, `sync` or `tab`.

## Screens

```js
export const routes = { look: { title: 'Look', tab: 'journal', mount(root, app) { … } } }
```

`mount` fills an empty `root`. The router throws it away when the person leaves. There is no unmount function: **everything a screen starts takes `app.signal`**, which aborts on leaving and on locking. That covers listeners, subscriptions, requests, timers and object URLs.

| `app` | Use |
| --- | --- |
| `params` | small values from `go`. They stay in browser history unencrypted, so pass only IDs, never text |
| `go(name, params, {replace})`, `back(fallback)` | navigation. The browser's Back works everywhere |
| `setParams(params)` | other `params` for this screen, for a refresh or Back. The screen is not built again, so words, focus and cursor stay |
| `guard(check, {unload})` | ask before leaving unsaved work. `check` returns true to leave. `guard(null)` when saved. A refresh asks too, unless `unload()` returns false because a draft holds everything |
| `hold(reason)` | returns `release()`. Until then the journal does not lock itself and the app does not update. Use it for anything that must not be cut off |
| `leave(go)` | run `go`, which opens another website, without leaving a pass for a refresh |
| `ask({title, text, confirm, danger})` | a question. True only if confirmed |
| `say(text)` | a short message that does not need an answer. `src/app/toast.mjs` puts it where it covers no control, and a lock removes it |
| `store`, `vault`, `drive`, `updates` | the open journal and its services |
| `replies` | replies that AI is still writing. See [below](#replies-from-ai) |
| `signal`, `lock()`, `restart(message)`, `reopen(vault, options)` | life of the screen and the journal |

Show photos with `createPictures(app)` from `src/screens/pictures.mjs`. It decrypts what is near the screen and releases the rest. In a list, use `frame(photo, alt, { small: true })`, which shows a [small copy](data.md#on-the-device). For a photo of a message, add `conversation` to it. Use `run(button, …)` from `ui.mjs` for slow actions. It prevents double taps and shows problems next to the button.

### Drafts

Anything a person would hate to do twice goes into the vault while they work, through `createDraft` in [draft.mjs](../src/draft.mjs). The kinds are `look` (a new look), `edit` (a saved one), `chat` and `memory` (an edit of something AI remembers). `src/screens/capture/index.mjs` is the example.

```js
const draft = createDraft({ vault, kind: 'chat', signal, read: () => text ? { data: { conversation, text }, photos } : null })
const kept = await draft.load()                  // {saved, data, photos} or null. Photos have a blob
draft.changed()                                  // after typing. {now: true} after adding a photo
guard(leave, { unload: () => !draft.saved })
await draft.finish(() => store.update(change, { clearDraft: 'chat' }))
await draft.discard()                            // when the person says so
```

`finish(save)` waits for the last draft to be written, then saves. Afterwards the draft goes on: what was typed during the save becomes the next draft, and if the save failed, everything stays. Clear only what was saved from the screen. `finish()` alone ends the draft without a save, until `resume()`.

Chat keeps several unfinished questions in its one draft, one for each conversation and one for a new one, see [unfinished.mjs](../src/screens/chat/unfinished.mjs).

Another tab can save the same draft. Listen for the store event `tab`, as `capture/index.mjs` and `journal/edit.mjs` do, and drop what was saved there.

`data` is any plain value the screen chooses. `photos` are what `preparePhoto` returns. After an unlock the router opens the same screen, which loads its draft and says so. `vault.hasDraft(kind)` answers cheaply, for a line such as “You have an unfinished look”.

### Replies from AI

A reply costs money, so leaving Chat must not cut it off. `app.replies` ([replies.mjs](../src/app/replies.mjs)) belongs to the open journal and not to a screen. A reply ends when it is done, on `stop()`, or when the journal locks or closes.

```js
// 1. Save the question with its photos. The draft goes in the same step.
await store.update((journal, clock) => addMessage(…), { chatPhotos, clearDraft: 'chat' })
// 2. Ask. Use only what outlives the screen here: store, vault and the two arguments. Never app.signal.
replies.start(conversation, async ({ signal, show }) => {
  const result = await askOpenAI(request, key, { signal, onText: show })
  if (result.state === 'failed') throw result.problem
  if (result.text) await store.update((journal, clock) => addMessage(…))
})
// 3. Draw it, now and after coming back.
replies.subscribe(id => { if (id === conversation) draw(replies.get(id)) }, app.signal)
draw(replies.get(conversation)) // {text, running, problem} or null
```

- One reply at a time in a conversation. `start` returns false if one is running.
- A problem stays until `forget(conversation)` or the next `start`, so someone who comes back sees it.
- A question whose reply is neither saved nor running has no reply: it failed, or the journal locked. Say so and offer to ask again. That needs a tap and is a new paid request.
- While a reply is running the journal does not lock itself, for at most five minutes. **Lock now** always works. Nothing is saved after a lock.
- Stop a reply before deleting its conversation. A reply that arrives after that finds no conversation: `addMessage` must throw `GONE`, as `changeLook` does.

Errors made for people have a `code` and a `message` in plain language. Show the message. Anything else is a bug and reads “Something went wrong”.

## Locking and tabs

The journal locks after a time without use, when the page closes, and in all tabs at once with **Lock now**. The time is the synced setting `lockMinutes`, at first 2. With `autoLock` off it never locks by itself. `src/app/idle.mjs` reads the setting each time, so a change from another tab or device counts at once. A refresh within the time stays open. Locking closes the vault, so pending work ends with the code `CLOSED`. An unfinished look, change to a look or chat message is kept as a [draft](#drafts). Tabs tell each other about changes on one channel.

## Requests to OpenAI

Every request needs a tap, and none is sent again by itself. [ai.md](ai.md) covers questions, [trends.md](trends.md) ratings and [ai-pictures.md](ai-pictures.md) pictures.

- **Key:** `readKey(app)` from `src/journal/keys.mjs`. A copy that is only remembered goes when a removal arrives.
- **Notice:** ask first while `askBeforeSending` is on, and `pictureNotice` before a personal photo is changed. Say what goes along and what it costs, and use `OPENAI_KEEPS` from `src/ai/notice.mjs`. Settings can switch the first one, and asks before it turns it off. Only the notice itself turns off `pictureNotice`, because the person confirms there whom the photo shows. Settings turns it on again.
- **Cost:** `const count = await countRequest(vault)` right before sending, then `count(result)`. A lock in between then leaves an unknown cost and not a free request.
- **A key inside a text** is found with `KEY_INSIDE` from `src/ai/request.mjs`.

## Where the parts meet

The app opens in Chat (`HOME` in `src/app/routes.mjs`). It opens where it was after a refresh, and after an automatic lock on the same page if it was used within the last hour. After **Lock now**, a longer lock or a new start it opens in Chat, unless the last screen in this tab still holds a draft (`DRAFTS` in `src/app/app.mjs`).

| From | Use |
| --- | --- |
| Journal | `pickLooks(app, { max })` lets the person choose earlier looks. It resolves to their photos, or `[]`. `journalSwitch(app, 'trends')` draws the switch between Looks and Trends |
| Chat | `await handOver(app, photos)`, then `go('chat')`, for prepared photos, because photos must not go through `params`. Once it resolves, Chat has them safely. A saved look goes with `go('chat', { look })` |
| Settings | `countRequest(vault)` from `usage.mjs` |

Each folder in `src/screens/` has its own CSS file, linked from `index.html`. One person changes a folder at a time. The lead changes what all share: `src/app/`, `src/entry/`, `src/journal/{model,merge,edit,store,text,clock}.mjs`, the files directly in `src/` and `docs/`.

## Browsers

**Safari 17.4 (iOS 17.4), Chrome and Edge 117, Firefox 124**, or newer. Older ones get a plain message from `src/check.js` and nothing starts. It asks for the features, not for the version. The versions are from [browser-compat-data](https://github.com/mdn/browser-compat-data), read on 2026-12-26:

| Needed | Safari | Chrome | Firefox |
| --- | --- | --- | --- |
| `AbortSignal.any` | 17.4 | 116 | 124 |
| `Map.groupBy` | 17.4 | 117 | 119 |
| `CompressionStream` with gzip | 16.4 | 80 | 113 |

Everything else the app needs is older. `modulepreload` and alternative text in CSS `content` are used where they exist and are not needed. When a change needs something newer, add it to the table and to `check.js`. Only current Chrome has been tested.

## Build, updates and hosting

`npm run build` writes `dist/` with content-named assets, security headers and checksums. A new version downloads in the background and starts only when someone chooses **Update now**. **Later** hides it for a day. It can go back one version. Pictures and fonts belong in the root of `src/`, are written as `./name` in quotes, and get their content name in pages, scripts and `style.css`.

Without a Google client ID in `src/config.mjs` the app says that Drive is not available. The browser tests supply a simulated Google in `browser/drive-bench/`.
