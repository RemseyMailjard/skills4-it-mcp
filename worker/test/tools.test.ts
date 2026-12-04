// Roept de tools aan via een echte MCP-client over een in-memory transport.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { TOOLS } from '../src/metrics.ts';
import { datesIn, examsIn, isPast, windowFrom } from '../src/schedule.ts';
import { createServerFactory } from '../src/server.ts';
import type { Content } from '../src/types.ts';

const content: Content = JSON.parse(readFileSync(new URL('../src/generated/content.json', import.meta.url), 'utf8'));
const today = new Date().toISOString().slice(0, 10);
const client = new Client({ name: 'test', version: '1' });

before(async () => {
  const [a, b] = InMemoryTransport.createLinkedPair();
  await createServerFactory(content)().connect(a);
  await client.connect(b);
});
after(() => client.close());

async function call(name: string, args: Record<string, unknown> = {}) {
  const res = await client.callTool({ name, arguments: args });
  return { text: (res.content as { text: string }[]).map((c) => c.text).join('\n'), isError: !!res.isError };
}
const datesInText = (t: string) => [...t.matchAll(/^- (\d{4}-\d{2}-\d{2})/gm)].map((m) => m[1]);

test('periode: nooit vóór vandaag, een einddatum in het verleden is een lege periode', () => {
  assert.deepEqual(windowFrom('2020-01-01', undefined, '2026-11-30'), { start: '2026-11-30', end: undefined });
  assert.deepEqual(windowFrom('2027-01-01', '2027-01-31', '2026-11-30'), { start: '2027-01-01', end: '2027-01-31' });
  assert.ok(isPast(windowFrom(undefined, '2026-10-31', '2026-11-30')));
  assert.ok(!isPast(windowFrom(undefined, '2026-11-30', '2026-11-30')));
});

test('startdata: op datum, binnen de periode en in de gevraagde vorm', () => {
  const w = { start: today, end: '2027-03-31' };
  const all = datesIn(content.trainings, w, 'online');
  assert.ok(all.length > 0);
  assert.ok(all.every(({ event }) => event.date >= w.start && event.date <= w.end && event.mode === 'online'));
  assert.deepEqual(all.map((d) => d.event.date), [...all.map((d) => d.event.date)].sort());
});

test('examencodes in een zoekvraag, ook met spatie, niet een los getal', () => {
  assert.deepEqual(examsIn('training ab 730 voor sales', content.exams).map((e) => e.code), ['AB-730']);
  assert.deepEqual(examsIn('AZ-900 en PL-300', content.exams).map((e) => e.code).sort(), ['AZ-900', 'PL-300']);
  assert.deepEqual(examsIn('730 euro', content.exams), []);
});

test('elke tool zegt wanneer wel en wanneer niet, en noemt alleen tools die bestaan', async () => {
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), [...TOOLS].sort());
  for (const t of tools) {
    assert.match(t.description ?? '', /Use this/, `${t.name}: geen "Use this"`);
    assert.match(t.description ?? '', /Do not/, `${t.name}: geen "Do not"`);
    for (const [name] of (t.description ?? '').matchAll(/\b(?:search|get|list|upcoming|practice|copilot)_[a-z_]+\b/g)) {
      assert.ok(TOOLS.includes(name), `${t.name} noemt onbekende tool ${name}`);
    }
  }
});

test('upcoming_trainings zonder periode: de eerstvolgende data, vanaf vandaag, op volgorde', async () => {
  const { text, isError } = await call('upcoming_trainings', { query: 'power bi' });
  assert.ok(!isError);
  const dates = datesInText(text);
  assert.ok(dates.length > 0, text);
  assert.ok(dates.every((d) => d >= today));
  assert.deepEqual(dates, [...dates].sort());
  assert.match(text, /power bi/i);
});

test('upcoming_trainings met periode en vorm: alleen data daarbinnen', async () => {
  const { text } = await call('upcoming_trainings', { start_date: '2027-01-01', end_date: '2027-01-31', mode: 'klassikaal' });
  const dates = datesInText(text);
  assert.ok(dates.length > 0, text);
  assert.ok(dates.every((d) => d >= '2027-01-01' && d <= '2027-01-31'));
  assert.ok(text.split('\n').filter((l) => /^- \d{4}/.test(l)).every((l) => l.includes(' · klassikaal · ')));
});

