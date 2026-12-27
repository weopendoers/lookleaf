// Small building blocks for screens. Text is always set as text, never parsed as HTML.

// Words that only work letter by letter: addresses, folder and file names, and
// how a key starts. A browser that translates the page must leave them alone.
const EXACT = /([^\s@]+@[\w.-]*\w|(?:My Drive › )?OpenDoers › Lookleaf|\.lookleaf\b|“sk-”)/
export function exact(text) {
  const node = document.createElement('span')
  node.textContent = text
  node.translate = false
  return node
}
export function write(node, text) {
  const parts = String(text).split(EXACT)
  if (parts.length === 1) node.textContent = text
  else node.replaceChildren(...parts.map((part, i) => i % 2 ? exact(part) : part))
}

export function element(tag, text = '', className = '') {
  const node = document.createElement(tag)
  write(node, text)
  if (className) node.className = className
  return node
}
export function button(text, action, className) {
  const node = element('button', text, className)
  node.type = 'button'
  node.addEventListener('click', action)
  return node
}
export function group(className, ...children) {
  const node = element('div', '', className)
  node.append(...children.filter(Boolean))
  return node
}
export const hint = text => element('p', text, 'hint')

let count = 0
const newId = () => 'field-' + ++count

// A labeled input, select or text area. hintText is read out with the field.
export function field(label, input, hintText) {
  const id = input.id ||= newId(), name = element('label', label)
  name.htmlFor = id
  const node = group('field', name, input)
  if (hintText) {
    const more = hint(hintText)
    more.id = id + '-hint'
    input.setAttribute('aria-describedby', more.id)
    node.append(more)
  }
  return node
}
export function input(type, { value = '', ...options } = {}) {
  const node = document.createElement(type === 'textarea' ? 'textarea' : 'input')
  if (type !== 'textarea') node.type = type
  Object.assign(node, options, type === 'file' ? {} : { value })
  return node
}
export function checkbox(label, checked, hintText) {
  const box = input('checkbox', { checked }), row = field(label, box, hintText)
  row.classList.add('check')
  return { box, row }
}
// options: [{value, label, hint}]
export function choices(legend, options, value, onChange = () => {}) {
  const node = element('fieldset'), name = newId()
  node.append(element('legend', legend))
  for (const option of options) {
    const radio = input('radio', { name, value: String(option.value), checked: option.value === value })
    radio.addEventListener('change', () => onChange(option.value))
    const row = field(option.label, radio, option.hint)
    row.classList.add('check')
    node.append(row)
  }
  return { node, get value() { return options.find(option => String(option.value) === node.querySelector(':checked')?.value)?.value } }
}

// A choice between two or three that counts at once. options: [{value, text, icon}]
export function switcher(label, options, value, onChange) {
  const buttons = options.map(option => button(option.text, () => {
    if (option.value === value) return
    set(option.value)
    onChange(option.value)
  }, option.icon))
  const node = group('switch', ...buttons)
  node.setAttribute('role', 'group')
  node.setAttribute('aria-label', label)
  function set(next) {
    value = next
    options.forEach((option, i) => buttons[i].setAttribute('aria-pressed', option.value === value))
  }
  set(value)
  return { node, set }
}

// Problems appear next to what caused them and are read out. calm: without red,
// where nothing went wrong and something is only still missing.
export function problem({ calm = false } = {}) {
  const node = element('p', '', calm ? 'problem calm' : 'problem')
  node.setAttribute('role', 'alert')
  node.hidden = true
  return { node, show(error) {
    const text = typeof error === 'string' ? error : error?.code ? error.message : 'Something went wrong. Try again.'
    write(node, text)
    node.hidden = !text
  }, clear() { node.textContent = ''; node.hidden = true } }
}

// The rows of Settings: an icon, a short name and the value now. What can be
// changed at once is changed right in the row. icon: a class of icons.css.
export function rows(title, ...nodes) {
  const node = element('section', '', 'rows')
  node.append(...[title && element('h2', title), ...nodes.flat()].filter(Boolean))
  return node
}
function rowName(name, more) {
  const node = group('name', element('span', name))
  if (more) node.append(element('span', more, 'hint'))
  return node
}
// open leads to a page and gets an arrow, action does something at once. With
// neither the row only shows its value. show() puts in another value and second line.
export function settingRow({ icon, name, value = '', more, open, action, danger }) {
  const act = open ?? action, node = act ? button('', act) : element('div')
  node.className = ['setting', icon, open && 'opens', danger && 'danger'].filter(Boolean).join(' ')
  const show = (value, more) => node.replaceChildren(...[rowName(name, more), value && element('span', value, 'value')].filter(Boolean))
  show(value, more)
  return { node, show }
}
// read: what is in effect. change(value): save it. Whatever happens, also after
// a problem or a No to a question, the row then shows what is true. all: the row
// and the place for a problem below it.
function changingRow({ icon, name, more, read, change }, box, value) {
  const node = element('label', '', 'setting ' + icon), report = problem()
  node.append(rowName(name, more), box)
  const show = () => { box[value] = read() }
  box.addEventListener('change', async () => {
    report.clear()
    try { await change(box[value]) }
    catch (error) { if (node.isConnected) report.show(error) }
    show()
  })
  show()
  return { node, box, show, all: [node, report.node] }
}
export function switchRow(options) {
  const box = input('checkbox')
  box.setAttribute('role', 'switch')
  return changingRow(options, box, 'checked')
}
// options: [{value, text}]. The device shows its own list.
export function selectRow({ options, ...rest }) {
  const box = element('select')
  box.append(...options.map(({ value, text }) => Object.assign(element('option', text), { value })))
  return changingRow(rest, box, 'value')
}

