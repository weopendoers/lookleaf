// Offers a downloaded update and switches only when the person says so.
// src/sw.js does the switching and keeps one earlier build.
const CHECK_INTERVAL = 60 * 60 * 1000
const ACTIVATION_TIMEOUT = 12_000

const DAY = 24 * CHECK_INTERVAL
const validBuild = build => /^[a-f0-9]{64}$/.test(build?.id) && /^0\.\d+\.\d+$/.test(build.version)

function inspect(worker, repair) {
  return new Promise((resolve, reject) => {
    const channel = new MessageChannel()
    const timer = setTimeout(fail, ACTIVATION_TIMEOUT)
    function close() {
      clearTimeout(timer)
      channel.port1.close()
    }
    function fail() {
      close()
      reject(new Error('Offline files unavailable'))
    }
    channel.port1.onmessage = ({ data }) => {
      if (!validBuild(data?.current) || !validBuild(data?.offered)) return fail()
      close()
      resolve(data)
    }
    try { worker.postMessage({ type: repair ? 'lookleaf-verify' : 'lookleaf-status' }, [channel.port2]) }
    catch { fail() }
  })
}

// Keep the shell's reload callback. Only the final, unblocked reload carries the attempt ID.
function markNavigation(page, attempt) {
  if (!page.location) return
  const url = new URL(page.location.href)
  if (attempt) url.searchParams.set('lookleaf-switch', attempt)
  else {
    if (!url.searchParams.has('lookleaf-switch') && !url.searchParams.has('recover')) return
    url.searchParams.delete('lookleaf-switch')
    url.searchParams.delete('recover')
  }
  page.history.replaceState(page.history.state, '', url)
}

