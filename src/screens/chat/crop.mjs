// The arithmetic of cropping and covering. A box is {x, y, width, height} in
// shares of a picture, from 0 to 1. Edits never change: each step is a new one.
export const UNTOUCHED = { crop: { x: 0, y: 0, width: 1, height: 1 }, covers: [] }
const SMALLEST = 0.02

// The box between two points, kept inside the picture. A thin one, such as over a
// line of text, gets the smallest width or height. null for a tap or a tiny one.
export function boxBetween(a, b) {
  const inside = value => Math.min(1, Math.max(0, value))
  const [left, right] = [inside(a.x), inside(b.x)].sort((x, y) => x - y), [top, bottom] = [inside(a.y), inside(b.y)].sort((x, y) => x - y)
  if (right - left < SMALLEST && bottom - top < SMALLEST) return null
  const [x, width] = wide(left, right), [y, height] = wide(top, bottom)
  return { x, y, width, height }
}
function wide(from, to) {
  if (to - from >= SMALLEST) return [from, to - from]
  return [Math.min(1 - SMALLEST, Math.max(0, (from + to - SMALLEST) / 2)), SMALLEST]
}
// A box drawn on the visible part, as shares of the whole photo.
const onPhoto = ({ crop }, box) => ({ x: crop.x + box.x * crop.width, y: crop.y + box.y * crop.height, width: box.width * crop.width, height: box.height * crop.height })
export const cropTo = (edit, box) => ({ ...edit, crop: onPhoto(edit, box) })
export const cover = (edit, box) => ({ ...edit, covers: [...edit.covers, onPhoto(edit, box)] })

// Arrow keys move a box, and change its size with grow.
export function nudge(box, key, grow) {
  const step = 0.02, x = key === 'ArrowLeft' ? -step : key === 'ArrowRight' ? step : 0, y = key === 'ArrowUp' ? -step : key === 'ArrowDown' ? step : 0
  const within = (value, low, high) => Math.min(high, Math.max(low, value))
  return grow ? { ...box, width: within(box.width + x, SMALLEST, 1 - box.x), height: within(box.height + y, SMALLEST, 1 - box.y) }
    : { ...box, x: within(box.x + x, 0, 1 - box.width), y: within(box.y + y, 0, 1 - box.height) }
}

// Draw the edited picture so that its longer side has at most edge pixels.
export function draw(canvas, picture, { crop, covers }, edge = Infinity) {
  const from = { x: crop.x * picture.width, y: crop.y * picture.height, width: crop.width * picture.width, height: crop.height * picture.height }
  const scale = Math.min(1, edge / Math.max(from.width, from.height)), context = canvas.getContext('2d', { alpha: false })
  canvas.width = Math.max(1, Math.round(from.width * scale))
  canvas.height = Math.max(1, Math.round(from.height * scale))
  context.drawImage(picture, from.x, from.y, from.width, from.height, 0, 0, canvas.width, canvas.height)
  context.fillStyle = '#22272b'
  for (const box of covers) {
    // One pixel more on each side, so that nothing shines through at the edge.
    context.fillRect((box.x - crop.x) / crop.width * canvas.width - 1, (box.y - crop.y) / crop.height * canvas.height - 1,
      box.width / crop.width * canvas.width + 2, box.height / crop.height * canvas.height + 2)
  }
}
