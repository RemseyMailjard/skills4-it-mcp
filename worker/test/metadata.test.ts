// De server noemt zijn eigen adres altijd via PUBLIC_BASE_URL (wrangler.jsonc), nooit via de Host-header
// of een hardgecodeerd oud adres.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DEFAULT_BASE_URL, metadata, publicMcpUrl } from '../src/metadata.ts';
import type { Content } from '../src/types.ts';

const content: Content = JSON.parse(readFileSync(new URL('../src/generated/content.json', import.meta.url), 'utf8'));
const wrangler = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');

test('wrangler.jsonc: PUBLIC_BASE_URL is https://mcp.skills4-it.nl, met een eigen waarde voor de test-Worker', () => {
  const values = [...wrangler.matchAll(/"PUBLIC_BASE_URL":\s*"([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(values, ['https://mcp.skills4-it.nl', 'https://skills4-it-mcp-preview.remsey.workers.dev']);
  assert.equal(DEFAULT_BASE_URL, values[0], 'de terugval in metadata.ts hoort gelijk te zijn aan de live waarde');
});

test('publicMcpUrl: plakt /mcp aan PUBLIC_BASE_URL, met of zonder slash aan het eind', () => {
  assert.equal(publicMcpUrl('https://mcp.skills4-it.nl'), 'https://mcp.skills4-it.nl/mcp');
  assert.equal(publicMcpUrl('https://mcp.skills4-it.nl/'), 'https://mcp.skills4-it.nl/mcp');
  assert.equal(publicMcpUrl(undefined), 'https://mcp.skills4-it.nl/mcp');
  assert.equal(publicMcpUrl(''), 'https://mcp.skills4-it.nl/mcp');
});

test('metadata: de configuratie-URL komt uit PUBLIC_BASE_URL', () => {
  assert.deepEqual(metadata(content, 'https://mcp.skills4-it.nl').configuration, { type: 'http', url: 'https://mcp.skills4-it.nl/mcp' });
  // Een andere waarde (zoals bij de test-Worker) komt ongewijzigd terug: niets is hardgecodeerd.
  assert.equal(metadata(content, 'https://voorbeeld.test').configuration.url, 'https://voorbeeld.test/mcp');
});

test('metadata: geen workers.dev-adres en niet het oude www-adres als MCP-endpoint', () => {
  const text = JSON.stringify(metadata(content, 'https://mcp.skills4-it.nl'));
  assert.doesNotMatch(text, /workers\.dev/);
  assert.doesNotMatch(text, /www\.skills4-it\.nl\/mcp(?![-\w])/);
});
