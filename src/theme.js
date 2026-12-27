// Shows the chosen colors before anything is drawn, so no page starts in the
// wrong ones. The head of each page runs it before the style sheet. theme.mjs
// lists the themes and is what the app uses. The choice is all it stores.
(function () {
  var root = document.documentElement, dark = matchMedia('(prefers-color-scheme: dark)')
  var KEY = 'lookleaf-theme', choice = '', kept = null // kept: the choice outside a trial
  function read() { try { choice = localStorage.getItem(KEY) || '' } catch (error) { /* Storage is off. The choice lasts until the page closes. */ } }
  // 'berry dark'. style.css ignores a theme it does not know.
  function show() {
    var words = choice.split(' '), fixed = words[1] === 'light' || words[1] === 'dark'
    var mode = fixed ? words[1] : dark.matches ? 'dark' : 'light', bars = document.querySelectorAll('meta[name="theme-color"]')
    root.setAttribute('data-theme', words[0])
    root.setAttribute('data-mode', mode)
    // The browser bar: one color for each mode.
    for (var i = 0; i < bars.length; i++) bars[i].media = bars[i].getAttribute('data-for') === mode ? 'all' : 'not all'
  }
  window.lookleafTheme = {
    get: function () { return choice },
    // In a trial, choices are shown but not kept. Afterwards it is as before.
    trial: function (on) {
      if (on === (kept !== null)) return
      if (on) kept = choice
      else { choice = kept; kept = null; read() }
      show()
    },
    set: function (next) {
      choice = next
      if (kept === null) try { localStorage.setItem(KEY, next) } catch (error) { /* See above. */ }
      show()
    }
  }
  read()
  show()
  dark.addEventListener('change', show)
  addEventListener('storage', function (event) { if (kept === null && (event.key === KEY || event.key === null)) { choice = event.newValue || ''; show() } }) // another tab
})()
