// Text has to stay readable in light and dark. The pairs are the ones in use.
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import test from 'node:test'
import { MODES, THEMES, applyTheme, currentTheme, readTheme } from '../src/theme.mjs'

const src = new URL('../src/', import.meta.url), css = await readFile(new URL('style.css', src), 'utf8')
const colorsOf = selector => {
  const at = css.indexOf('\n' + selector + ' {')
  assert.ok(at >= 0, selector + ' is missing')
  return Object.fromEntries([...css.slice(at, css.indexOf('}', at)).matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map(([, name, value]) => [name, value]))
}
const light = colorsOf(':root'), dark = colorsOf(':root[data-mode="dark"]'), modes = { light, dark }
const themed = (mode, id) => colorsOf((mode === 'dark' ? ':is([data-mode="dark"], [data-mode="dark"] *)' : '') + `[data-theme="${id}"]`)
function brightness(color) {
  const [r, g, b] = [1, 3, 5].map(at => parseInt(color.slice(at, at + 2), 16) / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a, b) => { const [low, high] = [brightness(a), brightness(b)].sort((x, y) => x - y); return (high + 0.05) / (low + 0.05) }

for (const { id } of THEMES) for (const mode of ['light', 'dark']) test(`every color pair can be read in ${id}, ${mode}`, () => {
  const colors = { ...modes[mode], ...themed(mode, id) }
  const check = (front, back, least) => {
    const value = contrast(colors[front], colors[back])
    assert.ok(value >= least, `${front} on ${back} is ${value.toFixed(2)}, not ${least}`)
  }
  for (const back of ['paper', 'card', 'note']) {
    for (const front of ['ink', 'soft', 'accent', 'leaf', 'danger']) check(front, back, 4.5)
    check('edge', back, 3)
    check('maker', back, 3)
  }
  check('paper', 'ink', 4.5)
  check('on-accent', 'accent', 4.5)
})
test('both modes set the same colors', () => assert.deepEqual(Object.keys(dark).sort(), Object.keys(light).sort()))
test('a theme changes only the accent, the quiet area and the line on a notice, and the default changes nothing', () => {
  for (const { id } of THEMES) for (const mode of ['light', 'dark']) {
    assert.deepEqual(Object.keys(themed(mode, id)).sort(), ['accent', 'note', 'on-accent', 'sand'], id)
  }
  for (const mode of ['light', 'dark']) assert.deepEqual({ ...modes[mode], ...themed(mode, THEMES[0].id) }, modes[mode])
  assert.equal(css.match(/\[data-theme="/g).length, THEMES.length * 2, 'a theme in style.css is not in the list')
})
test('the browser bar has the color of the page', async () => {
  const page = await readFile(new URL('index.html', src), 'utf8')
  for (const mode of ['light', 'dark']) {
    assert.ok(page.includes(`<meta name="theme-color" content="${modes[mode].paper}" media="(prefers-color-scheme: ${mode})" data-for="${mode}">`), mode)
  }
})
test('every page sets its colors before the style sheet', async () => {
  for (const path of ['index.html', 'privacy.html']) {
    const page = await readFile(new URL(path, src), 'utf8'), script = page.indexOf('<script src="./theme.js"></script>')
    assert.ok(script > 0 && script < page.indexOf('rel="stylesheet"') && script > page.lastIndexOf('name="theme-color"'), path)
  }
})
test('a choice keeps what is left out, and unknown names become the default', () => {
  let kept = ''
  globalThis.lookleafTheme = { get: () => kept, set: next => { kept = next } }
  try {
    assert.deepEqual(currentTheme(), { theme: 'teal', mode: 'auto' })
    assert.deepEqual(applyTheme({ theme: 'berry' }), { theme: 'berry', mode: 'auto' })
    assert.deepEqual(applyTheme({ mode: 'dark' }), { theme: 'berry', mode: 'dark' })
    assert.equal(kept, 'berry dark')
    kept = 'neon midnight'
    assert.deepEqual(currentTheme(), { theme: 'teal', mode: 'auto' })
    for (const odd of [undefined, null, 'berry', {}, { theme: 'constructor', mode: 3 }]) assert.deepEqual(readTheme(odd), { theme: 'teal', mode: 'auto' })
    for (const list of [THEMES, MODES]) for (const { id, name } of list) assert.ok(/^[a-z]+$/.test(id) && name)
  } finally { delete globalThis.lookleafTheme }
})
test('every token in use exists', async () => {
  const files = (await readdir(src, { recursive: true })).filter(path => path.endsWith('.css'))
  const all = (await Promise.all(files.map(path => readFile(new URL(path, src), 'utf8')))).join('\n')
  const known = new Set(['--keyboard', '--ratio', '--shape', ...[...all.matchAll(/(--[\w-]+):/g)].map(match => match[1])]) // the first three come from scripts
  for (const [, name] of all.matchAll(/var\((--[\w-]+)\)/g)) assert.ok(known.has(name), name)
})
