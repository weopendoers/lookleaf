// Starts the app, opens and locks the journal, and hands screens what they need.
import { brand } from '../brand.mjs'
import { CHANNEL } from '../names.mjs'
import { GOOGLE_CLIENT_ID as client } from '../config.mjs'
import { createDrive } from '../drive/drive.mjs'
import { driveAvailable, returnGoogle } from '../drive/google.mjs'
import { showEntry } from '../entry/entry.mjs'
import { preference } from '../journal/edit.mjs'
import { failure } from '../journal/model.mjs'
import { watchKey } from '../journal/keys.mjs'
import { createStore } from '../journal/store.mjs'
import { tryThemes } from '../theme.mjs'
import { ask, button, element, group } from '../ui.mjs'
import { unlockAfterReload } from '../vault/vault.mjs'
import { createIdle } from './idle.mjs'
import { claimReload, createReload, readReload } from './reload.mjs'
import { createReplies } from './replies.mjs'
import { createRouter } from './router.mjs'
import { HOME, routes } from './routes.mjs'
import { watchSpace } from '../screens/settings/space.mjs'
import { createToast } from './toast.mjs'
import { createAppUpdates } from './update.mjs'

const $ = id => document.getElementById(id)
const bar = $('bar'), strip = $('demo'), main = $('main'), tabs = $('tabs')
const { say, hush, moved } = createToast($('toast'))
const channel = globalThis.BroadcastChannel ? new BroadcastChannel(CHANNEL) : null
const TABS = [['chat', 'Chat'], ['journal', 'Journal']]
let session = null // the open journal: {vault, store, drive, router, ...}
let entryScope = new AbortController()
// After a short automatic lock the journal opens where it was. After Lock
// journal, a long time or a new start it opens in HOME, unless the screen from
// before still holds unfinished work.
const DRAFTS = { add: 'look', look: 'edit', conversation: 'chat', 'settings-me': 'memory' }
const SHORT = 60 * 60_000
let claim = null // the pass of a refresh, until there is a new one
let usedAt = -Infinity // the last use before an automatic lock

// Reasons not to update or lock right now. hold() returns a function to call
// when the work is done. With {lock: true} the journal may still lock.
const holds = new Map()
function hold(reason, { lock = false } = {}) {
  const key = Symbol()
  holds.set(key, { reason, lock })
  updates.refreshBlock()
  return () => { holds.delete(key); updates.refreshBlock() }
}

// Updates
let updateState = {}
const updateListeners = new Set()
const updates = createAppUpdates({
  workers: navigator.serviceWorker, reload: () => location.reload(),
  blocked: () => [...holds.values()][0]?.reason ?? (document.querySelector('dialog[open]') ? 'Close the open question first.' : ''),
  publish(state) {
    updateState = state
    const box = $('update'), text = element('p', state.status || 'An update is ready.')
    box.hidden = !state.visible
    if (state.visible) box.replaceChildren(text, group('row', button('Update now', updates.updateNow, 'primary'), button('Later', updates.later)))
    for (const listener of updateListeners) listener()
  },
})
const updateView = { ...updates, get state() { return updateState },
  subscribe(listener, signal) { updateListeners.add(listener); signal.addEventListener('abort', () => updateListeners.delete(listener), { once: true }) } }

function showBar(place) {
  const { drive, router } = session
  const gear = button('', () => router.go('settings'), 'quiet gear i-gear')
  gear.setAttribute('aria-label', 'Settings')
  if (routes[place.name].tab === 'settings') gear.setAttribute('aria-current', 'page')
  const sync = button('', () => router.go('settings-drive'), 'quiet sync')
  const words = { syncing: 'Syncing…', saved: 'Synced', waiting: 'Sync waiting', stopped: 'Sync stopped', setup: 'Finish Drive setup' }
  const update = () => { sync.textContent = words[drive.state.status] ?? ''; sync.hidden = !sync.textContent; sync.classList.toggle('alert', ['stopped', 'setup'].includes(drive.state.status)) }
  drive.subscribe(update, session.barScope.signal)
  update()
  bar.replaceChildren(brand(() => router.go(HOME)), group('row', sync, gear))
  tabs.hidden = false
  tabs.replaceChildren(...TABS.map(([name, label]) => {
    const tab = button(label, () => router.go(name))
    if (routes[place.name].tab === name) tab.setAttribute('aria-current', 'page')
    return tab
  }))
}

