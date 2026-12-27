// One conversation: questions, replies, and the box to ask more.
import { addLook, addMemory, allPhotos, newId, today } from '../../journal/edit.mjs'
import { deleteConversations, hasConversation, isWish, ownPhotos, readConversation, removeQuestion, renameConversation } from '../../journal/conversations.mjs'
import { LIMITS, failure } from '../../journal/model.mjs'
import { stampTime } from '../../journal/clock.mjs'
import { numberPhotos } from '../../ai/request.mjs'
import { sha256 } from '../../vault/crypto.mjs'
import { button, element, field, form, group, input, more, problem, run, submit } from '../../ui.mjs'
import { zoom } from '../journal/zoom.mjs'
import { createPictures } from '../pictures.mjs'
import { createComposer } from './composer.mjs'
import { watchKeyboard } from './keyboard.mjs'
import { messageNode, replyBody } from './message.mjs'
import { newChat } from './new-chat.mjs'
import { photoBlob, prepare } from './prepare.mjs'
import { costNote, forgetSuggestion, isUnsaved, saveUnsaved, startPicture, startReply, suggestion } from './reply.mjs'
import { aboutFor, costOf } from './wish.mjs'

const NO_REPLY = 'No reply arrived here. If you asked on another device, look there first. Asking again costs again.'
const NO_PICTURE = 'No picture arrived here. If you asked on another device, look there first. Trying again costs again.'

const SAVED = 'Saved · See look'

