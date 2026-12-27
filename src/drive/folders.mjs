// Where files go: My Drive / OpenDoers / Lookleaf / Journal and Photos.
// Files and our own folders are found by private labels, so a new name or a
// moved photo never hides them. The OpenDoers folder can belong to another app
// and is only ever read: never labeled, renamed, moved or deleted here.
import { DRIVE } from '../names.mjs'
import { failure } from '../journal/model.mjs'
import { FOLDER } from './cloud.mjs'

export const label = (role, value = {}) => ({ [DRIVE.key]: role, ...value })
export const labeled = role => `appProperties has { key='${DRIVE.key}' and value='${role}' }`
const roleOf = file => file.appProperties?.[DRIVE.key]
export const byAge = (a, b) => (a.createdTime ?? '').localeCompare(b.createdTime ?? '') || a.id.localeCompare(b.id)
const NAMES = { publisher: DRIVE.publisher, app: DRIVE.app, journal: DRIVE.journal, photos: DRIVE.photos }
const ROLES = Object.keys(NAMES)
const query = ROLES.map(labeled).join(' or ')

function usable(folder) {
  if (folder.mimeType !== FOLDER || folder.ownedByMe !== true) throw failure('FOLDER', 'Choose a folder that you own.')
  if (folder.shared !== false) throw failure('FOLDER_SHARED', 'Your ' + folder.name + ' folder in Google Drive is shared with other people. Stop sharing it there, then try again.')
  return folder
}

// Two devices can make the same folder at once. Both then use the oldest one.
// The other stays, empty: with a slow connection nobody can know that no
// device has begun to use it, and an empty folder does less harm than a lost one.
async function create(cloud, role, parent) {
  const mine = await cloud.createFolder(NAMES[role], parent, label(role))
  const all = (await cloud.find(labeled(role))).filter(file => file.mimeType === FOLDER && file.parents?.[0] === mine.parents?.[0])
  return usable([mine, ...all].sort(byAge)[0])
}

// Folders directly in My Drive that Google lets this app see. An OpenDoers
// folder made by hand or by an app of another Google Cloud project is hidden
// until the person chooses it once.
const rootFolders = cloud => cloud.find(`mimeType = '${FOLDER}' and 'root' in parents`)
const isOurs = folder => roleOf(folder) === 'publisher'
// app: the Lookleaf folder, if there is one. Empty folders that Lookleaf made
// itself do not count as a second one.
function visiblePublisher(roots, saved, app) {
  const named = roots.filter(folder => folder.name === DRIVE.publisher), others = named.filter(folder => !isOurs(folder))
  const known = folder => isOurs(folder) || folder.name === DRIVE.publisher || folder.id === saved
  const home = roots.find(folder => folder.id === app?.parents?.[0] && known(folder))
  if (others.length > 1 || others.length && home && isOurs(home) && named.includes(home)) {
    throw failure('FOLDER_TWICE', 'My Drive has two OpenDoers folders. Keep the one you use, move the other to the Trash, then try again.')
  }
  // Known by its ID or our label even under another name.
  return home ?? roots.find(folder => folder.id === saved) ?? others[0] ?? roots.filter(isOurs).sort(byAge)[0]
}
const HOMES = { publisher: 'My Drive', app: DRIVE.publisher, journal: DRIVE.app, photos: DRIVE.app }
const moved = (role, folder) => Object.assign(failure('FOLDER_MOVED', 'The ' + folder.name + ' folder was moved in Google Drive. Move it back into ' + HOMES[role] + ' there, then try again.'), { folder: folder.id })

// If not, the person may say that they have one. Lookleaf can also just begin.
export async function seesFolder(cloud) {
  if ((await cloud.find(labeled('app'))).length) return true
  return Boolean(visiblePublisher(await rootFolders(cloud)))
}

// choose lets the person pick their OpenDoers folder at Google. From then on
// Google shows it to this app, so openFolders finds it like any other.
export async function chooseFolder(cloud, choose) {
  const id = await choose(), folder = (await rootFolders(cloud)).find(item => item.id === id)
  if (folder?.name !== DRIVE.publisher) throw failure('FOLDER', 'Choose the folder named OpenDoers directly in My Drive.')
  return usable(folder)
}
// Later, from Settings: the Lookleaf folder goes into the folder that was chosen.
// The one it leaves stays, because other apps could use it.
export async function moveInto(cloud, app, folder) {
  const from = (await cloud.get(app)).parents?.[0]
  if (from !== folder.id) await cloud.move(app, from, folder.id)
}

