// Keeps an open journal in sync with Google Drive. Screens read state and call
// the methods below. They never talk to Google themselves.
import { DRIVE_SETTINGS as SETTINGS, LOCKS } from '../names.mjs'
import { mergeJournals } from '../journal/merge.mjs'
import { preference, setPreference } from '../journal/edit.mjs'
import { failure } from '../journal/model.mjs'
import { chooseParent } from './choose-parent.mjs'
import { createCloud } from './cloud.mjs'
import { chooseFolder, moveInto, openFolders, restoreFolders, seesFolder } from './folders.mjs'
import { renewGoogle } from './google.mjs'
import { hasNews, listJournals, readJournals, removeJoined, rivalOf, syncOnce } from './sync.mjs'

const TICKET = 'drive-ticket'
// While the app is on screen, one small request asks for news every LOOK. A full
// run also checks the folders and photos, so it comes less often.
const AFTER_CHANGE = 2_500, LOOK = 15_000, EVERY = 300_000
// Another device sends its journal before its photos. So many full runs follow
// quickly while some are missing.
const PHOTO_RUNS = 8
// So long after the first sync another device can still be about to finish its own.
const FIRST = 120_000, WHILE_FIRST = 30_000
const RETRY = [15_000, 60_000, 180_000, 300_000]
const PASSING = ['DRIVE_OFFLINE', 'DRIVE_BUSY']
const withLock = (name, signal, work) => navigator.locks ? navigator.locks.request(name, { signal }, work) : work()

