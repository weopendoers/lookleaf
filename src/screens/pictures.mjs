// Shows photos of looks and of chat messages. A photo is decrypted when it
// comes near the screen and let go when it leaves, so a long journal does not
// fill the memory. Lists show small copies.
import { AI_LABEL } from '../ai/pictures.mjs'
import { smallCopy } from '../photo.mjs'

export function createPictures({ vault, store, signal }) {
  const shown = new Map() // image: {id, small, look, conversation, near, loading, url}
  function clear(image) {
    const item = shown.get(image)
    if (item?.url) URL.revokeObjectURL(item.url)
    if (item) item.url = null
    image.removeAttribute('src')
  }
  // A message keeps the reference to a look that was deleted since.
  const lookIsGone = ({ id, look, conversation }) => Boolean(conversation && look && !store.get()?.looks[look]?.photos[id])
  function setMissing(image, item) {
    const frame = image.parentElement
    if (!frame) return
    frame.dataset.missing = lookIsGone(item) ? 'This look was deleted' : item.conversation && !item.look ? 'This photo is not on this device' : 'Photo not on this device yet'
    frame.classList.add('missing')
  }
  // Make missing small copies one at a time, because each one opens a full photo.
  let making = Promise.resolve()
  async function smallPhoto(item) {
    const kept = await vault.smallPhoto(item.id)
    if (kept) return kept
    const made = making.then(async () => {
      if (signal.aborted || !item.near) return undefined // It left the screen while it waited.
      const full = await vault.photo(item.id)
      if (!full) return null
      const small = await smallCopy(full)
      await vault.keepSmallPhoto(item.id, small).catch(() => {}) // Without room it is made again next time.
      return small
    })
    making = made.catch(() => {})
    return made
  }
  async function read(item) {
    if (lookIsGone(item)) return null
    if (item.conversation && !item.look) return vault.chatPhoto(item.conversation, item.id)
    return item.small ? smallPhoto(item) : vault.photo(item.id)
  }
  async function load(image) {
    const item = shown.get(image)
    if (!item || item.url || item.loading) return
    item.loading = true
    let blob
    try {
      blob = await read(item)
      if (signal.aborted || !item.near || blob === undefined) return
      if (!blob) return setMissing(image, item)
      image.parentElement?.classList.remove('missing')
      image.src = item.url = URL.createObjectURL(blob)
    } catch { blob = null; if (!signal.aborted) setMissing(image, item) }
    finally { item.loading = false }
    // It came back just after its turn was skipped.
    if (blob === undefined && item.near && !signal.aborted) void load(image)
  }
  const observer = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      shown.get(target).near = isIntersecting
      if (isIntersecting) void load(target)
      else clear(target)
    }
  }, { rootMargin: '600px' })
  store.subscribe(() => { for (const [image, item] of shown) if (lookIsGone(item)) { clear(image); setMissing(image, item) } }, signal)
  signal.addEventListener('abort', () => {
    observer.disconnect()
    for (const image of shown.keys()) clear(image)
    shown.clear()
  }, { once: true })
  return {
    // A framed picture that keeps its shape while it loads. For a photo of a
    // message, add the conversation: frame({ ...photo, conversation }, alt).
    // A picture made or changed by AI carries a mark.
    // small is for lists, where many photos are on screen at once.
    frame({ id, width, height, look, conversation, ai }, alt, { small = false } = {}) {
      const frame = document.createElement('div'), image = document.createElement('img')
      frame.className = 'picture'
      frame.style.aspectRatio = width + ' / ' + height
      image.alt = alt
      image.decoding = 'async'
      frame.append(image)
      if (ai) {
        const mark = document.createElement('span')
        mark.className = 'notch top end accent' + (small ? ' small' : '')
        mark.textContent = small ? 'AI' : AI_LABEL
        frame.append(mark)
      }
      shown.set(image, { id, small, look, conversation })
      observer.observe(image)
      return frame
    },
    // Try missing photos again, for example after sync.
    retry() { for (const [image, item] of shown) if (item.near && !item.url) void load(image) },
  }
}