// saved: folder IDs this device used before, or {}.
// mode 'use' never creates a folder. 'start' is the first sync of a device: it
// creates what is missing, but stops if our folder is only in the Trash, so
// that no second one appears next to it. 'create' replaces a lost folder and is
// a choice the person made.
export async function openFolders(cloud, saved = {}, { mode = 'use' } = {}) {
  const found = await cloud.find(query), result = {}
  const live = role => found.filter(file => roleOf(file) === role && file.mimeType === FOLDER).sort(byAge)
  const apps = live('app'), inside = (role, parent) => live(role).filter(file => file.parents?.[0] === parent.id)
  // If two devices each made one, all of them end up in the oldest that is complete.
  const app = apps.length > 1 && apps.find(file => ['journal', 'photos'].every(role => inside(role, file).length)) || apps.find(file => file.id === saved.app) || apps[0]
  function pick(role) {
    if (role === 'app') return app
    const own = app ? inside(role, app) : []
    // One in another Lookleaf folder belongs there. Anything else was moved.
    const astray = live(role).filter(file => !apps.some(item => item.id === file.parents?.[0]))
    return own.find(file => file.id === saved[role]) ?? own[0] ?? astray.find(file => file.id === saved[role]) ?? astray[0]
  }
  const missing = ['app', 'journal', 'photos'].filter(role => !pick(role))
  if (missing.length && mode !== 'create') {
    const [first] = missing, inTrash = (await cloud.find(query, { trashed: true })).filter(file => file.mimeType === FOLDER).sort(byAge)
    // A device that starts knows no IDs yet. The newest one was used last.
    const trashed = saved.app ? inTrash.filter(file => missing.includes(roleOf(file)) && file.id === saved[roleOf(file)]) :
      inTrash.filter(file => roleOf(file) === first && (!app || file.parents?.[0] === app.id)).slice(-1)
    if (trashed.length) throw Object.assign(failure('FOLDER_TRASHED', 'The ' + NAMES[first] + ' folder is in your Google Drive Trash.'), { trashed: trashed.map(file => file.id) })
    if (mode === 'use') throw failure('FOLDER_MISSING', 'The ' + NAMES[first] + ' folder is no longer in your Google Drive.')
  }
  const roots = await rootFolders(cloud)
  let publisher = visiblePublisher(roots, saved.publisher, app)
  if (app) {
    usable(app)
    if (publisher?.id !== app.parents?.[0]) {
      // Either it is somewhere else, or Google no longer shows its folder.
      const around = app.parents?.[0] && await cloud.get(app.parents[0]).catch(error => { if (error.code !== 'DRIVE_MISSING') throw error })
      // Google shows only few folders. One we did not use before means a move.
      if (!around && saved.publisher && app.parents?.[0] !== saved.publisher) throw moved('app', app)
      if (around) throw around.name === DRIVE.publisher ? moved('publisher', around) : moved('app', app)
      throw failure('FOLDER_ACCESS', 'Google Drive no longer lets Lookleaf see your OpenDoers folder. Choose it again to keep syncing.')
    }
  }
  // The next sync notices if another app made one in the same moment.
  publisher ??= await create(cloud, 'publisher', 'root')
  result.publisher = usable(publisher).id
  result.own = isOurs(publisher) // made by Lookleaf, so the person may have another one
  result.app = app ? app.id : (await create(cloud, 'app', publisher.id)).id
  for (const role of ['journal', 'photos']) {
    const folder = usable(pick(role) ?? await create(cloud, role, result.app))
    if (folder.parents?.[0] !== result.app) throw moved(role, folder)
    result[role] = folder.id
  }
  return result
}

// Take folders out of the Trash again. A folder can be there because the one
// around it is, so go up until one that was put there itself.
export async function restoreFolders(cloud, ids) {
  for (const id of ids) {
    let file = await cloud.get(id)
    while (file.trashed && !file.explicitlyTrashed && file.parents?.[0]) file = await cloud.get(file.parents[0])
    if (file.trashed) await cloud.restore(file.id)
  }
}

// What a new device should know if this Drive shows no journal: the files and
// folders of one that lies in the Trash. Empty if there is none.
export async function journalInTrash(cloud) {
  const files = (await cloud.find(labeled('journal-file') + ' or ' + query, { trashed: true })).filter(file => file.ownedByMe === true)
  return files.some(file => roleOf(file) === 'journal-file') ? files.map(file => file.id) : []
}
