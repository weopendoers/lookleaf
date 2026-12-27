# Design

Chosen by the owner on 2026-12-26: “Lookbook”, plus a month calendar in the Journal. Everything shared is in [style.css](../src/style.css). The shell, the start, the lock screen and Settings are the example to follow.

## The idea

A fashion book of your own clothes. The person's photos fill the page, large and without frames. Around them there is only white paper, near-black ink, big thin headlines and few words.

1. **Photos are the interface.** Tap a photo to open it. Put dates, letters and marks into its corners, not in boxes around it.
2. **Few words, one main action.** One black button per screen. What people use often is a visible button with an icon and one to three words. Underlined links are only for reading more.
3. **Square and flat.** No shadows, round corners, tinted cards or gradients. Only the switches and the theme dots in Settings are round, because people know them that way. Hairlines and space separate things.
4. **Nothing gets harder to use.** Beauty never costs a label, contrast, a 44 px target or a step.

## Simple and refined

The owner's models are ChatGPT, Claude and Hair Stills.

- Two tabs in the whole app, Chat and Journal, and no other row of tabs or chips. A switch only chooses between two or three views or settings: Looks and Trends, Calendar and List, One look and Separate looks, Light, Dark and Automatic.
- One main action per screen. What people use often stays in view, where they expect it from the phone. Only what is seldom needed goes into one “More” list, in words: `more()` in [ui.mjs](../src/ui.mjs). At most one per screen.
- Explain something only at the moment it matters: when the person turns it on, before it costs something, or before it is lost. Not in advance, and not for things this device cannot do.
- No page shows more than it needs. Put rare settings and background into a `details`.

## Approved wording

The owner's words. Do not change them. The start screen shows all four lines. “by OpenDoers” is part of the lockup on every screen.

> Lookleaf
> A leaf for every look.
> A private outfit journal you can talk to.
> by OpenDoers

## Lockup

One lockup on every screen, also on the start and lock screens and the privacy page: the logo on the left, **Lookleaf** on its right, and below the name the OpenDoers mark with “by OpenDoers”. `brand()` in [brand.mjs](../src/brand.mjs) draws it, `privacy.html` repeats its markup, and the name appears once per screen.

- Two links. Logo and name open the first screen of an open journal. Without a journal they lead nowhere. “by OpenDoers” opens the website in a new tab, so nothing unfinished is lost, and nothing has to be unlocked.
- The credit has a line of its own, 24 px high, only as wide as its text and never over the name. The header is 60 px high, with air above the name.
- `opendoers.svg` is the unchanged mark of OpenDoers. `--maker` colors it, lighter in dark mode.
- On the start and lock screens it is larger, with the name still beside the logo. The start is a cover: the lockup on a quiet area, above on a phone and on the left on a desktop. What to do comes below, near the thumb, or on the right. The lock screen has its field right below the lockup, because a keyboard covers the rest.

## Start

- The start has buttons and no explanations: “Continue with Google” as the main one, “Use this browser only”, and “Try the demo” without a frame. “Open a backup”, About and Privacy are small, at the end. Without Google, “Start your journal” is the main button and nothing mentions Drive.
- What can lose a journal is said where it is created, in one line each: clearing browser data, and that nobody can reset the password.
- A new password has “Show” inside the field and “Suggest one” below it. A suggested password is not typed twice.
- Creating a journal, also with Google Drive, fits into 390 × 664.

## Tokens

Use only these, never a color or font of your own. Dark mode then works by itself.

| Token | For |
| --- | --- |
| `--paper` `--ink` `--soft` | background, text, less important text |
| `--note` `--card` | quiet area such as a notice, dialogs |
| `--line` `--edge` | hairline between things, frame of a field (3:1) |
| `--accent` `--on-accent` | deep teal from the logo: where you are, chosen, liked, key figures. Text on it |
| `--leaf` | green from the logo: all is well, such as “Synced” |
| `--maker` | the OpenDoers mark, nothing else |
| `--sand` | warm highlight, only as a thin line on a notice. Never text |
| `--danger` | problems and deleting |
| `--display` `--text` | headline font, text font |
| `--huge` `--title` `--heading` `--lead` `--small` | cover, `h1`, `h2`, short statements, captions |
| `--side` `--top` `--bar` `--target` | side margin, height of the header, height of the tabs, smallest target |
| `--quick` `--calm` `--ease` | feedback, a screen or dialog appearing |

