// One browser run at a time on a computer, across all checkouts. Every run
// starts several Chrome processes, and many runs at once used up the memory of
// a 16 GB Mac until it restarted. Playwright calls this before any browser.
import { openSync, readFileSync, rmSync, writeSync, closeSync } from 'node:fs'

const LOCK = '/tmp/opendoers-browser-tests.lock'

const alive = pid => {
  try { return process.kill(pid, 0) } catch (error) { return error.code === 'EPERM' }
}

export default function oneRun(_config, lock = LOCK) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const file = openSync(lock, 'wx')
      writeSync(file, String(process.pid))
      closeSync(file)
      return () => rmSync(lock, { force: true })
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
      const pid = Number(readFileSync(lock, 'utf8'))
      if (!pid || alive(pid)) throw Error(`Another browser test run is going (process ${pid || 'unknown'}). Wait until it ends: several at once can freeze this computer. If none is running, delete ${lock}.`)
      rmSync(lock, { force: true }) // Left by a run that was cut off.
    }
  }
  throw Error('Another browser test run has just started. Try again when it ends.')
}
