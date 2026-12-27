// What can be rated now, what it costs, the progress and how a run ended.
import { estimateText, paidText } from '../../ai/models.mjs'
import { ratingCost } from '../../ai/rate.mjs'
import { preference, setPreference } from '../../journal/edit.mjs'
import { demoNote } from '../../demo/note.mjs'
import { readKey } from '../../journal/keys.mjs'
import { hasValue, isCurrent, isOpen, keepRatings, PERSON_TEXT, trial } from '../../journal/standards.mjs'
import { button, element, group, problem, run } from '../../ui.mjs'
import { askToSend } from './notice.mjs'
import { forgetRun, inOrder, lastRun, runName, skippedBy, startRating } from './rating.mjs'
import { looksText, photosText } from './words.mjs'

const SCORE_TEXT = 'Only you decide what a good outfit is. Try how relaxed, colorful or dressed up it is.'
const KEY_TROUBLE = ['KEY', 'KEY_REFUSED']

// How the last run ended, in plain words.
function report({ rated: saved = 0, unjudged = 0, failed = [], missing, cost, unknown, total, end }) {
  const lines = [], rated = saved - unjudged
  if (end === 'person') lines.push(PERSON_TEXT)
  else if (end === 'score') lines.push(SCORE_TEXT)
  else if (end === 'stopped') lines.push('Stopped. ' + rated + ' of ' + looksText(total) + ' rated.')
  else if (end) {
    lines.push(end === 'failing' ? 'AI could not rate these photos. Try again later.' : end.code ? end.message : 'Something went wrong.')
    if (rated) lines.push('Before that, ' + looksText(rated) + (rated === 1 ? ' was' : ' were') + ' rated and kept.')
  } else if (rated) lines.push(looksText(rated) + ' rated.')
  if (unjudged) lines.push(looksText(unjudged) + ' could not be judged from the photo.')
  if (failed.length && !['failing', 'person', 'score'].includes(end)) lines.push('No usable answer for ' + photosText(failed.length) + '.')
  if (missing) lines.push(photosText(missing) + (missing === 1 ? ' is' : ' are') + ' not on this device yet.')
  if (cost) lines.push('Cost: about ' + paidText(cost) + '.')
  if (unknown) lines.push('OpenAI may also charge for ' + (unknown === 1 ? 'one more photo' : unknown + ' more photos') + '.')
  return lines.join(' ')
}

const judged = rows => rows.some(row => hasValue(row) && row.rating.by === 'ai')

