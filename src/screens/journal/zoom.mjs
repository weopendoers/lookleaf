// One photo on the whole screen. A tap makes it larger, and scrolling moves it.
import { button, group } from '../../ui.mjs'
import { sheet } from './browse.mjs'

const LARGE = 2.5
export function zoom(photo, alt, pictures, signal) {
  const node = sheet(alt, 'zoom', signal), frame = pictures.frame(photo, alt), area = group('area', frame), scope = new AbortController()
  let large = false
  area.tabIndex = 0
  area.setAttribute('role', 'group')
  area.setAttribute('aria-label', 'Photo. Scroll to move it.')
  // Fit the photo, then multiply. x and y say which part stays in view, from 0 to 1.
  function size(x = 0.5, y = 0.5) {
    const fit = Math.min(innerWidth, innerHeight * photo.width / photo.height)
    frame.style.width = fit * (large ? LARGE : 1) + 'px'
    area.classList.toggle('large', large)
    toggle.textContent = large ? 'Zoom out' : 'Zoom in'
    area.scrollTo(frame.offsetWidth * x - innerWidth / 2, frame.offsetHeight * y - innerHeight / 2)
  }
  const toggle = button('Zoom in', () => { large = !large; size() })
  frame.addEventListener('click', event => {
    const box = frame.getBoundingClientRect()
    large = !large
    size((event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height)
  })
  addEventListener('resize', () => size(), { signal: AbortSignal.any([signal, scope.signal]) })
  node.addEventListener('close', () => scope.abort(), { once: true })
  node.append(area, group('row', toggle, button('Close', () => node.close())))
  document.body.append(node)
  node.showModal()
  size()
  toggle.focus()
}
