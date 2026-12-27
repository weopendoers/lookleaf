// Makes the small copies that the demo shows, and their list. Needs ffmpeg.
//   node scripts/demo/small.mjs <folder with the large originals>
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const target = fileURLToPath(new URL('../../src/demo/', import.meta.url)), width = 768, height = 1024
const lines = readdirSync(process.argv[2]).filter(file => file.endsWith('.jpg')).sort().map(file => {
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', join(process.argv[2], file), '-vf', `scale=${width}:${height}:flags=lanczos`, '-map_metadata', '-1', '-q:v', '5', join(target, file)])
  const bytes = readFileSync(join(target, file))
  return `  ${file.slice(0, -4)}: { file: './demo/${file}', width: ${width}, height: ${height}, size: ${bytes.length}, sha256: '${createHash('sha256').update(bytes).digest('hex')}' },\n`
})
writeFileSync(join(target, 'photos.mjs'), `// The pictures of the demo: a fictional person, made by AI. docs/demo.md says how.
// scripts/demo/small.mjs writes this file.
export const PHOTOS = {
${lines.join('')}}
`)
