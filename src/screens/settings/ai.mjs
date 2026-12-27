// The person's OpenAI key and what it cost so far.
import { checkKey } from '../../ai/ask.mjs'
import { paidText } from '../../ai/models.mjs'
import { demoNote } from '../../demo/note.mjs'
import { findKey, forgetKey, saveKey } from '../../journal/keys.mjs'
import { button, checkbox, element, exact, field, form, group, input, more, problem, run, submit } from '../../ui.mjs'
import { monthText } from '../journal/find.mjs'
import { readUsageTotals } from './usage.mjs'

const KEYS = 'https://platform.openai.com/api-keys', LIMITS = 'https://platform.openai.com/settings/organization/limits', USAGE = 'https://platform.openai.com/usage'
const WRONG = ['KEY', 'KEY_REFUSED'] // The key itself is the problem.

export function ai(root, app) {
  root.append(keySection(app, root.querySelector('h1')), costs(app))
}
function link(text, address) {
  const node = element('a', text)
  Object.assign(node, { href: address, target: '_blank', rel: 'noopener noreferrer' })
  return node
}
const withParts = (tag, ...parts) => { const node = element(tag); node.append(...parts); return node }

function keySection(app, heading) {
  if (app.demo) return demoNote(app, 'AI works with your own OpenAI key in a journal of your own.', { example: 'chat' })
  const { store, drive, signal, ask, say } = app
  const node = group('stack'), body = group('stack'), report = problem()
  const syncs = () => !['off', 'setup'].includes(drive.state.status)
  // Other devices learn about a removal only after this one has synced.
  const sends = () => ['saved', 'syncing'].includes(drive.state.status) && navigator.onLine
  const keeps = () => syncs() ? 'Sync is paused on this device, so your other devices keep the key until sync works again.' :
    'Sync is off on this device, so your other devices keep the key until you turn it on again here.'
  let shown // {key, place} on the screen, or null
  let unsent = false // removed here, but other devices do not know yet
  const sent = () => drive.state.status === 'saved' && navigator.onLine

  // The two separate choices. Syncing includes this device.
  function placeFields(place, onChange = () => {}) {
    const remember = checkbox('Remember on this device', place !== 'lock', 'It is locked with your journal. Otherwise you paste it again after each lock or refresh.')
    const sync = checkbox('Sync to my other devices', place === 'sync', 'Encrypted in your Google Drive. Every device that opens this journal can then use the key.')
    let alone = remember.box.checked
    const settle = () => {
      remember.box.disabled = sync.box.checked
      remember.box.checked = sync.box.checked || alone
    }
    remember.box.addEventListener('change', () => { alone = remember.box.checked; onChange() })
    sync.box.addEventListener('change', () => { settle(); onChange() })
    settle()
    return { node: group('stack', remember.row, (syncs() || place === 'sync') && sync.row),
      get value() { return { remember: remember.box.checked, sync: sync.box.checked } } }
  }

  function entry() {
    const box = input('text', { autocomplete: 'off', spellcheck: false, translate: false, autocapitalize: 'none', maxLength: 1000, className: 'secret' })
    const place = placeFields(shown?.place ?? 'device'), save = submit(shown ? 'Check and replace' : 'Check and save'), wrong = problem()
    const anyway = button('Save without checking', () => run(anyway, 'Saving…', wrong, () => keep(box.value)))
    anyway.hidden = true
    async function keep(text) {
      await saveKey(app, text, place.value)
      box.value = ''
      await show({ focus: true })
      say('The key is saved.')
    }
    box.addEventListener('input', () => { anyway.hidden = true })
    return form(() => run(save, 'Checking…', wrong, async () => {
      anyway.hidden = true
      const text = box.value.trim(), trouble = await checkKey(text, { signal })
      if (!trouble) return keep(text)
      wrong.show(trouble)
      if (WRONG.includes(trouble.code)) { box.setAttribute('aria-invalid', 'true'); box.focus() }
      else anyway.hidden = false
    }), field('OpenAI key', box, 'Starts with “sk-”. Checking it is free.'), place.node, wrong.node,
    group('row', save, anyway, shown && button('Cancel', () => show({ focus: true }))))
  }
  function howTo() {
    const steps = element('ol', '', 'steps')
    steps.append(withParts('li', 'Sign in at OpenAI and add a small credit. Turn off automatic reload.'),
      withParts('li', 'Set a monthly ', link('spending limit', LIMITS), ' with a hard limit.'),
      withParts('li', link('Create a key', KEYS), ' and copy it. OpenAI shows it only once.'))
    return steps
  }
  function none() {
    const help = element('details')
    help.append(element('summary', 'How to get a key'), howTo())
    return [element('p', 'The AI comes from OpenAI and needs your key. OpenAI charges you for each use.'), help, entry()]
  }
  function saved() {
    const { key, place } = shown
    const change = placeFields(place, () => move(change.value))
    const actions = more(() => [
      { text: 'Check key', action: () => run(actions, 'Checking…', report, async () => {
        const trouble = await checkKey(key, { signal })
        if (trouble) report.show(trouble)
        else say('OpenAI accepts this key.')
      }) },
      { text: 'Replace key', action() { body.replaceChildren(entry()); body.querySelector('input').focus() } },
      { text: 'Remove key', danger: true, action: () => run(actions, '', report, () => forget(place === 'sync')) },
      place !== 'sync' && syncs() && { text: 'Remove from all devices', danger: true, action: () => run(actions, '', report, () => forget(true)) },
    ], { signal })
    return [group('row between', withParts('p', 'Your key ends in ', exact(key.slice(-4)), '.'), actions), change.node]
  }
  async function move(to) {
    report.clear()
    const { key, place } = shown, leaving = place === 'sync' && !to.sync
    if (!leaving || await ask({ title: 'Stop syncing the key?', text: ['It stays on this device.', sends() ? 'Your other devices lose it when they sync.' : keeps()], confirm: 'Stop syncing' })) {
      try { await saveKey(app, key, to); say('Saved.') }
      catch (error) { if (!signal.aborted) report.show(error) }
    }
    if (signal.aborted) return
    const active = document.activeElement?.closest('.check')?.textContent
    await show({ keep: true })
    if (active) [...body.querySelectorAll('.check')].find(row => row.textContent === active)?.querySelector('input').focus()
  }
  async function forget(everywhere) {
    const late = everywhere && !sends()
    if (!await ask({ title: everywhere ? 'Remove the key from all devices?' : 'Remove the key?', confirm: 'Remove key', danger: true,
      text: late ? ['It goes from this device now. ' + keeps(), 'To stop it everywhere at once, delete the key at OpenAI. You get the link next.'] :
        [everywhere ? 'It goes from this device now, and from your other devices when they next sync.' : 'You can add it again at any time.', 'If someone else may have it, also delete it at OpenAI.'] })) return
    await forgetKey(app, { everywhere })
    unsent = late
    await show({ focus: true })
    say(late ? 'The key was removed from this device.' : 'The key was removed.')
  }
  async function show({ focus = false, keep = false } = {}) {
    const next = await findKey(app)
    if (signal.aborted) return
    shown = next
    if (!keep) report.clear()
    if (shown || sent()) unsent = false
    const still = unsent && withParts('p', 'Your other devices still have the old key. To stop it everywhere, ', link('delete it at OpenAI', KEYS), '.')
    if (still) still.className = 'notice'
    body.replaceChildren(...[still, ...(shown ? saved() : none())].filter(Boolean))
    if (focus) heading.focus({ preventScroll: true })
  }
  // A key or a removal from another tab or device shows at once, but never
  // over something being typed.
  async function look(source) {
    const next = await findKey(app)
    if (signal.aborted || body.querySelector('.secret')?.value || body.contains(document.activeElement) && document.activeElement.disabled) return
    if (next?.key !== shown?.key || next?.place !== shown?.place) {
      if (source === 'sync' && shown && !next) say('Your key was removed on another device.')
      await show()
    }
  }
  const quiet = () => {}
  store.subscribe(source => { if (source !== 'here') look(source).catch(quiet) }, signal)
  const connection = () => [syncs(), unsent && sent()].join()
  let on = connection()
  drive.subscribe(() => { if (on !== (on = connection()) && !body.querySelector('.secret')?.value) show().catch(quiet) }, signal)
  node.append(body, report.node)
  show().catch(report.show)
  return node
}

function costs({ vault, store, signal }) {
  const node = element('section'), body = group('stack')
  node.hidden = true // until something was sent
  const text = ({ requests, unknown, cost }) => (requests === 1 ? '1 AI answer' : requests.toLocaleString('en-US') + ' AI answers') + ', ' +
    (requests === unknown ? 'cost unknown' : (cost < 0.001 ? '' : 'about ') + paidText(cost) + (unknown ? ' plus ' + unknown + ' with unknown cost' : ''))
  async function show() {
    const usage = await readUsageTotals(vault)
    if (signal.aborted) return
    node.hidden = !usage
    if (!usage) return
    const { month, total, since } = usage
    body.replaceChildren(element('p', month.requests ? 'This month: ' + text(month) + '.' : 'Nothing this month.'),
      ...(total.requests > month.requests ? [element('p', 'Since ' + monthText(since) + ': ' + text(total) + '.')] : []))
  }
  store.subscribe(() => { show().catch(() => {}) }, signal)
  show().catch(() => {})
  const exact = withParts('p', 'Added up on this device from what OpenAI reported. See the exact amount ', link('at OpenAI', USAGE), '.')
  exact.className = 'hint'
  node.append(element('h2', 'Cost'), body, exact)
  return node
}
