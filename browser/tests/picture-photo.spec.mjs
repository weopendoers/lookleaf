import { expect, test } from '@playwright/test'

// What phones add to a JPEG: “turn me” and the place, as real Exif fields.
const PLACE = 'FICTIONAL-PLACE'
function exif() {
  const tiff = Buffer.alloc(200), entry = (at, tag, type, count, value) => { tiff.writeUInt16BE(tag, at); tiff.writeUInt16BE(type, at + 2); tiff.writeUInt32BE(count, at + 4); type === 3 ? tiff.writeUInt16BE(value, at + 8) : tiff.writeUInt32BE(value, at + 8) }
  tiff.write('MM\0*\0\0\0\x08', 'latin1')
  tiff.writeUInt16BE(2, 8)
  entry(10, 0x0112, 3, 1, 6) // Orientation: turn right by 90 degrees to show it.
  entry(22, 0x8825, 4, 1, 40) // where the GPS fields are
  tiff.writeUInt16BE(3, 40)
  entry(42, 0x0001, 2, 2, 0x4e000000) // N
  entry(54, 0x0002, 5, 3, 90) // latitude: 12° 34' 56"
  entry(66, 0x001b, 7, PLACE.length, 120)
  ;[12, 1, 34, 1, 56, 1].forEach((value, i) => tiff.writeUInt32BE(value, 90 + i * 4))
  tiff.write(PLACE, 120, 'latin1')
  const body = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]), head = Buffer.from([0xff, 0xe1, 0, 0])
  head.writeUInt16BE(body.length + 2, 2)
  return Buffer.concat([head, body])
}

test('a sideways photo with its place is sent upright and without the place', async ({ page }) => {
  await page.goto('/')
  const result = await page.evaluate(async exif => {
    const { changeOutfit, copyForPicture } = await import('./ai/pictures.mjs')
    const bytes = text => Uint8Array.from(atob(text), letter => letter.charCodeAt(0)), read = data => new TextDecoder('latin1').decode(data)
    // Stored lying: red on the left, blue on the right. Upright: red above blue.
    const canvas = Object.assign(document.createElement('canvas'), { width: 800, height: 600 }), context = canvas.getContext('2d')
    for (const [color, x] of [['#e00000', 0], ['#0000e0', 400]]) { context.fillStyle = color; context.fillRect(x, 0, 400, 600) }
    const plain = bytes(canvas.toDataURL('image/jpeg').split(',')[1])
    const file = new Blob([plain.slice(0, 2), bytes(exif), plain.slice(2)], { type: 'image/jpeg' })

    const photo = await copyForPicture(file, { ai: false }), bodies = []
    const answer = data => async (_, { body }) => { bodies.push(body); return new Response(JSON.stringify({ data: [{ b64_json: data }] })) }
    const ask = data => changeOutfit({ wish: 'A navy suit', photo, confirmed: { self: true, adult: true } }, 'sk-fictional-key-for-tests-0000000000', { fetch: answer(data) })
    const made = await ask(photo.image.split(',')[1]), broken = await ask(btoa('\xff\xd8 no picture \xff\xd9'))

    const body = JSON.parse(bodies[0]), sent = bytes(body.images[0].image_url.split(',')[1])
    const picture = await createImageBitmap(new Blob([sent]), { imageOrientation: 'none' })
    Object.assign(canvas, { width: picture.width, height: picture.height })
    context.drawImage(picture, 0, 0)
    const color = part => { const [r, , b] = context.getImageData(picture.width / 2, picture.height * part, 1, 1).data; return r > 150 && b < 80 ? 'red' : b > 150 && r < 80 ? 'blue' : 'other' }
    return { before: read(await file.arrayBuffer()), sent: read(sent), body: { size: body.size, images: body.images.length }, copy: [photo.width, photo.height, photo.ai],
      width: picture.width, height: picture.height, colors: [color(0.1), color(0.9)],
      made: [made.state, made.picture?.width, made.picture?.height], broken: [broken.state, broken.problem?.code] }
  }, exif().toString('base64'))

  expect(result.before).toContain(PLACE)
  for (const trace of [PLACE, 'Exif', 'http://ns.adobe.com']) expect(result.sent).not.toContain(trace)
  expect([result.width, result.height, result.body, result.copy]).toEqual([1152, 1536, { size: '1152x1536', images: 1 }, [1152, 1536, false]])
  expect(result.colors).toEqual(['red', 'blue'])
  // The browser really opens what comes back.
  expect(result.made).toEqual(['done', 1152, 1536])
  expect(result.broken).toEqual(['failed', 'BROKEN'])
})