`test/design.test.mjs` checks the contrast of all text colors on all backgrounds in both modes, and that every token exists. For a new pair, add it there.

### Themes

People choose one of five themes, Teal, Berry, Cobalt, Camel or Ink, and Light, Dark or Automatic. Teal and Automatic are the default. [theme.mjs](../src/theme.mjs) lists them.

```js
import { MODES, THEMES, applyTheme, currentTheme } from './theme.mjs'
currentTheme()                  // { theme: 'teal', mode: 'auto' }
applyTheme({ theme: 'berry' })  // shown and kept at once, in every tab. The mode stays
```

- A theme changes only `--accent`, `--on-accent`, `--note` and `--sand`. Paper, ink, photos, `--leaf`, `--danger` and `--maker` stay.
- An element with `data-theme="berry"` has the colors of that theme, in the mode of the page. A dot to choose it needs only `background: var(--accent)`.
- `theme.js` runs before the style sheet, so no page starts in the wrong colors. It sets `data-theme` and `data-mode` on `<html>` and the color of the browser bar. Never use `prefers-color-scheme` for colors: it does not know what the person chose.
- The start and the lock screen show the choice too. So it is in `localStorage`, unencrypted, and nothing else is.
- For a new theme add a line to `theme.mjs` and two to `style.css`. The test checks its contrast.

**Fonts.** Headlines use Bodoni Moda, which comes with the app, never from Google. `--display` is for 1.35rem and larger, because its thin lines vanish below that. Never use it for text that people type, copy or read at length. There is no italic and no bold. It covers Western and Central European languages; other scripts use a serif on the device, such as Songti for Chinese. The file loads early and `font-display: optional` keeps text from jumping: on a slow first visit, headlines stay in the device's font until the next start. `scripts/font.mjs` makes the 18 KB file from [BodoniModa.ttf](brand/BodoniModa.ttf). Its license, the SIL Open Font License, is in the app under About & updates. Text uses Avenir Next, Segoe UI or Roboto from the device, and people can choose others. Letters can be a fifth wider than in Avenir Next, so never fit a line exactly. The browser tests also run in Verdana, see the [README](../README.md).

**Motion.** Screens, dialogs and messages fade in, except the start and lock screens, and buttons answer at once. Nothing slides, so a button never moves under a finger. Put any new animation inside `@media (prefers-reduced-motion: no-preference)`. Nothing waits for an animation.

**Mouse and touch.** With a mouse, words and frames turn `--accent`. No box appears behind words. Touch screens get no hover, because it would stay after the tap. A button answers a tap by fading for a moment. `:focus-visible` is the same outline everywhere. A screen adds no hover styles of its own.

**Margins.** On a wide screen every page starts below the lockup and may reach the settings icon. Text, forms and lists of rows stay at 34rem. Only a conversation is a centered column of 44rem, for reading.

## Components

