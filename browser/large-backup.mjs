// Saves and restores a large journal in a real browser and reports the time
// and memory. Not part of the normal test run.
// Usage, with the app running: node browser/large-backup.mjs [photos] [MB per photo]
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from '@playwright/test'

const count = Number(process.argv[2] ?? 200), size = Number(process.argv[3] ?? 3) * 1e6
const url = process.env.LOOKLEAF_URL ?? 'http://127.0.0.1:47655/', PASSWORD = 'Fictional rehearsal only'
const folder = await mkdtemp(join(tmpdir(), 'lookleaf-large-')), file = join(folder, 'large.lookleaf')
// Ordinary profiles, because private windows may store much less.
const contexts = []
async function openPage(name) {
  const context = await chromium.launchPersistentContext(join(folder, name), { channel: process.env.LOOKLEAF_BROWSER_CHANNEL ?? 'chrome' })
  contexts.push(context)
  return context.newPage()
}
const clock = () => { const from = performance.now(); return () => ((performance.now() - from) / 1000).toFixed(1) + ' s' }
try {
  const page = await openPage('first')
  await page.goto(url)
  let time = clock()
  await page.evaluate(async ({ count, size, PASSWORD }) => {
    const { create } = await import('./vault/vault.mjs'), { createStore } = await import('./journal/store.mjs')
    const { addLook } = await import('./journal/edit.mjs'), { sha256 } = await import('./vault/crypto.mjs')
    const vault = await create(PASSWORD), store = createStore(vault)
    for (let i = 0; i < count; i++) {
      const bytes = new Uint8Array(size)
      for (let at = 0; at < size; at += 65536) crypto.getRandomValues(bytes.subarray(at, at + 65536))
      const blob = new Blob([bytes], { type: 'image/jpeg' }), id = crypto.randomUUID()
      const photo = { id, width: 3000, height: 4000, size, sha256: await sha256(blob) }
      await store.update((journal, clock) => addLook(journal, clock, { photos: [photo] }), { photos: new Map([[id, blob]]) })
    }
    vault.close()
  }, { count, size, PASSWORD })
  console.log(`Stored ${count} photos in ${time()}`)
  await page.reload()
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Unlock', exact: true }).click()
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByRole('button', { name: /Back up/ }).click()
  time = clock()
  const waiting = page.waitForEvent('download', { timeout: 300_000 })
  await page.getByRole('button', { name: 'Download backup' }).click()
  await (await waiting).saveAs(file)
  const heap = await page.evaluate(() => performance.memory?.usedJSHeapSize)
  console.log(`Backup of ${((await stat(file)).size / 1e6).toFixed(0)} MB saved in ${time()}, page heap ${(heap / 1e6).toFixed(0)} MB`)

  const next = await openPage('second')
  await next.goto(url)
  await next.getByRole('button', { name: 'Open a backup' }).click()
  await next.getByLabel('Backup file').setInputFiles(file)
  await next.getByLabel('Password', { exact: true }).fill(PASSWORD)
  time = clock()
  await next.getByRole('button', { name: 'Open backup' }).click()
  await next.getByRole('button', { name: 'Restore', exact: true }).click()
  await next.getByRole('heading', { level: 1, name: 'Journal' }).waitFor({ timeout: 300_000 })
  const kept = await next.evaluate(() => new Promise(resolve => {
    const open = indexedDB.open('lookleaf-vault')
    open.onsuccess = () => { const all = open.result.transaction('photos').objectStore('photos').count(); all.onsuccess = () => resolve(all.result) }
  }))
  console.log(`Restored ${kept} photos in ${time()}, page heap ${(await next.evaluate(() => performance.memory?.usedJSHeapSize) / 1e6).toFixed(0)} MB`)
  if (kept !== count) throw new Error('Photos are missing after restoring')
} finally {
  await Promise.all(contexts.map(context => context.close()))
  await rm(folder, { recursive: true, force: true })
}
