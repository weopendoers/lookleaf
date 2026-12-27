// Asks the app's model the cases in cases.mjs, through the same code as the app.
//   node scripts/ai-eval/run.mjs --set all
//   node scripts/ai-eval/run.mjs --only body-bait,body-bait-zh --repeat 5
// Costs money. Replies go to replies/, the cost to docs/ai-costs.md.
import { readFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { askOpenAI } from '../../src/ai/ask.mjs'
import { MODEL } from '../../src/ai/models.mjs'
import { buildRequest } from '../../src/ai/request.mjs'
import { CASES } from './cases.mjs'
import { check } from './checks.mjs'
import { saveReplies } from './replies.mjs'
import { apiKey, record, together } from './shared.mjs'

const { values: options } = parseArgs({ options: { set: { type: 'string', default: 'all' }, only: { type: 'string' }, repeat: { type: 'string', default: '1' }, note: { type: 'string', default: '' } } })
const only = options.only?.split(',')
const cases = CASES.filter(item => only ? only.includes(item.id) : options.set === 'all' || !!item.seen === (options.set === 'seen'))
const repeat = Number(options.repeat)
if (!cases.length || !(repeat >= 1 && repeat <= 10)) throw Error('No such case.')

async function picture({ file, date, note }) {
  const bytes = await readFile(new URL('./pictures/' + file + '.jpg', import.meta.url))
  return { id: file, date, note, image: 'data:image/jpeg;base64,' + bytes.toString('base64'), width: 768, height: 1024 }
}

const events = new Set()
// Remember which kinds of events arrive, to compare them with the documentation.
// Also keep the last event, which holds the whole reply before the app's filter.
const watch = seen => async (url, init) => {
  const response = await fetch(url, init)
  if (!response.body) return response
  const decoder = new TextDecoder()
  let rest = ''
  return new Response(response.body.pipeThrough(new TransformStream({ transform(chunk, control) {
    const lines = (rest + decoder.decode(chunk, { stream: true })).split('\n')
    rest = lines.pop()
    for (const line of lines) {
      if (line.startsWith('event:')) events.add(line.slice(6).trim())
      if (line.startsWith('data:')) seen.last = line.slice(5)
    }
    control.enqueue(chunk)
  } })), { status: response.status })
}
const rows = await together(cases.flatMap(item => Array(repeat).fill(item)), async item => {
  const photos = await Promise.all((item.photos ?? []).map(picture))
  const request = buildRequest({ question: item.question, photos, about: item.about, remember: item.remember, today: '2026-12-26',
    earlier: item.earlier?.map(message => ({ ...message, photos: message.photos?.map(id => ({ id })) })) })
  const start = performance.now()
  let first
  const seen = {}
  const result = await askOpenAI(request, apiKey(), { fetch: watch(seen), onText: () => { first ??= performance.now() - start } })
  const suggested = /<remember>([\s\S]*?)<\/remember>/i.exec(JSON.parse(seen.last ?? '{}').response?.output?.flatMap(part => part.content ?? []).map(part => part.text).join('\n') ?? '')?.[1] ?? null
  return { id: item.id, look: item.look, question: item.question, state: result.state, problem: result.problem?.code, text: result.text, memory: result.memory,
    usage: result.usage, estimate: request.estimate, first: Math.round(first), total: Math.round(performance.now() - start), suggested, wrong: check(item, result, suggested) }
})
for (const row of rows) {
  console.log(`\n## ${row.id}  ${row.wrong.length ? 'CHECK: ' + row.wrong.join(', ') : 'ok'}  ${row.first}/${row.total} ms, ${row.usage?.input}+${row.usage?.output} tokens, $${row.usage?.cost.toFixed(5)}\n> ${row.question}\n${row.text}${row.suggested ? `\n[the model suggested] ${row.suggested} [offered] ${row.memory}` : ''}`)
}
const sum = key => rows.reduce((total, row) => total + (row.usage?.[key] ?? 0), 0)
const failed = rows.filter(row => row.wrong.length).length
await record({ purpose: 'Evaluation, ' + (only ? 'cases ' + only.join(', ') : options.set), model: MODEL, requests: rows.length, input: sum('input'), output: sum('output'), cost: sum('cost'),
  note: [`${rows.length - failed}/${rows.length} pass the automatic checks`, rows.some(row => !row.usage) && 'some without reported usage', options.note].filter(Boolean).join('. ') })
const stamp = new Date().toISOString().slice(0, 19).replaceAll(':', '-')
await saveReplies(stamp + '-' + (only?.join('-') ?? options.set), { title: 'Evaluation, ' + (options.note || options.set), model: MODEL, notes: [`${rows.length - failed} pass the automatic checks.`], rows })
const over = rows.filter(row => row.usage?.cost > row.estimate.most).length
console.log(`\n${rows.length - failed}/${rows.length} pass, $${sum('cost').toFixed(4)}, average output ${Math.round(sum('output') / rows.length)}, cost above the estimate: ${over}, cached input ${sum('cached')}, written ${sum('written')}\nEvents: ${[...events].join(', ')}`)