// status: 'off', 'setup' (signed in, choices still to make), 'syncing',
// 'saved', 'waiting' (retries by itself) or 'stopped' (needs the person).
export function createDrive({ vault, store, client, signal, renew = renewGoogle, cloudFor = createCloud, choose = chooseParent, announce = () => {} }) {
  const listeners = new Set()
  let settings = null, connection = null, ticket, remote = null, running = null, again = false, changed = false, timer, failures = 0, photoRuns = 0, ranAt = 0, epoch = new AbortController()
  let state = { status: 'off' }
  function show(next) {
    state = next
    for (const listener of [...listeners]) listener(state)
  }
  const active = () => AbortSignal.any([signal, epoch.signal])
  const online = () => globalThis.navigator?.onLine !== false
  const account = () => ({ email: settings?.email, at: settings?.at })

  // Another tab turned sync off. Nothing may turn it on again from here.
  const turnedOff = () => failure('DRIVE_OFF', 'Sync was turned off in another tab.')
  function stop() {
    epoch.abort()
    epoch = new AbortController()
    clearTimeout(timer)
    settings = connection = remote = null
    ticket = undefined
    show({ status: 'off' })
  }

  async function access(current) {
    if (!connection || connection.expires < Date.now() + 60_000) {
      connection = null
      const saved = ticket === undefined ? await vault.secret(TICKET) : ticket
      if (!saved) throw failure('DRIVE_SIGN_IN', 'Connect Google Drive again to keep syncing.')
      const next = await renew(client, saved, settings.accountId, current)
      current.throwIfAborted()
      connection = next.connection
      if (next.ticket !== saved) await vault.changeSecret(TICKET, old => old === null ? undefined : next.ticket)
      ticket = next.ticket
    }
    return cloudFor(connection.token, current)
  }
  async function save(change, current) {
    current.throwIfAborted()
    const saved = await vault.changeSecret(SETTINGS, old => old?.on ? { ...old, ...change } : undefined)
    if (!saved) throw turnedOff()
    current.throwIfAborted()
    settings = saved
  }

  // While this is a first journal, look for one that another device started at
  // the same moment. The person decides, because it has a password of its own.
  async function lookForRival(cloud) {
    // After combining, the old files may still be there for a moment.
    if (!settings.first || settings.joined && settings.joined.journalId !== vault.journalId) return
    const rival = await rivalOf(cloud, vault.journalId)
    if (rival) throw Object.assign(failure('TWO_JOURNALS', 'Another device also started a journal in this Google Drive.'), { journals: [rival] })
  }

  async function work(folderOptions) {
    const known = connection
    try { await attempt(folderOptions) }
    catch (error) {
      // Google can end an access early. The saved ticket may still get a new one.
      if (error.code !== 'DRIVE_SIGN_IN' || !known || connection !== known) throw error
      connection = null
      await attempt(folderOptions)
    }
  }
  async function attempt(folderOptions) {
    const current = active()
    show({ status: 'syncing', ...account() })
    // Only one tab of this browser syncs at a time.
    await withLock(LOCKS.sync(vault.journalId), current, async () => {
      // Another tab may have synced since, or turned sync off.
      const saved = await vault.secret(SETTINGS)
      current.throwIfAborted()
      if (!saved?.on) throw turnedOff()
      settings = saved
      const cloud = await access(current)
      await lookForRival(cloud)
      // Without known folders this is still the first sync, even after an
      // interruption. Two journals in this browser never create them at once.
      const mode = settings.folders.app ? 'use' : 'start'
      const folders = await withLock(LOCKS.folders, current, () => openFolders(cloud, settings.folders, { mode, ...folderOptions }))
      await save({ folders }, current)
      const report = await syncOnce({ vault, store, cloud, folders, read: settings.read, signal: current,
        progress: (step, done, total) => show({ status: 'syncing', step, done, total, ...account() }) })
      const { read, unreadable, waiting, refused } = report
      await save({ read, at: Date.now(), ...settings.first === true && { first: Date.now() } }, current)
      await lookForRival(cloud)
      if (Date.now() - settings.first > FIRST) await save({ first: false }, current)
      const { joined } = settings
      if (joined && joined.journalId !== vault.journalId && !waiting && !unreadable) {
        await removeJoined({ vault, cloud, joined })
        await save({ joined: null, first: false }, current)
      }
      // Screens fetch new photos after 'saved', also when a deletion is left.
      show({ status: 'saved', unreadable, waiting, ownFolder: folders.own, ...account() })
      if (refused) show({ status: 'waiting', ...account(), message: 'Your changes are saved in Google Drive, but Google did not let Lookleaf delete ' +
        (refused === 1 ? '1 file' : refused + ' files') + ' there. Look in My Drive › OpenDoers › Lookleaf and delete what you no longer want.' })
    })
    failures = 0
  }
  function plan(delay, step = run) {
    clearTimeout(timer)
    if (!settings?.on || signal.aborted) return
    timer = setTimeout(() => { if (!globalThis.document?.hidden && online()) void step(); else plan(EVERY) }, delay)
  }
  // Asks whether another device saved something. The state does not change, so
  // nothing moves on the screen. A full run deals with every problem.
  async function look() {
    const mine = timer
    let news = true
    try {
      const saved = await vault.secret(SETTINGS)
      const fresh = connection?.expires > Date.now() + 60_000 && saved?.on && Date.now() - ranAt < EVERY
      if (fresh) news = await hasNews(cloudFor(connection.token, active()), vault.journalId, saved.read)
    } catch { /* The full run finds the same problem and shows it. */ }
    if (signal.aborted || running || timer !== mine || state.status === 'stopped') return // Something else came first.
    if (news) void run()
    else plan(LOOK, look)
  }
  // After a run that went well. Every tab counts from its own, because a run
  // also shows the photos and the time.
  function next() {
    ranAt = Date.now()
    if (settings?.first) return plan(WHILE_FIRST)
    photoRuns = state.waiting ? photoRuns + 1 : 0
    if (photoRuns && photoRuns <= PHOTO_RUNS) plan(LOOK)
    else plan(LOOK, look)
  }
  // Runs now, or once more after the run in progress. Resolves when done.
  // Problems show in the state and never reject.
  function run(folderOptions) {
    if (!settings?.on || signal.aborted) return Promise.resolve()
    if (running) { again = true; return running }
    const started = epoch
    changed = false
    running = work(folderOptions).then(() => 0, error => {
      changed = true // Perhaps not sent.
      if (started.signal.aborted || signal.aborted) return EVERY
      if (error.code === 'DRIVE_OFF') { stop(); return null }
      if (error.code === 'DRIVE_SIGN_IN') connection = null
      const passing = PASSING.includes(error.code)
      show({ status: passing ? 'waiting' : 'stopped', code: error.code ?? 'DRIVE', trashed: error.trashed, folder: error.folder, journals: error.journals, ...account(),
        message: error.code ? error.message : 'Sync stopped because of an unexpected problem. Your journal is safe on this device.' })
      return passing ? RETRY[Math.min(failures++, RETRY.length - 1)] : null
    }).then(delay => {
      running = null
      if (again && delay !== null) { again = false; return run() }
      again = false
      if (delay === 0) next()
      else if (delay !== null) plan(delay)
    })
    return running
  }

  const soon = () => { if (settings?.on && !running && state.status !== 'stopped' && !globalThis.document?.hidden) plan(state.status === 'waiting' ? 500 : AFTER_CHANGE) }
  store.subscribe(source => {
    if (source !== 'here') return
    if (running) { again = true; return }
    changed = true
    if (state.status === 'stopped') return
    // "Synced" would be wrong from here on, and nothing runs until the device is online.
    if (state.status === 'saved' && !online()) show({ status: 'waiting', message: 'You are offline. Sync will send your changes when you are online.', ...account() })
    plan(AFTER_CHANGE)
  }, signal)
  globalThis.addEventListener?.('online', soon, { signal })
  globalThis.document?.addEventListener('visibilitychange', () => {
    // A phone gives a page that is left only a moment, so send changes at once.
    if (document.hidden && changed && !running && state.status !== 'stopped' && online()) void run()
    else soon()
  }, { signal })
  signal.addEventListener('abort', () => clearTimeout(timer), { once: true })

  return {
    get state() { return state },
    subscribe(listener, scope) {
      listeners.add(listener)
      scope?.addEventListener('abort', () => listeners.delete(listener), { once: true })
    },
    // Once, right after the journal opens.
    async start() {
      settings = await vault.secret(SETTINGS)
      if (settings?.on) { show({ status: 'waiting', ...account() }); void run() }
    },
    // After Google sign-in. Continues a known connection, or looks at what this
    // Drive holds: found is 'none', 'same' or 'other' (a different journal).
    async connect(next, nextTicket) {
      if (settings?.on && settings.accountId !== next.accountId) {
        throw failure('OTHER_ACCOUNT', 'This journal syncs with ' + settings.email + '. Connect that account, or turn off sync first.')
      }
      // Let a run without access end first, so that it cannot undo this one.
      if (running) await running
      connection = next
      if (settings?.on) {
        ticket = nextTicket
        await vault.setSecret(TICKET, ticket)
        await run()
        return state
      }
      const cloud = cloudFor(next.token, active()), journals = await listJournals(cloud), hasFolder = await seesFolder(cloud)
      const found = journals.some(item => item.journalId === vault.journalId) ? 'same' : journals.length ? 'other' : 'none'
      // This journal's photos are already kept one way there, so nobody is asked.
      remote = found === 'same' ? await readJournals(cloud, vault, journals.find(item => item.journalId === vault.journalId).files) : null
      const photos = remote && preference(mergeJournals(store.get(), remote), 'drivePhotos')
      ticket = nextTicket
      show({ status: 'setup', found, journals, hasFolder, email: next.email, photos })
      return state
    },
    // Finish the setup. photos is 'ordinary' or 'encrypted'. It is not used if
    // state.photos already says how this journal keeps them. The first run makes
    // the folders. Whatever stops it shows in the state, like in later runs.
    // apart: the person wants this journal next to another one in this Drive.
    // replace: and not the one that is in the Trash.
    async enable({ photos, apart = false, replace = false } = {}) {
      if (!connection) throw failure('DRIVE_SIGN_IN', 'Connect Google Drive again.')
      if (remote) await store.merge(remote)
      if (photos && !state.photos) await store.update((journal, clock) => setPreference(journal, clock, 'drivePhotos', photos))
      else if (!preference(store.get(), 'drivePhotos')) throw failure('SETUP', 'Choose how photos are kept in Google Drive.')
      const { accountId, email } = connection, first = state.found !== 'same' && !apart
      await vault.setSecret(TICKET, ticket ?? null)
      active().throwIfAborted()
      settings = { on: true, accountId, email, folders: {}, read: {}, first }
      await vault.setSecret(SETTINGS, settings)
      remote = null
      announce()
      await run(replace ? { mode: 'create' } : undefined)
    },
    sync: () => { failures = 0; return run() },
    async useFolderFromTrash() {
      await restoreFolders(await access(active()), state.trashed ?? [])
      await run()
    },
    // After the code TWO_JOURNALS: go on with this journal next to the other.
    async keepApart() {
      await save({ first: false }, active())
      await run()
    },
    // Right before this journal joins the other one. The settings go along, so
    // the next sync there knows which old files it can delete.
    beforeJoin: () => save({ joined: { journalId: vault.journalId, files: Object.keys(settings.read) } }, active()),
    makeNewFolder: () => run({ mode: 'create' }),
    // During setup if state.hasFolder is false, after the code FOLDER_ACCESS, and
    // later if state.ownFolder is true. Then our folder moves into the chosen one.
    // Rejects if the person cancels, and nothing else changes then.
    async chooseFolder() {
      const cloud = settings?.on ? await access(active()) : cloudFor(connection.token, active())
      const folder = await chooseFolder(cloud, () => choose(connection.token, active()))
      const { app, own } = settings?.folders ?? {}
      if (own && app) await withLock(LOCKS.sync(vault.journalId), active(), () => moveInto(cloud, app, folder))
      if (settings?.on) await run()
    },
    cancelSetup() {
      connection = remote = null
      ticket = undefined
      show({ status: 'off' })
    },
    // Stops sync on this device. Files in Drive stay where they are.
    async disconnect() {
      stop()
      await vault.setSecret(SETTINGS, null)
      await vault.setSecret(TICKET, null)
      announce()
    },
    // Another tab turned sync on or off.
    async reread() {
      const saved = await vault.secret(SETTINGS)
      if (signal.aborted) return
      if (!saved?.on) { if (settings?.on) stop(); return }
      if (settings?.on || state.status === 'setup') return
      settings = saved
      show({ status: 'waiting', ...account() })
      void run()
    },
    // The sign-in, to continue in another journal after combining.
    session: () => ({ connection, ticket }),
    // The Drive client for reading another journal.
    cloud: async () => settings?.on ? access(active()) : cloudFor(connection.token, active()),
  }
}
