import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import oneRun from '../browser/one-run.mjs'

test('only one browser run at a time, and one that was cut off blocks nobody', t => {
  const folder = mkdtempSync(join(tmpdir(), 'one-run-')), lock = join(folder, 'lock')
  t.after(() => rmSync(folder, { recursive: true }))
  const end = oneRun(null, lock)
  assert.equal(readFileSync(lock, 'utf8'), String(process.pid))
  assert.throws(() => oneRun(null, lock), /Another browser test run is going/)
  end()
  assert.equal(existsSync(lock), false)
  writeFileSync(lock, String(spawnSync(process.execPath, ['-e', '']).pid)) // This process has ended.
  oneRun(null, lock)()
  assert.equal(existsSync(lock), false)
})
