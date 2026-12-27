// A phone keyboard covers the lower part of the page without telling CSS. This
// keeps its height in --keyboard and marks the page while it is open.
export function watchKeyboard(signal) {
  const view = globalThis.visualViewport, page = document.documentElement
  if (!view) return
  function place() {
    const height = page.clientHeight, open = height - view.height * view.scale > 120
    page.classList.toggle('keyboard', open)
    page.style.setProperty('--keyboard', (open ? Math.max(0, Math.round(height - view.height - view.offsetTop)) : 0) + 'px')
  }
  view.addEventListener('resize', place, { signal })
  view.addEventListener('scroll', place, { signal })
  signal.addEventListener('abort', () => { page.classList.remove('keyboard'); page.style.removeProperty('--keyboard') }, { once: true })
  place()
}
