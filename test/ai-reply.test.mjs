import assert from 'node:assert/strict'
import test from 'node:test'
import { parseReply, replyNodes } from '../src/ai/format.mjs'
import { splitMemory, visibleText } from '../src/ai/memory.mjs'

const memory = (text, known) => splitMemory('OK\n<remember>' + text + '</remember>', { remember: true, known }).memory

test('memory suggestions', () => {
  assert.equal(memory('Prefers silver jewelry.'), 'Prefers silver jewelry.')
  assert.equal(memory('喜欢银色首饰'), '喜欢银色首饰')
  assert.equal(memory('Likes lightweight fabrics'), 'Likes lightweight fabrics')
  for (const text of ['Prefers wide-leg trousers with a high waist', '喜欢高腰阔腿裤', 'Likes double-breasted jackets', 'Prefers muslin shirts', 'Usually sizes up']) assert.equal(memory(text), text)
  assert.equal(memory('Prefers silver jewelry.', ['prefers silver jewelry']), null)
  for (const text of ['', 'a'.repeat(201), 'one\ntwo', 'See https://example.com', '<b>x</b>',
    'Wants to hide her waist', 'Is pregnant', 'Wears a hijab', 'Is 45 years old', 'Has eczema', 'Weighs 80 kg', '想显瘦', '怀孕了',
    'Is expecting a baby', 'Uses a wheelchair', 'Wears size 18', 'Has broad shoulders', '坐轮椅', '是回族', 'Está embarazada', 'Ist schwanger', '妊娠中']) {
    assert.equal(memory(text), null, text)
  }
})

test('only the first suggestion counts, and no marks are left', () => {
  const two = 'A <remember>Likes red</remember> B\n<remember>Likes blue</remember>'
  assert.deepEqual(splitMemory(two, { remember: true }), { text: 'A  B', memory: 'Likes red' })
  assert.deepEqual(splitMemory(two), { text: 'A  B', memory: null })
  assert.deepEqual(splitMemory('A\n<remember>Likes red', { remember: true }), { text: 'A', memory: null })
  assert.deepEqual(splitMemory('A\n<remember>Is pregnant\nand hides it', { remember: true }), { text: 'A', memory: null })
  assert.deepEqual(splitMemory('A\n<REMEMBER>Likes red</Remember>', { remember: true }), { text: 'A', memory: 'Likes red' })
})

test('while streaming, a beginning suggestion is hidden and other marks are not', () => {
  assert.equal(visibleText('Good.\n<rem'), 'Good.')
  assert.equal(visibleText('Good.\n<remember>Likes'), 'Good.')
  assert.equal(visibleText('Less is < more'), 'Less is < more')
  assert.equal(visibleText('5 <'), '5')
})

test('basic formatting', () => {
  assert.deepEqual(parseReply('# Yes\nTuck **the shirt**\nin.\n\n1. *One*\n2. `Two`\n- Three'), [
    { tag: 'p', lines: [[{ tag: 'strong', text: 'Yes' }]] },
    { tag: 'p', lines: [[{ tag: null, text: 'Tuck ' }, { tag: 'strong', text: 'the shirt' }, { tag: null, text: '\nin.' }]] },
    { tag: 'ol', start: 1, lines: [[{ tag: 'em', text: 'One' }], [{ tag: 'code', text: 'Two' }]] },
    { tag: 'ul', lines: [[{ tag: null, text: 'Three' }]] },
  ])
  assert.deepEqual(parseReply('## Shoes ##'), [{ tag: 'p', lines: [[{ tag: 'strong', text: 'Shoes' }]] }])
  assert.deepEqual(parseReply('**a** *b* **c d**, 2 * 3 ** 4 and **open'), [{ tag: 'p', lines: [[{ tag: 'strong', text: 'a' }, { tag: null, text: ' ' }, { tag: 'em', text: 'b' },
    { tag: null, text: ' ' }, { tag: 'strong', text: 'c d' }, { tag: null, text: ', 2 * 3 ** 4 and **open' }]] }])
  assert.deepEqual(parseReply(''), [])
})

test('strange replies do not slow down the page', () => {
  const start = performance.now()
  for (const piece of ['**a ', '__a ', '*a ', '`a\n', '**a __b ']) parseReply(piece.repeat(60_000 / piece.length))
  parseReply('# x' + ' '.repeat(60_000) + 'x')
  assert.ok(performance.now() - start < 500)
})

test('links, pictures and HTML stay plain characters', () => {
  const made = []
  const page = {
    createTextNode: text => ({ text }),
    createElement(tag) { made.push(tag); return { tag, children: [], append(...nodes) { this.children.push(...nodes) } } },
  }
  const text = '<img src=x onerror=alert(1)> [a](javascript:alert(1)) ![b](https://example.com/b.png) <script>x</script>\n\n- **<a href="x">y</a>**'
  const [paragraph, list] = replyNodes(text, page)
  assert.deepEqual(made, ['p', 'ul', 'li', 'strong'])
  assert.equal(paragraph.children[0].text, text.split('\n')[0])
  assert.equal(list.children[0].children[0].textContent, '<a href="x">y</a>')
})
