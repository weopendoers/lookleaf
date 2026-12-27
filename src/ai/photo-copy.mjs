// The smaller copy of a photo that goes to OpenAI. The journal's own photo is
// not changed. Drawing it again also drops anything else a file may carry.
import { problem } from './problems.mjs'

export const EDGE = 1024 // enough for fabric and fit, about 900 tokens for a tall photo

export function copySize({ width, height }, edge = EDGE) {
  const scale = Math.min(1, edge / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

// Returns {image, width, height} for buildRequest.
export async function copyForAI(blob, signal) {
  let picture
  try { picture = await createImageBitmap(blob, { imageOrientation: 'from-image' }) } catch { throw problem('PHOTO') }
  const canvas = document.createElement('canvas'), size = copySize(picture)
  try {
    signal?.throwIfAborted()
    Object.assign(canvas, size)
    const context = canvas.getContext('2d', { alpha: false })
    if (!context) throw problem('PHOTO')
    context.imageSmoothingQuality = 'high'
    context.drawImage(picture, 0, 0, size.width, size.height)
    const image = canvas.toDataURL('image/jpeg', 0.85)
    if (!image.startsWith('data:image/jpeg')) throw problem('PHOTO')
    return { image, ...size }
  } finally {
    picture.close()
    canvas.width = canvas.height = 0
  }
}
