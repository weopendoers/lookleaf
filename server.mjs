import { readFile, realpath, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contentTypes, securityHeaders } from './build.mjs';

const host = '127.0.0.1';
const defaultPort = 47655;
// Request paths are resolved against a fixed origin. The listening port is separate.
const origin = `http://${host}`;
const dist = new URL('./dist/', import.meta.url);

function reply(response, status, headers, bytes) {
  response.writeHead(status, { ...securityHeaders, ...headers });
  response.end(bytes);
}

export async function previewServer(directory, base = '/') {
  if (!/^\/(?:[A-Za-z0-9_-]+\/)*$/.test(base)) {
    throw new Error('LOOKLEAF_BASE_PATH must be a path such as / or /lookleaf/.');
  }
  const root = await realpath(directory);

  return createServer(async (request, response) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      reply(response, 405, { Allow: 'GET, HEAD' });
      return;
    }

    let path;
    try {
      const url = new URL(request.url, origin);
      if (url.origin !== origin) throw new Error();
      if (base !== '/' && url.pathname === base.slice(0, -1)) {
        reply(response, 308, { Location: base + url.search });
        return;
      }
      if (!url.pathname.startsWith(base)) throw new Error();
      path = decodeURIComponent(url.pathname.slice(base.length)) || 'index.html';
      if (path.split('/').some(part => !part || part.startsWith('.') || part.includes('\\'))) {
        throw new Error();
      }
      if (path === 'privacy') path += '.html';
    } catch {
      reply(response, 404);
      return;
    }

    const type = contentTypes[extname(path)];
    if (!type) {
      reply(response, 404);
      return;
    }

    try {
      const file = await realpath(join(root, path));
      if (!file.startsWith(root + sep) || !(await stat(file)).isFile()) {
        reply(response, 404);
        return;
      }
      const bytes = await readFile(file);
      reply(response, 200, { 'Content-Type': type, 'Content-Length': bytes.length },
        request.method === 'HEAD' ? undefined : bytes);
    } catch (error) {
      reply(response, error.code === 'ENOENT' || error.code === 'ENOTDIR' ? 404 : 500);
    }
  });
}

// Browsers keep separate storage per port, so parallel previews need their own.
export function previewPort(value) {
  if (value === undefined || value === '') return defaultPort;
  const port = Number(value);
  if (!/^\d+$/.test(value) || port < 1024 || port > 65535) {
    throw new Error('LOOKLEAF_PORT must be a port from 1024 to 65535.');
  }
  return port;
}

if (import.meta.main) {
  const directory = fileURLToPath(dist);
  try {
    await stat(join(directory, 'index.html'));
  } catch {
    console.error('Build Lookleaf with npm run build before starting the preview.');
    process.exit(1);
  }

  const base = process.env.LOOKLEAF_BASE_PATH ?? '/';
  const port = previewPort(process.env.LOOKLEAF_PORT);
  const server = await previewServer(directory, base);
  server.listen(port, host, () => {
    console.log(`Lookleaf preview at http://${host}:${port}${base}`);
  });
}