export function createAppUpdates({ workers, blocked, publish, reload, now = Date.now, storage, page = globalThis }) {
  try { markNavigation(page) } catch {}
  let registration, setup, check, checkedAt = -Infinity, applying, status = ''
  let reloading = false, offlineReady = false, current, previous, pending, candidate, choice
  let revision = 0
  const watched = new WeakSet()
  const key = () => 'lookleaf-update:' + registration.scope

  // An active task can temporarily explain why a switch is blocked. Keep
  // that message separate from the worker's last result and never auto-retry.
  let taskReason = ''
  function refreshBlock() {
    if (!taskReason) return
    const reason = blocked()
    if (reason !== taskReason) report(reason)
  }

  function report(reason = '') {
    taskReason = reason
    const hidden = pending && pending.id === choice?.id && choice.until > now()
    publish({
      supported: !!workers, offlineReady, current, previous, pending,
      ready: !!pending, visible: !!pending && !hidden,
      checking: !!check, applying: !!applying || reloading, status: reason || status,
    })
  }

  function remember(value) {
    choice = value
    try {
      const local = storage ?? globalThis.localStorage
      if (value) local.setItem(key(), JSON.stringify(value))
      else local.removeItem(key())
    } catch { /* The choice still applies to this window. */ }
  }

  function finish(text, reason) {
    applying?.cancel()
    applying = null
    status = text
    report(reason)
  }

  function completed(worker) {
    if (applying?.worker !== worker || reloading) return
    const reason = blocked()
    if (reason) return finish(pending ? 'An update is ready.' : 'Switch canceled.', reason)
    try {
      markNavigation(page, applying.attempt)
      applying.close()
      reloading = true
      reload()
      applying = null
    } catch {
      reloading = false
      try { markNavigation(page) } catch {}
      finish('Could not reopen Lookleaf. Try updating again.')
    }
  }

  async function refresh(repair = false) {
    const worker = registration.waiting ?? registration.active
    const request = ++revision
    if (!worker) return
    try {
      const info = await inspect(worker, repair)
      if (request !== revision || applying || reloading || worker !== (registration.waiting ?? registration.active)) return
      current = info.current
      previous = info.previousReady !== false && validBuild(info.previous) ? info.previous : undefined
      offlineReady = info.offlineReady === true
      candidate = worker
      pending = info.updateReady !== false && current.id !== info.offered.id ? info.offered : undefined
      if (pending && pending.id === previous?.id) previous = undefined
      if (!offlineReady) status = 'Lookleaf needs a repair. Connect to the internet and tap Repair.'
      else if (info.recovered && !repair) status = 'The previous build opened because offline files were damaged. Reconnect and verify files.'
      else if (info.updateReady === false) status = 'This app is ready offline. Reconnect and verify files to repair the update.'
      else if (info.previousReady === false) status = 'The previous build is unavailable. Reconnect and verify files to try repairing it.'
      else if (repair) status = 'Offline files verified.'
      else if (pending) status = 'An update is ready.'
      else if (registration.installing) status = 'Preparing an update…'
      else status = 'Up to date.'
    } catch {
      if (request !== revision || applying || reloading) return
      offlineReady = false
      pending = previous = undefined
      status = 'Could not verify offline files. Check available storage and try again.'
    }
    report()
  }

  function track(worker) {
    if (!worker || watched.has(worker)) return
    watched.add(worker)
    worker.addEventListener('statechange', () => {
      if (worker.state === 'redundant') {
        if (candidate === worker) pending = undefined
        if (applying?.worker === worker) finish('A different update is available. Check again when you are ready.')
        else if (!registration.waiting && !applying) {
          status = 'Could not prepare this update. Keep your backup and check again later.'
          report()
        }
      }
      if (worker.state === 'installed' && registration.active && !applying) void refresh()
      if (worker.state === 'activated' && registration.active === worker) {
        if (applying?.worker === worker) {
          if (!applying.hadController) completed(worker)
        } else if (!applying && !reloading) void refresh()
      }
    })
  }

  workers?.addEventListener('controllerchange', () => {
    const controller = workers.controller
    if (!controller || reloading) return
    if (applying?.worker === controller) completed(controller)
    else if (registration && !applying) void refresh()
  })

  async function start() {
    if (!workers) return report()
    setup ??= Promise.resolve().then(async () => {
      try {
        registration = await workers.register('./sw.js', { updateViaCache: 'none' })
        try { choice = JSON.parse((storage ?? globalThis.localStorage).getItem(key())) } catch {}
        registration.addEventListener('updatefound', () => track(registration.installing))
        track(registration.installing)
        track(registration.waiting)
        track(registration.active)
        await refresh()
      } catch {
        setup = null
        status = 'Lookleaf works here, but only with a connection. This browser did not keep the app for offline use.'
      }
      report()
    })
    return setup
  }

  async function checkForUpdate({ manual = false, repair = false } = {}) {
    if (!workers) return report()
    if (applying || reloading) return
    await start()
    if (!registration || applying || reloading) return
    if (check) return check
    if (manual) remember(null)
    if (!manual && !repair && now() - checkedAt < CHECK_INTERVAL) return report()
    if (!repair) checkedAt = now()
    check = Promise.resolve().then(async () => {
      try {
        if (!repair && !registration.installing) {
          let timer
          try {
            await Promise.race([registration.update(), new Promise((_, reject) => {
              timer = setTimeout(reject, ACTIVATION_TIMEOUT)
            })])
          } finally { clearTimeout(timer) }
        }
        track(registration.installing)
        track(registration.waiting)
        if (registration.active || registration.waiting) await refresh(repair)
        else status = 'Preparing Lookleaf for offline use…'
      } catch {
        checkedAt = -Infinity
        status = 'Could not check for updates. Check your connection and try again.'
      } finally {
        check = null
        report()
      }
    })
    status = repair ? 'Verifying offline files…' : 'Checking for updates…'
    report()
    return check
  }

  function switchBuild(rollback) {
    if (applying || reloading) return
    if (check) return finish('Wait for the current check to finish.')
    const target = rollback ? previous : pending
    const worker = rollback ? registration?.active : candidate
    if (!target || !worker) return
    const reason = blocked()
    if (reason) return report(reason)
    if (worker !== registration.waiting && worker !== registration.active) return finish('Check for updates again.')

    const channel = new MessageChannel()
    const timer = setTimeout(() => finish('Could not finish the update. Check for updates and try again.'), ACTIVATION_TIMEOUT)
    const attempt = crypto.randomUUID()
    applying = {
      worker, attempt, hadController: !!workers.controller,
      close() {
        clearTimeout(timer)
        channel.port1.close()
      },
      cancel() {
        this.close()
        try { worker.postMessage({ type: 'lookleaf-cancel', attempt }) } catch {}
      },
    }
    channel.port1.onmessage = ({ data }) => {
      if (applying?.attempt !== attempt) return
      if (data === 'reload') completed(worker)
      else if (data === 'other-tabs') finish('Close other Lookleaf tabs or windows, then try again.')
      else if (data === 'damaged') {
        if (rollback) previous = undefined
        else pending = undefined
        finish('Those files are damaged. Connect and verify offline files or check for a newer build.')
      } else if (data !== 'activating') finish('Could not activate this update. Check again and retry.')
    }
    status = rollback ? 'Opening the previous build…' : 'Applying update…'
    report()
    const type = rollback ? 'lookleaf-rollback' : 'lookleaf-activate'
    try { worker.postMessage({ type, id: target.id, attempt }, [channel.port2]) }
    catch { finish('Could not start this update. Check again and retry.') }
  }

  function later() {
    if (!pending || reloading) return
    applying?.cancel()
    applying = null
    remember({ id: pending.id, until: now() + DAY })
    status = 'We’ll remind you in a day.'
    report()
  }

  return {
    start, refreshBlock, check: checkForUpdate, updateNow: () => switchBuild(false), later,
    verify: () => checkForUpdate({ repair: true }), rollback: () => switchBuild(true),
  }
}
