// Locks the journal after a time without use. It waits while something runs
// that must not be cut off, such as a save.

// lock is called with the time of the last use, which can be long ago if the
// device slept.
// setting: () => minutes, or null for never. It is asked every time, because it
// can change in another tab or on another device. Call check() when it did.
export function createIdle({ setting, lock, held, signal, now = Date.now }) {
  let last = now(), timer
  const left = () => { const minutes = setting(); return minutes === null ? Infinity : last + minutes * 60_000 - now() }
  function check() {
    clearTimeout(timer)
    if (signal.aborted) return
    if (held()) last = now()
    const rest = left()
    if (rest <= 0) return lock(last)
    timer = setTimeout(check, Math.min(rest, 15_000))
  }
  const used = () => { if (left() > 0) last = now(); else check() }
  for (const name of ['pointerdown', 'keydown', 'scroll', 'input']) addEventListener(name, used, { signal, capture: true, passive: true })
  // Timers sleep in the background, so look again as soon as the page is back.
  document.addEventListener('visibilitychange', check, { signal })
  signal.addEventListener('abort', () => clearTimeout(timer), { once: true })
  check()
  return { check, remaining: left }
}
