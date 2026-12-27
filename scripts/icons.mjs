// Makes every icon and the small logo from docs/brand/lookleaf.py, the owner's
// drawing. Run it again only when the drawing changes:
//   npm ci --prefix browser && node scripts/icons.mjs
import { spawnSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from '../browser/node_modules/playwright-core/index.mjs'

const at = path => new URL('../' + path, import.meta.url)
const source = await readFile(at('docs/brand/lookleaf.svg'), 'utf8')
const python = spawnSync('python3', ['-B', '-c', 'import json, lookleaf as l; print(json.dumps([l.out, [[name, d, *l.paints[name]] for name, d, _ in l.paths]]))'],
  { cwd: fileURLToPath(at('docs/brand/')), encoding: 'utf8' })
if (python.status) throw Error(python.stderr)
const [outline, panels] = JSON.parse(python.stdout)
const layers = panels.flatMap(([name, , , ...paints]) => paints.map((_, index) => name + index))

// The same panels and outlines, with less shading: without the layers in
// dropped, and with few steps along each fade. The drawing uses 25 on one curve.
const fade = [0, 0.15, 0.32, 0.5, 0.68, 0.84, 1].map(t => [t, +((1 - t * t) ** 2).toFixed(2)])
function mark(dropped) {
  const drawn = panels.map(([name, d, base, ...paints]) => {
    const kept = paints.map(([matrix, color], index) => ({ id: name + index, matrix: matrix.split(' ').map(value => Math.round(value)).join(' '), color })).filter(({ id }) => !dropped.has(id))
    const gradients = kept.map(({ id, matrix, color }) => `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1" gradientTransform="matrix(${matrix})">` +
      fade.map(([offset, opacity]) => `<stop offset="${offset}" stop-color="${color}" stop-opacity="${opacity}"/>`).join('') + '</radialGradient>')
    return `<clipPath id="${name}"><path d="${d}"/></clipPath>${gradients.join('')}<g clip-path="url(#${name})">` +
      [base, ...kept.map(({ id }) => `url(#${id})`)].map(fill => `<path fill="${fill}" d="M0 0h880v1012H0z"/>`).join('') + '</g>'
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" width="880" height="1012" viewBox="0 0 880 1012"><title>Lookleaf</title><clipPath id="cut"><path d="${outline}"/></clipPath><g clip-path="url(#cut)">${drawn.join('')}</g></svg>`
}

const browser = await chromium.launch({ channel: 'chrome' }), page = await browser.newPage()
// How far a simpler drawing is from the original: the mean over the shape, and
// the largest mean of any small square, of 255.
async function distance(text) {
  return page.evaluate(async ({ source, text }) => {
    const read = async text => {
      const node = new Image(), paper = Object.assign(document.createElement('canvas'), { width: 220, height: 253 }).getContext('2d', { willReadFrequently: true })
      node.src = 'data:image/svg+xml,' + encodeURIComponent(text)
      await node.decode()
      paper.drawImage(node, 0, 0, 220, 253)
      return paper.getImageData(0, 0, 220, 253).data
    }
    const old = window.old ??= await read(source), now = await read(text), squares = new Map()
    let sum = 0, count = 0
    for (let i = 0; i < old.length; i += 4) {
      if (old[i + 3] < 255) continue
      const off = Math.max(...[0, 1, 2].map(c => Math.abs(old[i + c] - now[i + c]))), key = (i / 4 % 220 >> 3) + ' ' + (Math.floor(i / 880) >> 3), square = squares.get(key) ?? [0, 0]
      squares.set(key, [square[0] + off, square[1] + 1])
      sum += off; count++
    }
    return { mean: sum / count, worst: Math.max(...[...squares.values()].filter(([, n]) => n > 20).map(([total, n]) => total / n)) }
  }, { source, text })
}
// Leave out every layer that can go within a limit, the least visible first.
async function simplify(limit) {
  const effects = []
  for (const id of layers) effects.push([(await distance(mark(new Set([id])))).worst, id])
  const dropped = new Set()
  for (const [, id] of effects.sort(([a], [b]) => a - b)) {
    dropped.add(id)
    if ((await distance(mark(dropped))).worst > limit) dropped.delete(id)
  }
  const text = mark(dropped), off = await distance(text)
  console.log(`${layers.length - dropped.size} of ${layers.length} layers, ${text.length} bytes, mean ${off.mean.toFixed(1)}, worst square ${off.worst.toFixed(1)} of 255.`)
  return text
}
const small = await simplify(8), tiny = await simplify(24)
await writeFile(at('src/logo.svg'), small + '\n')

const icons = await page.evaluate(async source => {
  const picture = async text => { const node = new Image(); node.src = 'data:image/svg+xml,' + encodeURIComponent(text); await node.decode(); return node }
  const art = await picture(source), wide = 880, high = 1012
  const canvas = (width, height = width) => Object.assign(document.createElement('canvas'), { width, height }).getContext('2d', { willReadFrequently: true })
  const read = image => { const paper = canvas(wide, high); paper.drawImage(image, 0, 0, wide, high); return paper.getImageData(0, 0, wide, high).data }
  // The shape leans, so its frame has another middle than its weight. Darker
  // parts weigh more. Halfway between the two looks centered.
  const pixels = read(art)
  let weight = 0, x = 0, y = 0
  const edge = []
  for (let i = 0; i < pixels.length; i += 4) {
    if (!pixels[i + 3]) continue
    const column = i / 4 % wide, row = Math.floor(i / 4 / wide), dark = pixels[i + 3] / 255 * (1 - (pixels[i] + pixels[i + 1] + pixels[i + 2]) / 765)
    weight += dark; x += dark * column; y += dark * row
    if (!(column % 4) || !(row % 4)) edge.push([column, row])
  }
  const middle = [(x / weight + wide / 2) / 2, (y / weight + high / 2) / 2]
  const reach = edge.reduce((most, [a, b]) => Math.max(most, Math.hypot(a - middle[0], b - middle[1])), 0)
  const sides = edge.reduce((most, [a, b]) => Math.max(most, Math.abs(a - middle[0]), Math.abs(b - middle[1])), 0)
  // Drawn at four times the size and halved twice, for smooth edges.
  function icon(size, scale) {
    let paper = canvas(size * 4)
    paper.fillStyle = '#fff'
    paper.fillRect(0, 0, size * 4, size * 4)
    paper.setTransform(scale * 4, 0, 0, scale * 4, size * 2 - middle[0] * scale * 4, size * 2 - middle[1] * scale * 4)
    paper.drawImage(art, 0, 0, wide, high)
    for (const side of [size * 2, size]) {
      const next = canvas(side)
      next.imageSmoothingQuality = 'high'
      next.drawImage(paper.canvas, 0, 0, side, side)
      paper = next
    }
    return paper.canvas.toDataURL('image/png').split(',')[1]
  }
  const fill = (size, part) => size * part / 2 / sides
  return { middle, sides, files: {
    'icon-192.png': icon(192, fill(192, 0.86)), 'icon-512.png': icon(512, fill(512, 0.86)), 'icon-180.png': icon(180, fill(180, 0.8)),
    // Android may cut everything outside a circle of 80 %.
    'icon-maskable-512.png': icon(512, 512 * 0.39 / reach),
  } }
}, source)
await browser.close()
for (const [name, data] of Object.entries(icons.files)) await writeFile(at('src/' + name), Buffer.from(data, 'base64'))

// For browser tabs: the same drawing in a white square, so that it also shows on dark tabs.
const number = value => +value.toFixed(2), side = icons.sides * 2 * 1.04, [x, y] = icons.middle.map(value => number(value - side / 2))
await writeFile(at('src/icon.svg'), tiny.replace(/<svg[^>]*>/, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${number(side)} ${number(side)}"><rect x="${x}" y="${y}" width="${number(side)}" height="${number(side)}" rx="${number(side * 0.18)}" fill="#fff"/>`) + '\n')
