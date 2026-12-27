// A successful prompt alone never unlocks a journal. The selected credential
// must reproduce the PRF secret used to encrypt the local copy of its key.
const random = length => crypto.getRandomValues(new Uint8Array(length))
const unavailable = () => Object.assign(
  new Error('Device unlock is unavailable. Use your password.'), { code: 'DEVICE' })
const canceled = () => Object.assign(
  new Error('Device verification did not finish. Try again or use your password.'), { code: 'DEVICE_CANCELED' })

// A credential belongs to a host name, so there is none for a bare address.
const named = () => !/^(\d+(\.\d+){3}|\[.*\])$/.test(location.hostname)

export async function deviceAvailable() {
  try {
    return Boolean(named() && globalThis.isSecureContext && navigator.credentials?.create && navigator.credentials.get &&
      await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())
  } catch {
    return false
  }
}

function validId(bytes) {
  return bytes instanceof Uint8Array && bytes.length > 0 && bytes.length <= 1023
}

async function register(signal) {
  const name = 'Lookleaf ' + crypto.randomUUID().slice(0, 8)
  let result
  try {
    result = await navigator.credentials.create({ signal, publicKey: {
      challenge: random(32),
      rp: { name: 'Lookleaf' },
      user: { id: random(32), name, displayName: name },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'required', userVerification: 'required' },
      attestation: 'none', extensions: { prf: {} }, timeout: 60000,
    } })
  } catch (error) {
    throw error?.name === 'NotSupportedError' ? unavailable() : canceled()
  }
  signal.throwIfAborted()
  const id = new Uint8Array(result?.rawId)
  if (result?.type !== 'public-key' || !validId(id) || result.authenticatorAttachment === 'cross-platform' ||
      result.getClientExtensionResults().prf?.enabled !== true) throw unavailable()
  return { version: 1, revision: crypto.randomUUID(), id, input: random(32), iv: random(12) }
}

async function wrappingKey({ id, input }, signal) {
  let result
  try {
    result = await navigator.credentials.get({ signal, publicKey: {
      challenge: random(32), timeout: 60000, userVerification: 'required',
      allowCredentials: [{ type: 'public-key', id, transports: ['internal'] }],
      extensions: { prf: { eval: { first: input } } },
    } })
  } catch {
    throw canceled()
  }
  signal?.throwIfAborted()
  const returned = new Uint8Array(result?.rawId)
  const auth = new Uint8Array(result?.response?.authenticatorData)
  // Require both user presence and verification on this exact credential.
  if (result?.type !== 'public-key' || result.authenticatorAttachment === 'cross-platform' ||
      returned.length !== id.length || !id.every((byte, index) => returned[index] === byte) ||
      auth.length < 37 || (auth[32] & 5) !== 5) throw canceled()
  const output = result.getClientExtensionResults().prf?.results?.first
  if (!(output instanceof ArrayBuffer) || output.byteLength !== 32) throw unavailable()
  try {
    return await crypto.subtle.importKey('raw', output, 'AES-GCM', false, ['encrypt', 'unwrapKey'])
  } finally {
    new Uint8Array(output).fill(0)
  }
}

function parameters(scope, { revision, id, input, iv }) {
  const context = JSON.stringify(['lookleaf/device/v1', scope, revision, [...id], [...input]])
  return { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(context) }
}

export async function protectDevice(scope, bytes, signal) {
  signal.throwIfAborted()
  if (!await deviceAvailable()) throw unavailable()
  signal.throwIfAborted()
  const record = await register(signal)
  const key = await wrappingKey(record, signal)
  const wrapped = await crypto.subtle.encrypt(parameters(scope, record), key, bytes)
  return { ...record, wrapped }
}

export async function openDevice(scope, record, signal) {
  if (record?.version !== 1 || typeof record.revision !== 'string' || record.revision.length !== 36 ||
      !validId(record.id) || !(record.input instanceof Uint8Array) || record.input.length !== 32 ||
      !(record.iv instanceof Uint8Array) || record.iv.length !== 12 ||
      !(record.wrapped instanceof ArrayBuffer) || record.wrapped.byteLength !== 48 ||
      !await deviceAvailable()) throw unavailable()
  signal?.throwIfAborted()
  const key = await wrappingKey(record, signal)
  try {
    return await crypto.subtle.unwrapKey('raw', record.wrapped, key, parameters(scope, record),
      'AES-GCM', true, ['encrypt', 'decrypt'])
  } catch {
    throw unavailable()
  }
}