// Runs a slow action once, shows that it is working and reports a problem.
export async function run(control, working, report, action) {
  if (control.disabled) return
  const text = control.textContent, focused = control === document.activeElement
  control.disabled = true
  if (working) control.textContent = working
  report?.clear()
  try { return await action() }
  catch (error) { if (error?.name !== 'AbortError' && error?.code !== 'CLOSED') report ? report.show(error) : console.error(error.code ?? error.name) }
  finally {
    control.disabled = false
    control.textContent = text
    // A disabled or removed button drops the focus to the page. Give it back.
    if (focused && (!document.activeElement || document.activeElement === document.body)) {
      (control.isConnected ? control : document.querySelector('main h1'))?.focus({ preventScroll: true })
    }
  }
}

export function form(onSubmit, ...children) {
  const node = element('form')
  node.noValidate = true
  node.append(...children.filter(Boolean))
  // A problem is about what was there before. Correcting it clears the message.
  node.addEventListener('input', () => { for (const old of node.querySelectorAll('.problem')) { old.textContent = ''; old.hidden = true } })
  node.addEventListener('submit', event => { event.preventDefault(); onSubmit() })
  return node
}
export function submit(text) {
  const node = element('button', text, 'primary')
  node.type = 'submit'
  return node
}

// Resolves true only if the person confirms. Back and Escape mean no.
export function ask({ title, text, confirm, cancel = 'Cancel', danger = false }, signal) {
  return new Promise(resolve => {
    const node = element('dialog'), heading = element('h2', title)
    heading.id = newId()
    node.setAttribute('aria-labelledby', heading.id)
    const yes = button(confirm, () => node.close('yes'), danger ? 'danger' : 'primary'), no = button(cancel, () => node.close())
    node.append(heading, ...[text].flat().map(line => element('p', line)), group('row', yes, no))
    node.addEventListener('close', () => { node.remove(); resolve(node.returnValue === 'yes') })
    signal?.addEventListener('abort', () => node.close(), { once: true })
    document.body.append(node)
    node.showModal()
    if (danger) no.focus()
  })
}

// A button for what is seldom needed. It opens a short list in words, next to
// itself. read returns [{text, action, danger}] when it opens, false for none.
// Escape, Back, a tap outside and the end of the screen close it.
export function more(read, { signal, label = 'More' } = {}) {
  const opener = button(label, () => {
    const node = element('dialog', '', 'more-menu'), scope = new AbortController()
    node.setAttribute('aria-label', label)
    node.append(...read().filter(Boolean).map(({ text, action, danger }) => button(text, () => {
      node.close() // The focus is back on the opener before the action starts.
      action()
    }, danger ? 'danger' : '')))
    // Below the opener, or above it where there is more room. Never over it.
    function place() {
      if (!opener.isConnected) return node.close()
      const at = opener.getBoundingClientRect(), wide = document.documentElement.clientWidth, high = innerHeight, edge = 8
      const below = high - at.bottom, up = below < node.scrollHeight + 2 * edge && at.top > below
      const left = at.left + at.width / 2 > wide / 2 ? at.right - node.offsetWidth : at.left
      Object.assign(node.style, { left: Math.max(edge, Math.min(left, wide - node.offsetWidth - edge)) + 'px', maxHeight: (up ? at.top : below) - 2 * edge + 'px',
        top: up ? 'auto' : at.bottom + edge + 'px', bottom: up ? high - at.top + edge + 'px' : 'auto' })
    }
    node.addEventListener('click', event => { if (event.target === node) node.close() })
    node.addEventListener('keydown', event => {
      const rows = [...node.children], now = rows.indexOf(document.activeElement)
      const next = { ArrowDown: now + 1, ArrowUp: now - 1, Home: 0, End: -1 }[event.key]
      if (next === undefined) return
      event.preventDefault()
      rows.at(next % rows.length).focus()
    })
    node.addEventListener('close', () => { scope.abort(); node.remove(); opener.setAttribute('aria-expanded', 'false') })
    signal?.addEventListener('abort', () => node.close(), { signal: scope.signal })
    for (const type of ['scroll', 'resize']) addEventListener(type, place, { signal: scope.signal })
    document.body.append(node)
    node.showModal()
    place()
    opener.setAttribute('aria-expanded', 'true')
  }, 'quiet')
  opener.setAttribute('aria-haspopup', 'dialog')
  opener.setAttribute('aria-expanded', 'false')
  return opener
}

export function dateText(date, options = { dateStyle: 'medium' }) {
  return new Date(date + 'T12:00:00').toLocaleDateString('en-US', options)
}
export const timeText = time => new Date(time).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })
export function sizeText(bytes) {
  if (bytes < 1e6) return Math.max(1, Math.round(bytes / 1e3)) + ' KB'
  return bytes < 1e9 ? (bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0) + ' MB' : (bytes / 1e9).toFixed(1) + ' GB'
}
