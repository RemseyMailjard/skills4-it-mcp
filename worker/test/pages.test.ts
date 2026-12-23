import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { parsePage, slugOf } from '../src/pages.ts';
import { createServerFactory } from '../src/server.ts';
import type { Content } from '../src/types.ts';

const content: Content = JSON.parse(readFileSync(new URL('../src/generated/content.json', import.meta.url), 'utf8'));
const UTM = '?utm_source=ai-assistant&utm_medium=mcp';

test('slugOf laat querystring en anker vallen', () => {
  assert.equal(slugOf(`https://www.skills4-it.nl/kennisbank/mcp-vs-api-verschil/${UTM}`), 'mcp-vs-api-verschil');
  assert.equal(slugOf('https://www.skills4-it.nl/trainingen/claude-code/#programma'), 'claude-code');
  assert.equal(slugOf('AB-730'), 'AB-730');
});

test('parsePage herkent elke soort pagina', () => {
  assert.deepEqual(parsePage(`https://www.skills4-it.nl/trainingen/claude-code/${UTM}`), { kind: 'training', key: 'claude-code' });
  assert.deepEqual(parsePage('/kennisbank/mcp-vs-api-verschil/'), { kind: 'article', key: 'mcp-vs-api-verschil' });
  assert.deepEqual(parsePage('skills4-it.nl/kennisbank/x'), { kind: 'article', key: 'x' });
  assert.deepEqual(parsePage('https://www.skills4-it.nl/kennisbank/artikel-detail.html?slug=x'), { kind: 'article', key: 'x' });
  assert.deepEqual(parsePage('https://www.skills4-it.nl/github-examens/gh-300-github-copilot/'), { kind: 'exam', key: 'gh-300-github-copilot' });
  assert.deepEqual(parsePage(`https://www.skills4-it.nl/gratis-tools/copilot-promptbibliotheek/${UTM}#prompt/abc-def`), { kind: 'prompt', key: 'abc-def' });
  assert.deepEqual(parsePage('https://www.skills4-it.nl/oplossingen/'), { kind: 'other', path: '/oplossingen/' });
  assert.deepEqual(parsePage('https://academy.claude.com/tutorials/x'), { kind: 'foreign', host: 'academy.claude.com' });
});

test('elke URL in de inhoud wijst naar de juiste soort pagina', () => {
  const expect = (url: string, kind: string) => assert.equal(parsePage(url).kind, kind, url);
  for (const t of content.trainings) expect(t.url, 'training');
  for (const a of content.articles) expect(a.url, 'article');
  for (const e of content.exams) expect(e.url, e.practiceOnly ? 'practice' : 'exam');
  for (const p of content.practiceExams) expect(p.url, 'practice');
  for (const s of content.examSummaries) expect(s.url, 'summary');
  for (const p of content.promptLibrary.prompts) expect(p.url, 'prompt');
});

async function connect() {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServerFactory(content)().connect(serverSide);
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(clientSide);
  return client;
}
const call = async (client: Client, name: string, args: Record<string, unknown>) => {
  const res = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean };
  return { text: res.content[0].text, isError: Boolean(res.isError) };
};

test('get_page leest elke URL uit de inhoud, ook met onze utm-parameters', async () => {
  const client = await connect();
  const urls = [
    ...content.trainings.map((t) => t.url),
    ...content.articles.map((a) => a.url),
    ...content.exams.map((e) => e.url),
    ...content.practiceExams.map((p) => p.url),
    ...content.examSummaries.map((s) => s.url),
    ...content.promptLibrary.prompts.map((p) => p.url),
  ];
  for (const url of urls) {
    const tagged = url.includes('#') ? url.replace('#', `${UTM}#`) : `${url}${UTM}`;
    const res = await call(client, 'get_page', { url: tagged });
    assert.equal(res.isError, false, `${tagged}: ${res.text.slice(0, 120)}`);
  }
  await client.close();
});

test('get_page geeft not_found en invalid_path', async () => {
  const client = await connect();
  const missing = await call(client, 'get_page', { url: 'https://www.skills4-it.nl/kennisbank/bestaat-niet/' });
  assert.ok(missing.isError && missing.text.startsWith('not_found'), missing.text);
  const other = await call(client, 'get_page', { url: 'https://www.skills4-it.nl/contact.html' });
  assert.ok(other.isError && other.text.startsWith('invalid_path'), other.text);
  const foreign = await call(client, 'get_page', { url: 'https://example.com/kennisbank/x/' });
  assert.ok(foreign.isError && foreign.text.startsWith('invalid_path'), foreign.text);
  await client.close();
});

test('get_training en get_article nemen een URL met utm-parameters aan', async () => {
  const client = await connect();
  const t = content.trainings[0];
  const a = content.articles[0];
  assert.equal((await call(client, 'get_training', { slug: `${t.url}${UTM}` })).isError, false);
  assert.equal((await call(client, 'get_article', { slug: `${a.url}${UTM}` })).isError, false);
  await client.close();
});

test('de instructies vragen om Nederlandse zoektermen en get_page voor links', async () => {
  const client = await connect();
  const instructions = client.getInstructions() ?? '';
  assert.match(instructions, /Dutch terms/);
  assert.match(instructions, /get_page/);
  await client.close();
});
