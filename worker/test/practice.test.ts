// Oefenvragen zonder antwoord, check_answer en de oefenvraag-widget (MCP Apps).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { PRACTICE_WIDGET_URI, parseAnswer } from '../src/practice.ts';
import { createServerFactory } from '../src/server.ts';
import type { Content, PracticeQuestion } from '../src/types.ts';

const content: Content = JSON.parse(readFileSync(new URL('../src/generated/content.json', import.meta.url), 'utf8'));
const WIDGET = '<!doctype html><title>test-widget</title>';

async function connect(widgets = {}) {
  const client = new Client({ name: 'test', version: '1' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await createServerFactory(content, widgets)().connect(a);
  await client.connect(b);
  return client;
}

let plain: Client;
let withWidget: Client;
before(async () => {
  plain = await connect();
  withWidget = await connect({ practice: WIDGET });
});
after(async () => {
  await plain.close();
  await withWidget.close();
});

const byKey = new Map(content.practiceExams.flatMap((b) => b.questions.map((q) => [q.key, q] as const)));
const call = async (c: Client, name: string, args: Record<string, unknown>) => {
  const r = await c.callTool({ name, arguments: args });
  return { ...r, text: (r.content as { text: string }[]).map((x) => x.text).join('\n') };
};

test('vraagsleutels zijn uniek over alle oefenexamens', () => {
  const keys = content.practiceExams.flatMap((b) => b.questions.map((q) => q.key.toLowerCase()));
  assert.equal(new Set(keys).size, keys.length);
});

test('practice_questions bevat nergens het juiste antwoord of de uitleg', async () => {
  for (const exam of ['AZ-900', 'AB-730', 'PL-300']) {
    const r = await call(plain, 'practice_questions', { exam, count: 5 });
    const everything = r.text + JSON.stringify(r.structuredContent);
    const view = r.structuredContent as { questions: { key: string }[] };
    assert.equal(view.questions.length, 5);
    for (const { key } of view.questions) {
      const q = byKey.get(key)!;
      for (const explanation of Object.values(q.explain)) {
        assert.ok(!everything.includes(explanation), `${key}: uitleg staat in de vraag`);
      }
      if (q.rationale) assert.ok(!everything.includes(q.rationale), `${key}: achtergrond staat in de vraag`);
    }
    assert.ok(!/answer \(reveal/i.test(r.text));
    assert.match(r.text, /check_answer/);
  }
});

test('check_answer: goed, fout, meerdere antwoorden en foute invoer', async () => {
  const q = content.practiceExams[0].questions.find((x) => x.selectCount === 1)!;
  const right = q.correct[0];
  const wrong = q.options.find((o) => !q.correct.includes(o.id))!.id;

  const good = await call(plain, 'check_answer', { key: q.key, answer: right.toUpperCase() });
  assert.equal((good.structuredContent as { isCorrect: boolean }).isCorrect, true);
  assert.match(good.text, /^# Question/);
  assert.match(good.text, /Correct\./);

  const bad = await call(plain, 'check_answer', { key: q.key.toUpperCase(), answer: wrong });
  assert.equal((bad.structuredContent as { isCorrect: boolean }).isCorrect, false);
  assert.match(bad.text, new RegExp(`correct answer is ${right.toUpperCase()}`));

  const multi = content.practiceExams.flatMap((b) => b.questions).find((x) => x.selectCount > 1);
  if (multi) {
    const both = await call(plain, 'check_answer', { key: multi.key, answer: multi.correct.map((c) => c.toUpperCase()).join(' en ') });
    assert.equal((both.structuredContent as { isCorrect: boolean }).isCorrect, true);
    const half = await call(plain, 'check_answer', { key: multi.key, answer: multi.correct[0] });
    assert.equal((half.structuredContent as { isCorrect: boolean }).isCorrect, false, 'een deel van het antwoord is niet goed');
  }

  assert.ok((await call(plain, 'check_answer', { key: q.key, answer: 'geen idee' })).isError);
  assert.ok((await call(plain, 'check_answer', { key: 'bestaat-niet-01', answer: 'A' })).isError);
});

test('antwoorden lezen: letters, lijsten en geen woorden als "bad"', () => {
  const q = { options: ['a', 'b', 'c', 'd'].map((id) => ({ id, text: id })) } as PracticeQuestion;
  assert.deepEqual(parseAnswer('B', q), ['b']);
  assert.deepEqual(parseAnswer('a, C', q), ['a', 'c']);
  assert.deepEqual(parseAnswer('A en C', q), ['a', 'c']);
  assert.deepEqual(parseAnswer(['c', 'a'], q), ['a', 'c']);
  assert.deepEqual(parseAnswer('AC', q), ['a', 'c']);
  assert.deepEqual(parseAnswer('that is bad', q), []);
  assert.deepEqual(parseAnswer('e', q), []);
});

test('zonder widget: geen UI-koppeling en geen resource', async () => {
  const { tools } = await plain.listTools();
  assert.ok(tools.every((t) => !t._meta?.ui));
  const caps = plain.getServerCapabilities();
  assert.ok(!caps?.resources, 'zonder widget hoort er geen resources-capability te zijn');
});

test('met widget: practice_questions en check_answer tonen de oefenvraag-widget', async () => {
  const { tools } = await withWidget.listTools();
  for (const name of ['practice_questions', 'check_answer']) {
    const t = tools.find((x) => x.name === name)!;
    assert.deepEqual((t._meta as { ui?: { resourceUri?: string } }).ui?.resourceUri, PRACTICE_WIDGET_URI, name);
    assert.equal((t._meta as Record<string, unknown>)['ui/resourceUri'], PRACTICE_WIDGET_URI, `${name}: oude sleutel`);
  }
  assert.ok(tools.filter((t) => t._meta?.ui).length === 2, 'alleen de oefentools hebben een widget');

  const { resources } = await withWidget.listResources();
  assert.ok(resources.some((r) => r.uri === PRACTICE_WIDGET_URI));
  const read = await withWidget.readResource({ uri: PRACTICE_WIDGET_URI });
  const item = read.contents[0] as { mimeType?: string; text?: string };
  assert.equal(item.mimeType, 'text/html;profile=mcp-app');
  assert.equal(item.text, WIDGET);
});

test('de server stuurt naam, website en het logo mee', () => {
  const info = plain.getServerVersion() as { title?: string; websiteUrl?: string; icons?: { src: string; mimeType?: string }[] };
  assert.equal(info.title, 'Skills4-IT');
  assert.equal(info.websiteUrl, 'https://www.skills4-it.nl');
  assert.ok(info.icons?.some((i) => i.mimeType === 'image/png' && i.src.startsWith('https://www.skills4-it.nl/')));
  assert.ok(info.icons?.some((i) => i.mimeType === 'image/svg+xml'));
});
