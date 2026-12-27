// Shows a reply: paragraphs, lists, bold, italic and code. Everything else,
// such as links, pictures and HTML, stays visible as plain characters.
// Each part ends its search at the next mark of its kind, so that a strange
// reply full of unclosed marks cannot slow down the page.
const INLINE = /(\*\*|__)(?=\S)((?:(?!\1)[^\n])+)(?<=\S)\1|`([^`\n]+)`|(?<![\w*])\*(?=[^\s*])([^*\n]+)(?<=\S)\*(?![\w*])/g
const ITEM = /^\s{0,9}(?:[-*+•]|(\d{1,3})[.)])\s+(.*)$/
const HEADING = /^#{1,6}\s+(\S.*)$/

// [{tag: 'strong' | 'em' | 'code' | null, text}]
function parts(text) {
  const found = []
  let end = 0
  for (const match of text.matchAll(INLINE)) {
    if (match.index > end) found.push({ tag: null, text: text.slice(end, match.index) })
    const [source, , bold, code, italic] = match
    found.push({ tag: bold ? 'strong' : code ? 'code' : 'em', text: bold ?? code ?? italic })
    end = match.index + source.length
  }
  if (end < text.length) found.push({ tag: null, text: text.slice(end) })
  return found
}

// [{tag: 'p' | 'ul' | 'ol', start?, lines: [parts]}]. A paragraph has one line
// that can hold line breaks, a list one per item.
export function parseReply(text) {
  const blocks = []
  let lines = [], list = null
  function paragraph() {
    if (lines.length) blocks.push({ tag: 'p', lines: [parts(lines.join('\n'))] })
    lines = []
  }
  for (const line of text.split(/\r?\n/)) {
    const item = ITEM.exec(line), heading = HEADING.exec(line)
    if (item) {
      paragraph()
      const tag = item[1] ? 'ol' : 'ul'
      if (list?.tag !== tag) blocks.push(list = { tag, ...(item[1] ? { start: Number(item[1]) } : {}), lines: [] })
      list.lines.push(parts(item[2]))
    } else if (!line.trim()) paragraph()
    else {
      list = null
      if (heading) { paragraph(); blocks.push({ tag: 'p', lines: [[{ tag: 'strong', text: heading[1].trimEnd().replace(/ #+$/, '') }]] }) }
      else lines.push(line)
    }
  }
  paragraph()
  return blocks
}

// Elements for the page. Style p with white-space: pre-line to keep line breaks.
export function replyNodes(text, page = document) {
  const fill = (node, line) => {
    node.append(...line.map(part => {
      if (!part.tag) return page.createTextNode(part.text)
      const inner = page.createElement(part.tag)
      inner.textContent = part.text
      return inner
    }))
    return node
  }
  return parseReply(text).map(block => {
    const node = page.createElement(block.tag)
    if (block.tag === 'p') return fill(node, block.lines[0])
    if (block.start) node.start = block.start
    node.append(...block.lines.map(line => fill(page.createElement('li'), line)))
    return node
  })
}
