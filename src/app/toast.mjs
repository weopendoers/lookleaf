// A short message. It disappears on the next screen unless keep is set.
import { write } from '../ui.mjs'

// A title may be covered for a moment, a control not.
const GAP = 8, SCREEN = '#bar, #demo, #update, #tabs, main :is(button, a, input, textarea)'
// What people press most stands at the bottom of these screens. Some of it can
// be scrolled up, where it is not the foot.
const FOOT = '#tabs, main :is(.acts, .add-bar, .dock, .ask-more, .actions)'

// The lowest place above the foot where the message covers no control. Between
// photos that fill the screen there is none. Then it lies right above the foot.
export function freeTop({ width, height }, { left, foot, taken }) {
  const lowest = foot - height - GAP
  const free = top => taken.every(box => box.right <= left || box.left >= left + width || box.bottom <= top || box.top >= top + height)
  for (let top = lowest; top >= 0; top -= 2) if (free(top)) return top
  return Math.max(0, lowest)
}

export function createToast(node) {
  let timer, kept = false
  // Only a phone uses it. See style.css.
  function place() {
    const boxes = names => [...document.querySelectorAll(names)].map(item => item.getBoundingClientRect())
      .filter(box => box.height && box.bottom > 0 && box.top < innerHeight)
    const { left, width, height } = node.getBoundingClientRect()
    node.style.setProperty('--at', freeTop({ width, height }, { left, foot: Math.min(innerHeight, ...boxes(FOOT).map(box => box.top).filter(top => top > innerHeight / 2)), taken: boxes(SCREEN) }) + 'px')
  }
  // A screen can still be filling when the message comes.
  new ResizeObserver(() => { if (node.textContent) place() }).observe(document.getElementById('main'))
  function hush() { clearTimeout(timer); kept = false; node.textContent = '' }
  return { hush,
    say(text, { keep = false } = {}) {
      hush()
      kept = keep
      write(node, text)
      place()
      timer = setTimeout(hush, keep ? 20_000 : 5000)
    },
    // The next screen is there.
    moved() { if (kept) place(); else hush() } }
}
