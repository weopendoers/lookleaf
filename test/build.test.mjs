import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { preloadModules } from '../build.mjs'

test('the page names every module it needs once, and no others', () => {
  const output = new Map(Object.entries({
    'index.html': '<head>\n<script type="module" src="./app/app.mjs"></script>\n</head>',
    'app/app.mjs': "import { a } from '../a.mjs'\nimport './b.mjs'\nexport { c } from '../c/c.mjs'\n// import '../unused.mjs'\n",
    'app/b.mjs': "import { a } from '../a.mjs'\n", 'a.mjs': "import '../app/app.mjs'\n".replace('../', './'), 'c/c.mjs': '', 'unused.mjs': '',
  }).map(([path, text]) => [path, Buffer.from(text)]))
  preloadModules(output)
  const links = [...output.get('index.html').matchAll(/rel="modulepreload" href="([^"]+)"/g)].map(match => match[1]).sort()
  assert.deepEqual(links, ['./a.mjs', './app/app.mjs', './app/b.mjs', './c/c.mjs'])
  output.set('a.mjs', Buffer.from("import './gone.mjs'\n"))
  assert.throws(() => preloadModules(output), /gone\.mjs/)
})

test('every icon has the size that the manifest and the page promise', async () => {
  const read = path => readFile(new URL('../src/' + path, import.meta.url))
  const size = async path => { const bytes = await read(path); return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)].join('x') }
  const { icons } = JSON.parse(await read('manifest.webmanifest'))
  for (const icon of icons) assert.equal(await size(icon.src), icon.sizes)
  assert.ok(icons.some(icon => icon.purpose === 'maskable'))
  assert.equal(await size(/apple-touch-icon" href="([^"]+)"/.exec(await read('index.html'))[1]), '180x180')
})
