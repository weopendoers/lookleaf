// Rules for a password chosen now. A copy of a journal can be attacked offline,
// so length matters most, and a password that is easy to guess is refused.
import { WORDS } from './words.mjs'

export const NEW_PASSWORD_MIN = 15
const MAX = 256

const RUNS = ['abcdefghijklmnopqrstuvwxyz', '01234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm',
  '1qaz2wsx3edc4rfv5tgb', '1q2w3e4r5t6y7u8i9o0p', '147258369']
const COMMON = /p[a@][s$]{2}w[o0]rd|letmein|iloveyou|welcome|admin|login|secret|changeme|trustno1|dragon|monkey|football|baseball|sunshine|princess|superman|lookleaf|opendoers/g

const neighbors = (a, b) => RUNS.some(run => run.includes(a + b) || run.includes(b + a))

// Count only characters a guesser could not predict from the ones before:
// a common word counts once, and repeats, sequences and keyboard runs are free.
function easyToGuess(password) {
  // Typing a short password twice adds length but hardly any work.
  const plain = password.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
  const once = plain.replace(/(.{3,}?)\1+/gu, '$1')
  if (plain.length * 2 > password.length &&
    (/^(.+?)\1+$/u.test(plain) || (once !== plain && [...once].length < 10))) return true
  const text = [...password.toLowerCase().replace(COMMON, '\0')]
  const pairs = new Set()
  let count = 0
  text.forEach((char, i) => {
    const pair = text[i - 1] + char
    if (char !== text[i - 1] && !neighbors(text[i - 1], char) && !pairs.has(pair)) count++
    pairs.add(pair)
  })
  return count < 8
}

// One message for forms and the vault, or an empty string if the password is fine.
export function newPasswordProblem(password) {
  if (typeof password !== 'string' || [...password].length < NEW_PASSWORD_MIN) {
    return `Use at least ${NEW_PASSWORD_MIN} characters.`
  }
  if (password.length > MAX) return `Use ${MAX} characters or fewer.`
  // TextEncoder would silently replace an unpaired UTF-16 surrogate.
  if (/[\uD800-\uDFFF]/u.test(password)) return 'Remove the character that can’t be used in a password.'
  return easyToGuess(password) ? 'That’s easy to guess. Try a few unrelated words.' : ''
}

// Eight words, each one of 1,024 with the same chance: 8 × 10 = 80 random bits.
// Simple words with spaces can be written down, read aloud and typed on a phone.
export function generatePassword() {
  return Array.from(crypto.getRandomValues(new Uint16Array(8)), bits => WORDS[bits & 1023]).join(' ')
}
