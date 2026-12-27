// Makes src/bodoni-moda.woff2 from docs/brand/BodoniModa.ttf. Needs hb-subset,
// which is part of HarfBuzz. Run it again only for other characters:
//   node scripts/font.mjs
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { brotliCompressSync, constants } from 'node:zlib'

const at = path => fileURLToPath(new URL('../' + path, import.meta.url))
// Letters of Western and Central European languages, digits, signs and quotes.
const CHARACTERS = 'U+20-7E,U+A0-17F,U+192,U+218-21B,U+1E80-1E85,U+1E9E,U+1EF2-1EF3,U+2010-2015,U+2018-201E,U+2020-2022,U+2026,U+2030,U+2032-2033,U+2039-203A,U+20AC,U+2122,U+2212'
const folder = await mkdtemp(join(tmpdir(), 'lookleaf-font-')), smaller = join(folder, 'font.ttf')
let font
try {
  // One weight, drawn for 14 points: the drawings for larger text have lines
  // so thin that they vanish in headlines on a phone.
  const made = spawnSync('hb-subset', [at('docs/brand/BodoniModa.ttf'), '--unicodes=' + CHARACTERS, '--variations=wght=400,opsz=14', '--no-hinting',
    '--name-IDs=*', '--layout-features=kern,liga,lnum,mark,mkmk,ccmp,locl', '-o', smaller], { encoding: 'utf8' })
  if (made.status !== 0) throw Error(made.stderr || 'hb-subset is missing.')
  font = await readFile(smaller)
} finally { await rm(folder, { recursive: true, force: true }) }

// WOFF2 (https://www.w3.org/TR/WOFF2/) is a list of the tables and one Brotli
// stream with all of them. No table is transformed, which costs a few KB.
const KNOWN = ['cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca', 'prep', 'CFF ', 'VORG', 'EBDT', 'EBLC', 'gasp', 'hdmx', 'kern', 'LTSH', 'PCLT', 'VDMX', 'vhea', 'vmtx', 'BASE', 'GDEF', 'GPOS', 'GSUB', 'EBSC', 'JSTF', 'MATH', 'CBDT', 'CBLC', 'COLR', 'CPAL', 'SVG ', 'sbix', 'acnt', 'avar', 'bdat', 'bloc', 'bsln', 'cvar', 'fdsc', 'feat', 'fmtx', 'fvar', 'gvar', 'hsty', 'just', 'lcar', 'mort', 'morx', 'opbd', 'prop', 'trak', 'Zapf', 'Silf', 'Glat', 'Gloc', 'Feat', 'Sill']
const base128 = value => { const bytes = [value & 127]; while (value >>>= 7) bytes.unshift(value & 127 | 128); return bytes }
const tables = Array.from({ length: font.readUInt16BE(4) }, (_, i) => {
  const entry = 12 + i * 16, start = font.readUInt32BE(entry + 8)
  return { tag: font.toString('latin1', entry, entry + 4), data: Buffer.from(font.subarray(start, start + font.readUInt32BE(entry + 12))) }
}).sort((a, b) => a.tag < b.tag ? -1 : 1)
// The format wants loca right after glyf.
tables.splice(tables.findIndex(table => table.tag === 'glyf') + 1, 0, ...tables.splice(tables.findIndex(table => table.tag === 'loca'), 1))
const head = tables.find(table => table.tag === 'head').data
head.writeUInt16BE(head.readUInt16BE(16) | 1 << 11, 16) // says that the font went through a converter
const directory = Buffer.from(tables.flatMap(({ tag, data }) => {
  const index = KNOWN.indexOf(tag), plain = ['glyf', 'loca'].includes(tag) ? 3 << 6 : 0
  return [plain | (index < 0 ? 63 : index), ...index < 0 ? Buffer.from(tag, 'latin1') : [], ...base128(data.length)]
}))
const body = brotliCompressSync(Buffer.concat(tables.map(table => table.data)), { params: { [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_FONT, [constants.BROTLI_PARAM_QUALITY]: 11 } })
const padded = size => size + 3 & ~3, header = Buffer.alloc(48)
const total = padded(48 + directory.length + body.length)
header.write('wOF2', 'latin1')
header.writeUInt32BE(font.readUInt32BE(0), 4)
header.writeUInt32BE(total, 8)
header.writeUInt16BE(tables.length, 12)
header.writeUInt32BE(tables.reduce((size, { data }) => size + padded(data.length), 12 + 16 * tables.length), 16)
header.writeUInt32BE(body.length, 20)
header.writeUInt16BE(1, 24)
const file = Buffer.concat([header, directory, body])
await writeFile(at('src/bodoni-moda.woff2'), Buffer.concat([file, Buffer.alloc(total - file.length)]))
console.log(`${total} bytes, ${tables.length} tables.`)
