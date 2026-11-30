#!/usr/bin/env node
// Lokale preview van de widgets met een nagebootste host, zonder Claude:
//   npm run build:widgets && npm run widget:preview
//   open http://127.0.0.1:8800/?widget=oefenvraag&tool=practice_questions&args={"exam":"AZ-900","count":1}&theme=dark
// De tool-aanroepen gaan naar de echte server (in dit proces), met de echte inhoud uit src/generated.
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { buildSync } from 'esbuild';
import { createServerFactory } from '../../src/server.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const port = Number(process.env.PORT ?? 8800);
const content = JSON.parse(readFileSync(path.join(root, 'src', 'generated', 'content.json'), 'utf8'));
const widgetHtml = (name) => readFileSync(path.join(root, 'widgets', 'dist', name, 'index.html'), 'utf8');

const client = new Client({ name: 'widget-preview', version: '1' });
const [a, b] = InMemoryTransport.createLinkedPair();
await createServerFactory(content, { practice: widgetHtml('oefenvraag'), skillCheck: widgetHtml('skill-check') })().connect(a);
await client.connect(b);

const hostJs = buildSync({
  entryPoints: [path.join(here, 'host.ts')],
  bundle: true,
  format: 'esm',
  target: 'es2022',
  write: false,
}).outputFiles[0].text;

const page = `<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Widget preview</title><style>
:root{color-scheme:light dark}body{margin:0;padding:16px;font-family:system-ui;background:#f5f4ef;color:#141413}
:root[data-theme=dark] body{background:#1f1e1d;color:#f5f4ef}
iframe{width:100%;max-width:760px;border:0;display:block;height:200px}#log{font:12px ui-monospace,monospace;opacity:.7}
</style></head><body><iframe id="view" sandbox="allow-scripts allow-same-origin" title="widget"></iframe>
<ol id="log"></ol><script type="module">${hostJs}</script></body></html>`;

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname === '/') return send(res, 200, 'text/html', page);
    if (url.pathname.startsWith('/widget/')) return send(res, 200, 'text/html', widgetHtml(url.pathname.split('/')[2]));
    if (url.pathname === '/call' && req.method === 'POST') {
      let body = '';
      for await (const chunk of req) body += chunk;
      const { name, arguments: args } = JSON.parse(body);
      return send(res, 200, 'application/json', JSON.stringify(await client.callTool({ name, arguments: args })));
    }
    send(res, 404, 'text/plain', 'Not found');
  } catch (err) {
    send(res, 500, 'text/plain', String(err?.stack ?? err));
  }
}).listen(port, '127.0.0.1', () => console.log(`Widget preview: http://127.0.0.1:${port}/`));

function send(res, status, type, body) {
  res.writeHead(status, { 'content-type': `${type}; charset=utf-8` });
  res.end(body);
}
