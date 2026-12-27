// Replies that AI is still writing. They belong to the open journal and not to
// a screen, so a reply that was paid for goes on while the person looks at
// something else. It ends when it is done, on stop(), and when the journal
// closes. Nothing here knows about AI or about how a conversation is saved.
const HOLD = 5 * 60_000

// signal: ends when the journal closes. hold: see app.mjs.
export function createReplies({ signal, hold, limit = HOLD }) {
  const replies = new Map() // conversation: {text, running, problem, stop}
  const listeners = new Set()
  const tell = conversation => { for (const listener of [...listeners]) listener(conversation) }

  return {
    // {text, running, problem}, or null. problem is what went wrong, for the
    // next time someone looks, until forget() or another start().
    get(conversation) {
      const item = replies.get(conversation)
      return item ? { text: item.text, running: item.running, problem: item.problem } : null
    },
    // work({signal, show}) sends the request, calls show(text) with the whole
    // text so far, and saves the reply itself. A rejection becomes problem.
    // Returns false if this conversation is already waiting for a reply.
    start(conversation, work) {
      if (signal.aborted || replies.get(conversation)?.running) return false
      const stop = new AbortController(), item = { text: '', running: true, problem: null, stop: () => stop.abort() }
      // The journal does not lock itself meanwhile, but not without end.
      const release = hold('Wait for the reply.'), timer = setTimeout(release, limit)
      replies.set(conversation, item)
      const show = text => { if (item.running && !signal.aborted) { item.text = text; tell(conversation) } }
      Promise.resolve().then(() => work({ signal: AbortSignal.any([signal, stop.signal]), show }))
        .then(() => { replies.delete(conversation) }, error => { item.problem = error })
        .then(() => {
          item.running = false
          clearTimeout(timer)
          release()
          if (!signal.aborted) tell(conversation)
        })
      tell(conversation)
      return true
    },
    // The work decides what to keep. It gets its signal aborted.
    stop(conversation) { replies.get(conversation)?.stop() },
    forget(conversation) { if (!replies.get(conversation)?.running) replies.delete(conversation) },
    // listener(conversation) after every change.
    subscribe(listener, scope) {
      listeners.add(listener)
      scope?.addEventListener('abort', () => listeners.delete(listener), { once: true })
    },
  }
}
