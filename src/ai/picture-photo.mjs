// The copy of a personal photo that goes to OpenAI for an outfit change. It has
// exactly the size of the result, so that before and after can lie on top of
// each other. Drawing it again also drops anything else a file may carry.
import { pictureProblem } from './picture-problems.mjs'
import { pictureSize } from './picture-request.mjs'

// Where to draw a photo so that it fills the size. Less than two percent is cut off.
export function placePhoto(photo, size) {
  const scale = Math.max(size.width / photo.width, size.height / photo.height)
  const width = photo.width * scale, height = photo.height * scale
  return { x: (size.width - width) / 2, y: (size.height - height) / 2, width, height }
}

// blob  the original photo
// ai    true or false, always: whether AI made this photo, from its mark in the
//       journal. Such a picture is refused, so that small errors do not add up.
// Returns {image, width, height, ai: false}. Show image as the “before” picture.
export async function copyForPicture(blob, { ai, signal } = {}) {
  if (typeof ai !== 'boolean') throw new TypeError('copyForPicture needs to know whether AI made the photo')
  if (ai) throw pictureProblem('ORIGINAL')
  let picture
  try { picture = await createImageBitmap(blob, { imageOrientation: 'from-image' }) } catch { throw pictureProblem('PHOTO') }
  const canvas = document.createElement('canvas')
  try {
    signal?.throwIfAborted()
    const size = pictureSize(picture), place = placePhoto(picture, size)
    Object.assign(canvas, size)
    const context = canvas.getContext('2d', { alpha: false })
    if (!context) throw pictureProblem('PHOTO')
    context.imageSmoothingQuality = 'high'
    context.drawImage(picture, place.x, place.y, place.width, place.height)
    const image = canvas.toDataURL('image/jpeg', 0.92)
    if (!image.startsWith('data:image/jpeg')) throw pictureProblem('PHOTO')
    return { image, ...size, ai }
  } finally {
    picture.close()
    canvas.width = canvas.height = 0
  }
}