// A pass for a refresh of this tab. The demo has none and ends with the page.
const passFor = vault => vault.reloadPass ? createReload(vault) : { ready: Promise.resolve(), arm: () => true, drop() {} }

// google: {connection, ticket} from a sign-in that belongs to this journal.
// enable: finish the Drive setup without questions.
// demo: from openDemo(). Then nothing here reaches storage, Drive or another tab.
async function open(vault, { google, enable, start, resume = Date.now() - usedAt < SHORT, demo } = {}) {
  const draft = !demo && !history.state?.place?.demo && DRAFTS[history.state?.place?.name]
  if (!resume && draft) resume = await vault.hasDraft(draft).catch(() => false)
  entryScope.abort()
  session?.close()
  const ctrl = new AbortController(), { signal } = ctrl
  const tell = message => { if (!demo) channel?.postMessage(message) }
  const store = createStore(vault), drive = demo?.drive ?? createDrive({ vault, store, client, signal,
    announce: () => tell({ type: 'drive', journalId: vault.journalId }) })
  const reload = passFor(vault)
  void reload.ready.then(forgetClaim)
  const context = { vault, store, drive, demo, replies: createReplies({ signal, hold }), hold,
    say: (...input) => { if (session) say(...input) }, // Work that ends after a lock has nothing to say there.
    updates: updateView, driveAvailable: driveAvailable(client), client,
    ask: question => ask(question, signal), lock: () => { tell({ type: 'lock' }); lock() },
    // From the demo to a journal of one's own.
    startOwn: () => lock('', { create: true }),
    // Everywhere in this browser: forget the open journal and start again.
    restart(message) { tell({ type: 'lock' }); lock(message) },
    reopen: open,
    // Go to another site on purpose, without leaving a pass for a refresh.
    async leave(go) {
      forgetClaim()
      session.reload.drop()
      try { await go() }
      catch (error) { if (!signal.aborted) session.reload = createReload(vault); throw error }
    },
    go: (...input) => router.go(...input), back: (...input) => router.back(...input) }
  const router = createRouter({ routes, home: HOME, main, context, signal, demo: Boolean(demo), left: demo && (() => lock()), shown(place) {
    session.barScope?.abort()
    session.barScope = new AbortController()
    showBar(place)
    moved()
  } })
  strip.hidden = !demo
  if (demo) strip.replaceChildren(element('strong', 'Demo'), element('span', 'Changes are not kept. Pictures are made by AI.'), button('Start my journal', context.startOwn, 'quiet'))
  watchKey({ vault, store, signal })
  watchSpace({ vault, store, say, signal })
  const idle = createIdle({ setting: () => !demo && preference(store.get(), 'autoLock') ? preference(store.get(), 'lockMinutes') : null, lock: last => { lock(); usedAt = last }, held: () => [...holds.values()].some(item => !item.lock), signal })
  session = { vault, store, drive, demo, router, reload, idle, close() { ctrl.abort(); session?.barScope?.abort(); vault.close() } }

  tryThemes(Boolean(demo))

  let password = store.get().access.at
  store.subscribe(source => {
    if (source !== 'tab') tell({ type: 'changed', journalId: vault.journalId })
    if (source === 'sync' && store.get().access.at !== password) say('The password was changed on another device. Use the new one from now on.', { keep: true })
    password = store.get().access.at
    idle.check() // The time until the lock may be another one now.
  }, signal)
  // An update should not cut a sync off. A lock may, because sync starts again.
  let release = null
  drive.subscribe(({ status }) => {
    if (status === 'syncing') release ??= hold('Wait for sync to finish.', { lock: true })
    else { release?.(); release = null }
  }, signal)
  signal.addEventListener('abort', () => release?.(), { once: true })

  // Another tab may have saved while the password was checked here.
  store.refresh().catch(error => { if (error.code === 'REPLACED') lock() })
  router.start(start ?? (google ? 'settings-drive' : resume ? undefined : HOME))
  try {
    await drive.start()
    if (google) {
      await drive.connect(google.connection, google.ticket)
      if (google.connection.clockIsOff) say('The clock on this device looks wrong. Set it to automatic so that sync keeps working.', { keep: true })
      if (enable && drive.state.status === 'setup') {
        await drive.enable(enable === true ? {} : enable)
        if (drive.state.status === 'saved') say('Google Drive is connected. Your files are in My Drive › OpenDoers › Lookleaf.')
      }
    }
  } catch (error) { if (!signal.aborted) say(error.code ? error.message : 'Could not start sync. Open Settings to try again.') }
}
function forgetClaim() { claim?.forget(); claim = null }
// create: go on to a new journal, if the start offers no other way.
function lock(message, { create = false } = {}) {
  if (!session) return
  usedAt = -Infinity
  forgetClaim()
  session.reload.drop()
  if (session.demo) history.replaceState(null, '') // Going back from another demo ends here.
  if (session.demo) hush() // Nothing from the demo comes along.
  else moved()
  session.close()
  session = null
  tryThemes(false)
  strip.hidden = true
  strip.replaceChildren()
  holds.clear()
  document.querySelector('dialog[open]')?.close()
  void enter({ message, create })
}

