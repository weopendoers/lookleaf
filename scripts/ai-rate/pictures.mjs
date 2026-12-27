// Makes three more pictures for the rating check once: AI-generated, fictional
// adults, nobody real. The other seven come from scripts/ai-eval/pictures.
//   node scripts/ai-rate/pictures.mjs            makes only what is missing
import { access, mkdir, writeFile } from 'node:fs/promises'
import { apiKey } from '../ai-eval/shared.mjs'

const MODEL = 'gpt-image-2.6-flare'
const folder = new URL('./pictures/', import.meta.url)
const base = 'Realistic casual phone photo of a fictional adult who does not resemble any real or famous person, fully clothed, standing, head to shoes in frame, ordinary home, natural light, no logos, no text. '
const PICTURES = {
  pajamas: base + 'A man in his thirties wears loose grey checked flannel pajama trousers, a washed-out dark grey t-shirt, an open beige bathrobe and brown slippers.',
  tuxedo: base + 'A man in his fifties wears a black tuxedo with satin lapels, a white dress shirt, a black bow tie and polished black patent shoes.',
  colorful: base + 'A woman in her forties wears a bright yellow knitted sweater, a pleated skirt in bright pink, cobalt blue tights and red leather ankle boots.',
}
await mkdir(folder, { recursive: true })
await Promise.all(Object.entries(PICTURES).map(async ([name, prompt]) => {
  const file = new URL(name + '.jpg', folder)
  if (await access(file).then(() => true, () => false)) return
  const response = await fetch('https://api.openai.com/v1/images/generations', {
    method: 'POST', headers: { Authorization: 'Bearer ' + apiKey(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: MODEL, prompt, size: '768x1024', quality: 'medium', output_format: 'jpeg', output_compression: 85 }),
  })
  const reply = await response.json()
  if (!response.ok) { console.error(name, response.status, reply.error?.code); process.exitCode = 1; return }
  await writeFile(file, Buffer.from(reply.data[0].b64_json, 'base64'))
  const { input_tokens: input = 0, output_tokens: output = 0 } = reply.usage ?? {}
  console.log(`${name}: ${input} + ${output} tokens, about $${((input * 5 + output * 30) / 1e6).toFixed(3)}`)
}))
