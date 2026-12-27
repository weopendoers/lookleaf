// What AI may know about the person: a text they write, and things they let AI
// remember. Both are encrypted and sync.
import { aboutText, changeMemory, memories, remove, writeAbout } from '../../journal/edit.mjs'
import { canonical } from '../../journal/model.mjs'
import { createDraft } from '../../draft.mjs'
import { button, element, field, form, group, hint, input, problem, run, submit } from '../../ui.mjs'

const WAIT = 800 // ms without typing before the text is saved

export function aboutMe(root, app) {
  const guards = createGuards(app)
  root.append(element('p', 'Sent to OpenAI with your questions, unless you leave it out.'),
    written(app, guards), remembered(app, guards))
}

// One question for both parts. A part is unsafe while it holds unsaved text.
// draft: what keeps that text over a refresh, if anything does.
function createGuards({ guard, ask }) {
  const unsafe = new Map()
  async function leave() {
    const sure = await ask({ title: 'Leave without saving?', text: 'Your last changes on this page are not saved.', confirm: 'Discard changes', cancel: 'Keep editing', danger: true })
    if (sure) await Promise.all([...unsafe.values()].map(draft => draft?.discard().catch(() => {})))
    return sure
  }
  return (part, isUnsafe, draft) => {
    if (isUnsafe === unsafe.has(part)) return
    if (isUnsafe) unsafe.set(part, draft)
    else unsafe.delete(part)
    guard(unsafe.size ? leave : null, { unload: () => [...unsafe.values()].some(draft => !draft?.saved) })
  }
}

// Saved while the person types, so that a lock takes nothing away.
function written({ store, signal }, guards) {
  const node = element('section'), report = problem(), state = element('p', '', 'hint')
  state.setAttribute('role', 'status')
  let from = aboutText(store.get()), timer, tail = Promise.resolve()
  const box = input('textarea', { value: from, rows: 6 })
  // One after another, because each save starts from the one before.
  const save = () => { clearTimeout(timer); return tail = tail.then(write) }
  async function write() {
    const text = box.value
    if (text === from) return
    try {
      await store.update((journal, clock) => writeAbout(journal, clock, text, from))
      const stored = aboutText(store.get())
      if (signal.aborted) return
      const more = stored.trim() !== text.trim() // Written somewhere else meanwhile, so it stays too.
      report.clear()
      if (box.value === text) {
        if (more) box.value = stored
        from = box.value
        state.textContent = !more ? 'Saved.' : text.trim() ? 'This text was also changed somewhere else. Both versions are here now.' :
          'This text was just changed somewhere else, so it is still here. Clear it again if you do not want it.'
      } else from = text
      guards('text', false)
    } catch (error) {
      if (signal.aborted || error.code === 'CLOSED') return
      state.textContent = ''
      report.show(error)
      guards('text', true)
    }
  }
  box.addEventListener('input', () => {
    state.textContent = ''
    clearTimeout(timer)
    timer = setTimeout(save, WAIT)
  })
  box.addEventListener('change', save)
  document.addEventListener('visibilitychange', () => { if (document.hidden) void save() }, { signal })
  signal.addEventListener('abort', () => void save(), { once: true }) // Leaving with the browser's Back.
  store.subscribe(source => {
    if (source === 'here' || box.value !== from) return
    const stored = aboutText(store.get())
    if (stored !== from) box.value = from = stored
  }, signal)
  node.append(field('About you (optional)', box, 'Your style, favorite colors, what you wear to work.'), state, report.node)
  return node
}

