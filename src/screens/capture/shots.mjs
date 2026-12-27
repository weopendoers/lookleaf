// The photos of a look that is being added or edited: take, choose and remove.
import { LIMITS } from '../../journal/model.mjs'
import { preference, today } from '../../journal/edit.mjs'
import { photoDay, preparePhoto, smallCopy } from '../../photo.mjs'
import { button, element, group, input } from '../../ui.mjs'
import { hasCamera, takePhoto } from './camera.mjs'

// The small copies for the calendar, made right after saving. Without them the day
// would stay empty until the first one is made. It can wait or fail unnoticed.
export async function keepSmall({ vault }, photos) {
  for (const { id, blob } of photos) await smallCopy(blob).then(small => vault.keepSmallPhoto(id, small)).catch(() => {})
}

// changed() runs after every change by the person. busy(true) runs while photos
// are prepared. removed(id) names a photo taken out. frame(photo) draws a photo
// that is saved already. detail(photo) returns what stands next to a new photo.
// tip is shown before the first photo. full() says why no more photos fit. A new photo gets `day`: the day it was
// taken, or null if the file does not say.
export function createShots({ store, signal, hold }, { report, changed, busy = () => {}, removed = () => {}, frame, detail = () => null, tip = '', full = () => 'A look can hold ' + LIMITS.photosPerLook + ' photos.' }) {
  const file = input('file', { accept: 'image/*', multiple: true, hidden: true }), strip = group('shots'), status = element('p', '', 'hint')
  const max = LIMITS.photosPerLook, drawn = new Map()
  let photos = [], working = false, adding = false
  file.setAttribute('aria-label', 'Photo')
  file.addEventListener('change', () => {
    const files = [...file.files]
    file.value = '' // The same file can be chosen again.
    if (files.length) void add(files)
  })
  status.setAttribute('role', 'status')

  const choose = button('Choose photos', () => file.click(), 'i-plus')
  const take = button('Take a photo', async () => {
    report.clear()
    try {
      const picture = await takePhoto(signal)
      if (picture) await add([picture], today())
    } catch (error) { report.show(error); choose.focus() }
  }, 'i-camera')
  // Once there is a photo, one button leads to the two ways to add another.
  const another = button('Add another photo', () => {
    if (!hasCamera()) return file.click()
    adding = true
    draw()
    take.focus()
  }, 'quiet i-plus')
  const advice = element('p', tip, 'hint tip'), more = group('more', another, take, choose, advice, file, status), node = group('photo-set', strip, more)

  function draw() {
    const nodes = photos.map((photo, i) => {
      let item = drawn.get(photo.id)
      if (!item) {
        const shot = group('shot'), url = photo.blob && URL.createObjectURL(photo.blob)
        const picture = photo.blob ? group('picture', element('img')) : frame(photo)
        picture.style.aspectRatio = photo.width + ' / ' + photo.height
        shot.style.setProperty('--ratio', photo.width / photo.height)
        if (url) picture.firstChild.src = url
        const more = detail(photo), order = element('span', '', 'order notch')
        order.ariaHidden = 'true' // The picture and its button say it.
        picture.append(order, button('', () => remove(photo.id), 'remove notch top end i-close'))
        shot.append(picture, ...(more ? [more] : []))
        drawn.set(photo.id, item = { node: shot, url })
      }
      const name = photos.length === 1 ? 'The photo you chose' : 'Photo ' + (i + 1) + ' of ' + photos.length
      item.node.querySelector('img').alt = photo.blob ? name : 'Photo ' + (i + 1)
      item.node.querySelector('.order').textContent = photos.length === 1 ? '' : i + 1
      item.node.querySelector('.remove').setAttribute('aria-label', photos.length === 1 ? 'Remove photo' : 'Remove photo ' + (i + 1))
      return item.node
    })
    for (const [id, { url }] of drawn) if (!photos.some(photo => photo.id === id)) { if (url) URL.revokeObjectURL(url); drawn.delete(id) }
    more.hidden = photos.length >= max && !working
    strip.hidden = !photos.length
    advice.hidden = !tip || working || photos.length > 0
    node.classList.toggle('alone', !photos.length)
    node.classList.toggle('several', photos.length > 1)
    another.hidden = !photos.length || adding
    take.hidden = !hasCamera() || !another.hidden
    choose.hidden = !another.hidden
    // The main button until there is a photo. Then saving is.
    const main = hasCamera() ? take : choose
    for (const control of [take, choose]) {
      control.classList.toggle('primary', !photos.length && control === main)
      control.classList.toggle('quiet', photos.length > 0)
    }
    for (const old of [...strip.children]) if (!nodes.includes(old)) old.remove()
    // Only what is new moves, so the focus stays.
    nodes.forEach((shot, i) => { if (strip.children[i] !== shot) strip.insertBefore(shot, strip.children[i] ?? null) })
  }
  function remove(id) {
    if (working) return
    const at = photos.findIndex(photo => photo.id === id)
    photos = photos.filter(photo => photo.id !== id)
    removed(id)
    draw()
    ;(strip.querySelectorAll('.remove')[at] ?? (hasCamera() ? take : choose)).focus()
    changed()
  }

  async function add(files, known) {
    if (working) return
    const release = hold('Wait for the photo.'), room = max - photos.length, chosen = files.slice(0, room), wrong = []
    working = true
    another.disabled = take.disabled = choose.disabled = true
    busy(true)
    report.clear()
    try {
      for (const [i, item] of chosen.entries()) {
        status.textContent = chosen.length === 1 ? 'Preparing photo…' : 'Preparing photo ' + (i + 1) + ' of ' + chosen.length + '…'
        try {
          const [photo, day] = await Promise.all([preparePhoto(item, preference(store.get(), 'clarity'), signal), known ?? photoDay(item, today()).catch(() => null)])
          signal.throwIfAborted()
          photos = [...photos, { ...photo, day }]
          draw()
          changed()
        } catch (error) { if (signal.aborted) return; wrong.push(error) }
      }
      const left = files.length - chosen.length
      if (wrong.length) report.show(files.length === 1 ? wrong[0] : wrong.length === 1 ? 'One photo could not be opened. The others are here.' : wrong.length + ' photos could not be opened.')
      else if (left) report.show(full() + ' ' + (left === 1 ? 'One was' : left + ' were') + ' left out.')
    } finally {
      release()
      working = another.disabled = take.disabled = choose.disabled = false
      status.textContent = ''
      busy(false)
      if (signal.aborted) return
      const here = [take, choose].includes(document.activeElement)
      if (photos.length) adding = false
      draw()
      if (here && !another.hidden) another.focus()
    }
  }

  signal.addEventListener('abort', () => { for (const { url } of drawn.values()) if (url) URL.revokeObjectURL(url) }, { once: true })
  draw()
  return { node, focus: () => [take, choose, another].find(control => !control.hidden).focus(),
    get photos() { return photos },
    get preparing() { return working },
    set photos(next) { photos = next; draw() },
    // The days on which the new photos were taken, in order.
    days: () => [...new Set(photos.map(photo => photo.day).filter(Boolean))] }
}
