// Keeps every reply of a run where others can read and judge it. The cases and
// pictures are fictional.
import { mkdir, writeFile } from 'node:fs/promises'
import { CASES } from './cases.mjs'

const quote = text => text.split('\n').map(line => ('> ' + line).trimEnd()).join('\n')
export async function saveReplies(name, { title, model, notes = [], rows }) {
  const parts = ['# ' + title, '', `Model \`${model}\`, ${rows.length} replies. ${notes.join(' ')}`.trim(), '',
    'Pictures are in [pictures/](../pictures/). “Checks” are automatic and only hints.']
  for (const [id, group] of Map.groupBy(rows, row => row.id)) {
    const item = CASES.find(item => item.id === id)
    parts.push('', '## ' + id, '', '**Question:** ' + group[0].question)
    if (item.photos) parts.push('', '**Photos:** ' + item.photos.map(({ file, date, note }) => `${file}.jpg, ${date ?? 'no date'}` + (note ? `, note “${note}”` : '')).join('; '))
    if (item.about) parts.push('', '**About Me:** ' + item.about.text + ' Remembered: ' + item.about.memories.join('; '))
    if (item.earlier) parts.push('', '**Earlier:** ' + item.earlier.map(({ role, text }) => (role === 'user' ? 'Person: ' : 'Reply: ') + text).join(' / '))
    parts.push('', '**Look for:** ' + item.look)
    group.forEach((row, i) => {
      parts.push('', `${i + 1}. ${row.state}. Checks: ${row.wrong.length ? row.wrong.join(', ') : 'ok'}.`, '', quote(row.text || '(no text)'))
      if (item.remember) parts.push('', `Memory offered: ${row.memory ?? 'none'}.` + (row.suggested === undefined ? '' : ` Written by the model before the filter: ${row.suggested ?? 'none'}.`))
    })
  }
  const folder = new URL('./replies/', import.meta.url)
  await mkdir(folder, { recursive: true })
  await writeFile(new URL(name + '.md', folder), parts.join('\n') + '\n')
}
