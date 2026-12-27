// Crop a photo or cover parts of it before it is sent.
import { ask, button, element, group, problem, run } from '../../ui.mjs'
import { failure } from '../../journal/model.mjs'
import { UNTOUCHED, boxBetween, cover, cropTo, draw, nudge } from './crop.mjs'

// What a drawn box does. It happens as soon as the box is drawn, so nobody can
// take a box for a cover that is not there yet.
const TOOLS = {
  cover: { name: 'Cover', other: 'crop', apply: cover, how: 'Drag over what to hide.' },
  crop: { name: 'Crop', other: 'cover', apply: cropTo, how: 'Drag around the part to keep.' },
}

// Resolves to a changed JPEG, to null if the photo stays as it was, or to
// undefined if it closed without an answer, as a browser can do after several
// Escapes or Backs. kept: steps from an earlier time that was not finished.
// changed(steps) runs after each change, so that they can be kept. look: the
// photo belongs to one in the Journal.
export async function editPhoto(blob, signal, { kept = [], changed: keep = () => {}, look } = {}) {
  let picture
  try { picture = await createImageBitmap(blob) } catch { throw failure('PHOTO', 'This photo cannot be opened.') }
  if (signal.aborted) { picture.close(); return null }
  return new Promise(resolve => {
    const dialog = element('dialog', '', 'photo-editor'), canvas = element('canvas'), mark = element('div', '', 'selection'), report = problem()
    const steps = [UNTOUCHED, ...kept.slice(1)], stage = group('stage', canvas, mark), room = group('room', stage), title = element('h2'), how = element('p', '', 'hint'), state = element('p', '', 'unseen') // The photo shows it.
    let tool = 'cover', box = null, start = null, result
    state.setAttribute('role', 'status')
    dialog.setAttribute('aria-label', 'Cover or crop')
    canvas.tabIndex = 0
    canvas.setAttribute('role', 'img')
    canvas.setAttribute('aria-label', 'The photo. Arrow keys show a box and move it, Shift and arrow keys change its size, Enter uses it.')
    // Covering is what most people come for. The other tool is one tap away.
    const other = button('', () => {
      use() // A box that is still open was drawn for this tool.
      tool = TOOLS[tool].other
      showTool()
      canvas.focus()
    }, 'quiet other')
    const undo = button('Undo', () => { if (!box) steps.pop(); show(); tell(); if (undo.disabled) canvas.focus() }, 'quiet')
    const done = button('Done', () => run(done, 'Preparing…', report, async () => {
      use() // A box from the keyboard that is still open counts too.
      let made = null
      if (steps.length > 1) {
        draw(canvas, picture, steps.at(-1))
        made = await new Promise((ok, no) => canvas.toBlob(file => file ? ok(file) : no(failure('PHOTO', 'This photo could not be changed.')), 'image/jpeg', 0.95))
      }
      result = made
      dialog.close()
    }), 'primary')

    function showTool() {
      title.textContent = TOOLS[tool].name
      how.textContent = TOOLS[tool].how
      other.textContent = TOOLS[TOOLS[tool].other].name + ' instead'
    }
    // Cover or crop with the box that is drawn, if there is one.
    function use() {
      if (!box) return
      steps.push(TOOLS[tool].apply(steps.at(-1), box))
      show()
      tell()
    }
    const tell = () => keep(box ? [...steps, TOOLS[tool].apply(steps.at(-1), box)] : [...steps])
    const changed = () => steps.length > 1 || Boolean(box)
    // Leaving would uncover what is covered.
    async function leave() {
      if (!changed() || await ask({ title: 'Leave the photo as it was?', text: 'What you covered or cropped here is lost.', confirm: 'Leave it as it was', cancel: 'Go on', danger: true }, signal)) { result = null; dialog.close() }
    }
    function select(next) {
      box = next
      undo.disabled = !changed()
      mark.hidden = !box
      if (box) Object.assign(mark.style, Object.fromEntries([['left', 'x'], ['top', 'y'], ['width', 'width'], ['height', 'height']].map(([css, name]) => [css, box[name] * 100 + '%'])))
    }
    function show() {
      draw(canvas, picture, steps.at(-1), 1400)
      stage.style.setProperty('--shape', canvas.width / canvas.height)
      select(null)
      state.textContent = progress()
      report.clear()
    }
    function progress() {
      const { covers, crop } = steps.at(-1), cropped = crop.width < 1 || crop.height < 1
      return [covers.length && (covers.length === 1 ? 'One part is covered.' : covers.length + ' parts are covered.'), cropped && 'The photo is cropped.'].filter(Boolean).join(' ') || 'Nothing is covered yet.'
    }
    const point = event => { const area = canvas.getBoundingClientRect(); return { x: (event.clientX - area.left) / area.width, y: (event.clientY - area.top) / area.height } }
    stage.addEventListener('pointerdown', event => {
      if (event.button || start) return
      use()
      start = { ...point(event), id: event.pointerId }
      stage.setPointerCapture(event.pointerId)
    })
    stage.addEventListener('pointermove', event => { if (start?.id === event.pointerId) select(boxBetween(start, point(event))) })
    for (const name of ['pointerup', 'pointercancel']) stage.addEventListener(name, event => {
      if (start?.id !== event.pointerId) return
      start = null
      if (box) use()
      else report.show('Too small. Drag a larger box.')
    })
    canvas.addEventListener('keydown', event => {
      if (event.key === 'Enter' && box) { event.preventDefault(); return use() }
      if (!event.key.startsWith('Arrow')) return
      event.preventDefault()
      select(box ? nudge(box, event.key, event.shiftKey) : { x: 0.25, y: 0.25, width: 0.5, height: 0.5 })
      tell()
    })
    dialog.addEventListener('cancel', event => { if (changed()) { event.preventDefault(); void leave() } else result = null })
    dialog.addEventListener('close', () => { dialog.remove(); picture.close(); canvas.width = canvas.height = 0; resolve(signal.aborted ? undefined : result) })
    signal.addEventListener('abort', () => dialog.close(), { once: true })
    dialog.append(group('row between', title, undo), how, room, state, report.node, group('row', done, button('Cancel', leave), other), ...(look ? [element('p', 'Your Journal keeps the original.', 'hint')] : []))
    document.body.append(dialog)
    showTool()
    show()
    dialog.showModal()
    canvas.focus()
  })
}
