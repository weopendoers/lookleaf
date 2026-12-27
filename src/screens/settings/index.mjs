// Settings, as on a phone: one list of rows with their current values. What
// needs more than a tap or a number has a page of its own.
import { APP_VERSION } from '../../app/version.mjs'
import { isInstalled } from '../../device.mjs'
import { aboutText, preference, setPreference, setRemember } from '../../journal/edit.mjs'
import { findKey } from '../../journal/keys.mjs'
import { SITE } from '../../names.mjs'
import { applyTheme } from '../../theme.mjs'
import { button, element, rows, selectRow, settingRow, sizeText, switchRow } from '../../ui.mjs'
import { deviceAvailable } from '../../vault/passkey.mjs'
import { erase } from '../../vault/vault.mjs'
import { about, feedback, install } from './about.mjs'
import { aboutMe } from './about-me.mjs'
import { ai } from './ai.mjs'
import { appearance } from './appearance.mjs'
import { backup } from './backup.mjs'
import { askDevice } from './device-offer.mjs'
import { driveSection } from './drive.mjs'
import { drivePhotos } from './drive-photos.mjs'
import { numberSetting } from './number-setting.mjs'
import { password } from './password.mjs'
import { privacy } from './privacy.mjs'
import { measureSpace, space } from './space.mjs'

const syncs = drive => !['off', 'setup'].includes(drive.state.status)

// The list is long. Back from a page returns to the row that led there.
let left = null // {index, name, y}

function menu(root, app) {
  const { go, lock, store, drive, vault, signal, driveAvailable, updates, ask, say, demo } = app
  const shows = [], late = [] // what to show again after a change, and what the vault has to say
  const place = () => history.state?.place?.index
  const page = (name, icon, title) => {
    const row = settingRow({ icon, name: title, open: () => { left = { index: place(), name, y: scrollY }; return go(name) } })
    row.node.dataset.page = name
    return row
  }
  const set = (name, value) => store.update((journal, clock) => setPreference(journal, clock, name, value))
  const read = name => preference(store.get(), name)
  const kept = row => { shows.push(row.show); return row }

  // Google Drive
  const words = { off: 'Connect', setup: 'Finish setup', syncing: 'Syncing…', saved: 'Synced', waiting: 'Waiting', stopped: 'Stopped' }
  const cloud = page('settings-drive', 'i-drive', 'Google Drive')
  const photos = page('settings-drive-photos', 'i-drive-photo', 'Photos in Drive')
  const showDrive = () => {
    cloud.show(words[drive.state.status], drive.state.email)
    photos.node.hidden = !driveAvailable || !syncs(drive)
    photos.show({ ordinary: 'Ordinary', encrypted: 'Encrypted' }[read('drivePhotos')] ?? '')
  }
  shows.push(showDrive)
  drive.subscribe(showDrive, signal)

  // AI
  const key = page('settings-ai', 'i-key', 'OpenAI key and costs')
  late.push(async () => { const found = await findKey(app); if (!signal.aborted) key.show(found ? '…' + found.key.slice(-4) : 'Not added') })
  const me = page('settings-me', 'i-person', 'About Me')
  shows.push(() => me.show(aboutText(store.get()).trim() ? 'Filled in' : 'Empty'))
  const remember = kept(switchRow({ icon: 'i-memory', name: 'Remember things about me', more: 'You confirm each one.', read: () => store.get().about.remember.value,
    change: value => store.update((journal, clock) => setRemember(journal, clock, value)) }))
  const asks = kept(switchRow({ icon: 'i-ask', name: 'Ask before sending', read: () => read('askBeforeSending'),
    change: async value => (value || await ask({ title: 'Send without asking?', text: 'Questions and photos then go to OpenAI as soon as you tap the button, and OpenAI charges your account.', confirm: 'Send without asking' })) && set('askBeforeSending', value) }))
  // Only the notice itself can turn this off, because the person confirms there
  // whom the photos show. So there is something to turn on here, or no row.
  const picture = switchRow({ icon: 'i-camera', name: 'Ask before changing my photo', read: () => read('pictureNotice'), change: value => set('pictureNotice', value) })
  picture.node.hidden = true
  shows.push(() => {
    const off = !read('pictureNotice')
    if (off) picture.node.hidden = false
    picture.box.disabled = !off
    picture.show()
  })

  // Privacy
  const automatic = kept(switchRow({ icon: 'i-clock', name: 'Lock automatically', read: () => read('autoLock'), change: value => set('autoLock', value) }))
  const minutes = numberSetting(app, { under: true, name: 'lockMinutes', label: 'Lock after', unit: 'minutes', min: 1, max: 1440 })
  const never = element('p')
  shows.push(() => {
    minutes.hidden = !read('autoLock')
    never.hidden = read('autoLock')
    never.textContent = 'Anyone who picks up this device can then open your journal.' + (syncs(drive) ? ' This is off on all your devices.' : '')
  })
  let unlocks = false
  const device = switchRow({ icon: 'i-unlock', name: 'Unlock with this device', read: () => unlocks, async change(value) {
    if (value) await askDevice(app)
    else { await vault.removeDeviceUnlock(); say('Only your password opens the journal now.') }
    if (!signal.aborted) unlocks = await vault.hasDeviceUnlock()
  } })
  device.node.hidden = true // until it is known whether this device can do it
  late.push(async () => {
    const [on, available] = await Promise.all([vault.hasDeviceUnlock(), deviceAvailable()])
    if (signal.aborted) return
    unlocks = on
    device.node.hidden = !on && !available || Boolean(demo)
    device.show()
  })

  // Photos and data
  const quality = kept(selectRow({ icon: 'i-photo', name: 'Photo quality', read: () => read('clarity'), change: value => set('clarity', value),
    options: [{ value: 'compact', text: 'Smaller files' }, { value: 'balanced', text: 'Balanced' }, { value: 'detail', text: 'More detail' }] }))
  const chats = numberSetting(app, { icon: 'i-chats', name: 'chatLimit', label: 'Conversations to keep', min: 1, max: 1000, more: 'Lookleaf asks before deleting.' })
  const used = page('settings-space', 'i-space', 'Space used')
  late.push(async () => { const { bytes, over } = await measureSpace(app); if (!signal.aborted) used.show(sizeText(bytes), over ? 'More than your limit' : '') })

  // About
  const version = page('settings-about', 'i-update', 'Version and updates')
  const showVersion = () => version.show(updates.state.ready ? 'Update ready' : APP_VERSION)
  shows.push(showVersion)
  updates.subscribe(showVersion, signal)
  const maker = element('a', '', 'setting i-maker opens')
  Object.assign(maker, { href: SITE, target: '_blank', rel: 'noopener noreferrer' })
  maker.setAttribute('aria-label', 'OpenDoers (opens in a new tab)')
  maker.append(element('span', 'OpenDoers', 'name'))

  root.append(element('h1', 'Settings'),
    ...driveAvailable ? [rows('', cloud.node)] : [],
    appearance(app),
    rows('AI', key.node, me.node, remember.all, asks.all, picture.all),
    rows('Privacy', settingRow({ icon: 'i-lock', name: demo ? 'Leave demo' : 'Lock now', action: () => lock() }).node, automatic.all, minutes, never,
      page('settings-password', 'i-password', 'Change password').node, device.all),
    rows('Photos and data', quality.all, photos.node, chats, used.node,
      page('settings-backup', 'i-backup', 'Back up').node,
      // Never in the demo: it would delete the real journal of this browser.
      !demo && settingRow({ icon: 'i-trash', name: 'Delete journal', danger: true, action: () => removeJournal(app) }).node),
    rows('About', version.node, page('settings-privacy', 'i-privacy', 'Privacy').node,
      !isInstalled && page('settings-install', 'i-phone', 'Install the app').node,
      page('settings-feedback', 'i-mail', 'Send feedback').node, maker))

  const show = () => { for (const one of shows) one(); for (const one of late) one().catch(() => {}) }
  store.subscribe(show, signal)
  show()
  if (left && left.index === place()) {
    const { name, y } = left
    requestAnimationFrame(() => {
      if (signal.aborted) return
      root.querySelector('[data-page="' + name + '"]')?.focus({ preventScroll: true })
      scrollTo(0, y)
    })
  }
  left = null
}

