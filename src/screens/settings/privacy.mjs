// The public page /privacy, shown inside the app so that nobody has to leave it.
import { button, group, hint, problem, run } from '../../ui.mjs'

export function privacy(root, { signal }) {
  const body = group('stack', hint('Opening…')), report = problem()
  async function load() {
    try {
      const response = await fetch('./privacy', { signal })
      if (!response.ok) throw Error()
      const page = new DOMParser().parseFromString(await response.text(), 'text/html'), sections = [...page.querySelectorAll('main > section, main > .hint')]
      if (!sections.length) throw Error()
      body.replaceChildren(...sections.map(node => document.adoptNode(node)))
    } catch {
      if (signal.aborted) return
      report.show('Connect to the internet to read this page.')
      const again = button('Try again', () => run(again, 'Opening…', report, load))
      body.replaceChildren(report.node, again)
    }
  }
  root.append(body)
  void load()
}
