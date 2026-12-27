# Data contract

What a journal holds, how two devices combine it, and what leaves the device. The code is the final word: shape and limits in [model.mjs](../src/journal/model.mjs), merging in [merge.mjs](../src/journal/merge.mjs) and [text.mjs](../src/journal/text.mjs), names in [names.mjs](../src/names.mjs). Change this page in the same commit as those files.

| Part | Shape, validation, merge | Editing functions and screens |
| --- | --- | --- |
| Looks, preferences, About Me | done, tested | [edit.mjs](../src/journal/edit.mjs) |
| Conversations | done, tested | [conversations.mjs](../src/journal/conversations.mjs) |
| Synced key | done, tested | [keys.mjs](../src/journal/keys.mjs) |
| Standards, ratings | done, tested | [standards.mjs](../src/journal/standards.mjs) |

## Journal

One JSON object, format 1. `ID` is a random UUID. `stamp` says when and where a value changed (see [Merging](#merging)). Tables are objects keyed by ID.

| Field | Content |
| --- | --- |
| `format` | `1` |
| `looks[ID]` | `created` time in ms, `date` as `YYYY-MM-DD` on the wearer's calendar, `liked`, `note` (text), `photos`, `at: {date, liked}` stamps |
| `looks[ID].photos[ID]` | `added` stamp, `width`, `height`, `size` in bytes, `sha256` of the JPEG, and `ai: true` only for a picture made or changed by AI |
| `prefs[name]` | `{value, at}`. A setting that was never changed is absent. Read it with `preference()`. One that this version does not know is kept and synced, if its value is a short text, a number, true, false or `null` |
| `about.text` | what the person wrote (text) |
| `about.remember` | `{value, at}`: may AI suggest memories? Starts off |
| `about.memories[ID]` | `text`, `created`, `at`. Only what the person accepted |
| `standards[ID]` | a trend standard: `text`, `created`, `at` |
| `ratings["standardID.photoID"]` | `value` 1–5 or `null` if it cannot be judged, `by: ai` or `person`, `standard`, `at`, optional `model` |
| `conversations[ID]` | `created`, `title: {value, at}`, `useAbout: {value, at}`, `messages` |
| `conversations[ID].messages[ID]` | `role: user` or `assistant`, `text`, `at`, optional `photos`, `stopped: true`, `model` |
| `keys.openai` | `{value, at}`. Present only if the person chose to sync the key. `null` means removed everywhere |
| `deleted[ID]` | `at`, `drive: forever` or `trash`. See [Deleting](#deleting) |
| `access` | `keyslot` (the journal key, encrypted with the password) and `at` |

### Settings

Settings sync, as the owner decided on 2026-12-26. Each one merges on its own and the latest change wins. A change from another tab or device counts at once, without a reload. Without Drive, settings stay in this browser's journal. They travel in its backup.

| Synced, in `prefs` unless noted | Values, **initial** |
| --- | --- |
| `autoLock` | **true**/false. False means never by itself |
| `lockMinutes` | whole minutes 1–1440, **2**. Kept while `autoLock` is off |
| `clarity` | compact/**balanced**/detail |
| `storageLimit` | MB or **none**. Only warns |
| `drivePhotos` | ordinary/encrypted, chosen at Drive setup |
| `driveDelete` | **forever**/trash |
| `chatLimit` | 1–1000 conversations, **10** |
| `askBeforeSending` | **true**/false |
| `pictureNotice` | **true**/false. True: show the notice before AI changes a personal photo. False: the person read it and confirmed that the photos show them and that they are an adult. Set it only after that confirmation. Settings can turn the notice back on |
| `about.remember` | true/**false**. Remembered by AI |
| `keys.openai` | the AI key, only if the person turned on key sync. **Off** |

| Only on this device | Where |
| --- | --- |
| Unlock with fingerprint, face or device code | `device-unlock` |
| Google connection, and whether sync is on here | `secret/…` |
| An AI key remembered here while key sync is off | `secret/openai` |
| AI usage records | `secret/ai-usage` |
| Color theme and light or dark | `lookleaf-theme` in `localStorage`, for the lock screen too. Not in the journal yet: `18d3874` to `ca7461d` were live and refuse a journal with an unknown setting. Sync it as `theme` and `mode` once no device or going back needs those versions |
| Drafts, the cache of chat photos, and small copies of photos for lists | `draft/…`, photo store |
| Whether the backup reminder was shown | `secret/backup-reminder` |
| Whether unlocking with this device was offered, after the first saved look | `secret/device-offer` |

### Rules for Chat, Trends and the key

- **Message photos** are `{id, width, height, look?, ai?, from?}`. The size is always there, so a message keeps its shape on a device without the photo. With `look`, the photo belongs to that look. Without it, the photo is in this device's chat cache.
- **Dates.** A message photo has no date of its own. `wornOn(journal, photo)` in `edit.mjs` gives the date of its look, or `undefined` for a photo that was only asked about or whose look was deleted. Then tell the AI no date. Never use today or the date of the message.
- **A picture made by AI** is a photo of the assistant's message, saved in the same step as that message through `chatPhotos`. It has `ai: true` and no `look`. If it changes the person's photo, `from` is the ID of that photo. An inspiration picture has no `from`. The original can be gone later, so `from` may name a photo that is no longer there. Show the AI label wherever `ai` is set. Saving it to the Journal is optional and keeps `ai: true`.
- **What a message shows when a photo is not there.** `pictures.frame({ ...photo, conversation }, alt)` decides it. The message itself never changes.

  | Photo | Shown in its place |
  | --- | --- |
  | of a look that was deleted | “This look was deleted” |
  | of a look, not synced to this device yet | “Photo not on this device yet” |
  | only asked about, and asked on another device, restored from a backup or damaged | “This photo is not on this device” |

- **Saving a chat photo to the Journal** makes a new look with a new photo ID (`newId()`). The message keeps its own reference and cached copy, so deleting that look later does not change the conversation.
- **A message is written once**, when it is complete or stopped. Do not store a reply while it streams. A stopped reply keeps the text so far and `stopped: true`.
- **`chatLimit` never deletes by itself.** Ask, then `remove()` the conversation and its message IDs. A device may hold more than the limit after a sync.
- **`useAbout`** covers one conversation. Turning it off keeps About Me out of every later request in it, also for outfit ideas. A change of a photo never takes it along.
- **A rating's `standard`** is the `at` stamp of the standard it was made for. If the standard has a newer stamp, the rating is outdated: show it as such, do not delete it. “Keep them as they are” sets only `standard` and not `at`, so a rating that was kept is not newer than one made later. `ai` photos get no ratings. Validation does not enforce that, so the rating code must.
- **AI usage records stay on this device.** `secret/ai-usage` holds `{months: {'YYYY-MM': {requests, unknown, cost}}}`, encrypted, never synced or backed up. A request counts before it is sent, with an unknown cost, and is corrected afterwards (`countRequest` in `src/screens/settings/usage.mjs`). Settings says that they cover this device only. Removing the journal removes them.
- **A photo that is only asked about** is saved in the same step as its message: `store.update(change, { chatPhotos: [{ conversation, id, blob }] })`. The change must add a message that names the photo without `look`. If saving fails, neither is kept.
- **A wish for a picture** is a person's message with `model: 'picture'`. With a photo it asks for another outfit, without one for an idea. The answer is an assistant message with an empty text and one `ai` photo. This comes with `feat/chat-pictures` and uses existing fields, so the format stays the same.
- **The OpenAI key** is in one of three places. Use only `findKey`, `readKey`, `saveKey` and `forgetKey` in [keys.mjs](../src/journal/keys.mjs).
  - Not remembered: only in memory, until the journal locks.
  - Remembered here, the default: `secret/openai`, encrypted, as `{key, seen, saved}`. `seen` is the stamp of the last synced key or removal this device knew. It stays on this device and is in no backup.
  - Key sync on: `keys.openai`. It travels in the encrypted journal, and every synced device can use it after unlocking. The copy in `secret/openai` goes then.
  - Turning key sync off, or removing the key everywhere, sets the value to `null`. The later stamp wins, so this also reaches a device that was offline. After turning sync off, the device where that was done may keep its own copy.
  - When `keys.openai` arrives with a new stamp, as a key or as `null`, this device's own copy is deleted, even one typed in later while offline. Otherwise a removed key could survive there, and clocks can be wrong. `watchKey` does this while a journal is open.
  - A synced key that was typed in again after a removal counts, because its stamp is later.
  - **A downloaded backup never contains the key.** `backup()` leaves it out and keeps only a removal (`null`). Never show the key in full, log it or put it in a readable export.

## Validation

`validate()` runs whenever a journal is opened, merged, saved, restored or read from Drive. It throws and changes nothing if any field is missing, unknown (except a [setting](#changing-the-format)), of the wrong type or too large, if two looks share a photo ID, or if a rating names a missing standard or photo. What a person types has smaller limits than what may be stored, because joining two versions can make a text longer.

## Merging

Devices exchange whole journals and combine them with `mergeJournals(a, b)`. The result does not depend on order or repetition, so devices agree without asking anyone. There is no conflict screen.

A **stamp** is `time-counter-device`. It sorts as text and is always later than everything its device has seen, even with a slow clock. A device with a clock far ahead wins until others pass it; the app warns when Google reports a different time.

| Data | Rule when both devices have it |
| --- | --- |
| Date, Like, settings, titles, `useAbout`, `remember`, a memory, a standard, the synced key, the password | the later stamp wins, separately for each |
| Note and About Me text | the newer version wins if its author had seen the other one. This also holds on one device: a screen passes the text it started from (`noteFrom` in `changeLook`, `from` in `writeAbout`, both refuse a new text without it), and if the stored text is another one by then, it stays too. If both changed at the same time, **both stay**, one under the other, until someone edits the text |
| Photos in a look, messages | both kept. They never change after they are added |
| Ratings | one by the person always wins over an AI estimate, whatever the wording. Of two by the person, the later stamp. Of two estimates, the newer wording of the standard, then the later stamp |
| Deletions | deleting always wins, even over a later edit. `forever` wins over `trash` |

A text is a list of versions `{text, seen}`, where `seen` counts the edits per device it includes. Use `readText` and `writeText`, never the list itself.

A restored copy gets a new device name.

**Combining** two separate journals (`joinWith`) takes the other journal's key, password and choice for photos in Drive, with their own stamps. A password that is changed later on any device therefore still wins. If something is saved here meanwhile, combining starts over. If it fails, the journal here is as it was.

## Deleting

1. `remove(journal, clock, ...ids)` drops the records and keeps only their random IDs in `deleted`, with the person's choice for Drive at that moment. Date, note and photo details are gone.
2. The same transaction deletes the encrypted photo from this browser. A deleted conversation or message takes its cached photos with it.
3. The next sync removes the photo files from Drive, permanently or to the Trash, as recorded.
4. Other devices do steps 1 and 2 when they sync. An offline device catches up later and cannot bring the look back.

The Trash choice covers **photo files only**. Notes live in the encrypted journal file, and old journal files are always deleted permanently, so putting a photo back from the Trash gives a picture and not a look. Sync removes it again.

What cannot be recalled: backups already downloaded, and anything already sent to OpenAI. A restored old backup merges with the synced journal, so looks deleted since stay deleted if this device syncs. Without Drive, the backup brings them back.

`deleted` only grows, by about 110 bytes per ID. That is about 1 MB after 10,000 deletions.

## On the device

| Where | Content |
| --- | --- |
| IndexedDB `lookleaf-vault`, `state` | `header`: journal ID, revision, device name, keyslot and the encrypted journal. `secret/<name>`: this device's own encrypted values (Drive access, sync state, OpenAI key, AI usage). `draft/look`, `draft/edit`, `draft/chat` and `draft/memory`: unfinished work. `device-unlock`: the journal key for the device's own unlock |
| same, `photos` | one encrypted object per photo: `<journal>/look/<photo>`, `<journal>/small/<photo>`, `<journal>/chat/<conversation>/<photo>` and `<journal>/draft/<kind>/<photo>` |
| IndexedDB `lookleaf-reload` and `sessionStorage` | half of a one-time pass each, so a refresh does not ask for the password. See below |

A random AES-256-GCM key encrypts everything. The password unlocks only that key (PBKDF2-SHA-256, 600,000 rounds), so changing it re-encrypts nothing. Each ciphertext is bound to its purpose and IDs under `lookleaf/v1/`. As a consequence, an old backup and the old password still give the journal key, and with it any copy of the current journal. This is accepted for 0.x. Settings says so and suggests deleting old backups.

**Drafts.** The vault keeps one unfinished new look, one unfinished change to a saved look and the unfinished chat messages, one for each conversation and one for a new one, with their photos, and one unfinished change to something AI remembers. They survive a lock, a refresh, a restart, a new password and combining. A picture wish that was cancelled does not come back, also if a refresh comes before the draft is written: until then the browser history entry holds the random ID of that question, and no words or photos. They are not part of the journal, so sync and backups never contain them. The save that finishes a draft removes it in the same transaction (`clearDraft`). Removing the journal removes them. Two tabs share the one draft, and the last change counts. Covers and crops that are not finished are the exception: they are kept for each photo, and a tab removes one only after the photo was finished, taken out or used as it was there. One that begins later in another tab counts again. When one tab saves it as a look, the other finishes it too. Different words or photos there stay, for a look of their own.

**The pass for a refresh.** When the page unloads, the tab gets one half and the browser already holds the other. The app accepts the pass once, within 30 seconds, only after a refresh. If another refresh cuts that off before the journal has a new pass, the old one goes back for the rest of its 30 seconds. Opening the address again is not a refresh for the browser, so it asks for the password. Locking and going to Google remove it. Every page of this site deletes a leftover pass when it loads. Limit: a page cannot tell a refresh from leaving for another website. In that case both halves stay in the browser profile until the tab shows this site again or closes, and someone who can read the profile's files could decrypt the journal with them. Choosing **Lock now** first avoids that.

**Small copies.** Lists show a copy of each photo with a long edge of 640 pixels, because a full photo takes about 20 MB of memory on screen. It is encrypted under its own name and made the first time a list shows the photo. If it is missing or damaged, it is made again. It goes in the same transaction as its photo, and is never in a backup, in Drive or in a combined journal. It takes about a tenth of the space of its photo.

**How long a browser keeps it.** Safari deletes the data of a website, this database included, after 7 days of using Safari without a tap or key press on that site. An app on the Home Screen is exempt and has its own data, apart from Safari's ([WebKit](https://webkit.org/tracking-prevention/), read on 2026-12-26). So on an iPhone or iPad the first screen advises the Home Screen before there is a journal, and in Safari the backup reminder mentions the 7 days. The pages do not say whether `navigator.storage.persist()` prevents this, so the app does not rely on it. Not tried on a real iPhone.

**Damaged photos.** A photo that cannot be decrypted counts as missing. Sync fetches it again. A backup leaves it out and says how many it skipped.

## Files

Backups and Drive use one format, ending in `.lookleaf`: `LOOKLF1\n`, a 4-byte header length, a readable header (journal ID, revision, keyslot, length), the journal packed with gzip and then encrypted, then the encrypted photos one after another. Drive files hold no photos.

**Size.** Photos are never joined in memory. The browser assembles the backup from its own storage, and restoring reads one photo at a time. Tested in Chrome on a Mac on 2026-12-26 with `browser/large-backup.mjs`: 800 photos of 3 MB made a 2.4 GB backup in 6 seconds and restored in 16, with the page's script memory under 100 MB after each step. The limits left:

- The journal without photos may be 64 MiB before packing. Reading stops there too, so a small file cannot unpack without limit. That is thousands of long conversations. Saving a file fails with a clear message. The copy in the browser is not packed, because every small edit writes it and packing takes about as long as the whole save.
- A photo may be 8 MiB. The app aims for at most 4 MiB.
- The device needs free space for the backup file, and for the photos again when restoring. A private window may store much less. Running out changes nothing and says so.
- Not tested: iPhone and Android. If a phone cannot save a very large file, the proposed fix is several numbered files, each with the same encrypted journal and a share of the photos. The format already allows a file whose photos are incomplete, and `install()` accepts it. Reading the remaining files into the restored journal still has to be built.

## Google Drive

`My Drive / OpenDoers / Lookleaf / Journal` and `/ Photos`. Every file carries private labels (`lookleaf`, `journalId`, `lookId`, `photoId`), so renaming a file or moving a photo is harmless. The app sees only files it made and a folder the person chose.

Connecting a journal that this Drive already holds merges it first and keeps its choice for photos without asking. Turning sync off in one tab turns it off in all, and a tab that did not hear of it stops at its next sync.
- **Two devices that start a first journal at once** end with one, or with two if the person wants that. A device looks for another journal right before it creates one, before its first upload and after every sync until 2 minutes later. Before the first upload any other journal counts. Afterwards the smaller journal ID stays, so that two devices never both join each other. The device that should join stops syncing and offers to combine, which needs the password of the other journal. The old files are deleted from Drive only after a sync that found every photo in place, and not if a third device added something to them.
- **Journal files** are never changed. A device merges every file it has not read, uploads the result and deletes the ones its own file covers. A damaged file is reported and left alone. A sync first takes in what other tabs saved.
- **Photos** are one file each. Ordinary: `2026-05-01 1a2b3c4d.jpg`, readable by anyone with access to the account. Encrypted: the same bytes as in the browser. Changing the choice uploads the new kind first, then permanently deletes the old. Before any copy is deleted, the one that stays is checked: an ordinary picture by its checksum in the journal, an encrypted one by opening it. Without a good copy, nothing is deleted.
- **Edited or removed by hand.** A photo deleted in Drive is uploaded again by a device that has it. A picture replaced by hand is left alone and the original is uploaded next to it.
- **The OpenDoers folder is shared by all OpenDoers apps** of one account. Lookleaf uses the one it can see without asking. Google hides a folder made by hand or by an app of another Google Cloud project. So if none is visible and none of our own is in the Trash, a first journal with Google starts with one question: “Do you also use Hair Stills or Menumoir?” With “No” Lookleaf makes `OpenDoers/Lookleaf`, with “Yes” the person chooses their folder at Google. Settings asks the same before the first sync, and there “Start sync” means no. Whoever says no by mistake ends up with two OpenDoers folders. In Settings they can still choose theirs, and the Lookleaf folder moves into it. The OpenDoers folder it leaves stays, because another app may use it. Lookleaf never labels, renames, moves or deletes a folder the person chose, or anything another app put there.
- **Two devices that make the folders at once** both use the oldest ones. The others stay as empty folders. Nothing is removed, because with a slow connection no device can know that another has not begun to use one. If each device still used its own, the next sync brings both to the oldest complete one.
- **A new device looks in the Trash** if it finds no journal, before it offers to start one. The person can put the journal back or start a new one next to it.
- **Sync runs by itself**: 2.5 seconds after a change, at once when the app is left with unsent changes, and when it comes back on screen. While it is on screen, one small request every 15 seconds asks whether another device saved something. A full run comes then, and at least every 5 minutes. Photos that are still on their way are looked for every 15 seconds, eight times.
- **Every sync checks the place first**: one OpenDoers folder directly in My Drive, owned, not shared, with Lookleaf, Journal and Photos where they belong. The folder IDs are remembered, so later writes keep the same parent. New folder names are fine.
- **Sync stops and asks**, also when connecting again, if a folder is in the Trash, gone, moved, shared or hidden again, or if there are two OpenDoers folders and Lookleaf did not make the one it does not use. Replacing a lost Lookleaf folder uses the same OpenDoers folder.

## Changing the format

The [current reader](../src/journal/model.mjs) keeps an unfamiliar setting in `prefs` if its name, value and timestamp pass validation. It ignores the setting but passes it on. A new value for an existing setting is refused by older versions, so such a setting must accept any short word from the start. The first live versions, `18d3874` to `ca7461d`, still refuse unknown settings: one new setting would keep them from opening the journal, and a second device from syncing. Before releasing a new synced setting, test a journal containing it with the live reader and each proposed [rollback target](release.md#go-back-or-repair). Keep color choices local while any device or recovery plan still needs those early readers.

Every other unknown field is refused, so it needs a new number:

1. Raise `FORMAT` in `model.mjs` and `compatibility` in `build.mjs`. The updater then never goes back to a build that cannot read the journal. [Releases](release.md#go-back-or-repair) refuse it too.
2. Upgrade format N to N+1 in one function that runs before validation wherever a stored journal is read. Give it a test with a stored sample of the old format.
3. An older app that meets a newer journal stops with “Update the app on this device first” and writes nothing.

The [release record](../WORK.md#release-record) already documents a real journal. Preserve the upgrade path from format 1.