test('upcoming_trainings: niets in de periode geeft de eerstvolgende data daarna', async () => {
  const first = content.trainings.flatMap((t) => t.events).map((e) => e.date).sort()[0];
  const before = new Date(Date.parse(first) - 86_400_000).toISOString().slice(0, 10);
  if (before < today) return; // de eerste datum is vandaag of morgen: geen lege periode te maken
  const { text } = await call('upcoming_trainings', { start_date: today, end_date: before });
  assert.match(text, /No public start dates/);
  assert.match(text, /The next dates after this period/);
});

test('een periode in het verleden wordt gemeld, niet stil leeg', async () => {
  const { text } = await call('upcoming_trainings', { end_date: '2020-01-31' });
  assert.match(text, /in the past/);
});

test('search_trainings: examenkaart bovenaan bij een examencode', async () => {
  const { text } = await call('search_trainings', { query: 'AZ-900' });
  assert.match(text.split('\n')[0], /^### Exam AZ-900/);
  assert.match(text, /practice_questions/);
});

test('search_trainings: filters op vorm, niveau en periode, hooguit 5 resultaten', async () => {
  const { text } = await call('search_trainings', { query: 'copilot', level: 'beginner' });
  const titles = text.split('\n').filter((l) => l.startsWith('### '));
  assert.ok(titles.length > 0 && titles.length <= 5, text);
  for (const t of content.trainings.filter((x) => titles.includes(`### ${x.title}`))) assert.equal(t.level, 'beginner');

  const dated = await call('search_trainings', { query: 'copilot', mode: 'online', start_date: '2027-01-01', end_date: '2027-02-28' });
  assert.match(dated.text, /Start dates between 2027-01-01 and 2027-02-28/);
});

test('search_knowledge_base zonder zoekvraag: nieuwste eerst', async () => {
  const { text } = await call('search_knowledge_base', {});
  const dates = [...text.matchAll(/ · (\d{4}-\d{2}-\d{2}) · /g)].map((m) => m[1]);
  assert.ok(dates.length > 1);
  assert.deepEqual(dates, [...dates].sort().reverse());
});

test('ongeldige datum wordt geweigerd', async () => {
  const res = await call('upcoming_trainings', { start_date: 'volgende maand' });
  assert.ok(res.isError, res.text);
});

test('examen: get_exam en het laatste deel van de samenvatting bieden de Skills Check en het studieplan aan', async () => {
  const exam = await call('get_exam', { exam: 'AZ-900' });
  assert.ok(!exam.isError);
  assert.match(exam.text, /skills_check \(exam "AZ-900"\)/);
  assert.match(exam.text, /study_plan \(exam "AZ-900"\)/);
  assert.match(exam.text, /Next step: .*skills_check/);
  const summary = await call('get_exam_summary', { exam: 'AZ-900', part: 99 });
  assert.match(summary.text, /Next step: .*skills_check with exam "AZ-900"/);
  const first = await call('get_exam_summary', { exam: 'AZ-900', part: 1 });
  if (/Continued in part 2/.test(first.text)) assert.doesNotMatch(first.text, /Next step:/);
});

test('get_exam: de examenvoucher met bestelpagina en prijs uit de winkel', async () => {
  const az = await call('get_exam', { exam: 'AZ-900' });
  assert.match(az.text, /## Exam voucher\n- Order a AZ-900 exam voucher online at Skills4-IT for €\d+ excl\. VAT.*\/checkout\/examenvoucher\/az-900\//);
  const gh = content.exams.find((e) => !e.voucherUrl);
  if (gh) assert.doesNotMatch((await call('get_exam', { exam: gh.code })).text, /## Exam voucher/);
});

test('zoeken zonder resultaat: de tool meldt het, met alleen de toolnaam', async () => {
  const empty: string[] = [];
  const own = new Client({ name: 'test-empty', version: '1' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await createServerFactory(content)({ empty: (tool) => empty.push(tool) }).connect(a);
  await own.connect(b);
  const nonsense = 'qqzxvw plorktaart';
  for (const name of ['search_trainings', 'search_knowledge_base', 'search_prompts', 'upcoming_trainings']) {
    await own.callTool({ name, arguments: { query: nonsense } });
  }
  await own.callTool({ name: 'search_trainings', arguments: { query: 'Azure' } });
  await own.close();
  assert.deepEqual(empty, ['search_trainings', 'search_knowledge_base', 'search_prompts', 'upcoming_trainings']);
});
