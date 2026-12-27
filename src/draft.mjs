// Keeps what a screen has not finished yet in the vault, encrypted, so that it
// survives a lock, a refresh and a restart. docs/architecture.md shows its use.
const WAIT = 300

// kind: 'look', 'edit', 'chat' or 'memory'. read() returns {data, photos} for vault.saveDraft, or
// null when nothing is worth keeping.
export function createDraft({ vault, kind, signal, read }) {
  let timer, tail = Promise.resolve(), dirty = false, writing = 0, failed = false, ended = false
  function write() {
    clearTimeout(timer)
    if (ended || !dirty || signal.aborted) return tail
    dirty = false
    writing++
    const value = read()
    tail = tail.then(() => value ? vault.saveDraft(kind, value) : vault.removeDraft(kind))
      .then(() => { failed = false }, () => { failed = true }).then(() => { writing-- })
    return tail
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) void write() }, { signal })
  addEventListener('blur', () => void write(), { signal })
  signal.addEventListener('abort', () => clearTimeout(timer), { once: true })
  return {
    load: () => vault.draft(kind),
    // Call after every change. now: true for something worth saving at once, such as a photo.
    changed({ now = false } = {}) {
      dirty = true
      clearTimeout(timer)
      if (now) void write()
      else timer = setTimeout(write, WAIT)
    },
    // False while the vault does not have the latest state yet.
    get saved() { return !dirty && !writing && !failed },
    // finish(save), for a screen that stays open. save() passes {clearDraft: kind}
    // to store.update and then clears what it saved from the screen. What is
    // typed meanwhile is the next draft. If save() fails, the draft goes on.
    // finish() alone, for a screen that closes: nothing is written any more.
    async finish(save) {
      ended = true
      clearTimeout(timer)
      await tail
      if (!save) return
      dirty = false
      try { return await save() }
      catch (error) { dirty = true; throw error }
      finally { ended = false; void write() }
    },
    // The draft goes on after finish() alone, because saving failed.
    resume() { ended = false; dirty = true; void write() },
    async discard() { dirty = false; clearTimeout(timer); await tail; await vault.removeDraft(kind); failed = false },
  }
}
