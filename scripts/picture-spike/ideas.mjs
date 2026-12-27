// Real idea pictures through the app's own code. This costs money.
// node ideas.mjs <output folder> <round> [case…]     Needs OPENAI_API_KEY.
// Every picture is asked for once. A round and case in the ledger is never sent again.
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { createInspiration, estimatePicture } from '../../src/ai/pictures.mjs'

const [out, round, ...only] = process.argv.slice(2), key = process.env.OPENAI_API_KEY, MOST = 0.3
if (!out || !round || !key) throw new Error('Usage: node ideas.mjs <output folder> <round> [case…], with OPENAI_API_KEY set')
const all = JSON.parse(await readFile(new URL('ideas.json', import.meta.url), 'utf8')), ledger = path.join(out, 'ideas.jsonl')
await mkdir(out, { recursive: true })
const past = (await readFile(ledger, 'utf8').catch(() => '')).split('\n').filter(Boolean).map(line => JSON.parse(line))
const queue = Object.entries(all).filter(([id]) => (!only.length || only.includes(id)) && !past.some(item => item.id === round + '-' + id))
const planned = queue.reduce((sum, [, input]) => sum + estimatePicture('inspiration', input).cost, 0)
const spent = Object.values(Object.groupBy(past, item => item.id)).reduce((sum, items) => sum + (items.find(item => item.state !== 'sent')?.cost ?? 0.01), 0)
if (spent + planned > MOST) throw new Error('This would pass the limit of $' + MOST)
const decode = async () => ({ width: 1152, height: 1536, close() {} }) // Node cannot open pictures. They are looked at afterwards.

async function one([id, input]) {
  const name = round + '-' + id, start = performance.now()
  await appendFile(ledger, JSON.stringify({ id: name, at: new Date().toISOString(), state: 'sent' }) + '\n')
  const { state, picture, usage, problem } = await createInspiration(input, key, { decode })
  if (picture) await writeFile(path.join(out, name + '.jpg'), new Uint8Array(await picture.blob.arrayBuffer()))
  const line = { id: name, state, code: problem?.code, cost: usage?.cost, estimate: estimatePicture('inspiration', input).cost, seconds: Math.round((performance.now() - start) / 100) / 10 }
  await appendFile(ledger, JSON.stringify(line) + '\n')
  console.log(JSON.stringify(line))
}
await Promise.all([1, 2, 3, 4].map(async () => { while (queue.length) await one(queue.shift()) }))
