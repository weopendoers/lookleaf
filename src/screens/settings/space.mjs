// How much room the journal takes on this device, and the limit that warns.
import { allPhotos, preference } from '../../journal/edit.mjs'
import { element, group, sizeText } from '../../ui.mjs'
import { numberSetting } from './number-setting.mjs'

// {bytes, limit, over}. limit in MB or null.
export async function measureSpace({ vault, store }) {
  const bytes = await vault.size(), limit = preference(store.get(), 'storageLimit')
  return { bytes, limit, over: limit !== null && bytes > limit * 1e6 }
}
const overText = ({ bytes, limit }) => 'Your journal takes ' + sizeText(bytes) + ' on this device, more than your limit of ' + limit.toLocaleString('en-US') + ' MB.'

// Runs while a journal is open. Warns once when photos were added or the limit
// changed and the journal is over it. It never deletes or refuses anything.
export function watchSpace({ vault, store, say, signal }) {
  let photos = allPhotos(store.get()).length, limit = preference(store.get(), 'storageLimit'), warned = false
  store.subscribe(async source => {
    const journal = store.get(), count = allPhotos(journal).length, more = count > photos, next = preference(journal, 'storageLimit')
    if (next !== limit) warned = false
    const look = source === 'here' && next !== null && (more || next !== limit) && !warned
    photos = count
    limit = next
    if (!look) return
    try {
      const space = await measureSpace({ vault, store })
      if (!space.over || signal.aborted || warned) return
      warned = true
      say(overText(space) + ' Nothing is deleted. See Settings.', { keep: true })
    } catch { /* Locked meanwhile. */ }
  }, signal)
}

export function space(root, app) {
  const { store, signal } = app, box = group('stack')
  const measure = () => measureSpace(app).then(now => {
    if (signal.aborted) return
    box.replaceChildren(now.over ? element('p', overText(now) + ' To make room, delete looks you do not need. Smaller files keep new photos small.', 'notice') : element('p', 'Your journal takes ' + sizeText(now.bytes) + ' on this device.'))
  }, () => {})
  root.append(box, numberSetting(app, { name: 'storageLimit', label: 'Warn me above', unit: 'MB', min: 100, max: 1_000_000, optional: true, more: 'Empty means no warning.' }))
  store.subscribe(() => void measure(), signal)
  void measure()
}
