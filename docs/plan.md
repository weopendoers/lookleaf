# Lookleaf plan

Agreed with the owner on 2026-12-26.

## Goal

Someone getting dressed takes a photo, asks about the outfit and gets a useful answer. Over weeks, the looks they chose to keep show how their style changes. The app is a record first and a coach second. Style is subjective, so the app never imposes a score or a trend.

## Screens

| Place | What it does |
| --- | --- |
| **Chat** (home) | Take or choose a photo and ask. Add earlier looks at any point, up to eight photos per message. Comparing happens here, with no separate page. |
| **Journal** | Saved looks by date, with an optional note and a Like mark. A switch at the top opens Trends. |
| **Settings** (gear) | One list, as on a phone: Google Drive, Appearance, AI, Privacy, Photos and data, About. Each row shows its current value, and switches work in the list. |

## Behavior

### Photos

- After a photo, offer **Save and ask** and **Just ask**. No extra dialog. A photo that was only asked about can still be saved from the conversation.
- Settings holds the photo quality and a storage limit. At the limit the app warns. It never deletes photos by itself.
- In Drive, the owner of the journal chooses **ordinary pictures** or **encrypted**, at setup and later. Encrypted photos are one file each. Never bundle all photos into every synced version. Explain that anyone with access to the Drive can open ordinary pictures. Notes, chats, About Me and keys are always encrypted.
- Use `My Drive/OpenDoers/Lookleaf/`. Reuse a visible private parent. Google can hide an existing folder, so ask once before first sync if none is visible and there is no existing app folder in Trash. This later owner decision on 2026-12-26 supersedes unconditional creation. See [folder selection, creation and repair](data.md#google-drive). Say afterwards where the files are.
- Deleting a look removes it from every device and from Drive. The default is permanent and the confirmation says so. Settings offers Drive Trash instead. Say plainly that copies already sent to OpenAI and downloaded backups cannot be recalled, and that offline devices catch up when they reconnect.

### Chat

- Keep the latest 10 conversations by default. The number is adjustable. Ask before removing an old one.
- Conversations sync encrypted. Photos that were not saved stay in an encrypted cache on this device and go when their conversation goes. Other devices show the text.
- Before the first request, explain what goes to OpenAI and that it can cost money. The person can choose not to be asked again and can turn the question back on in Settings. Photos can be cropped or covered first.
- Replies stream, can be stopped and are never retried automatically. Answer in the language of the question.

### About Me

One page with two parts, both encrypted and synced.

- **Written by you.** One free text box, optional.
- **Remembered by AI.** Off by default. When on, AI may suggest something worth remembering, and it is saved only when the person accepts it. Each item can be read, edited and deleted. Style preferences live here too.

Chat shows when About Me is used and lets the person leave it out of a conversation.

### Trends

Empty until the person writes a standard, such as “Formality, 1 = loungewear, 5 = black tie”. Several are allowed. Try it on a few photos, see the expected cost, then run the rest. Rate each photo on its own, never in pairs. Label results as AI estimates and let people correct them. Editing a standard marks old ratings as outdated.

### Pictures made by AI

Inside Chat: change the outfit in the person's own photo, or make an inspiration picture.

- Both ship from the start, as the owner decided on 2026-12-26.
- Nothing is generated without a tap that shows the expected cost.
- Before the first change to a personal photo, a notice appears once. The person confirms that the photos they change show themselves and that they are an adult. The confirmation syncs like the other settings.
- Change only the clothes and keep the face and body as they are. Nothing revealing or sexual. Label the result as AI-made and not a guide to fit. The [check](ai-pictures.md) found small changes to faces, and real photos were not tested.
- Saving is optional. AI pictures carry a mark and stay out of Trends and About Me.

### Access and keys

- Works locally without an account, or with Google Drive sync.
- OpenAI is the only provider in the first version, with the person's own key. The app uses one fixed model for questions and ratings and has no model setting. Remembering the key on this device and syncing it through Drive are two separate choices, both encrypted. Sync is off by default. Asking AI needs a connection. Everything else works offline.

### Automatic lock and settings

Owner's decisions of 2026-12-26.

- One switch, **Lock automatically**, on at first. Next to it the person types the time in whole minutes, 1 to 1440, starting at 2. There is no list of choices. Something that is no valid time is explained next to the field, and the last valid time stays in effect.
- Off means never. The number is kept for later. The Lock button still works, closing the page still locks, and a refresh keeps the journal open. The page says that anyone using the unlocked device can open the journal.
- An unfinished look or message survives a lock, whatever the choice.
- Settings sync between a person's devices, each on its own, and the latest change wins. That includes the automatic lock, so turning it off turns it off everywhere, and the page says so. Open tabs follow without a reload.
- Only what belongs to one device stays there: device unlock, the Google connection and whether sync is on, an AI key remembered only here, drafts, cached chat photos and AI usage records. [data.md](data.md#settings) lists every setting.
- The AI key can sync too, encrypted, if the person turns that on. Off is the default. Turning it off or removing the key reaches every device. Downloaded backups never contain the key.

## Technical base

Copy from Hair Stills at `712dd4d` (0.20.1): vault, password and device unlock, Google sign-in and relay, Drive sync, camera, chat and provider layers, updates, Settings shell, tests and the simulated Drive bench. Remove hair angles, metrics, observations, Compare, AI review and Insights. Hair Stills is still changing, so record the source revision and check its later sync fixes before release. Port encrypted chat sync from the public Menumoir PWA.

## Milestones

On 2026-12-26 milestones 1 to 3 are built, the last part being AI pictures in Chat. Corrections after the reviews are under way. The [work record](../WORK.md) has the details.

1. **Foundation.** Local journal, password, Drive sync against the simulated Drive, backup and restore, two-tab shell. No hair code left.
2. **Core.** In parallel after the data contract is fixed: (a) capture and Journal, (b) Chat with earlier looks, (c) chat and key sync, deletion, About Me and Settings.
3. **Analysis and pictures.** Trends. AI pictures, both kinds.
4. **Release.** Real phones, real Google account, blind rounds, then deployment on the owner's approval.

Each package gets an independent code review. Blind rounds run after Core, after AI pictures and before release, with a daily outfit sharer, someone in a hurry, someone who wants a new style but lacks the words, and someone worried about privacy. Agent testers do not replace people, so ask two or three real users before launch.

## Later

Wardrobe catalog, shopping links, social sharing, weather, reminders, other AI providers, final icon. Decide after the owner has used the app for a week or two.

## Needs the owner

This list records the original plan. See the [release record](../WORK.md#release-record) for completed setup and outstanding device checks.

Google sign-in configuration, Cloudflare deployment, a real phone check and the trademark decision.
