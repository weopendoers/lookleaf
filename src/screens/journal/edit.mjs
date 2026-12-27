// Editing a saved look: its day, note and photos. Unfinished changes are a
// draft of their own, next to the one of a new look.
import { LIMITS } from '../../journal/model.mjs'
import { addPhoto, changeLook, remove } from '../../journal/edit.mjs'
import { createDraft } from '../../draft.mjs'
import { button, dateText, element, field, form, group, input, problem, run, submit } from '../../ui.mjs'
import { createShots, keepSmall } from '../capture/shots.mjs'
import { DELETED, deletionText } from './look.mjs'

// There is one such draft. Ask before starting on another look replaces it.
export async function openEdit({ vault, store, ask }, id) {
  const kept = await vault.draft('edit').catch(() => null), other = kept && store.get().looks[kept.data.look]
  if (!other || kept.data.look === id) return true
  const sure = await ask({ title: 'Discard your other changes?', text: 'Your unfinished changes to ' + dateText(other.date) + ' are lost.',
    confirm: 'Discard them', cancel: 'Cancel', danger: true })
  if (sure) await vault.removeDraft('edit')
  return sure
}

// item: the look as it is now. kept: a draft to go on with, or null.
export function editLook(app, { item, kept, pictures, close }) {
  const { vault, store, signal: screen, guard, say, ask, hold } = app, scope = new AbortController(), signal = AbortSignal.any([screen, scope.signal])
  // What the person started from. Changes from elsewhere are kept next to theirs.
  const from = kept?.data.from ?? { date: item.date, note: item.note }
  const report = problem(), save = submit('Save'), date = input('date', { value: kept?.data.date ?? item.date, max: '9999-12-31' })
  const note = input('textarea', { value: kept?.data.note ?? item.note, maxLength: Math.max(LIMITS.note, item.note.length), rows: 4 })
  const taken = new Set(kept?.data.removed) // photos to delete when saving
  const shots = createShots({ ...app, signal }, { report, busy: on => { save.disabled = on; save.textContent = on ? 'Preparing…' : 'Save' }, changed: () => changed({ now: true }), removed: id => taken.add(id),
    frame: photo => pictures.frame(photo, 'Photo') })
  const added = () => shots.photos.filter(photo => photo.blob)
  let latest = item, saving = false
  // Show the look as it is now, with the changes made here on top.
  // What another tab saved from the same draft is no longer a change.
  function arrange(photos = added()) {
    if (note.value === from.note || note.value.trim() === latest.note) note.value = from.note = latest.note
    if (date.value === from.date || date.value === latest.date) date.value = from.date = latest.date
    shots.photos = [...latest.photos.filter(photo => !taken.has(photo.id)), ...photos.filter(photo => !latest.photos.some(({ id }) => id === photo.id))]
  }
  arrange(kept?.photos ?? [])

  const removed = () => latest.photos.filter(photo => taken.has(photo.id))
  const different = () => date.value !== from.date || note.value !== from.note || Boolean(added().length || removed().length)
  const draft = createDraft({ vault, kind: 'edit', signal, read: () => different() ?
    { data: { look: item.id, date: date.value, note: note.value, removed: [...taken], from }, photos: added() } : null })
  const watch = () => guard(different() ? leave : null, { unload: () => !draft.saved })
  const changed = options => { watch(); draft.changed(options) }
  async function leave() {
    const sure = await ask({ title: 'Leave without saving?', text: [], confirm: 'Discard changes', cancel: 'Keep editing', danger: true })
    if (sure) await draft.discard()
    return sure
  }
  date.addEventListener('input', () => changed())
  note.addEventListener('input', () => changed())
  const end = () => { scope.abort(); guard(null); close() }

  const restored = element('p', 'Unfinished changes', 'notice'), elsewhere = element('p', '', 'notice')
  restored.hidden = !kept
  elsewhere.hidden = true
  for (const message of [restored, elsewhere]) message.setAttribute('role', 'status')

  const day = field('Date', date)
  day.classList.add('beside')
  // What is saved is what is on the screen, so nothing changes meanwhile.
  const still = on => { note.readOnly = date.readOnly = shots.node.inert = on }
  const fields = form(() => {
    if (!shots.photos.length) { report.show('A look needs a photo.'); shots.focus(); return }
    void run(save, 'Saving…', report, async () => {
      const old = removed()
      if (old.length && !await ask({ title: old.length === 1 ? 'Delete the old photo?' : 'Delete ' + old.length + ' photos?',
        text: deletionText(app, old.length === 1 ? 'The photo you removed is' : 'The photos you removed are', old.length), confirm: 'Save and delete', cancel: 'Keep editing', danger: true })) return
      const photos = added(), ids = old.map(photo => photo.id), release = hold('Wait for the look to be saved.')
      const change = { ...(date.value !== from.date ? { date: date.value } : {}), ...(note.value !== from.note ? { note: note.value.trim(), noteFrom: from.note } : {}) }
      saving = true
      still(true)
      try {
        await draft.finish()
        await store.update((journal, clock) => {
          changeLook(journal, clock, item.id, change)
          if (ids.length) remove(journal, clock, ...ids)
          for (const photo of photos) addPhoto(journal, clock, item.id, photo)
        }, { photos: new Map(photos.map(photo => [photo.id, photo.blob])), clearDraft: 'edit' })
        void keepSmall(app, photos)
        end()
        if (old.length) say(DELETED)
      } catch (error) { if (!signal.aborted) { draft.resume(); arrange() } throw error }
      finally { saving = false; still(false); release() }
    })
  }, shots.node, day, field('Note', note), group('actions', report.node,
    group('row', save, button('Cancel', async () => { if (!different() || await leave()) end() }))))
  fields.className = 'add'
  const node = group('stack', restored, elsewhere, fields)
  if (kept) watch()

  return { node, stop: () => { void draft.discard().catch(() => {}); scope.abort() },
    unsaved: () => note.value !== from.note ? note.value.trim() : '',
    // The look changed here, in another tab or on another device.
    refresh(next) {
      if (signal.aborted) return
      const news = next.date !== latest.date || next.note !== latest.note || next.photos.map(photo => photo.id).join() !== latest.photos.map(photo => photo.id).join()
      const had = different()
      latest = next
      if (!news || saving) return
      arrange()
      watch()
      if (!different()) restored.hidden = true
      elsewhere.textContent = had && !different() ? 'Your changes were saved in another tab.' : 'This look was also changed somewhere else.' +
        (!had ? '' : note.value !== from.note && next.note !== from.note ? ' Saving keeps both notes.' : ' Your changes are still here.')
      elsewhere.hidden = false
    } }
}
