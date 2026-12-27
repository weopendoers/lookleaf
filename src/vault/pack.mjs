// Makes the journal in a file smaller before it is encrypted. The copy in the
// browser stays as it is: it never travels, and every small edit writes it.
import { failure } from '../journal/model.mjs'

// Of the text, before packing and after unpacking. A tiny file can unpack to
// gigabytes, so reading stops here.
export const MAX_TEXT = 64 * 1024 * 1024
const encoder = new TextEncoder()
const through = (bytes, stream) => new Blob([bytes]).stream().pipeThrough(stream)

export async function pack(value, max = MAX_TEXT) {
  const bytes = encoder.encode(JSON.stringify(value))
  if (bytes.length > max) throw failure('TOO_LARGE', 'The notes and chats in this journal are too large to save in one file.')
  return new Response(through(bytes, new CompressionStream('gzip'))).arrayBuffer()
}

// Rejects if the bytes are damaged, cut off or too large when unpacked.
export async function unpack(bytes, max = MAX_TEXT) {
  const reader = through(bytes, new DecompressionStream('gzip')).getReader(), decoder = new TextDecoder('utf-8', { fatal: true })
  let size = 0, text = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return JSON.parse(text + decoder.decode())
    size += value.length
    if (size > max) {
      await reader.cancel().catch(() => {})
      throw new RangeError('Too large')
    }
    text += decoder.decode(value, { stream: true })
  }
}
