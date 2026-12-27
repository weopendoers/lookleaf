// What people see while no journal is open.
import { button, element, group } from '../ui.mjs'
import { exists } from '../vault/vault.mjs'
import { create } from './create.mjs'
import { fromDrive } from './from-drive.mjs'
import { about, privacy } from './info.mjs'
import { restore } from './restore.mjs'
import { another, forgot, unlock } from './unlock.mjs'
import { welcome } from './welcome.mjs'

const views = { welcome, create, restore, unlock, forgot, another, fromDrive, about, privacy }
const COVERS = ['welcome', 'unlock'] // These show the name and the logo large.

// app: {open, say, client, driveAvailable, updates, signal, google, message, create}
export async function showEntry(main, app) {
  // google.connection is there after a sign-in, and google.error if it failed.
  const signedIn = app.google?.connection ? app.google : undefined
  let scope, home
  // Every view gets its own signal, so that slow work ends when it is left. Back
  // in the browser does the same as in the app: to the start or the lock screen.
  function show(name, options = {}) {
    scope?.abort()
    scope = new AbortController()
    const from = history.state?.entry
    if (COVERS.includes(name)) {
      if (from) history.replaceState({ ...history.state, entry: undefined }, '')
    }
    else if (!from) history.pushState({ ...history.state, entry: name }, '')
    const root = element('div', '', 'entry ' + name)
    main.replaceChildren(root)
    views[name](root, { ...app, message: undefined, google: undefined, show, back, home, ...options, signal: AbortSignal.any([app.signal, scope.signal]) })
    scrollTo(0, 0)
    const heading = root.querySelector('h1')
    heading.tabIndex = -1
    if (!root.contains(document.activeElement)) heading.focus({ preventScroll: true })
  }
  const back = () => history.state?.entry ? history.back() : void home()
  // The lock screen if there is a journal by now, otherwise the start.
  home = async ({ message, problem, first = false } = {}) => {
    let has
    try { has = await exists() }
    catch (error) {
      if (!app.signal.aborted) main.replaceChildren(group('entry', element('h1', 'Lookleaf cannot open'), element('p', error.message), button('Try again', () => location.reload())))
      return
    }
    if (app.signal.aborted) return
    if (has) show('unlock', { message: message ?? problem, google: signedIn })
    else if (first && signedIn) show('fromDrive', { google: signedIn })
    else {
      show('welcome', { message, problem })
      // Without Google there is nothing to choose. Back still leads to the start.
      if (first && app.create && !app.driveAvailable) show('create')
    }
  }
  addEventListener('popstate', () => { document.querySelector('dialog[open]')?.close(); void home() }, { signal: app.signal })
  app.signal.addEventListener('abort', () => scope?.abort(), { once: true })
  await home({ message: app.message, problem: app.google?.error, first: true })
}
export const messageLine = text => {
  if (!text) return null
  const node = element('p', text, 'notice')
  node.setAttribute('role', 'status')
  return node
}