// rows(): the current looks.
export function ratingPanel(app, { id, standard, rows }) {
  const { store, replies, signal, go } = app, node = group('trend-panel stack'), trouble = problem()
  const progress = element('progress'), counted = element('p'), stop = button('Stop', () => replies.stop(runName(id)))
  const running = group('stack', counted, progress, group('row', stop))
  const result = element('p'), actions = group('stack')
  // Always here and empty at first, so that a screen reader notices the result.
  result.setAttribute('role', 'status')
  result.tabIndex = -1
  progress.setAttribute('aria-label', 'Looks rated')
  node.append(running, result, trouble.node, actions)
  // A held Enter key presses once. Its repeats would land on what comes next,
  // such as Stop.
  node.addEventListener('keydown', event => { if (event.repeat && event.key === 'Enter') event.preventDefault() })

  async function rate(chosen) {
    const item = standard(), cost = ratingCost(item, chosen.map(row => row.photo))
    if (!navigator.onLine) return trouble.show('Rating needs an internet connection. Your ratings so far stay here.')
    const key = await readKey(app)
    if (signal.aborted) return
    if (!key) return needKey()
    if (preference(store.get(), 'askBeforeSending')) {
      const { send, askAgain } = await askToSend({ count: chosen.length, cost, text: item.text }, signal)
      if (!send || signal.aborted) return
      if (!askAgain) await store.update((journal, clock) => setPreference(journal, clock, 'askBeforeSending', false))
      // Someone can change the wording on another device while the question is open.
      if (standard()?.at !== item.at) return trouble.show('The wording was just changed. Look at it again before you rate.')
    }
    startRating(app, id, chosen, key, { trusted: judged(rows()) })
    stop.focus()
  }
  const keyPage = () => go('settings-ai')
  function needKey() {
    if (app.demo) actions.replaceChildren(demoNote(app, 'AI rates looks in a journal of your own. Here you can rate them by hand below.', { cancel: show }))
    else actions.replaceChildren(element('p', 'AI needs your own OpenAI key. You can also rate looks by hand.'),
      group('row', button('Add your OpenAI key', keyPage, 'primary'), button('Not now', () => { show(); actions.querySelector('.primary')?.focus() })))
    actions.querySelector('button').focus()
  }
  const rateButton = (text, chosen, className) => {
    const control = button(text, () => run(control, '', trouble, () => rate(chosen)), className)
    return control
  }

  function offer(all) {
    const item = standard(), last = lastRun(store, id), open = inOrder(store, id, all.filter(isOpen))
    const outdated = all.filter(row => row.rating?.outdated), current = all.filter(isCurrent)
    if (!all.length) return [element('p', 'Save a look with a photo first.'), button('Add a look', () => go('add'), 'primary i-plus')]
    const parts = []
    if (last?.standard === item.at && ['person', 'score'].includes(last.state.end)) {
      // Several photos agreed, so only another wording helps. With fewer, it can be a mistake.
      if (last.state.refused >= 3) return parts
    }
    if (outdated.length) {
      const keep = button('Keep them', () => run(keep, 'Saving…', trouble, async () => {
        forgetRun(store, id)
        await store.update(journal => keepRatings(journal, id))
      }))
      parts.push(element('p', (outdated.length === 1 ? 'One rating is' : outdated.length + ' ratings are') + ' for the earlier wording.'
        + (outdated.some(row => row.rating.by === 'person') ? ' Your own ratings stay.' : '')), group('row', keep))
    }
    if (!open.length) return parts
    // First a few, to see whether AI understands the standard.
    const first = !current.some(row => row.rating.by === 'ai') && open.length > 3, skipped = skippedBy(store, id)
    const fresh = open.filter(row => !skipped.has(row.photo.id)), chosen = first ? trial(fresh.length < 3 ? open : fresh) : open
    const again = !fresh.length, cost = ratingCost(item, chosen.map(row => row.photo))
    parts.push(group('row', rateButton((again ? 'Try again: ' : 'Rate ') + looksText(chosen.length) + (first && !again ? ' first' : ''), chosen, parts.length && again ? '' : 'primary')),
      // The question before sending says it in full. Without it, it stands here.
      !preference(store.get(), 'askBeforeSending') && element('p', estimateText(cost) + ', paid to OpenAI.'))
    return parts.filter(Boolean)
  }

  function show() {
    const item = standard()
    if (!item) return // Deleted on another device. The screen says so.
    const now = replies.get(runName(id)), last = lastRun(store, id), active = document.activeElement
    const inRun = running.contains(active), inActions = actions.contains(active)
    running.hidden = !now?.running
    actions.hidden = Boolean(now?.running)
    if (now?.running) {
      const { done, total } = last?.state ?? { done: 0, total: 1 }
      counted.textContent = 'Rating look ' + Math.min(done + 1, total) + ' of ' + total + '…'
      progress.max = total
      progress.value = done
      result.textContent = ''
      actions.replaceChildren()
      return
    }
    const ended = last?.state.end !== undefined && last.standard === item.at ? last.state : null
    result.textContent = ended ? report(ended) : now?.problem ? 'Something went wrong. Try again.' : ''
    result.classList.toggle('problem', Boolean(ended?.end) && ended.end !== 'stopped')
    actions.replaceChildren(...offer(rows()))
    if (KEY_TROUBLE.includes(ended?.end?.code)) actions.prepend(group('row', button('Check your key', keyPage)))
    node.hidden = !result.textContent && !actions.childElementCount
    // What had the focus is gone. After a run it moves to the result and not to
    // a button, because the next Enter would send photos again.
    if (inRun || inActions) {
      const same = inActions && [...actions.querySelectorAll('button')].find(control => control.textContent === active.textContent)
      const next = same || (result.textContent && !node.hidden ? result : document.querySelector('main h1'))
      next?.focus({ preventScroll: true })
    }
  }
  replies.subscribe(name => { if (name === runName(id)) show() }, signal)
  return { node, show }
}