| Part | How | Example |
| --- | --- | --- |
| Main button | `button('Save look', save, 'primary')`, one per screen | Start your journal |
| Button | `button('Check key', check)` | Check for updates |
| Text link | `button('Not now', later, 'quiet')`, or `<a>` to another site | Not now |
| Deleting | `'danger'`, then `ask({ …, danger: true })` | Delete journal |
| Icon | a class before the text, and a link with an icon has no underline. All are in [icons.css](../src/icons.css), our own drawings of 24 by 24 with lines of 1.5. Use one icon for one meaning. Icon only: set `aria-label` | `button('Add a look', add, 'primary i-plus')` |
| More | `more(() => [{ text: 'Edit', action }, { text: 'Delete', action, danger: true }], { signal })` returns the button. Its list opens beside it. `false` leaves a row out. It is a dialog named “More” with buttons | a look, a trend, a conversation |
| Way back | `button('Settings', …, 'quiet back')`, above the `h1`, never beside the main button. It names the page it leads to, or says Back | Settings pages |
| Notch | `element('span', '18', 'notch')` in a `.picture`. Bottom left, or add `top`, `end`, `big`, `accent` | see below |
| Quiet button | `button('Edit', edit, 'act i-edit')`: icon and word on a quiet area. `group('acts', …)` gives several equal widths, `group('acts tall', …)` puts the icons above the words | Try on other clothes, Show me an idea |
| Switch | `switcher(label, [{ value, text, icon }], value, onChange)`, or `group('switch', …)` with `aria-current` for two pages. The chosen half has a frame, so the main button stays the only black one | Calendar, List |
| Row of settings | `settingRow({ icon: 'i-key', name: 'OpenAI key and costs', value, more, open })` with `node` and `show(value, more)`. `open` leads to a page and has an arrow, `action` works at once, `danger` deletes | Google Drive |
| Row that changes at once | `switchRow({ icon, name, more, read, change })`, or `selectRow` with `options: [{ value, text }]`. It always shows what `read()` says is in effect. Use `...all`, the row and its problem | Ask before sending |
| Group of rows | `rows('AI', …)`, a small headline and its rows | Settings |
| Number in a row | `numberSetting(app, { icon, name, label, unit, min, max, more })` from [number-setting.mjs](../src/screens/settings/number-setting.mjs), typed and saved right in the list. A page is only for what needs more | Conversations to keep |
| Notice | `element('p', text, 'notice')`, for what must be known now. At most one per screen, and none in the setup | sync stopped |
| Hint, problem | `hint(text)` below the field, only for what may be missed. What can lose a journal, cost money or show it to others is a normal `element('p', …)`. `problem()` next to the cause, `problem({ calm: true })` without red where something is only still missing | key field |
| Form | `form`, `field`, `checkbox`, `choices`, `submit` from [ui.mjs](../src/ui.mjs). The label stays visible above the field | new password |
| Dialog | `ask()`. A short question as the title, the answer as the button | Delete journal |
| Empty | class `empty`. Its first line becomes a headline, then one button | Trends |
| Statement | class `lead`, for a note or a question the person wrote | |
| Edge to edge | class `bleed`, on phones only | photos |

```js
const photo = group('picture', image, element('span', '18', 'notch big'), like)
like.className = 'notch top end i-heart' // a button with aria-label and aria-pressed
```

A notch covers part of the photo, so use at most two, in corners, and never over the middle. A picture by AI always shows `AI_LABEL` in `notch top end accent`. `aria-pressed` marks something chosen with an accent line, or fills the heart.

**Calendar.** The month is the headline. Seven columns without gaps to the edge of the phone. A day with a look shows its photo, from the head down, with the day as a small notch. Other days show the number in `--soft`, and until today a small plus. On a desktop, the month and everything that belongs to it is on the left and the calendar or the list on the right, so that six weeks fit on a laptop screen of 720 px. Today has an accent line. Each day is a button with the full date as its label. A list of the same looks is one tap away, because small photos are hard to tell apart. “Add a look” stays above the tabs while the looks scroll by. On a look, Favorite, Edit, Ask AI and Try on stand below the photo; More holds only what is rare.

**Logo.** [lookleaf.svg](brand/lookleaf.svg) is the owner's original, drawn by [lookleaf.py](brand/lookleaf.py). Both stay unchanged. The app uses `src/logo.svg`, with the same outline and simpler shading. `scripts/icons.mjs` makes it and all icons. Show it with the name and on plain paper. Do not recolor, crop or tilt it, and do not use its gradients elsewhere.

## The same words

| Say | For |
| --- | --- |
| Not now | leaving something for later, also before anything is sent |
| Cancel | leaving something unfinished that was started |
| Close | leaving something that was only looked at |
| Add a key | everything that leads to the OpenAI key |
| More | seldom used actions |

## Avoid

- Hard-coded colors, `border-radius`, shadows, pills, badges and cards inside cards.
- Accent for decoration. If everything is teal, nothing shows where you are.
- Capital letters for emphasis, headlines in every section, and explanations of what a photo already shows.
- Text directly on a photo. Put it in a notch.
- Icons alone where the meaning is not certain. Only back, close, settings, send and like may stand alone.
- Anything that moves while somebody reads, types or is about to tap.

## Before a screen is done

Look at it at 390 px and on desktop, light and dark, with a long note, a missing photo and nothing at all. Check 320 px with `fitsNarrow`, targets of 44 px and the keyboard. Then run its browser tests.