async function removeJournal({ ask, restart, drive, say }) {
  if (!await ask({ title: 'Delete the journal from this device?', confirm: 'Delete journal', danger: true, text: syncs(drive) ?
    ['Synced looks stay in Google Drive and on your other devices. Anything not synced is lost.', 'Last sync: ' + (drive.state.at ? new Date(drive.state.at).toLocaleString('en-US') : 'none') + '.'] :
    ['Every look here is deleted for good. Without a backup you cannot get them back.'] })) return
  try { await erase() }
  catch (error) { say(error.code ? error.message : 'Something went wrong. Try again.', { keep: true }); return }
  applyTheme({ theme: 'teal', mode: 'auto' }) // The next journal here has its own.
  restart('The journal was deleted from this device.')
}

const pages = {
  'settings-drive': ['Google Drive', (root, app) => { root.append(driveSection(app)) }],
  'settings-drive-photos': ['Photos in Drive', drivePhotos],
  'settings-ai': ['OpenAI key and costs', ai],
  'settings-me': ['About Me', aboutMe],
  'settings-password': ['Change password', password],
  'settings-space': ['Space used', space],
  'settings-backup': ['Back up', backup],
  'settings-about': ['Version and updates', about],
  'settings-privacy': ['How your data is handled', privacy],
  'settings-install': ['Install the app', install],
  'settings-feedback': ['Send feedback', feedback],
}
// Each page starts with the same way back and its title.
const page = (title, fill) => (root, app) => {
  root.append(button('Settings', () => app.back('settings'), 'quiet back'), element('h1', title))
  return fill(root, app)
}
export const routes = {
  settings: { title: 'Settings', tab: 'settings', mount: menu },
  ...Object.fromEntries(Object.entries(pages).map(([name, [title, fill]]) => [name, { title, tab: 'settings', mount: page(title, fill) }])),
}