// Settings turns it on or off. What is saved stays either way.
function remembered({ vault, store, signal, ask }, guards) {
  const node = element('section'), report = problem(), box = group('stack'), restored = element('p', '', 'notice')
  restored.setAttribute('role', 'status')
  restored.hidden = true
  const on = () => store.get().about.remember.value
  let was, editing = null, before // editing: {id, text, from}, what is in the open editor and what was there at first
  const list = () => memories(store.get()), textOf = id => list().find(item => item.id === id)?.text
  const different = () => Boolean(editing) && editing.text.trim() !== editing.from
  const draft = createDraft({ vault, kind: 'memory', signal, read: () => different() ? { data: editing } : null })
  const watch = () => guards('memory', different(), draft)
  function stop() {
    editing = null
    restored.hidden = true
    watch()
  }

  function row(item) {
    const line = element('li')
    const edit = button('Edit', async () => {
      if (different()) {
        if (!await ask({ title: 'Discard your other change?', text: 'You have not saved your change to “' + textOf(editing.id) + '”.', confirm: 'Discard it', cancel: 'Keep editing', danger: true })) return
        await draft.discard()
      }
      stop()
      editing = { id: item.id, text: item.text, from: item.text }
      show()
      box.querySelector('textarea')?.focus()
    }, 'quiet')
    const gone = button('Delete', () => run(gone, '', report, async () => {
      if (!await ask({ title: 'Delete this for good?', text: item.text, confirm: 'Delete', danger: true })) return
      const place = list().findIndex(({ id }) => id === item.id)
      await store.update((journal, clock) => remove(journal, clock, item.id))
      show()
      const buttons = box.querySelectorAll('.memories li button:last-child')
      ;(buttons[Math.min(place, buttons.length - 1)] ?? document.querySelector('main h1')).focus()
    }), 'quiet')
    edit.setAttribute('aria-label', 'Edit: ' + item.text)
    gone.setAttribute('aria-label', 'Delete: ' + item.text)
    line.append(element('p', item.text), group('row', edit, gone))
    return line
  }
  function editor(item) {
    const line = element('li'), text = input('textarea', { value: editing.text, rows: 3 }), save = submit('Save'), wrong = problem()
    const close = () => {
      stop()
      show()
      ;[...box.querySelectorAll('.memories li')][list().findIndex(({ id }) => id === item.id)]?.querySelector('button').focus()
    }
    text.addEventListener('input', () => { editing.text = text.value; watch(); draft.changed() })
    line.append(form(() => run(save, '', wrong, async () => {
      const value = text.value.trim()
      if (!value) { wrong.show('Write something, or cancel and delete it.'); return }
      await draft.finish(() => store.update((journal, clock) => changeMemory(journal, clock, item.id, value), { clearDraft: 'memory' }))
      close()
    }), field('What AI remembers', text), wrong.node, group('row', save, button('Cancel', () => { void draft.discard().catch(() => {}); close() }))))
    return line
  }
  function show() {
    const items = list(), rows = element('ul', '', 'memories')
    if (editing && textOf(editing.id) === undefined) { stop(); void draft.discard().catch(() => {}) }
    rows.append(...items.map(item => item.id === editing?.id ? editor(item) : row(item)))
    box.replaceChildren(...items.length ? [rows] : on() ? [hint('Nothing yet.')] : [])
    before = canonical(items)
    was = on()
    node.hidden = !items.length && !was
  }
  // After a lock or a refresh, go on with an edit that was not saved.
  async function resume() {
    const kept = (await draft.load())?.data
    if (!kept || editing || signal.aborted) return
    if ([undefined, kept.text.trim()].includes(textOf(kept.id))) return draft.discard()
    editing = kept
    restored.textContent = 'Your unfinished change is back.'
    restored.hidden = false
    show()
    watch()
  }
  store.subscribe(source => {
    if (source === 'here' || was === on() && canonical(list()) === before) return
    // Do not replace something that is being edited, unless it is gone, or
    // another tab saved the same words.
    const stored = editing && textOf(editing.id)
    if (stored && stored !== editing.from) {
      if (different() && stored !== editing.text.trim()) return
      stop()
    } else if (stored) return
    show()
  }, signal)
  show()
  resume().catch(() => {}) // Only the unfinished change is missing then.
  node.append(element('h2', 'Remembered by AI'), restored, box, report.node)
  return node
}