async function enter(options = {}) {
  entryScope = new AbortController()
  bar.replaceChildren(brand())
  tabs.hidden = true
  document.title = 'Lookleaf'
  await showEntry(main, { ...options, client, driveAvailable: driveAvailable(client), updates: updateView, signal: entryScope.signal, open, tryDemo, say })
}

// Rejects with a message for the person if the demo cannot open.
async function tryDemo() {
  const { signal } = entryScope
  if (navigator.onLine === false) throw failure('OFFLINE', 'The demo needs an internet connection. Try again when you are online.')
  const { openDemo } = await import('../demo/demo.mjs').catch(() => { throw failure('DEMO', 'The demo could not be loaded. Check your connection and try again.') })
  if (signal.aborted) return
  const { vault, demo } = openDemo()
  history.pushState(null, '') // Back leads to the screen before the demo.
  await open(vault, { demo, start: 'journal' })
}

channel?.addEventListener('message', ({ data }) => {
  if (!session || session.demo) return
  if (data?.type === 'lock') lock()
  if (data?.type === 'drive' && data.journalId === session.vault.journalId) session.drive.reread().catch(() => {})
  if (data?.type === 'changed' && data.journalId === session.vault.journalId) {
    session.store.refresh().catch(error => { if (error.code === 'REPLACED') lock() })
  }
})
addEventListener('pagehide', () => {
  if (session?.reload.arm(session.idle.remaining())) return
  // Another refresh came before this one was done. A journal whose time is over locks.
  if (!session || session.idle.remaining() > 0) claim?.keep()
  session?.reload.drop()
})
// A page kept in memory by the browser comes back without its reload pass.
addEventListener('pageshow', event => { if (event.persisted && session) session.reload = passFor(session.vault) })

async function start() {
  claim = claimReload()
  const google = await returnGoogle(client)
  if (claim && !google) {
    try {
      const pass = await readReload(claim)
      if (pass) return await open(await unlockAfterReload(pass), { resume: true })
    } catch { /* The password works as always. */ }
  }
  forgetClaim()
  await enter({ google })
}
// Otherwise src/check.js has already said that this browser is too old.
if (!main.hasAttribute('data-too-old')) {
  void start()
  void updates.check()
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void updates.check() })
}