export function conversation(root, app) {
  const { store, replies, signal, params, go, say, ask, drive } = app, id = params.id
  const heading = element('h1'), head = group('talk-head'), log = group('log'), live = group('live stack'), status = element('p', '', 'unseen')
  const trouble = problem(), menu = more(() => [{ text: 'Rename', action: () => rename(read()) }, { text: 'Delete', action: remove, danger: true }], { signal })
  const pictures = createPictures(app), top = group('chat-bar', button('Past chats', () => go('chats'), 'quiet i-past'), newChat(go), menu)
  const composer = createComposer(app, { conversation: id, pictures, sent: () => { following = true; show() } })
  const view = { app, pictures, conversation: id, saver, open: (photo, name) => zoom({ ...photo, conversation: id }, name, pictures, signal),
    change: (photo, control) => below(control, () => composer.wishFor(photo)), askAbout: (made, control) => below(control, () => composer.askAbout(made)),
    another: (made, control) => below(control, () => composer.another(made, view.find(made.from))),
    find: photo => read()?.messages.flatMap(message => message.photos ?? []).find(item => item.id === photo) }
  const read = () => readConversation(store.get(), id)
  let drawn = '', headed = null, renaming = false, wasRunning = false, following = true, quiet = false, gone = false, ending = ''
  status.setAttribute('role', 'status')

  // One report below the buttons of a photo.
  function reportBelow(control) {
    const report = problem(), row = control.parentElement
    if (row.nextElementSibling?.classList.contains('problem')) row.nextElementSibling.remove()
    row.after(report.node)
    return report
  }
  // A photo that the Journal has already says so, and leads to its look. Its bytes
  // tell, so this also holds for one that was saved in another tab or before.
  const digests = new Map() // photo ID: SHA-256
  const saved = photo => digests.has(photo.id) && Object.entries(store.get()?.looks ?? {}).find(([, look]) => Object.values(look.photos).some(item => item.sha256 === digests.get(photo.id)))?.[0]
  function saver(photo, text, className) {
    const control = button(text, () => {
      const look = saved(photo)
      return look ? go('look', { id: look }) : savePhoto(photo, control).then(markSaved)
    }, className)
    savers.push({ photo, control, text })
    return control
  }
  let savers = []
  function markSaved() {
    if (signal.aborted) return
    savers = savers.filter(({ control }) => control.isConnected)
    for (const { photo, control, text } of savers) if (!control.disabled) {
      const done = Boolean(saved(photo))
      control.textContent = done ? SAVED : text
      control.classList.toggle('i-check', done)
      control.classList.toggle('i-save', !done)
    }
  }
  let reading = Promise.resolve()
  const readDigests = () => { reading = reading.then(async () => {
    for (const { photo } of savers) {
      if (signal.aborted) return
      if (digests.has(photo.id)) continue
      const blob = await photoBlob(app, photo, id)
      if (blob) digests.set(photo.id, await sha256(blob))
    }
    markSaved()
  }).catch(() => {}) } // Saving looks again.
  function savePhoto(photo, control) {
    return run(control, 'Saving…', reportBelow(control), async () => {
      const blob = await photoBlob(app, photo, id)
      if (!blob) throw failure('PHOTO_MISSING', 'This photo is not on this device.')
      const digest = await sha256(blob)
      digests.set(photo.id, digest)
      const message = read()?.messages.find(item => item.photos?.some(({ id }) => id === photo.id)), next = { id: newId(), width: photo.width, height: photo.height, size: blob.size, sha256: digest, ...(photo.ai ? { ai: true } : {}) }
      try {
        await store.update((journal, clock) => {
          // Another tab can have saved it just now.
          if (allPhotos(journal).some(item => item.sha256 === digest)) throw failure('KNOWN', '')
          addLook(journal, clock, { date: today(message ? new Date(stampTime(message.at)) : undefined), photos: [next] })
        }, { photos: new Map([[next.id, blob]]) })
      } catch (error) { if (error.code !== 'KNOWN') throw error; return say('This photo is already in your journal.') }
      say('Saved to your journal.')
    })
  }

  // For what begins at a photo and goes on in the box below.
  function below(control, action) {
    return run(control, '', reportBelow(control), async () => {
      await action()
      following = false
    })
  }

  // While this screen itself removes something, it does not report it as gone.
  async function quietly(work) {
    quiet = true
    try { return await work() } finally { quiet = false }
  }

  // Name and delete
  // Without a name of its own, the title is the first question, which stands below.
  function showHead(item) {
    heading.classList.toggle('unseen', !store.get().conversations[id].title.value)
    if (renaming || headed === item.title) return
    headed = heading.textContent = item.title
    head.replaceChildren(heading, trouble.node)
  }
  const remove = () => run(menu, '', trouble, async () => {
    const synced = !['off', 'setup'].includes(drive.state.status)
    if (!await ask({ title: 'Delete this conversation?', confirm: 'Delete conversation', danger: true, text: [
      'It is deleted from ' + (synced ? 'all your devices.' : 'this device.') + ' Photos in your Journal stay. OpenAI may still have what was sent.'] })) return
    await quietly(async () => {
      replies.stop(id)
      await store.update((journal, clock) => deleteConversations(journal, clock, id))
    })
    await go('chat', {}, { replace: true })
    say('The conversation was deleted.')
  })
  function rename(item) {
    trouble.clear()
    renaming = menu.hidden = true
    const name = input('text', { value: item.title, maxLength: LIMITS.title }), save = submit('Save'), report = problem()
    const close = () => { renaming = false; headed = null; showHead(read()); menu.hidden = false; menu.focus() }
    head.replaceChildren(heading, form(() => run(save, 'Saving…', report, async () => {
      if (name.value.trim() !== item.title) await store.update((journal, clock) => renameConversation(journal, clock, id, name.value))
      close()
    }), field('Name of this conversation', name), report.node, group('row', save, button('Cancel', close))))
    name.select()
  }

  // A question without a reply
  async function askAgain(control, report, question) {
    await run(control, 'Preparing…', report, async () => {
      if (isWish(question)) {
        const photo = question.photos?.[0] ?? null, allowed = await composer.pictureAllowed(photo, question.text, () => askAgain(control, report, question))
        if (allowed && read()?.messages.at(-1)?.id === question.id) startPicture(app, id, question.id, { wish: question.text, photo, copy: allowed.copy, about: allowed.about }, allowed.key)
        return
      }
      const item = read(), earlier = item.messages.slice(0, item.messages.findIndex(message => message.id === question.id))
      const allowed = await composer.questionAllowed(() => prepare(app, { conversation: id, question: question.text, photos: question.photos ?? [], earlier, useAbout: item.useAbout, copies: composer.copies }),
        () => askAgain(control, report, question))
      // It can have been answered or deleted while the person was reading.
      if (allowed && read()?.messages.at(-1)?.id === question.id) startReply(app, id, question.id, allowed.request, allowed.key)
    })
  }
  async function change(control, report, question) {
    await run(control, '', report, async () => {
      if (composer.filled) throw failure('BUSY_BOX', 'First send or clear what is in the box below.')
      const photos = [], gone = [], own = (question.photos ?? []).map(photo => photo.id)
      for (const photo of question.photos ?? []) {
        const blob = photo.look ? null : await photoBlob(app, photo, id)
        if (blob || photo.look) photos.push({ ...photo, ...(blob ? { blob } : {}) })
        else gone.push(photo.id)
      }
      const others = read().messages.flatMap(message => message.photos ?? []).map(photo => photo.id).filter(photo => !own.includes(photo))
      if (!await composer.fill(question.text, photos, { isWish: isWish(question), others, gone })) throw failure('FULL', 'This device has no space left to change the question. Free up space and try again.')
      try {
        await quietly(() => store.update((journal, clock) => removeQuestion(journal, clock, id, question.id)))
        replies.forget(id)
      } catch (error) { composer.keepOn(); throw error }
      if (!read()) return go('chat', {}, { replace: true })
      composer.keepOn()
      show()
    })
  }

  function showLive(item) {
    const now = replies.get(id), last = item.messages.at(-1), running = Boolean(now?.running), wish = isWish(last)
    if (running) {
      // Only the text changes while a reply arrives.
      if (!wasRunning) {
        live.replaceChildren(wish ? working() : group('', element('p', 'Writing a reply…', 'hint')))
        status.textContent = wish ? 'Making the picture…' : 'Writing a reply…'
      }
      if (now.text && !wish) live.firstChild.replaceChildren(replyBody(now.text))
      wasRunning = true
      ending = null
      return
    }
    if (wasRunning) status.textContent = now?.problem ? '' : last?.photos ? 'The picture is here.' : 'The reply is here.'
    wasRunning = false
    // Leave buttons and their focus alone if nothing changed.
    const text = store.get().about.remember.value ? suggestion(store, id) : null
    const photo = last?.photos?.[0] ?? null, cost = wish && costOf(photo, last.text, aboutFor(store, photo, item.useAbout))
    const state = JSON.stringify([last?.id, cost, now?.problem?.message, now?.text, isUnsaved(store, id), text, costNote(store, id)])
    if (state === ending) return
    ending = state
    const parts = [], report = problem()
    if (last?.role === 'user') {
      if (now?.text) parts.push(replyBody(now.text))
      if (isUnsaved(store, id)) {
        const save = button(wish ? 'Save picture' : 'Save reply', () => run(save, 'Saving…', report, () => saveUnsaved(app, id)), 'primary')
        parts.push(notice(now?.problem, save, report))
      } else {
        const again = button(wish ? ['Try again', cost].filter(Boolean).join(', ') : 'Ask again', () => askAgain(again, report, last)), edit = button(wish ? 'Change wish' : 'Change question', () => change(edit, report, last))
        const key = now?.problem?.code === 'KEY_REFUSED' && button('Use another key', () => composer.askForKey({ again: true }, () => askAgain(key, report, last)))
        parts.push(notice(now?.problem ?? (wish ? NO_PICTURE : NO_REPLY), ...(key ? [key] : [again]), edit, report))
      }
    } else if (now?.problem) parts.push(notice(now.problem))
    if (text) parts.push(memory(text))
    if (costNote(store, id)) parts.push(element('p', costNote(store, id), 'hint'))
    live.replaceChildren(...parts)
  }
  function working() {
    const bar = element('progress')
    bar.setAttribute('aria-label', 'Making the picture')
    return group('stack', bar, element('p', 'Making the picture, about 10 to 20 seconds. Keep Lookleaf open.', 'hint'))
  }
  function notice(what, ...rest) {
    const text = problem(), report = rest.find(part => part?.show), controls = rest.filter(part => part && part !== report)
    text.show(what)
    // Nothing went wrong just now, so this is no alert.
    if (typeof what === 'string') { text.node.className = ''; text.node.removeAttribute('role') }
    return group('notice stack', text.node, controls.length && group('row', ...controls), report?.node)
  }
  function memory(text) {
    const report = problem(), done = () => { forgetSuggestion(store, id); show(); composer.node.querySelector('textarea').focus({ preventScroll: true }) }
    const save = button('Save', () => run(save, 'Saving…', report, async () => {
      await store.update((journal, clock) => addMemory(journal, clock, text))
      done()
      say('Saved in About Me.')
    }))
    const node = group('notice stack', element('p', 'Remember this about you?'), element('blockquote', text), element('p', 'Saved in About Me and sent with later questions.', 'hint'), report.node, group('row', save, button('No', done)))
    node.setAttribute('role', 'group')
    node.setAttribute('aria-label', 'Remember this about you?')
    return node
  }

  // Keep the last question at the top and its reply below, until the person
  // scrolls back.
  function follow() {
    const last = [...log.querySelectorAll('.question')].at(-1)
    if (!following || !last || log.children.length + live.children.length < 2) return
    scrollTo(0, scrollY + last.getBoundingClientRect().top - top.offsetHeight - 12)
  }
  const release = () => { following = false }
  for (const name of ['wheel', 'touchmove']) addEventListener(name, release, { signal, passive: true })
  addEventListener('keydown', event => { if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(event.key)) release() }, { signal })

  function show() {
    if (quiet || gone) return
    const item = read()
    if (!item) {
      gone = true
      replies.stop(id)
      const kept = composer.filled
      heading.textContent = 'This conversation was deleted'
      heading.className = ''
      root.classList.remove('talk')
      root.replaceChildren(heading, ...(kept ? [element('p', 'Your unfinished question is kept.')] : []), button('Go to Chat', () => go('chat', {}, { replace: true }), 'primary'))
      heading.focus({ preventScroll: true })
      return
    }
    showHead(item)
    // Messages never change, so the ones on screen stay as they are. Numbers
    // appear once a question is about several photos. The button for other clothes
    // is in the box below while there is one photo to change, and by each photo
    // once there are more. Then everything is drawn again.
    const { messages } = item, own = ownPhotos(messages), changeable = new Map()
    if (own.length > 1) for (const photo of own) {
      const first = messages.find(message => message.photos?.some(({ id }) => id === photo.id))
      // The small photo of a wish has no buttons, but its result has “Try another”.
      if (!isWish(first)) changeable.set(photo.id, first.id)
    }
    const numbered = messages.some(message => message.role === 'user' && !isWish(message) && message.photos?.length > 1), marks = { numbers: numberPhotos(messages, []), numbered, changeable }
    const look = JSON.stringify([numbered, own.length > 1]), ids = messages.map(message => message.id), old = [...log.children].map(node => node.dataset.message)
    if (look !== drawn || old.some((id, index) => id !== ids[index])) log.replaceChildren()
    drawn = look
    const seen = new Set()
    messages.forEach((message, index) => {
      if (index >= log.children.length) log.append(messageNode(view, message, marks, seen))
      for (const photo of message.photos ?? []) seen.add(photo.id)
    })
    markSaved()
    readDigests()
    showLive(item)
    follow()
  }

  store.subscribe(show, signal)
  replies.subscribe(changed => { if (changed === id) show() }, signal)
  drive.subscribe(({ status }) => { if (status === 'saved') pictures.retry() }, signal)
  watchKeyboard(signal)
  if (!hasConversation(store.get(), id)) return show()
  root.classList.add('talk')
  root.append(top, head, log, live, status, group('ask-more', composer.node))
  // The box grows upward over the reply. Scroll along, so its end stays in view.
  let height = 0
  const grown = new ResizeObserver(([{ contentRect }]) => {
    if (height && contentRect.height > height && !live.children.length) scrollBy(0, contentRect.height - height)
    height = contentRect.height
  })
  grown.observe(composer.node)
  signal.addEventListener('abort', () => grown.disconnect(), { once: true })
  show()
  // The router goes to the top of a new screen. Then start at the last question.
  requestAnimationFrame(() => { if (!signal.aborted) follow() })
}
