// How Google Drive keeps the photos, and what happens there to a deleted one.
import { alwaysEncrypted, photoKinds } from '../../drive/choices.mjs'
import { preference, setPreference } from '../../journal/edit.mjs'
import { choices, element, group, problem } from '../../ui.mjs'

export function drivePhotos(root, { store, signal, drive, say, ask, back }) {
  const report = problem(), box = group('stack'), read = name => preference(store.get(), name)
  // A choice that could not be saved goes back to what is in effect.
  async function set(name, value) {
    report.clear()
    try { await store.update((journal, clock) => setPreference(journal, clock, name, value)); say('Saved.') }
    catch (error) { if (!signal.aborted) { show(); report.show(error) } }
  }
  function show() {
    box.replaceChildren(photoKinds(read('drivePhotos'), async value => {
      const agreed = await ask(value === 'ordinary' ?
        { title: 'Keep ordinary pictures in Drive?', text: 'Anyone who gets into your Google account can then open your photos.', confirm: 'Use ordinary pictures' } :
        { title: 'Encrypt photos in Drive?', text: 'You can then no longer open your photos in Drive.', confirm: 'Encrypt photos' })
      if (agreed) await set('drivePhotos', value)
      if (signal.aborted) return
      show()
      box.querySelector(':checked')?.focus()
    }).node, element('p', alwaysEncrypted), choices('When you delete a look', [
      { value: 'forever', label: 'Delete its photo for good' },
      { value: 'trash', label: 'Move its photo to Drive Trash', hint: 'Google deletes it after 30 days.' },
    ], read('driveDelete'), value => set('driveDelete', value)).node)
  }
  // Choices that arrive from another tab or device show at once.
  const current = () => read('drivePhotos') + read('driveDelete')
  let before = current()
  store.subscribe(source => {
    if (before === (before = current()) || source === 'here') return
    const focused = box.contains(document.activeElement)
    show()
    if (focused) box.querySelector(':checked')?.focus()
  }, signal)
  // Without sync there is nothing to choose.
  drive.subscribe(({ status }) => { if (['off', 'setup'].includes(status)) back('settings') }, signal)
  show()
  root.append(box, report.node)
}
