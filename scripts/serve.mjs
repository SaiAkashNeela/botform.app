// Previews dist/ the way Cloudflare Pages serves it, including the rules in _headers.
// node scripts/serve.mjs [port]
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';

const ROOT = 'dist';
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.xml': 'application/xml',
  '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json',
};

const rules = [];
for (const line of readFileSync(join(ROOT, '_headers'), 'utf8').split('\n')) {
  if (!line.trim() || line.startsWith('#')) continue;
  if (!/^\s/.test(line)) {
    rules.push({ match: new RegExp(`^${line.trim().replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`), set: [] });
  } else {
    const [, off, name, value] = /^\s+(!?)\s*([\w-]+)(?::\s*(.*))?$/.exec(line);
    rules.at(-1).set.push({ off: Boolean(off), name: name.toLowerCase(), value });
  }
}

function headersFor(path) {
  const out = {};
  for (const rule of rules.filter((r) => r.match.test(path))) {
    for (const { off, name, value } of rule.set) {
      if (off) delete out[name];
      else out[name] = out[name] ? `${out[name]}, ${value}` : value;
    }
  }
  return out;
}

const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let file = join(ROOT, normalize(path));
  if (existsSync(file) && statSync(file).isDirectory()) {
    if (!path.endsWith('/')) {
      res.writeHead(308, { location: `${path}/` }).end();
      return;
    }
    file = join(file, 'index.html');
  }
  const found = existsSync(file);
  if (!found) file = join(ROOT, '404.html');
  res.writeHead(found ? 200 : 404, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', ...headersFor(path) });
  if (existsSync(file)) createReadStream(file).pipe(res);
  else res.end('Not found');
});

server.listen(Number(process.argv[2]) || 4173, '127.0.0.1', () => console.log(`http://127.0.0.1:${server.address().port}`));
