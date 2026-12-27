// The box for a question and its photos, on the Chat screen and in a
// conversation. What is in it survives a lock and stays with its conversation,
// see unfinished.mjs. The same box takes a wish for a picture. Then `wish` is
// {photo}, or {photo: null} for an idea. `trying` is true while a wish still
// waits for its photo. A wish and a question have words of their own. `other`
// holds those that are not in the box.
import { pictureProblem } from '../../ai/picture-problems.mjs'
import { MAX_WISH, buildInspiration } from '../../ai/picture-request.mjs'
import { MAX_PHOTOS, MAX_QUESTION } from '../../ai/request.mjs'
import { moneyText } from '../../ai/models.mjs'
import { readKey } from '../../journal/keys.mjs'
import { WISH, addMessage, latestPhotos, listMessages, ownPhotos, setUseAbout } from '../../journal/conversations.mjs'
import { newId, preference, setPreference } from '../../journal/edit.mjs'
import { failure } from '../../journal/model.mjs'
import { preparePhoto } from '../../photo.mjs'
import { button, checkbox, element, form, group, input, problem, run, submit } from '../../ui.mjs'
import { pickLooks } from '../journal/index.mjs'
import { editPhoto } from './edit-photo.mjs'
import { keyPanel } from './key.mjs'
import { aboutMe, photoBlob, prepare } from './prepare.mjs'
import { startPicture, startReply } from './reply.mjs'
import { COVER, reviewRequest } from './review.mjs'
import { createUnfinished, sentAs } from './unfinished.mjs'
import { EXAMPLES, IDEA, IDEA_HINT, OUTFIT, OWN_PHOTOS, aboutFor, agree, copyOf, costOf, nameOf, showWish } from './wish.mjs'

const IDEAS = { one: ['Fine for work?', 'Does it go together?'], many: ['Which one is better?', 'How do they differ?'] }

