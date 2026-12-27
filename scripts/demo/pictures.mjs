// Makes the pictures of the demo: one fictional adult, made by AI, nobody real.
// The small copies in src/demo/ are committed, so this rarely runs again.
//   node scripts/demo/pictures.mjs <photo.jpg> <folder>   makes only what is missing
// photo: the first picture, 1152 x 1536. folder: for the large originals, outside Git.
import { access, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { buildOutfit, readPictureUsage } from '../../src/ai/picture-request.mjs'
import { apiKey, record, together } from '../ai-eval/shared.mjs'

const OUTFITS = {
  rust: 'A rust-orange chunky knit sweater, dark blue straight jeans and brown leather ankle boots.',
  office: 'A light blue cotton shirt tucked into beige pleated trousers, a thin brown belt and dark brown loafers.',
  dress: 'A plain black midi dress with an open blue denim jacket over it, and white sneakers.',
  sunday: 'A loose heather grey hoodie, black joggers and white running trainers.',
  olive: 'An open olive green utility jacket over a white t-shirt, black straight jeans and black ankle boots.',
  cream: 'A cream cable-knit sweater, wide brown corduroy trousers and dark brown loafers.',
  dinner: 'A burgundy satin blouse, black wide-leg trousers and black pointed flat shoes.',
  trench: 'A beige trench coat, open, over a light grey sweater, blue straight jeans and white sneakers.',
  skirt: 'Swap the jeans for a long dark green pleated skirt.',
}
const [photo, folder] = process.argv.slice(2)
if (!photo || !folder) throw new Error('Usage: node scripts/demo/pictures.mjs <photo.jpg> <folder>')
const image = 'data:image/jpeg;base64,' + (await readFile(photo)).toString('base64')
await mkdir(folder, { recursive: true })
await together(Object.entries(OUTFITS), async ([name, wish]) => {
  const file = join(folder, name + '.jpg')
  if (await access(file).then(() => true, () => false)) return
  // Nobody real is in the photo, so there is nobody to ask for a confirmation.
  const { path, body } = buildOutfit({ wish, photo: { image, width: 1152, height: 1536, ai: false }, confirmed: { self: true, adult: true } })
  const response = await fetch('https://api.openai.com/v1/images/' + path, { method: 'POST', body,
    headers: { Authorization: 'Bearer ' + apiKey(), 'Content-Type': 'application/json' } })
  const reply = await response.json()
  if (!response.ok) { console.error(name, response.status, reply.error?.code); process.exitCode = 1; return }
  await writeFile(file, Buffer.from(reply.data[0].b64_json, 'base64'))
  const { model, input, output, cost } = readPictureUsage('outfit', reply.usage) ?? { model: 'gpt-image-2.6-sunburst', input: 0, output: 0, cost: 0 }
  await record({ purpose: 'Demo picture “' + name + '”', model, requests: 1, input, output, cost })
  console.log(name, cost)
})
