// Turns a chosen file into the JPEG that the journal keeps. Drawing it again
// also drops everything else in the file, such as where it was taken.
import { failure, isDate } from './journal/model.mjs'
import { newId } from './journal/edit.mjs'
import { sha256 } from './vault/crypto.mjs'

const CLARITY = {
  compact: { edge: 1600, quality: 0.86 },
  balanced: { edge: 2560, quality: 0.9 },
  detail: { edge: 3200, quality: 0.92 },
}
const MAX_BYTES = 4 * 1024 * 1024
const unreadable = () => failure('PHOTO', 'This file cannot be opened as a photo. It may be damaged or too large. Choose another one.')
// Safari opens these. Other browsers often do not.
const iphoneOnly = () => failure('PHOTO', 'This browser cannot open HEIC photos from an iPhone. Add it on the iPhone, or save it as a JPEG first.')
const ascii = (bytes, from, to) => String.fromCharCode(...bytes.subarray(from, to))
const isHeic = bytes => ascii(bytes, 4, 8) === 'ftyp' && /^(hei[cmsx]|hev[cmsx]|mif1|msf1)/.test(ascii(bytes, 8, 12))
const firstBytes = async file => new Uint8Array(await file.slice(0, 12).arrayBuffer())

// The day a photo was taken, as YYYY-MM-DD on the clock of the camera, or null.
// Only the date that the camera wrote counts. The date of the file, or of the
// last change, says little. bytes: the start of a JPEG, or all of a HEIC file.
const DAY_TAKEN = 0x9003, MORE = 0x8769
export function dayTaken(bytes, latest = '9999-12-31') {
  const start = bytes.findIndex((byte, i) => byte === 0x45 && ascii(bytes, i, i + 6) === 'Exif\0\0') + 6
  if (start < 6) return null
  try {
    const view = new DataView(bytes.buffer, bytes.byteOffset + start), order = ascii(bytes, start, start + 2)
    if (order !== 'II' && order !== 'MM') return null
    const small = order === 'II'
    const entry = (directory, tag) => {
      for (let i = 0, count = view.getUint16(directory, small); i < count; i++) {
        const at = directory + 2 + i * 12
        if (view.getUint16(at, small) === tag) return view.getUint32(at + 8, small)
      }
    }
    const more = entry(view.getUint32(4, small), MORE), at = more && entry(more, DAY_TAKEN)
    if (!at) return null
    const day = /^(\d{4}):(\d\d):(\d\d) /.exec(ascii(bytes, start + at, start + at + 19))?.slice(1).join('-')
    // A camera without a set clock starts in a year long ago.
    return isDate(day) && day >= '1990-01-01' && day <= latest ? day : null
  } catch { return null }
}
export async function photoDay(file, latest) {
  const heic = isHeic(await firstBytes(file))
  return dayTaken(new Uint8Array(await file.slice(0, heic ? 32e6 : 256e3).arrayBuffer()), latest)
}

async function decode(file) {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() }
  } catch { /* An image element opens some formats that this call does not. */ }
  const url = URL.createObjectURL(file), image = new Image()
  image.src = url
  try { await image.decode() }
  catch {
    URL.revokeObjectURL(url)
    throw isHeic(await firstBytes(file).catch(() => new Uint8Array())) ? iphoneOnly() : unreadable()
  }
  return { source: image, width: image.naturalWidth, height: image.naturalHeight, close: () => URL.revokeObjectURL(url) }
}
function encode(canvas, quality) {
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob?.type === 'image/jpeg' ? resolve(blob) : reject(unreadable()), 'image/jpeg', quality))
}

// A small copy for lists. A full photo takes about 16 times as much memory.
const SMALL = 640
export async function smallCopy(blob) {
  const picture = await decode(blob), canvas = document.createElement('canvas')
  try {
    const scale = Math.min(1, SMALL / Math.max(picture.width, picture.height))
    canvas.width = Math.max(1, Math.round(picture.width * scale))
    canvas.height = Math.max(1, Math.round(picture.height * scale))
    canvas.getContext('2d', { alpha: false }).drawImage(picture.source, 0, 0, canvas.width, canvas.height)
    return await encode(canvas, 0.8)
  } finally {
    picture.close()
    canvas.width = canvas.height = 0
  }
}

// Returns what addLook and addPhoto need, and blob for store.update.
export async function preparePhoto(file, clarity = 'balanced', signal) {
  const { edge, quality } = CLARITY[clarity], picture = await decode(file), canvas = document.createElement('canvas')
  try {
    if (!(picture.width > 0 && picture.height > 0)) throw unreadable()
    let limit = Math.min(edge, Math.max(picture.width, picture.height)), level = quality
    for (;;) {
      signal?.throwIfAborted()
      const scale = limit / Math.max(picture.width, picture.height)
      canvas.width = Math.max(1, Math.round(picture.width * scale))
      canvas.height = Math.max(1, Math.round(picture.height * scale))
      const context = canvas.getContext('2d', { alpha: false })
      context.imageSmoothingQuality = 'high'
      context.fillStyle = '#fff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(picture.source, 0, 0, canvas.width, canvas.height)
      const blob = await encode(canvas, level)
      // Very detailed pictures get a little smaller until they fit.
      if (blob.size <= MAX_BYTES || limit <= 800) {
        return { id: newId(), width: canvas.width, height: canvas.height, size: blob.size, sha256: await sha256(blob), blob }
      }
      if (level > 0.82) level = 0.82
      else limit = Math.floor(limit * 0.85)
    }
  } finally {
    picture.close()
    canvas.width = canvas.height = 0
  }
}