// conversation: null for a new one. sent(id) runs after the question is saved.
// arrived() runs once what came from another screen is in the draft, or is done with.
export function createComposer(app, { conversation = null, pictures, sent = () => {}, arrived = () => {} }) {
  const { vault, store, signal, guard, hold, replies } = app
  const copies = new Map(), urls = new Map()
  // Photos of the last question that stay out now, and those that are not on this device.
  const without = new Set(), lost = new Set()
  let id = newId(), chosen = [], useAbout = true, estimated = null, timer, turns = 0, panel = null, wish = null, trying = false, other = ''
  // Covers and crops that are not finished: {photo, steps} by an ID of their own,
  // the latest last. Only settle() forgets those of a photo: it was finished, taken
  // out or used as it was. Another tab can still hold them, so settled remembers
  // their IDs. One that begins later has a new ID and counts again.
  const unfinished = new Map(), settled = new Set()
  const latest = photo => [...unfinished.values()].findLast(item => item.photo === photo)
  const settle = photo => { for (const [id, item] of unfinished) if (item.photo === photo) { unfinished.delete(id); settled.add(id) } }
  const learn = items => { for (const { id, photo, steps } of items) if (!settled.has(id) && !unfinished.has(id)) unfinished.set(id, { photo, steps }) }
  let preparing = 0, prepared = Promise.resolve(), sending = false, fresh = false, edits = 0, hasKey = null // not known yet
  const earlier = () => conversation ? listMessages(store.get()?.conversations[conversation] ?? { messages: {} }) : []
  // The photos of the last question go along again, as far as there is room.
  const again = () => latestPhotos(earlier()).filter(photo => !without.has(photo.id) && !lost.has(photo.id) && !chosen.some(item => item.id === photo.id)).slice(0, MAX_PHOTOS - chosen.length)
  const photos = () => wish ? [wish.photo].filter(Boolean) : trying ? [] : [...again(), ...chosen]
  // A conversation has a setting of its own. aboutNow is the choice while it is being saved.
  let aboutNow = null
  const usesAbout = () => conversation ? aboutNow ?? store.get()?.conversations[conversation]?.useAbout.value ?? false : useAbout
  const busy = () => sending || preparing > 0
  const picture = () => Boolean(wish) || trying
  // The draft needs a moment, and a refresh can come before it is written. The
  // address entry of this screen keeps at once that this wish was cancelled.
  function noteCancel(on) {
    const { cancelled, ...params } = history.state?.place?.params ?? {}
    if (on || cancelled) app.setParams(on ? { ...params, cancelled: id } : params)
  }
  // Changes between asking and wishing, and with it the words in the box.
  function setWish(next, waits = false) {
    const before = picture()
    noteCancel(before && !next && !waits)
    wish = next
    trying = waits
    if (picture() !== before) [text.value, other] = [other, text.value]
  }
  // The first photo here whose cover or crop was not finished, or nothing.
  const uncovered = () => [...photos(), ...held(), ...again()].find(photo => latest(photo.id))
  const attached = photo => [...held(), ...again()].some(({ id }) => id === photo)
  const filled = () => Boolean(text.value.trim() || chosen.length || wish)

  const report = problem(), text = input('textarea', { maxLength: MAX_QUESTION, rows: conversation ? 1 : 2, enterKeyHint: matchMedia('(pointer: fine)').matches ? 'send' : 'enter' })
  const file = input('file', { accept: 'image/*', multiple: true })
  file.hidden = true
  const take = button('Add photo', () => file.click(), 'i-camera'), fromJournal = className => {
    const control = button('From Journal', () => run(control, '', report, async () => {
      const room = MAX_PHOTOS - chosen.length
      if (!room) throw full()
      add(await pickLooks(app, { max: trying ? 1 : room }))
    }), className)
    return control
  }, looks = fromJournal('act i-journal')
  const send = submit('Ask'), stop = button('Stop', () => { replies.stop(conversation); stop.disabled = true }, 'primary words')
  const tiles = group('tiles'), ideas = group('row ideas'), about = checkbox('Include About Me', true), more = button('What is sent?', () => run(more, '', report, async () => {
    if (!wish) return void await reviewRequest(await build(question()), { confirm: false, signal })
    const { photo } = wish, words = text.value
    await showWish(app, { photo, copy: await copyOf(app, photo, conversation), wish: words, about: aboutFor(store, photo, usesAbout()) })
  }), 'quiet'), cost = element('span'), addKey = button('Add your OpenAI key', () => askForKey({}, () => text.focus()), 'act add-key i-key'), line = group('row sending', cost, more)
  const wishName = element('strong'), wishHead = group('row between', wishName, button('Cancel', endWish, 'quiet')), tip = element('p', '', 'hint'), missing = element('p', 'A photo is not on this device, so this goes without it.', 'hint')
  const outfit = button(OUTFIT, () => run(outfit, '', report, startTrying), 'act i-hanger'), idea = button(IDEA, () => startWish(null), 'act i-idea')
  const make = group('acts tall', outfit, idea, looks)
  // On the first screen, a large quiet place for the photo while there is none. A
  // corner of it leads to the photos in the Journal.
  const place = button('Take or choose a photo', () => file.click(), 'place i-camera'), corner = fromJournal('notch end i-journal'), start = group('start-photo', place, corner), picker = () => place.hidden || conversation ? take : place
  const news = element('span'), clearNews = button('Clear', clear), notice = group('notice row between', news, clearNews)
  notice.hidden = true
  notice.setAttribute('role', 'status')
  function inform(text, { clear = false } = {}) {
    news.textContent = text
    clearNews.hidden = !clear
    notice.hidden = !text
  }
  const finish = button('Finish', () => edit(uncovered()), 'primary'), asItWas = button('Use the original', () => {
    settle(uncovered().id)
    changed({ now: true })
    ;(uncovered() ? finish : text).focus()
  })
  const undoneWords = element('p'), undone = group('notice stack', undoneWords, group('row', finish, asItWas))
  undone.hidden = true
  undone.setAttribute('role', 'status')
  const full = () => failure('PHOTOS', 'One message can hold up to eight photos. Remove some first.')

  const held = () => wish?.photo && !chosen.some(photo => photo.id === wish.photo.id) ? [...chosen, wish.photo] : chosen
  const plain = ({ id, width, height, look, ai, from, blob }) => ({ id, width, height, ...(look ? { look } : {}), ...(ai ? { ai: true } : {}), ...(ai && from ? { from } : {}), ...(blob ? { blob } : {}) })
  const draft = createUnfinished(app, { conversation, settled, id: () => id, read: () => filled() || picture() && other.trim() || unfinished.size || without.size || !conversation && !useAbout ? {
    id, conversation, text: text.value, useAbout: usesAbout(), order: chosen.map(photo => photo.id), without: [...without],
    photos: held().filter(photo => photo.blob), saved: held().filter(photo => !photo.blob), ...(wish ? { wish: wish.photo?.id ?? null } : {}), ...(trying ? { trying } : {}),
    ...(picture() && other.trim() ? { other } : {}), ...(unfinished.size ? { editing: [...unfinished].map(([id, item]) => ({ id, ...item })) } : {}), ...(fresh ? { fresh } : {}) } : null,
    stored(own) { if (!own || !Object.hasOwn(own, 'wish') && !own.trying) noteCancel(false); if (!own || own.fresh) { fresh = false; arrived() } } })
  // Save everything before this box goes away, also what is typed meanwhile. If
  // that works, nothing more is written, so that the next box can take over. If
  // it stays, call keepOn().
  async function flush() {
    for (;;) {
      const before = edits
      draft.resume()
      await draft.finish()
      if (draft.saved || signal.aborted) return draft.saved
      draft.resume()
      if (edits === before) return false
    }
  }
  async function leave() {
    if (preparing) { app.say('One moment. The photo is still being prepared.'); await prepared }
    if (signal.aborted) return false
    return draft.saved || await flush() || app.ask({ title: 'Leave without your question?', text: 'It could not be kept on this device.', confirm: 'Leave', cancel: 'Stay', danger: true })
  }
  const watch = () => guard(filled() || picture() && other.trim() || preparing || !draft.saved ? leave : null, { unload: () => preparing > 0 || !draft.saved })
  function changed(options) {
    edits++
    draft.changed(options)
    watch()
    refresh()
  }

  // Photos. Nothing can be sent while one is being prepared, because the box
  // still shows what was there before.
  async function whilePreparing(work) {
    preparing++
    const job = work()
    prepared = Promise.allSettled([prepared, job])
    watch()
    refresh()
    try { return await job }
    finally { preparing--; if (!signal.aborted) { watch(); refresh() } }
  }
  async function prepareFile(item) {
    const release = hold('Wait for the photo.')
    try {
      const photo = await preparePhoto(item, preference(store.get(), 'clarity'), signal)
      signal.throwIfAborted()
      return photo
    } finally { release() }
  }
  function urlOf(photo) {
    if (!urls.has(photo.id)) urls.set(photo.id, URL.createObjectURL(photo.blob))
    return urls.get(photo.id)
  }
  signal.addEventListener('abort', () => { clearTimeout(timer); for (const url of urls.values()) URL.revokeObjectURL(url) }, { once: true })
  // arriving: they come from another screen, so the next box does not say that
  // they are back.
  function add(more, { arriving = false } = {}) {
    const added = more.filter(photo => !chosen.some(item => item.id === photo.id))
    if (chosen.length + added.length > MAX_PHOTOS) throw full()
    if (arriving) fresh = true
    if (trying && added[0]?.ai) throw pictureProblem('ORIGINAL')
    if (!added.length && !arriving) return
    // A chosen photo that went along anyway is not sent twice.
    chosen = [...chosen, ...added.map(plain)]
    setWish(trying && added.length ? { photo: chosen.at(-1) } : null)
    changed({ now: true })
    if (wish) text.focus()
  }
  // Wishes
  // Other clothes on a photo of the person. Take the one that is here, or ask for one.
  async function startTrying() {
    if (chosen.length) return startWish(chosen[0])
    const [here, ...more] = ownPhotos(earlier()).filter(photo => !lost.has(photo.id))
    if (here && !more.length) {
      try { return await wishFor(here) }
      catch (error) { if (error.code !== 'PHOTO_MISSING') throw error; lost.add(here.id) }
    }
    waitForPhoto()
  }
  function waitForPhoto() {
    setWish(null, true)
    closePanel()
    report.clear()
    changed()
    picker().focus()
  }
  // Photos of a look that are in the box already. With several, a tap on one starts.
  function tryOn(photos) {
    const own = chosen.filter(photo => !photo.ai && photos.some(({ id }) => id === photo.id))
    if (!own.length) throw pictureProblem('ORIGINAL')
    if (own.length === 1) startWish(own[0], false)
    else inform('Tap “' + OUTFIT + '” under a photo.')
  }
  function startWish(photo, focus = true) {
    setWish({ photo })
    closePanel()
    report.clear()
    changed({ now: true })
    if (focus) text.focus()
  }
  function endWish() {
    setWish(null)
    closePanel()
    report.clear()
    changed({ now: true })
    text.focus()
  }
  // From a photo of a message. Its bytes come along, so that the wish also works
  // from the draft.
  async function wishFor(photo) {
    notBusy()
    const blob = photo.look ? null : await photoBlob(app, photo, conversation)
    if (!photo.look && !blob) throw failure('PHOTO_MISSING', 'This photo is not on this device.')
    if (signal.aborted) return
    startWish({ id: photo.id, width: photo.width, height: photo.height, ...(photo.look ? { look: photo.look } : { blob }) })
  }
  const notBusy = () => { if (busy()) throw failure('BUSY', 'One moment. The box below is still busy.') }
  // Below a picture by AI. original: the photo it was made from, if it is still here.
  async function another(made, original) {
    notBusy()
    if (!made.from) return startWish(null)
    try { if (original) return await wishFor(original) }
    catch (error) { if (error.code !== 'PHOTO_MISSING') throw error }
    waitForPhoto()
  }
  async function askAbout(made) {
    notBusy()
    const blob = made.look ? null : await photoBlob(app, made, conversation)
    if (!made.look && !blob) throw failure('PHOTO_MISSING', 'This picture is not on this device.')
    if (signal.aborted) return
    if (picture()) setWish(null)
    add([{ ...made, ...(blob ? { blob } : {}) }])
    text.focus()
  }
  function drop(photo) {
    // After a wish, the photo can still be here for the question.
    if (wish) {
      endWish()
      if (!attached(photo.id)) { settle(photo.id); changed({ now: true }) }
      return
    }
    settle(photo.id)
    if (chosen.includes(photo)) chosen = chosen.filter(item => item !== photo)
    else without.add(photo.id)
    if (urls.has(photo.id)) { URL.revokeObjectURL(urls.get(photo.id)); urls.delete(photo.id) }
    changed({ now: true })
    ;(tiles.querySelector('.remove') ?? picker()).focus()
  }
  async function edit(photo) {
    const at = photos().indexOf(photo)
    await whilePreparing(() => change(photo))
    if (document.activeElement === document.body) tiles.querySelectorAll('.open')[at]?.focus()
  }
  async function change(photo) {
    report.clear()
    const before = latest(photo.id), kept = before?.steps ?? [], begun = newId()
    try {
      const blob = await photoBlob(app, photo, conversation)
      if (!blob) throw failure('PHOTO_MISSING', 'This photo is not on this device.')
      // A lock or a refresh can come before it is done. Then the draft knows.
      const keep = (steps, now = false) => { unfinished.set(begun, { photo: photo.id, steps }); draft.changed({ now }) }
      settle(photo.id)
      keep(kept, true)
      let file
      try { file = await editPhoto(blob, signal, { kept, changed: keep, look: photo.look }) }
      catch (error) {
        if (before) unfinished.set(begun, before)
        else settle(photo.id)
        draft.changed({ now: true })
        throw error
      }
      if (signal.aborted) return
      if (file === undefined) return changed({ now: true }) // It closed without an answer.
      if (file) {
        // If this fails, it is still not finished.
        const next = plain({ ...await prepareFile(file), ai: photo.ai }), same = item => item.id === photo.id, own = chosen.some(same)
        if (own) chosen = chosen.map(item => same(item) ? next : item)
        else without.add(photo.id)
        if (wish) wish = { photo: next }
        else if (!own) chosen = [next, ...chosen]
      }
      settle(photo.id)
      changed({ now: true })
    } catch (error) { if (!signal.aborted) report.show(error) }
  }
  let drawn = null
  function drawTiles() {
    const all = photos(), offer = !wish && chosen.length > 1, key = all.map(photo => photo.id).join() + offer + chosen.length
    if (key === drawn) return
    drawn = key
    tiles.dataset.count = all.length
    tiles.replaceChildren(...all.map((photo, index) => {
      const name = all.length > 1 ? 'photo ' + (index + 1) + ' of ' + all.length : 'the photo'
      const open = button('', () => edit(photo), 'open'), remove = button('', () => drop(photo), 'remove i-close')
      let frame
      if (photo.blob) {
        const image = element('img')
        frame = group('picture', image)
        frame.style.aspectRatio = photo.width + ' / ' + photo.height
        Object.assign(image, { src: urlOf(photo), alt: '' })
      } else frame = pictures.frame({ ...photo, ...(photo.look ? {} : { conversation }) }, '', { small: Boolean(photo.ai) }) // with a short mark
      // The AI calls the photos by the same numbers.
      if (!conversation && all.length > 1) frame.append(element('span', String(index + 1), 'notch big'))
      open.append(frame, element('span', COVER))
      open.setAttribute('aria-label', COVER + ' ' + name)
      remove.setAttribute('aria-label', 'Remove ' + name)
      // With one photo, the button above the words does it.
      const change = offer && chosen.includes(photo) && !photo.ai && button(OUTFIT, () => startWish(photo), 'quiet try')
      if (change && all.length > 1) change.setAttribute('aria-label', OUTFIT + ', ' + name)
      const tile = group('tile' + (chosen.includes(photo) ? ' new' : ''), open, remove, change)
      tile.style.setProperty('--ratio', photo.width / photo.height)
      return tile
    }))
  }
  file.addEventListener('change', () => {
    const files = [...file.files]
    file.value = ''
    if (!files.length) return
    void run(take, 'Preparing…', report, () => whilePreparing(async () => {
      if (chosen.length + files.length > MAX_PHOTOS) throw full()
      const wrong = []
      for (const item of files) {
        try { add([await prepareFile(item)]) }
        catch (error) { signal.throwIfAborted(); wrong.push(error) }
      }
      if (wrong.length) throw files.length === 1 ? wrong[0] : failure('PHOTO', wrong.length === 1 ? 'One photo could not be opened. The others are here.' : wrong.length + ' photos could not be opened.')
    })).then(refresh)
  })

  // What goes along and what it costs. One and the same question is shown, priced, sent and saved.
  const question = () => ({ id, text: text.value.trim(), photos: photos(), useAbout: usesAbout() })
  const build = item => prepare(app, { conversation, question: item.text || '…', photos: item.photos, earlier: earlier(), useAbout: item.useAbout, copies })
  function refresh() {
    if (signal.aborted || !store.get()) return
    drawTiles()
    const all = photos(), empty = !text.value.trim(), running = Boolean(conversation && replies.get(conversation)?.running)
    // In a conversation, only while something is being asked, to leave room for the replies.
    tiles.hidden = !all.length || Boolean(conversation) && !filled()
    const open = uncovered(), at = all.indexOf(open)
    undone.hidden = preparing > 0 || !open
    if (open) undoneWords.textContent = (at >= 0 && all.length > 1 ? 'Photo ' + (at + 1) + ' of ' + all.length : 'A photo') + ' is not fully covered or cropped yet.'
    const wishing = picture(), own = trying || Boolean(wish?.photo)
    box.classList.toggle('wishing', wishing)
    wishHead.hidden = tip.hidden = !wishing
    if (wishing) {
      wishName.textContent = nameOf(own)
      tip.textContent = own ? OWN_PHOTOS : IDEA_HINT
    }
    missing.hidden = !lost.size || !filled() || wishing
    text.setAttribute('aria-label', wishing ? 'Your wish' : 'Your question')
    text.maxLength = wishing ? MAX_WISH : MAX_QUESTION
    text.placeholder = wishing ? (own ? 'What to wear?' : 'What is it for?') : conversation ? 'Ask more' : 'Ask about an outfit'
    file.multiple = !trying
    if (!sending) {
      send.disabled = preparing > 0
      send.textContent = wishing ? 'Make picture' : 'Ask'
    }
    // From the tap until the question is saved, nothing in the box changes.
    // The arrow says “Ask”. A picture costs more, so its button has words.
    send.classList.toggle('words', wishing || sending)
    text.readOnly = wishHead.inert = about.box.disabled = sending
    tiles.inert = make.inert = take.disabled = place.disabled = corner.disabled = busy()
    // Typing must not move a button. In a conversation the box grows upward, so
    // what is above the words may go. On the first screen its place stays.
    const typed = conversation && !empty, last = earlier().at(-1)?.photos?.find(photo => photo.ai), noLooks = !Object.keys(store.get().looks).length
    // Each photo of several has this button itself.
    outfit.hidden = wishing || (chosen.length ? chosen.length > 1 || Boolean(chosen[0].ai) : typed || ownPhotos(earlier()).length > 1)
    idea.hidden = Boolean(wishing || chosen.length || typed)
    looks.hidden = Boolean(wish) || noLooks || !conversation && !chosen.length
    // A picture by AI has its own three buttons.
    make.hidden = running || last && !typed && !chosen.length && !trying || outfit.hidden && idea.hidden && looks.hidden
    ideas.hidden = typed || trying || !wish && !chosen.length
    ideas.inert = sending || !empty
    ideas.classList.toggle('held', !empty)
    if (!ideas.hidden) ideas.replaceChildren(...(wish ? EXAMPLES(wish.photo) : IDEAS[all.length > 1 ? 'many' : 'one']).map(idea => button(idea, () => { text.value = idea; changed(); text.focus() }, 'quiet')))
    start.hidden = place.hidden = Boolean(conversation || all.length || wish) // An idea takes no photo.
    corner.hidden = noLooks
    take.hidden = Boolean(wish) || !place.hidden // The large place does the same.
    place.textContent = preparing ? 'Preparing…' : 'Take or choose a photo'
    take.textContent = preparing ? 'Preparing…' : 'Add photo'
    // A camera is enough, except when the photo is the next step.
    take.classList.toggle('words', Boolean(conversation) && trying || preparing > 0 && place.hidden)
    take.classList.toggle('primary', Boolean(conversation) && trying)
    send.classList.toggle('primary', !trying && filled())
    // A choice about what is sent, so only with something to send, also a question
    // without a reply above. Never in the demo.
    const sends = filled() || !running && earlier().at(-1)?.role === 'user'
    about.row.hidden = Boolean(own || app.demo || !aboutMe(store.get()) || conversation && !sends)
    about.row.classList.toggle('held', !sends)
    about.box.checked = usesAbout()
    send.hidden = running
    stop.hidden = !running
    if (!running) stop.disabled = false
    if (!filled() && !clearNews.hidden) inform('')
    const off = hasKey === false
    // On the first screen its room is kept, or on a phone the place for the photo
    // makes room, so that no button moves.
    const told = app.demo && filled() // Nothing is sent from the demo, and it says so.
    line.hidden = off && !told || !filled() && Boolean(conversation)
    more.hidden = Boolean(app.demo)
    line.classList.toggle('held', !filled())
    addKey.hidden = !off || Boolean(panel || app.demo)
    clearTimeout(timer)
    turns++ // An estimate that is on its way is for what was here before.
    if (off || !filled()) cost.textContent = told ? 'Nothing goes to OpenAI in the demo.' : ''
    else timer = setTimeout(estimate, estimated === null ? 0 : 400)
  }
  // A key can be removed in Settings, in another tab or on another device.
  function lookForKey() {
    readKey(app).then(key => {
      if (signal.aborted || hasKey === Boolean(key)) return
      hasKey = Boolean(key)
      estimated = null
      refresh()
    }, () => {})
  }
  async function estimate() {
    const turn = ++turns
    if (wish) { cost.textContent = ['Goes to OpenAI', costOf(wish.photo, text.value, aboutFor(store, wish.photo, usesAbout()))].filter(Boolean).join(' · '); return }
    try {
      const { usual } = (await build(question())).estimate
      if (turn !== turns || signal.aborted) return
      estimated = usual
      cost.textContent = 'Goes to OpenAI · about ' + moneyText(usual)
    } catch (error) {
      if (turn !== turns || signal.aborted) return
      const gone = again().find(photo => photo.id === error.photo)
      // It was asked about on another device. The question works without it.
      if (gone) { lost.add(gone.id); refresh() }
      else cost.textContent = 'Goes to OpenAI'
    }
  }
  about.box.addEventListener('change', async () => {
    const value = about.box.checked
    if (conversation) {
      aboutNow = value
      // If this cannot be saved, the choice still counts here.
      try { await store.update((journal, clock) => setUseAbout(journal, clock, conversation, value)); if (aboutNow === value) aboutNow = null }
      catch (error) { if (!signal.aborted) report.show(error) }
    } else { useAbout = value; draft.changed({ now: true }) }
    refresh()
  })

  // Sending
  function askForKey(options, next) {
    closePanel()
    panel = keyPanel(app, { ...options, wish: Boolean(wish), next: () => { closePanel(); next() }, cancel: () => { closePanel(); text.focus() } })
    box.after(panel.node)
    refresh()
    panel.focus()
  }
  function closePanel() {
    if (!panel) return
    panel.node.remove()
    panel = null
    lookForKey()
    refresh()
  }
  // Everything between the tap and the request. review() shows what goes out and
  // resolves to what is needed for it, or null. The key is read after that,
  // because it can be removed meanwhile. Resolves to {…, key}, or null if the
  // person has to do something first. next: what to do after that.
  async function permission(review, next) {
    await allCovered()
    if (navigator.onLine === false) throw failure('OFFLINE_HERE', 'You are offline. Nothing was sent, and what you wrote stays here.')
    if (!await readKey(app)) { askForKey({}, next); return null }
    closePanel()
    const allowed = await review()
    signal.throwIfAborted()
    if (!allowed) return null
    // A cover can have begun meanwhile.
    await allCovered()
    const key = await readKey(app)
    if (key) return { ...allowed, key }
    askForKey({}, next)
    return null
  }
  const questionAllowed = (make, next) => permission(async () => {
    const request = await make()
    if (preference(store.get(), 'askBeforeSending')) {
      const { send, askAgain } = await reviewRequest(request, { confirm: true, signal })
      signal.throwIfAborted()
      if (!send) return null
      if (!askAgain) await store.update((journal, clock) => setPreference(journal, clock, 'askBeforeSending', false))
    }
    return { request }
  }, next)
  // What is shown, priced and sent is one and the same. Resolves to {copy, about, key}.
  const pictureAllowed = (photo, words, next) => permission(async () => {
    const about = aboutFor(store, photo, usesAbout())
    checkWish(photo, words)
    const copy = await copyOf(app, photo, conversation)
    signal.throwIfAborted()
    return await agree(app, { photo, copy, wish: words, about }) ? { copy, about } : null
  }, next)
  // Only to find a wish or an About Me that cannot be sent.
  const checkWish = (photo, words) => { buildInspiration({ wish: words, about: aboutFor(store, photo, usesAbout()) }) }

  async function submitNow() {
    if (busy()) return
    await run(send, 'Preparing…', report, async () => {
      sending = true
      refresh()
      try { await (uncovered() ? notCovered() : trying ? noPhoto() : wish ? sendWish() : sendQuestion()) } finally { sending = false }
    })
    if (signal.aborted || !store.get()) return
    checkOtherTab()
    refresh()
  }
  // Also asks the draft, because the cover can have begun in another tab.
  async function allCovered() {
    learn((await draft.editing()).filter(item => attached(item.photo)))
    signal.throwIfAborted()
    refresh()
    if (uncovered()) notCovered()
  }
  function notCovered() { finish.focus(); throw failure('PHOTO', 'First finish covering or cropping the photo, or use the original.') }
  function noPhoto() { picker().focus(); throw failure('PHOTO', 'First add a photo of yourself.') }
  const isRunning = () => Boolean(conversation && replies.get(conversation)?.running)
  async function sendQuestion() {
    const item = question()
    if (!item.text) { text.focus(); throw failure('QUESTION', 'Write a question first.') }
    if (isRunning()) return
    const allowed = await questionAllowed(() => build(item), submitNow)
    if (allowed) await deliver(item, place => startReply(app, place, item.id, allowed.request, allowed.key))
  }
  async function sendWish() {
    const item = question(), { photo } = wish
    try { checkWish(photo, item.text) } catch (error) { if (!/ABOUT/.test(error.code)) text.focus(); throw error }
    if (isRunning()) return
    const allowed = await pictureAllowed(photo, item.text, submitNow)
    if (allowed) await deliver({ ...item, model: WISH }, place => startPicture(app, place, item.id, { wish: item.text, photo, copy: allowed.copy, about: allowed.about }, allowed.key))
  }
  // Saves the question, then begins.
  async function deliver({ useAbout, ...item }, begin) {
    if (uncovered()) notCovered()
    // “Ask again” above can have started meanwhile.
    if (isRunning()) throw failure('BUSY', 'Another reply is still on its way. Your question stays here.')
    const place = conversation ?? newId(), release = hold('Wait for the question to be saved.')
    try {
      await draft.finish(async extras => {
        await store.update((journal, clock) => {
          if (sentAs(journal, item.id)) throw failure('SENT', 'This question was already sent in another tab.')
          addMessage(journal, clock, place, { role: 'user', ...item }, conversation ? undefined : { useAbout })
        }, { chatPhotos: item.photos.filter(photo => photo.blob).map(({ id, blob }) => ({ conversation: place, id, blob })), ...extras })
        begin(place)
        // Photos that were chosen for a question stay for that question.
        empty(wish ? chosen.filter(photo => photo.id !== wish.photo?.id) : [])
        if (filled()) draft.changed()
      })
    } finally { release() }
    if (signal.aborted) return // The reply goes on without this screen.
    watch()
    void navigator.storage?.persist?.().catch(() => {})
    refresh()
    await sent(place)
  }
  // The box for the next question. After a wish, the question that waited comes back.
  function empty(photos = []) {
    id = newId()
    text.value = ''
    setWish(null)
    other = ''
    unfinished.clear()
    chosen = photos
    without.clear()
    lost.clear()
    for (const url of urls.values()) URL.revokeObjectURL(url)
    urls.clear()
    drawn = null
    inform('')
  }
  // Two tabs can hold the same unfinished question. Once one of them sends it,
  // it is finished here too. Other words or photos stay, as a new question.
  function checkOtherTab() {
    const message = !sending && sentAs(store.get(), id)
    if (!message) return
    const ids = photos().map(photo => photo.id).join(), same = message === true || message.text === text.value.trim() && (message.photos ?? []).map(photo => photo.id).join() === ids
    if (same) empty()
    else id = newId()
    changed({ now: true })
    inform(same ? 'This question was sent in another tab.' : 'Your question was also sent in another tab. What you have here is a new one.')
  }

  // Photos that were taken out or covered stay out.
  function clear() {
    for (const photo of held()) settle(photo.id)
    setWish(null)
    text.value = other = ''
    chosen = []
    drawn = null
    changed({ now: true })
    text.focus()
  }
  // The words, their photo button and the arrow stay together at the bottom. What
  // comes and goes is above them, so they do not move.
  send.classList.add('i-send')
  const write = group('write', take, text, send, stop), below = [report.node, ideas, line, addKey, about.row, make, write]
  const box = form(submitNow, wishHead, tiles, tip, missing, ...(conversation ? [] : [start]), file, ...(conversation ? below : [group('dock', ...below)]))
  box.classList.add('composer')
  text.addEventListener('input', () => changed())
  text.addEventListener('keydown', event => {
    // On a phone Enter makes a new line. isComposing: Enter can also finish a word in Chinese.
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229 || !matchMedia('(pointer: fine)').matches) return
    event.preventDefault()
    if (!event.repeat) box.requestSubmit()
  })
  store.subscribe(source => { if (source === 'tab') checkOtherTab(); lookForKey(); refresh() }, signal)
  replies.subscribe(id => { if (id === conversation) refresh() }, signal)

  const ready = draft.load().then(own => {
    if (!own || signal.aborted) return
    learn(own.editing ?? [])
    if (filled() || picture()) return refresh()
    const all = new Map([...own.photos, ...own.saved].map(photo => [photo.id, photo]))
    id = own.id
    text.value = own.text
    chosen = own.order.map(photo => all.get(photo)).filter(Boolean).map(plain)
    if (Object.hasOwn(own, 'wish')) wish = own.wish && !all.has(own.wish) ? null : { photo: all.get(own.wish) ?? null }
    trying = Boolean(own.trying || own.wish && !wish)
    other = own.other ?? ''
    const cancelled = app.params.cancelled === id && picture()
    if (cancelled) setWish(null)
    for (const photo of own.without) without.add(photo)
    useAbout = own.useAbout // for a new conversation, also if it is only kept here
    if (cancelled) draft.changed({ now: true })
    if (filled()) {
      // An idea without words is only an open panel.
      if (own.back && (text.value.trim() || photos().length)) inform('Unfinished question', { clear: true })
      watch()
    }
    refresh()
  }, () => {})
  refresh()
  lookForKey()
  return {
    node: group('compose', notice, undone, box),
    ready, add, tryOn, another, askAbout, keepOn: () => draft.resume(), questionAllowed, pictureAllowed, askForKey, report, copies, wishFor,
    get filled() { return filled() || busy() },
    // A question that is taken back from the conversation, with exactly its own
    // photos. others: IDs of all other photos of the conversation. gone: IDs of
    // photos that are not on this device.
    async fill(question, photos, { isWish, others, gone }) {
      if (!isWish) text.value = question
      chosen = isWish ? [] : photos.map(plain)
      for (const photo of others) without.add(photo)
      for (const photo of gone) lost.add(photo)
      if (isWish) {
        startWish(photos[0] ? plain(photos[0]) : null)
        text.value = question
        changed({ now: true })
      } else { changed({ now: true }); text.focus() }
      return flush()
    },
  }
}
