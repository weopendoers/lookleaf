// A random journal key encrypts everything. The password only wraps that key,
// so a new password never means encrypting or uploading every photo again.
import { CONTEXT } from '../names.mjs'
import { failure } from '../journal/model.mjs'
import { newPasswordProblem } from './new-password.mjs'

// The OWASP minimum for PBKDF2-HMAC-SHA-256, as of 2026-12-25.
const ITERATIONS = 600_000
const IV = 12
export const OVERHEAD = IV + 16 // nonce and authentication tag
const USES = ['encrypt', 'decrypt']
const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })
const random = size => crypto.getRandomValues(new Uint8Array(size))
const toBase64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)))
const fromBase64 = text => Uint8Array.from(atob(text), char => char.charCodeAt(0))
const parameters = (iv, context) => ({ name: 'AES-GCM', iv, additionalData: encoder.encode(CONTEXT + context), tagLength: 128 })
const wrongPassword = () => failure('AUTH', 'That password does not open this journal. Check it and try again.')

export const newJournalId = () => Array.from(random(16), byte => byte.toString(16).padStart(2, '0')).join('')

export async function sha256(blob) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', typeof blob === 'string' ? encoder.encode(blob) : await blob.arrayBuffer()))
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('')
}

export async function seal(key, context, bytes) {
  const iv = random(IV)
  return new Blob([iv, await crypto.subtle.encrypt(parameters(iv, context), key, bytes)])
}
// Rejects with OperationError if the key, the context or a byte differs.
export async function unseal(key, context, blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  return crypto.subtle.decrypt(parameters(bytes.subarray(0, IV), context), key, bytes.subarray(IV))
}
export const sealJson = (key, context, value) => seal(key, context, encoder.encode(JSON.stringify(value)))
export const unsealJson = async (key, context, blob) => JSON.parse(decoder.decode(await unseal(key, context, blob)))

async function passwordKey(password, salt, iterations) {
  const material = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, material,
    { name: 'AES-GCM', length: 256 }, false, ['wrapKey', 'unwrapKey'])
}

export const newKey = () => crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, USES)

// key must be extractable. Such a key lives only while a journal is created,
// opened or gets a new password.
export async function makeKeyslot(key, password, journalId) {
  const problem = newPasswordProblem(password)
  if (problem) throw failure('PASSWORD', problem)
  const salt = random(16), iv = random(IV)
  const wrapped = await crypto.subtle.wrapKey('raw', key, await passwordKey(password, salt, ITERATIONS), parameters(iv, 'key/' + journalId))
  return { salt: toBase64(salt), iterations: ITERATIONS, iv: toBase64(iv), wrapped: toBase64(wrapped) }
}
export async function openKeyslot(slot, password, journalId) {
  if (typeof password !== 'string' || !password || password.length > 256) throw wrongPassword()
  const wrapping = await passwordKey(password, fromBase64(slot.salt), slot.iterations)
  try {
    return await crypto.subtle.unwrapKey('raw', fromBase64(slot.wrapped), wrapping, parameters(fromBase64(slot.iv), 'key/' + journalId),
      'AES-GCM', true, USES)
  } catch { throw wrongPassword() }
}

// The key an open journal uses cannot be exported. A copy wrapped by a random
// secret lets a refresh of the same tab open the journal again.
export async function lockedCopy(key, journalId) {
  const secret = random(32), iv = random(IV)
  const wrapping = await crypto.subtle.importKey('raw', secret, 'AES-GCM', false, ['wrapKey', 'unwrapKey'])
  const context = parameters(iv, 'reload/' + journalId)
  const wrapped = await crypto.subtle.wrapKey('raw', key, wrapping, context)
  return { key: await crypto.subtle.unwrapKey('raw', wrapped, wrapping, context, 'AES-GCM', false, USES), pass: { secret, iv, wrapped } }
}
export async function openPass({ secret, iv, wrapped }, journalId) {
  const wrapping = await crypto.subtle.importKey('raw', secret, 'AES-GCM', false, ['unwrapKey'])
  return crypto.subtle.unwrapKey('raw', wrapped, wrapping, parameters(iv, 'reload/' + journalId), 'AES-GCM', true, USES)
}
