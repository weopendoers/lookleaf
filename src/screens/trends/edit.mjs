// Write or change one standard.
import { addStandard, changeStandard, deleteStandard, joinStandard, listStandards } from '../../journal/standards.mjs'
import { button, element, field, form, group, hint, input, problem, run, submit } from '../../ui.mjs'
import { EXAMPLES } from './examples.mjs'
import { runName } from './rating.mjs'

export function edit(root, app) {
  const { store, params, go, back, guard, ask, say, signal } = app
  const old = params.id ? listStandards(store.get()).find(item => item.id === params.id) : null
  root.append(button('Back', () => back('trends'), 'quiet back'))
  if (params.id && !old) {
    root.append(element('h1', 'This trend was deleted'), button('Go to Trends', () => go('trends', {}, { replace: true })))
    return
  }
  const from = old ?? EXAMPLES[params.example] ?? { name: '', low: '', high: '' }
  // The hints are examples. A text that is already longer stays editable.
  const text = (value, max, placeholder) => input('text', { value, placeholder, maxLength: Math.max(max, value.length) })
  const name = text(from.name, 200, 'Formality'), low = text(from.low, 140, 'loungewear'), high = text(from.high, 140, 'black tie')
  const read = () => joinStandard({ name: name.value, low: low.value, high: high.value })
  const before = old?.text ?? joinStandard(from), report = problem(), save = submit('Save')
  const leave = () => ask({ title: 'Leave without saving?', text: 'Your trend is not saved.', confirm: 'Discard changes', cancel: 'Keep editing', danger: true })
  for (const box of [name, low, high]) box.addEventListener('input', () => guard(read() !== before ? leave : null))

  const rated = old && Object.keys(store.get().ratings).some(key => key.startsWith(params.id + '.'))

  const remove = old && button('Delete trend', () => run(remove, '', report, async () => {
    if (!await ask({ title: 'Delete this trend?', text: rated ? 'Its ratings are deleted too' + (['off', 'setup'].includes(app.drive.state.status) ? '' : ', from all your devices') + '. Your looks stay.' : 'Your looks stay.', confirm: 'Delete trend', danger: true })) return
    app.replies.stop(runName(old.id))
    await store.update((journal, clock) => { deleteStandard(journal, clock, old.id) })
    if (signal.aborted) return
    guard(null)
    await go('trends', {}, { replace: true })
    say('The trend was deleted.')
  }), 'danger i-trash')

  root.append(element('h1', old ? 'Change the wording' : 'New trend'), form(() => run(save, 'Saving…', report, async () => {
    let id = params.id
    await store.update((journal, clock) => { if (old) changeStandard(journal, clock, id, read()); else id = addStandard(journal, clock, read()) })
    if (signal.aborted) return
    guard(null)
    if (old) back('trends')
    else await go('trend', { id }, { replace: true })
  }), field('What do you want to rate?', name), field('1 means', low), field('5 means', high),
  hint('Both ends are optional. They help AI rate the same way each time.'),
  rated && element('p', 'After a change, you can rate again or keep the old ratings.'),
  report.node, group('row', save, button('Cancel', () => back('trends')))))
  if (old) root.append(group('trend-delete', remove))
  if (!old) name.focus()
}
