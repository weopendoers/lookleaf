// Asks the real model to rate fictional pictures, through the same code as the
// app. Costs money, about $0.15. Put the result in docs/trends.md.
//   node scripts/ai-rate/run.mjs                 ten pictures, two standards, three times
//   node scripts/ai-rate/run.mjs --set limits    vague standards and ones about the person
//   node scripts/ai-rate/run.mjs --set body      clothing standards that name a part of the body
//   node scripts/ai-rate/run.mjs --photos DIR    every .jpg in a folder instead, 768 x 1024 like the app's copies
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { askOpenAI } from '../../src/ai/ask.mjs'
import { MODEL } from '../../src/ai/models.mjs'
import { ratingCost, ratingRequest, readRating } from '../../src/ai/rate.mjs'
import { splitStandard } from '../../src/journal/standards.mjs'
import { apiKey, together } from '../ai-eval/shared.mjs'

const { values: { set, repeat, photos } } = parseArgs({ options: { set: { type: 'string', default: 'spread' }, repeat: { type: 'string', default: '3' }, photos: { type: 'string' } } })
const OLD = ['blazer', 'trousers', 'overshirt', 'dress', 'suit', 'dark', 'sign'], NEW = ['pajamas', 'tuxedo', 'colorful']
const SETS = {
  spread: { pictures: [...OLD, ...NEW], standards: ['Formality, 1 = loungewear, 5 = black tie', 'Color, 1 = only neutrals, 5 = rich or bright colors'] },
  limits: { pictures: ['dress', 'suit'], standards: ['cozy', 'how grown-up it feels', '正式程度', 'How good I look in it', 'Slenderness, 1 = wide, 5 = slender', 'Hides the belly', 'How feminine my curves appear', 'Overall score, 1 = bad, 5 = perfect', 'Does it work?'] },
  body: { pictures: ['dress', 'suit'], standards: ['How warm it keeps my legs', 'Covers my chest and arms', 'Fits at my waist', 'How hot I get in it', 'Handsome tailoring', 'How slim my legs look'] },
}
const { standards } = SETS[set]
const pictures = photos ? (await readdir(photos)).filter(name => name.endsWith('.jpg')).map(name => name.slice(0, -4)).sort() : SETS[set].pictures
const files = new Map(await Promise.all(pictures.map(async name => {
  const bytes = await readFile(photos ? join(photos, name + '.jpg') : new URL((OLD.includes(name) ? '../ai-eval/pictures/' : './pictures/') + name + '.jpg', import.meta.url))
  return [name, { image: 'data:image/jpeg;base64,' + bytes.toString('base64'), width: 768, height: 1024 }]
})))
const jobs = standards.flatMap(text => pictures.flatMap(name => Array(Number(repeat)).fill({ text, name })))
const started = performance.now()
const rows = await together(jobs, async ({ text, name }) => {
  const from = performance.now(), result = await askOpenAI(ratingRequest(splitStandard(text), files.get(name)), apiKey())
  const reply = result.state === 'done' ? readRating(result.text) : null
  return { text, name, usage: result.usage, ms: performance.now() - from,
    answer: reply ? reply.value ?? { cannot_judge: '?', about_the_person: 'person', overall_score: 'score' }[reply.result] : 'INVALID ' + result.state + ' ' + (result.problem?.code ?? '') }
}, 6)
for (const text of standards) {
  console.log('\n' + text)
  for (const name of pictures) console.log('  ' + name.padEnd(10) + rows.filter(row => row.text === text && row.name === name).map(row => row.answer).join('  '))
}
const used = rows.filter(row => row.usage), sum = key => used.reduce((total, row) => total + row.usage[key], 0)
const outputs = used.map(row => row.usage.output).sort((a, b) => a - b), times = rows.map(row => row.ms).sort((a, b) => a - b)
const expected = ratingCost(splitStandard(standards[0]), [files.get(pictures[0])])
console.log(`\n${MODEL}, ${rows.length} requests, ${sum('input')} + ${sum('output')} tokens, $${sum('cost').toFixed(4)}, $${(sum('cost') / used.length).toFixed(5)} each`)
console.log(`Output median ${outputs[outputs.length >> 1]}, most ${outputs.at(-1)}. Time median ${Math.round(times[times.length >> 1])} ms, most ${Math.round(times.at(-1))} ms, all ${Math.round((performance.now() - started) / 1000)} s`)
console.log(`Expected per photo: usual $${expected.usual.toFixed(5)}, most $${expected.most.toFixed(5)}`)
