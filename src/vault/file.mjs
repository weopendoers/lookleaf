// One file format for backups and for Drive. A short readable header, the
// packed and encrypted journal, then the encrypted photos one after another. Drive files
// hold no photos. Photos are read one at a time, so a file has no size limit
// of its own.
import { FILE_EXTENSION, FILE_MAGIC } from '../names.mjs'
import { failure, isId, isKeyslot, validate } from '../journal/model.mjs'
import { OVERHEAD, openKeyslot, seal, unseal } from './crypto.mjs'
import { MAX_TEXT, pack, unpack } from './pack.mjs'

const encoder = new TextEncoder()
const MAGIC = encoder.encode(FILE_MAGIC)
const START = MAGIC.length + 4
const MAX_HEADER = 4096
export const MAX_MANIFEST = MAX_TEXT + 64 * 1024 // text that cannot be made smaller grows a little
export const FILE_TYPE = 'application/octet-stream'
const unreadable = () => failure('INVALID_FILE', 'This Lookleaf file is not complete. Try another copy.')
const foreign = () => failure('INVALID_FILE', 'This is not a Lookleaf backup. Choose the file whose name ends in ' + FILE_EXTENSION + '.')
const damaged = () => failure('CORRUPT', 'This file is damaged. Try another copy.')

const fileContext = ({ journalId, revision }) => 'file/' + journalId + '/' + revision

// photos: [{id, size, sealed}] with ciphertext from the vault.
export async function writeFile(key, { journalId, keyslot }, journal, photos = []) {
  const revision = crypto.randomUUID()
  const manifest = await seal(key, fileContext({ journalId, revision }),
    await pack({ saved: Date.now(), journal, photos: photos.map(({ id, size }) => ({ id, size })) }))
  const header = encoder.encode(JSON.stringify({ journalId, revision, keyslot, manifest: manifest.size }))
  const length = new Uint8Array(4)
  new DataView(length.buffer).setUint32(0, header.length)
  return { revision, blob: new Blob([MAGIC, length, header, manifest, ...photos.map(photo => photo.sealed)], { type: FILE_TYPE }) }
}

export async function readHeader(file) {
  if (!(file instanceof Blob) || file.size < START) throw foreign()
  const start = new Uint8Array(await file.slice(0, START).arrayBuffer())
  if (!MAGIC.every((byte, i) => start[i] === byte)) throw foreign()
  const size = new DataView(start.buffer).getUint32(MAGIC.length)
  if (!size || size > MAX_HEADER || START + size > file.size) throw unreadable()
  try {
    const header = JSON.parse(await file.slice(START, START + size).text())
    isKeyslot(header.keyslot)
    if (!/^[0-9a-f]{32}$/.test(header.journalId) || !isId(header.revision) || !Number.isInteger(header.manifest) ||
        header.manifest <= OVERHEAD || header.manifest > MAX_MANIFEST + OVERHEAD || START + size + header.manifest > file.size) throw unreadable()
    return { ...header, offset: START + size }
  } catch { throw unreadable() }
}

// Checks the journal and that every photo has its place. Photo bytes are
// authenticated when they are read.
export async function readFile(file, key, header) {
  header ??= await readHeader(file)
  let content
  const end = header.offset + header.manifest
  try { content = await unpack(await unseal(key, fileContext(header), file.slice(header.offset, end))) }
  catch { throw damaged() }
  validate(content.journal)
  if (!Array.isArray(content.photos) || !Number.isSafeInteger(content.saved)) throw damaged()
  const photos = new Map()
  let offset = end
  for (const { id, size } of content.photos) {
    if (!isId(id) || photos.has(id) || !Number.isInteger(size) || size <= 0) throw damaged()
    photos.set(id, file.slice(offset, offset += size + OVERHEAD))
  }
  if (offset !== file.size) throw unreadable()
  return { journal: content.journal, saved: content.saved, photos, journalId: header.journalId }
}

export async function openFile(file, password) {
  const header = await readHeader(file)
  const key = await openKeyslot(header.keyslot, password, header.journalId)
  return { ...await readFile(file, key, header), key }
}
