// Says so in plain words when a browser is too old, instead of a screen that
// breaks halfway. This file must run in browsers that cannot run the app, so it
// uses only old JavaScript. docs/architecture.md says where the versions are from.
(function () {
  var main = document.getElementById('main');
  if (window.AbortSignal && AbortSignal.any && Map.groupBy && window.CompressionStream) return;
  main.setAttribute('data-too-old', ''); // app/app.mjs stops when it sees this
  main.innerHTML = '<div class="entry"><h1>Update your browser to use Lookleaf</h1>' +
    '<p>Lookleaf needs a newer browser to keep your journal safe. It works from Safari 17.4, Chrome 117, Edge 117 and Firefox 124.</p>' +
    '<p>On an iPhone or iPad, install the latest software in Settings › General › Software Update. All browsers there need it.</p>' +
    '<p>If you already have a journal in this browser, it stays as it is. Do not clear your browser’s data.</p></div>';
})();
