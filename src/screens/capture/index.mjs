// Add a look: photos, the day and a note. Then save it, ask about it, or both.
// Several photos are one look, or a look each with a day of its own.
import { LIMITS } from '../../journal/model.mjs'
import { addLook, listLooks, newId, preference, today } from '../../journal/edit.mjs'
import { createDraft } from '../../draft.mjs'
import { offerDevice } from '../settings/device-offer.mjs'
import { button, dateText, element, field, form, group, input, problem, run, sizeText, submit, switcher } from '../../ui.mjs'
import { handOver } from '../chat/index.mjs'
import { createShots, keepSmall } from './shots.mjs'

function mount(root, app) {
  const { vault, store, signal, go, back, guard, say, ask, hold, params } = app
  const report = problem(), save = submit('Save look')
  const dayInput = value => input('date', { value, max: '9999-12-31', required: true })
  // A day that was tapped in the calendar is for one look. Photos from several
  // days are still a look each.
  const start = () => params.date ?? today(), guess = () => params.date ?? shots.days()[0] ?? today()
  const date = dayInput(start()), about = element('p', '', 'hint')
  const note = input('textarea', { maxLength: LIMITS.note, rows: 2 })
  const both = button('Save and ask', () => finish(both, true)), only = button('Just ask', () => justAsk())
  // The two ways to ask appear on a tap, with what happens then.
  const askAI = button('Ask AI', () => { asking.hidden = !asking.hidden; askAI.setAttribute('aria-expanded', String(!asking.hidden)); if (!asking.hidden) (both.hidden ? only : both).focus() }, 'quiet i-ask')
  const asking = group('asking', group('row', both, only), element('p', 'Nothing goes to AI until you tap Ask in Chat.', 'hint')), actions = [save, askAI, both, only]
  asking.hidden = true
  askAI.setAttribute('aria-expanded', 'false')
  const day = field('Date', date), noteField = field('Note', note)
  day.classList.add('beside')
  // way: 'one' or 'each', once the person has said it. Until then, photos from
  // different days are a look each.
  let opened = false, dateChosen = false, used = 0, way = null

  const busy = on => { for (const node of actions) node.disabled = on; if (signal.aborted) return; watch(); if (!on) explain() }
  const shots = createShots(app, { report, busy: on => { busy(on); if (on) save.textContent = 'Preparing…' }, detail: ownDay, changed() {
    const [first, ...more] = shots.photos
    if (first?.date && !more.length) { date.value = first.date; dateChosen = true }
    else if (!dateChosen) date.value = guess()
    changed({ now: true })
  }, tip: 'Choose photos from several days, and each becomes its own look.', full: () => each() ? LIMITS.photosPerLook + ' photos fit at a time.' : 'A look can hold ' + LIMITS.photosPerLook + ' photos.' })
  const each = () => shots.photos.length > 1 && (way ? way === 'each' : !dateChosen && shots.days().length > 1)
  // photo.date is what the person chose, photo.day what the photo itself says.
  const dayOf = photo => photo.date ?? photo.day ?? start()
  const which = switcher('Photos as', [{ value: 'one', text: 'One look' }, { value: 'each', text: 'Separate looks' }], 'one', value => {
    way = value
    if (way === 'one' && !dateChosen) date.value = guess()
    changed()
  })

  // The day next to each photo, for separate looks.
  const ownDays = new WeakMap()
  function ownDay(photo) {
    const input = dayInput(dayOf(photo)), hint = element('p', '', 'hint')
    input.addEventListener('input', () => { photo.date = input.value; changed() })
    ownDays.set(photo, { input, hint })
    return group('own-day', input, hint)
  }
  function showOwnDays() {
    shots.photos.forEach((photo, i) => {
      const { input, hint } = ownDays.get(photo), day = dayOf(photo)
      if (input.value !== day) input.value = day
      input.setAttribute('aria-label', 'Date of photo ' + (i + 1))
      hint.textContent = day > today() ? 'This day is in the future.' : !photo.day && !photo.date && !params.date ? 'No date in the photo' : ''
      hint.hidden = !hint.textContent
    })
  }
  const main = group('row', save, askAI)
  // What Save adds to the journal.
  const looks = () => (each() ? shots.photos.map(photo => ({ date: dayOf(photo), photos: [photo] })) : [{ date: date.value, photos: shots.photos }])
    .map(look => ({ ...look, note: note.value.trim() }))
  const started = () => Boolean(shots.photos.length || note.value.trim())
  const draft = createDraft({ vault, kind: 'look', signal, read: () => started() ? unfinished() : null })
  // The days are written down, as “today” is another day tomorrow.
  const unfinished = () => ({ data: { date: date.value, chosen: dateChosen || Boolean(params.date), note: note.value, way: each() ? 'each' : way }, photos: each() ? shots.photos.map(photo => ({ ...photo, date: dayOf(photo) })) : shots.photos })
  const discard = async title => {
    const sure = await ask({ title, text: [], confirm: each() ? 'Discard looks' : 'Discard look', cancel: 'Keep editing', danger: true })
    if (sure) await draft.discard()
    return sure
  }
  const watch = () => guard(started() || shots.preparing ? () => discard('Leave without saving?') : null, { unload: () => shots.preparing || !draft.saved })
  const changed = options => { watch(); explain(); draft.changed(options) }
  note.addEventListener('input', () => changed())
  date.addEventListener('input', () => {
    dateChosen = true
    // It stays if these photos become separate looks. A day from a photo wins then.
    for (const photo of shots.photos) photo.date = shots.photos.length > 1 && photo.day ? undefined : date.value
    changed()
  })

  // What is worth knowing about the date, and about space.
  const space = element('p', '', 'notice')
  space.hidden = true
  function explain() {
    const many = shots.photos.length > 1, apart = each()
    // First the photo. What belongs to it comes with it and then stays.
    opened ||= started()
    which.node.hidden = !many
    which.set(apart ? 'each' : 'one')
    shots.node.classList.toggle('each', apart)
    for (const own of shots.node.querySelectorAll('.own-day')) own.hidden = !apart
    if (apart) showOwnDays()
    day.hidden = apart || !opened
    noteField.hidden = main.hidden = !opened
    if (!opened) asking.hidden = true
    both.hidden = apart
    noteField.querySelector('label').textContent = apart ? 'Note for all' : 'Note'
    if (!save.disabled) save.textContent = apart ? 'Save ' + shots.photos.length + ' looks' : 'Save look'
    about.textContent = date.value > today() ? 'This day is in the future.' :
      !shots.days().length && !dateChosen && !params.date && shots.photos.length ? (many ? 'No date in the photos' : 'No date in the photo') : ''
    about.hidden = apart || !about.textContent
    const limit = preference(store.get(), 'storageLimit'), bytes = used + shots.photos.reduce((sum, photo) => sum + photo.size, 0)
    space.hidden = limit === null || !used || bytes < limit * 1e6
    if (!space.hidden) space.textContent = 'Your journal is over your limit of ' + sizeText(limit * 1e6) + '. You can still save.'
  }
  // Measuring goes through every photo, so only if there is a limit.
  let measured = false
  function measure() {
    if (measured || preference(store.get(), 'storageLimit') === null) return explain()
    measured = true
    vault.size().then(bytes => { used = bytes; if (!signal.aborted) explain() }, () => {})
  }
  store.subscribe(measure, signal)
  measure()

  function reset() {
    shots.photos = []
    note.value = ''
    date.value = start()
    dateChosen = false
    way = null
    opened = false
    explain()
    watch()
    restored.hidden = true
  }
  // Two tabs can hold the same unfinished look. Once one of them saves it, it is
  // finished here too. If this tab has other words or photos, they stay, as a
  // look of their own.
  const elsewhere = element('p', '', 'notice')
  elsewhere.hidden = true
  elsewhere.setAttribute('role', 'status')
  function checkOtherTab() {
    const saved = listLooks(store.get()), ids = look => look.photos.map(photo => photo.id).sort().join(), here = shots.photos.map(photo => photo.id)
    if (!saved.some(look => look.photos.some(photo => here.includes(photo.id)))) return
    const many = each(), same = looks().every(mine => saved.some(look => look.date === mine.date && look.note === mine.note && ids(look) === ids(mine)))
    if (same) reset()
    else {
      dateChosen = true
      shots.photos = shots.photos.map(photo => ({ ...photo, id: newId() }))
      draft.changed({ now: true })
    }
    elsewhere.textContent = same ? (many ? 'These looks were saved in another tab.' : 'This look was saved in another tab.') :
      many ? 'Already saved in another tab. Saving here adds them again.' : 'Already saved in another tab. Saving here adds it again.'
    elsewhere.hidden = false
  }
  store.subscribe(source => { if (source === 'tab') checkOtherTab() }, signal)

  // What was not saved before a lock, a refresh or a restart.
  const backText = element('span'), restored = group('notice row between', backText, button('Discard', async () => {
    if (!await discard('Discard this look?')) return
    reset()
    shots.focus()
  }))
  restored.hidden = true
  restored.setAttribute('role', 'status')
  draft.load().then(kept => {
    if (!kept || signal.aborted || started()) return
    note.value = kept.data.note
    date.value = kept.data.date
    way = kept.data.way ?? null
    shots.photos = kept.photos
    // “Today” from an earlier day stays that day.
    dateChosen = kept.data.chosen !== false || !shots.days().length && date.value !== today()
    explain()
    watch()
    // It wins over the day that was tapped, so say which day it has.
    const other = params.date && date.value !== params.date
    backText.textContent = each() ? 'Unfinished looks' : 'Unfinished look' + (other ? ' for ' + dateText(date.value, { dateStyle: 'long' }) : '')
    restored.hidden = false
  }, () => {})

  // What is saved is what is on the screen, so nothing changes meanwhile.
  const still = on => { note.readOnly = date.readOnly = shots.node.inert = which.node.inert = on }
  // One action at a time, whichever button it was.
  function act(control, words, work) {
    if (control.disabled) return
    if (!shots.photos.length) { report.show('Choose a photo first.'); shots.focus(); return }
    void run(control, words, report, async () => {
      busy(true)
      still(true)
      const release = hold('Wait for the look to be saved.')
      try { await draft.finish(); await work() }
      catch (error) { if (!signal.aborted) draft.resume(); throw error }
      finally { release(); still(false); busy(false) }
    })
  }
  const finish = (control, asking) => act(control, 'Saving…', async () => {
    const photos = shots.photos, all = looks(), created = Date.now()
    // All of them or none.
    const [id] = await store.update((journal, clock) => all.map((look, i) => addLook(journal, clock, { ...look, created: created + i })),
      { photos: new Map(photos.map(photo => [photo.id, photo.blob])), clearDraft: 'look' })
    void keepSmall(app, photos)
    guard(null)
    // Ask the browser not to clear the journal when it needs space.
    if (!app.demo) void navigator.storage?.persist?.().catch(() => {})
    if (all.length > 1) await go('journal', {}, { replace: true })
    else await (asking ? go('chat', { look: id }, { replace: true }) : go('look', { id }, { replace: true }))
    say(all.length > 1 ? all.length + ' looks saved' : 'Saved')
    if (!asking) void offerDevice(app).catch(() => {}) // Settings offers it too.
  })
  const justAsk = () => act(only, '', async () => {
    // Words for the journal stay as an unfinished look.
    const photos = shots.photos, keep = note.value.trim() !== ''
    if (keep) await vault.saveDraft('look', unfinished())
    await handOver(app, photos.map(({ date, day, ...photo }) => photo))
    // Now Chat has them safely.
    if (!keep) await vault.removeDraft('look').catch(() => {})
    guard(null)
    await go('chat', {}, { replace: true })
  })

  const page = form(() => finish(save, false), shots.node, which.node, day, about, noteField, space, group('actions', report.node, main, asking))
  page.className = 'add'
  root.append(group('row between', element('h1', 'Add a look'), button('Cancel', () => back(), 'quiet i-close')), restored, elsewhere, page)
}
export const routes = { add: { title: 'Add a look', tab: 'journal', mount } }
