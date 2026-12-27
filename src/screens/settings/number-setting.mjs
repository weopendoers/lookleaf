// A synced setting that is a whole number, typed by the person. What is not
// valid is explained next to the field, and the last valid number stays.
import { preference, setPreference } from '../../journal/edit.mjs'
import { element, form, group, hint, input, problem } from '../../ui.mjs'

const digits = number => number < 10_000 ? String(number) : number.toLocaleString('en-US')
// '' is null, which only optional settings allow. undefined means not valid.
export function readNumber(text, { min, max, optional = false }) {
  text = text.trim()
  if (!text && optional) return null
  if (!/^(\d+|\d{1,3}(,\d{3})+)$/.test(text)) return undefined
  const value = Number(text.replaceAll(',', ''))
  return value >= min && value <= max ? value : undefined
}

// unit: the word after the field, if any. icon and label: before it.
// under: it belongs to the row above. more: a line of explanation.
export function numberSetting({ store, signal, say }, { icon, under, name, label, unit, min, max, optional, more }) {
  const report = problem(), read = () => preference(store.get(), name), text = value => value === null ? '' : String(value)
  const box = input('text', { id: 'setting-' + name, inputMode: 'numeric', autocomplete: 'off', value: text(read()), className: 'number' })
  const words = element('label', label), help = more && hint(more)
  words.htmlFor = box.id
  if (unit) box.setAttribute('aria-label', label + ', in ' + unit)
  if (help) {
    help.id = box.id + '-hint'
    box.setAttribute('aria-describedby', help.id)
  }
  let shown = box.value // what the field showed before anybody typed
  async function save() {
    const value = readNumber(box.value, { min, max, optional })
    box.setAttribute('aria-invalid', String(value === undefined))
    if (value === undefined) {
      report.show('Type a whole number from ' + digits(min) + ' to ' + digits(max) + (optional ? ', or leave this empty.' : '.'))
      return
    }
    report.clear()
    box.value = shown = text(value)
    if (read() === value) return
    try { await store.update((journal, clock) => setPreference(journal, clock, name, value)); say('Saved.') }
    catch (error) { if (!signal.aborted) report.show(error) }
  }
  box.addEventListener('change', save)
  box.addEventListener('input', () => box.removeAttribute('aria-invalid'))
  store.subscribe(() => {
    // Take in a change from elsewhere, but never over something being typed.
    if (box.value === shown) box.value = shown = text(read())
  }, signal)
  return form(save, group('setting' + (icon ? ' ' + icon : under ? ' under' : ''), group('name', words, help), group('amount', box, unit && element('span', unit))), report.node)
}
