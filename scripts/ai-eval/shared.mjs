import { appendFile } from 'node:fs/promises'

// Read here only. Never print, store or commit it.
export function apiKey() {
  const key = process.env.OPENAI_API_KEY
  if (!key) throw Error('Set OPENAI_API_KEY in the environment.')
  return key
}

// One row per paid run, so none is forgotten.
const costs = new URL('../../docs/ai-costs.md', import.meta.url)
export function record({ purpose, model, requests, input, output, cost, note = '' }) {
  const cells = [new Date().toISOString().slice(0, 16).replace('T', ' '), purpose, model, requests, input, output, '$' + cost.toFixed(4), note]
  return appendFile(costs, '| ' + cells.join(' | ') + ' |\n')
}

// Runs a few at a time, to finish sooner without hitting rate limits. The
// results keep the order of the items.
export async function together(items, work, limit = 5) {
  const results = [], waiting = items.entries()
  await Promise.all(Array.from({ length: limit }, async () => {
    for (const [index, item] of waiting) results[index] = await work(item)
  }))
  return results
}
