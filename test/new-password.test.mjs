import assert from 'node:assert/strict'
import test from 'node:test'
import { generatePassword, newPasswordProblem } from '../src/vault/new-password.mjs'
import { WORDS } from '../src/vault/words.mjs'

test('a suggested password is eight of 1,024 simple words, which is 80 bits', () => {
  assert.equal(new Set(WORDS).size, 1024)
  for (const word of WORDS) assert.match(word, /^[a-z]{3,8}$/)
  const seen = new Set()
  for (let i = 0; i < 5000; i++) {
    const password = generatePassword(), words = password.split(' ')
    assert.equal(words.length, 8)
    assert.equal(newPasswordProblem(password), '', password)
    for (const word of words) seen.add(word)
  }
  assert.deepEqual([...seen].sort(), [...WORDS].sort(), 'every word is used')
})

test('the words come from the secure random source, each of them on its own', t => {
  t.mock.method(Math, 'random', () => { throw Error('not for passwords') })
  const drawn = [0, 1, 1023, 1024, 2047, 40000, 65535, 512]
  t.mock.method(crypto, 'getRandomValues', target => { target.set(drawn); return target })
  assert.equal(generatePassword(), drawn.map(number => WORDS[number % 1024]).join(' '))
  assert.equal(crypto.getRandomValues.mock.callCount(), 1)
})

test('no two words sound the same, and none is a word for a person', () => {
  for (const sounds of [['medal', 'metal'], ['pedal', 'petal'], ['pair', 'pear'], ['knight', 'night'], ['hair', 'hare'], ['flour', 'flower'], ['sea', 'see'], ['son', 'sun'], ['tail', 'tale'], ['mail', 'male']]) {
    assert.ok(sounds.filter(word => WORDS.includes(word)).length < 2, sounds.join())
  }
  for (const word of ['person', 'people', 'boy', 'girl', 'man', 'woman', 'baby', 'mother', 'father', 'lady', 'human']) assert.ok(!WORDS.includes(word), word)
})
