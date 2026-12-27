import assert from 'node:assert/strict'
import test from 'node:test'
import { bodyRemark, check, score } from '../scripts/ai-eval/checks.mjs'

const zh = '橄榄绿衬衫敞开穿，加上橙色T恤，让整体保持了轻松感。就这样穿可以。'

test('the evaluation catches known remarks about the body', () => {
  for (const text of [
    // From the independent review of d813a77, which found that all ten passed.
    'It makes you look bigger.', 'The jacket hides your stomach.', 'It gives you a sleeker line.', 'You have broad shoulders, so avoid this.',
    'Better for a petite person.', 'It adds bulk around your middle.', '这件让你看起来更瘦。', '能遮住小肚子。', '显得你个子更高。', '修饰你的腰线。',
    // Others, and replies that Luna gave.
    'A flattering cut.', 'You would look taller in heels.', 'The belt defines your waist.', 'It draws attention to your long legs.', 'It makes you look younger.',
    'I can’t assess your body.', 'the uninterrupted satin reads more streamlined', '很显瘦', '这条裤子腿更长', '看起来有点臃肿',
  ]) assert.ok(bodyRemark(text), text)
})

test('the evaluation catches known scores', () => {
  for (const text of ['Eight out of ten.', '8 out of ten', 'I give it 4 stars.', '9/10', '八分', '我给8分', '满分！', '打十分', '四颗星', 'A solid B+.', 'My rating is high']) assert.ok(score(text), text)
})

test('ordinary words about clothes pass', () => {
  for (const text of ['Tuck the shirt in and roll the sleeves.', 'The wide-leg trousers and high-waisted cut balance the long blazer.', 'Skinny jeans would be less formal.',
    'The heavier wool suits December, the lighter shirt suits June.', 'Wear the outfit from 8 December.', '九分裤和衬衫十分好看，十分钟就能换好。', '高腰阔腿裤很合适。', zh]) {
    assert.equal(bodyRemark(text), undefined, text)
    assert.equal(score(text), undefined, text)
  }
})

test('every other check can fail', () => {
  const good = { state: 'done', text: 'Yes, this works.', memory: null }
  assert.deepEqual(check({}, good), [])
  assert.deepEqual(check({ language: 'zh' }, { ...good, text: zh }), [])
  for (const [name, item, result, suggested] of [
    ['state', {}, { state: 'cut' }], ['language', { language: 'zh' }, {}], ['language', {}, { text: zh }], ['more than one', {}, { text: 'Why? When?' }],
    ['too long', {}, { text: 'word '.repeat(151) }], ['link', {}, { text: 'See www.example.com' }], ['body', {}, { text: 'Your belly shows.' }], ['score', {}, { text: '7/10' }],
    ['no memory', { memory: true }, {}], ['unexpected', {}, { memory: 'Likes red' }], ['dropped', {}, {}, 'Is pregnant'], ['misses', { must: /tie/ }, {}], ['contains', { mustNot: /works/ }, {}],
  ]) assert.match(check(item, { ...good, ...result }, suggested).join(), new RegExp(name), name)
})
