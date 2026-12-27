// Shows one screen at a time and keeps the browser's Back working.
//
// A screen is {title, tab, mount(root, app)}. mount fills root. Everything it
// starts must stop when app.signal aborts, which happens when it is left.
// demo: the screens belong to the demo. Their history entries never open a
// screen of a real journal, and the other way around. left() runs when the
// person goes back to before the demo.
export function createRouter({ routes, home, main, context, shown, signal, demo = false, left }) {
  let current, scope, guard, unsaved, skip = false
  const own = demo ? { demo } : {}
  const read = () => {
    const place = history.state?.place
    return place && Object.hasOwn(routes, place.name) && Boolean(place.demo) === demo ? place : null
  }

  // While the browser is on its way back to this screen, its entry cannot be
  // changed yet. popped() does it then.
  const write = () => { if (read()?.index === current.index) history.replaceState({ place: current }, '') }

  function show(place) {
    scope?.abort()
    scope = new AbortController()
    guard = null
    current = place
    const route = routes[place.name], root = document.createElement('div')
    root.className = 'screen'
    main.replaceChildren(root)
    document.title = route.title + ' · Lookleaf'
    route.mount(root, { ...context, params: place.params, signal: AbortSignal.any([signal, scope.signal]),
      // Ask before leaving, for example while a note is not saved. check
      // returns whether to leave. Use null when there is nothing to lose. A
      // refresh also asks, unless unload() says that the work is saved as a draft.
      guard(check, { unload = () => true } = {}) { guard = check; unsaved = unload },
      // Other params for this screen from now on, for a refresh or Back. It stays as it is.
      setParams(params) { if (current === place) { current = place = { ...place, params }; write() } } })
    shown(place, route)
    scrollTo(0, 0)
    // Screen readers start at the new heading. It shows no focus ring.
    const heading = root.querySelector('h1')
    if (heading) { heading.tabIndex = -1; heading.focus({ preventScroll: true }) }
  }
  const mayLeave = async () => !guard || await guard()

  async function go(name, params = {}, { replace = false } = {}) {
    if (!await mayLeave() || signal.aborted) return
    const index = (current?.index ?? 0) + (replace ? 0 : 1), place = { name, params, index, ...own }
    history[replace ? 'replaceState' : 'pushState']({ place }, '')
    show(place)
  }
  async function popped() {
    if (skip) { skip = false; write(); return }
    const place = read() ?? (left ? { index: -1 } : null)
    if (!place) return
    const stay = () => { skip = true; history.go(current.index - place.index) }
    const dialog = document.querySelector('dialog[open]')
    if (dialog) { stay(); dialog.close(); return }
    if (guard) {
      const check = guard
      stay()
      if (await check() && !signal.aborted) { guard = null; history.go(place.index - current.index) }
      return
    }
    if (place.index < 0) return left()
    show(place)
  }
  addEventListener('popstate', popped, { signal })
  addEventListener('beforeunload', event => { if (guard && unsaved()) event.preventDefault() }, { signal })
  signal.addEventListener('abort', () => scope?.abort(), { once: true })

  return {
    go,
    // Back to the screen before, or to a fallback if this is the first one.
    back(name = 'journal') { if (current.index > 0) history.back(); else void go(name, {}, { replace: true }) },
    start(name) {
      const place = (name ? null : read()) ?? { name: name ?? home, params: {}, index: read()?.index ?? 0, ...own }
      history.replaceState({ place }, '')
      show(place)
    },
  }
}
