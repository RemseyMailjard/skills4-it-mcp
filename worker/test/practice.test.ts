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
      const q = byKey.get(key.split('~')[0])!;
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

// De getoonde letter(s) van het juiste antwoord bij een sleutel als "az900-12~cadb".
const shownCorrect = (key: string) => {
  const [base, order] = key.split('~');
  return byKey.get(base)!.correct.map((c) => 'abcdef'[order.indexOf(c)]).sort();
};

test('opties zijn geschud; de volgorde staat in de sleutel en check_answer vertaalt terug', async () => {
  for (const exam of ['AZ-900', 'AB-730', 'AB-400']) {
    const r = await call(plain, 'practice_questions', { exam, count: 5 });
    const view = r.structuredContent as { questions: { key: string; options: { id: string; text: string }[] }[] };
    for (const q of view.questions) {
      const [base, order] = q.key.split('~');
      const bankQ = byKey.get(base)!;
      assert.equal(order.length, bankQ.options.length, `${q.key}: volgorde in de sleutel`);
      assert.deepEqual(q.options.map((o) => o.id), [...'abcdef'].slice(0, bankQ.options.length), 'letters op volgorde');
      q.options.forEach((o, i) => assert.equal(o.text, bankQ.options.find((b) => b.id === order[i])!.text, `${q.key}: tekst bij ${o.id}`));
      assert.ok(r.text.includes(`## Question ${q.key} `), `${q.key}: volledige sleutel in de tekst`);

      const right = shownCorrect(q.key);
      const good = await call(plain, 'check_answer', { key: q.key, answer: right.join(', ') });
      const a = good.structuredContent as { isCorrect: boolean; key: string; correct: string[]; options: { text: string }[] };
      assert.equal(a.isCorrect, true, `${q.key}: juiste getoonde letter`);
      assert.equal(a.key, q.key);
      assert.deepEqual(a.correct, right);
      assert.deepEqual(a.options.map((o) => o.text), q.options.map((o) => o.text), 'uitleg in de getoonde volgorde');
      const wrong = q.options.find((o) => !right.includes(o.id))!.id;
      const bad = (await call(plain, 'check_answer', { key: q.key, answer: wrong })).structuredContent as { isCorrect: boolean };
      assert.equal(bad.isCorrect, false);
    }
  }
});

test('het juiste antwoord staat niet meer vooral op A', async () => {
  // In de AZ-900-bank is A bij bijna 9 van de 10 vragen goed; geschud hoort dat rond 1 op 4 te liggen.
  const tally = { a: 0, all: 0 };
  for (let i = 0; i < 40; i++) {
    const r = await call(plain, 'practice_questions', { exam: 'AZ-900', count: 5 });
    for (const q of (r.structuredContent as { questions: { key: string }[] }).questions) {
      tally.all += 1;
      if (shownCorrect(q.key).includes('a')) tally.a += 1;
    }
  }
  assert.ok(tally.a / tally.all < 0.45, `A is juist in ${tally.a} van ${tally.all}`);
});

test('check_answer: foute volgorde in de sleutel, en een verwijzing naar een optie volgt de getoonde letter', async () => {
  const q = content.practiceExams[0].questions[0];
  assert.ok((await call(plain, 'check_answer', { key: `${q.key}~aabb`, answer: 'A' })).isError);
  assert.ok((await call(plain, 'check_answer', { key: `${q.key}~abc`, answer: 'A' })).isError);

  const pattern = /\boption ([A-F])\b/;
  const ref = content.practiceExams.flatMap((b) => b.questions).find((x) => Object.values(x.explain).some((t) => pattern.test(t)));
  if (ref) {
    const order = ref.options.map((o) => o.id).reverse().join('');
    const r = await call(plain, 'check_answer', { key: `${ref.key}~${order}`, answer: 'A' });
    const letter = Object.values(ref.explain).find((t) => pattern.test(t))!.match(pattern)![1];
    const now = 'ABCDEF'[order.indexOf(letter.toLowerCase())];
    assert.match(r.text, new RegExp(`option ${now}\\b`), `option ${letter} wordt option ${now}`);
  }
});

test('exclude werkt met en zonder de volgorde in de sleutel', async () => {
  const bank = content.practiceExams.find((b) => b.code === 'AZ-900')!;
  const keep = bank.questions[0].key;
  const exclude = bank.questions.slice(1).map((q, i) => (i % 2 ? `${q.key}~${q.options.map((o) => o.id).join('')}` : q.key.toUpperCase()));
  const r = await call(plain, 'practice_questions', { exam: 'AZ-900', count: 3, exclude });
  const keys = (r.structuredContent as { questions: { key: string }[] }).questions.map((q) => q.key.split('~')[0]);
  assert.deepEqual(keys, [keep]);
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
