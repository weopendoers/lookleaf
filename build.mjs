import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, extname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

export const contentTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
};

export const securityHeaders = {
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "media-src 'self' blob:",
    "connect-src 'self' https://api.openai.com https://www.googleapis.com",
    "frame-src 'none'",
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '),
  'Cache-Control': 'no-cache, no-transform',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
};

// Not part of the copy for offline use. Cloudflare Pages redirects the privacy
// page to an address without .html, and the pictures load only in the demo.
export const onlineOnly = path => path === 'privacy.html' || /^demo\/.+\.jpg$/.test(path);

async function sourceFiles(directory, relative = '') {
  const files = [];
  for (const entry of await readdir(join(directory, relative), { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const path = relative + entry.name;
    if (entry.isDirectory()) {
      files.push(...await sourceFiles(directory, path + '/'));
    } else if (entry.isFile() && Object.hasOwn(contentTypes, extname(path))) {
      if (/[\\\r\n]/.test(path)) throw new Error('Unsupported character in an asset path.');
      files.push(path);
    }
  }
  return files;
}

function hash(bytes, encoding = 'hex') {
  return createHash('sha256').update(bytes).digest(encoding);
}

// Cloudflare tells browsers to reuse these types for hours, whatever _headers says.
// Scripts, pages and the web manifest keep our no-cache rule and their plain names.
const cachedTypes = ['.css', '.jpg', '.png', '.svg', '.woff2'];
const cachedReference = /(?<=["'(`])\.\/([\w./-]+\.(?:css|jpg|png|svg|woff2))(?=["')`])/g;

// Put a digest of the content in each name, so new code never runs with an old file.
// The offline worker rejects query strings, so the digest belongs to the path.
function nameByContent(output) {
  const names = new Map();
  const link = (path, bytes) => bytes.toString('utf8').replace(cachedReference, (_, target) => {
    if (!names.has(target)) throw new Error(`Missing asset ./${target} in src/${path}`);
    return './' + names.get(target);
  });
  const rename = path => {
    const type = extname(path);
    const bytes = output.get(path);
    names.set(path, `${path.slice(0, -type.length)}.${hash(bytes).slice(0, 12)}${type}`);
    output.delete(path);
    output.set(names.get(path), bytes);
  };
  const cached = [...output.keys()].filter(path => cachedTypes.includes(extname(path)));
  // Stylesheets name pictures and fonts, so their own digest has to come last.
  for (const path of cached.filter(path => extname(path) !== '.css')) rename(path);
  for (const path of cached.filter(path => extname(path) === '.css')) {
    output.set(path, link(path, output.get(path)));
    rename(path);
  }
  for (const [path, bytes] of output) {
    if (!cachedTypes.includes(extname(path))) output.set(path, link(path, bytes));
  }
}

// Without this a browser finds each script only after reading the one that
// imports it, one round trip after another on a phone.
export function preloadModules(output, page = 'index.html') {
  const html = output.get(page).toString('utf8'), found = new Set();
  function visit(path) {
    if (found.has(path)) return;
    if (!output.has(path)) throw new Error(`Missing module src/${path}`);
    found.add(path);
    for (const [, target] of output.get(path).toString('utf8').matchAll(/^(?:import|export)\b[^'"\n]*['"](\.{1,2}\/[^'"]+)['"]/gm)) {
      visit(posix.join(posix.dirname(path), target));
    }
  }
  for (const [, entry] of html.matchAll(/<script type="module" src="\.\/([^"]+)"/g)) visit(entry);
  const links = [...found].map(path => `<link rel="modulepreload" href="./${path}">\n`).join('');
  output.set(page, html.replace('</head>', () => links + '</head>'));
}

// Keep the public version independent of journal formats and build identifiers.
export function validateAppVersion(metadata, source) {
  const exported = /^export const APP_VERSION\s*=\s*(['"])([^'"]+)\1;?$/m.exec(source)?.[2];
  if (!/^0\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(exported) || exported !== metadata.version) {
    throw new Error('Expected matching prelaunch 0.x.y versions in package.json and APP_VERSION.');
  }
  return exported;
}

async function build() {
  const root = dirname(fileURLToPath(import.meta.url));
  const src = join(root, 'src');
  const dist = join(root, 'dist');
  const files = (await sourceFiles(src)).sort();
  for (const required of ['index.html', 'sw.js', 'app/version.mjs', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'icon.svg', 'logo.svg']) {
    if (!files.includes(required)) throw new Error(`Missing required PWA asset: src/${required}`);
  }

  const output = new Map();
  for (const path of files) output.set(path, await readFile(join(src, path)));
  const metadata = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  const appVersion = validateAppVersion(metadata, output.get('app/version.mjs').toString());
  const client = process.env.GOOGLE_CLIENT_ID?.trim();
  if (client && output.has('config.mjs')) {
    if (!/^[0-9]+-[a-z0-9-]+\.apps\.googleusercontent\.com$/i.test(client)) {
      throw new Error('Expected a public Google web client ID.');
    }
    output.set('config.mjs', 'export const GOOGLE_CLIENT_ID = ' + JSON.stringify(client) + ';\n');
  }
  // Without a client this version has no Google Drive, so the page about data says nothing of it.
  if (output.has('privacy.html')) {
    const page = output.get('privacy.html').toString('utf8');
    output.set('privacy.html', Buffer.from(page.replace(client ? /<!-- \/?drive -->\n?/g : /<!-- drive -->[^]*?<!-- \/drive -->\n?/g, '')));
  }
  // Only for tests: the letters of another device, such as Verdana, which are wider.
  const font = process.env.LOOKLEAF_TEST_FONT;
  if (font) {
    const style = output.get('style.css').toString('utf8'), start = '--text: ';
    if (!/^[A-Za-z ]+$/.test(font) || !style.includes(start)) throw new Error('LOOKLEAF_TEST_FONT must be the name of a font.');
    output.set('style.css', Buffer.from(style.replace(start, () => `${start}"${font}", `)));
    console.log(`Text in ${font}, for tests only.`);
  }
  const worker = output.get('sw.js').toString('utf8');
  output.delete('sw.js');
  nameByContent(output);
  preloadModules(output);
  const headers = '/*\n' + Object.entries(securityHeaders)
    .map(([name, value]) => `  ${name}: ${value}\n`).join('')
    + `\n/*.mjs\n  Content-Type: ${contentTypes['.mjs']}\n`;
  const assets = [...output].sort(([a], [b]) => a < b ? -1 : 1).filter(([path]) => !onlineOnly(path)).map(([path, bytes]) => [
    path === 'index.html' ? './' : './' + path.split('/').map(encodeURIComponent).join('/'),
    'sha256-' + hash(bytes, 'base64'),
  ]);
  // Change compatibility before a storage change that older clients cannot read and write.
  const manifest = { compatibility: 1, appVersion, assets, sourceHash: hash(JSON.stringify([worker, headers])) };
  const version = hash(JSON.stringify(manifest));
  output.set('sw.js', worker
    .replace('BUILD_VERSION', () => JSON.stringify(version))
    .replace('BUILD_MANIFEST', () => JSON.stringify(manifest, null, 2)));
  output.set('_headers', headers);
  if (output.has('config.mjs')) output.set('release.txt', version + '\n');
  output.set('SHA256SUMS', [...output.keys()].sort()
    .map(path => `${hash(output.get(path))}  ${path}\n`).join(''));

  const staging = await mkdtemp(join(root, '.dist-'));
  try {
    for (const [path, bytes] of output) {
      const target = join(staging, path);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, bytes);
    }
    await rm(dist, { recursive: true, force: true });
    await rename(staging, dist);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
  console.log(`Built ${assets.length} shell assets (${version.slice(0, 12)}).`);
}

if (import.meta.main) await build();
