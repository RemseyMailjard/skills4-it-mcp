// Skills Check: een gebalanceerde set zonder antwoorden, het scoreprofiel en de widget-koppeling.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { splitKey } from '../src/practice.ts';
import { voucherCheckouts } from '../src/build-content.ts';
import { SKILL_CHECK_WIDGET_URI, checkQuota, checkSize, levelOf, nextSteps, pickCheck, type ProfileView, type SkillCheckView } from '../src/skillcheck.ts';
import { createServerFactory } from '../src/server.ts';
import type { Content } from '../src/types.ts';

const content: Content = JSON.parse(readFileSync(new URL('../src/generated/content.json', import.meta.url), 'utf8'));
const WIDGET = '<!doctype html><title>skill-check-widget</title>';
const bankOf = (code: string) => content.practiceExams.find((p) => p.code === code)!;
const questionOf = (key: string) => {
  const base = splitKey(key).base;
  return content.practiceExams.flatMap((p) => p.questions).find((q) => q.key.toLowerCase() === base)!;
};
const LETTERS = 'abcdefghij';
// De getoonde letters van het juiste antwoord, uit de volgorde in de sleutel.
const rightLetters = (key: string) => {
  const { order } = splitKey(key);
  const q = questionOf(key);
  const ids = order ? [...order] : q.options.map((o) => o.id.toLowerCase());
  return q.correct.map((c) => LETTERS[ids.indexOf(c.toLowerCase())]).sort().join(',');
};
const wrongLetter = (key: string) => {
  const right = rightLetters(key).split(',');
  return [...LETTERS.slice(0, questionOf(key).options.length)].find((l) => !right.includes(l))!;
};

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
  withWidget = await connect({ skillCheck: WIDGET });
});
after(async () => {
  await plain.close();
  await withWidget.close();
});

async function start(exam: string, length?: 'short' | 'full') {
  const res = await plain.callTool({ name: 'skills_check', arguments: { exam, ...(length ? { length } : {}) } });
  return { res, view: res.structuredContent as SkillCheckView, text: (res.content as { text: string }[]).map((c) => c.text).join('\n') };
}
async function score(keys: string[], answers: (string | string[])[]) {
  const res = await plain.callTool({ name: 'skills_check_score', arguments: { keys, answers } });
  return { res, view: res.structuredContent as ProfileView, text: (res.content as { text: string }[]).map((c) => c.text).join('\n') };
}

test('niveaus: dezelfde grenzen als de website', () => {
  assert.equal(levelOf(49).id, 'starter');
  assert.equal(levelOf(50).id, 'op-weg');
  assert.equal(levelOf(74).id, 'op-weg');
  assert.equal(levelOf(75).id, 'examenklaar');
});

test('verdeling: minimum per domein, rest naar gewicht, nooit meer dan er is', () => {
  const domains = [
    { id: 1, label: 'A', weight: '50–55%' },
    { id: 2, label: 'B', weight: '25–30%' },
    { id: 3, label: 'C', weight: '15–20%' },
  ];
  const q = checkQuota(domains, { 1: 30, 2: 30, 3: 30 }, 10, 2);
  assert.equal(Object.values(q).reduce((a, b) => a + b, 0), 10);
  assert.ok(q[1] > q[2] && q[2] >= q[3] && q[3] >= 2);
  assert.deepEqual(checkQuota(domains, { 1: 1, 2: 30, 3: 30 }, 10, 2)[1], 1);
  // Veel domeinen: elk domein krijgt toch het minimum.
  assert.equal(checkSize(7, 50, 'short'), 14);
  assert.equal(checkSize(3, 50, 'full'), 20);
  assert.equal(checkSize(3, 8, 'full'), 8);
});

test('elke Skills Check-set dekt alle domeinen, zonder dubbele vragen', () => {
  for (const bank of content.practiceExams) {
    for (const length of ['short', 'full'] as const) {
      const set = pickCheck(bank, length);
      const keys = set.map((q) => q.key);
      assert.equal(new Set(keys).size, keys.length, `${bank.code}: dubbele vraag`);
      const withQuestions = bank.domains.filter((d) => bank.questions.some((q) => q.domain === d.id));
      for (const d of withQuestions) assert.ok(set.some((q) => q.domain === d.id), `${bank.code} ${length}: domein ${d.id} ontbreekt`);
      assert.ok(set.length >= Math.min(length === 'short' ? 10 : 20, bank.questions.length), `${bank.code}: te kort`);
    }
  }
});

test('skills_check: kort is standaard, volledig is langer, en het antwoord zit er nergens in', async () => {
  const short = await start('az 900');
  assert.ok(!short.res.isError);
  assert.equal(short.view.kind, 'skillcheck');
  assert.equal(short.view.exam, 'AZ-900');
  assert.equal(short.view.length, 'short');
  assert.equal(short.view.questions.length, 10);
  assert.equal(short.view.fullCheckUrl, 'https://www.skills4-it.nl/skills-check/az-900/?utm_source=ai-assistant&utm_medium=mcp');
  const full = await start('AZ-900', 'full');
  assert.equal(full.view.questions.length, 20);
  const json = JSON.stringify(full.res);
  for (const field of ['"correct"', '"explain"', '"rationale"', '"reading"']) assert.ok(!json.includes(field), `bevat ${field}`);
  assert.match(full.text, /skills_check_score/);
});

test('skills_check: onbekend examen en examen zonder oefenexamen', async () => {
  assert.ok((await start('XX-123')).res.isError);
  const noBank = content.exams.find((e) => !content.practiceExams.some((p) => p.code === e.code));
  if (noBank) {
    const r = await start(noBank.code);
    assert.ok(r.res.isError);
    assert.match(r.text, /no Skills4-IT Skills Check/);
  }
});

test('skills_check_score: alles goed is examenklaar met het examen als eerste stap', async () => {
  const { view: set } = await start('AZ-900');
  const keys = set.questions.map((q) => q.key);
  const { res, view } = await score(keys, keys.map(rightLetters));
  assert.ok(!res.isError);
  assert.equal(view.kind, 'skillprofile');
  assert.equal(view.pct, 100);
  assert.equal(view.level.id, 'examenklaar');
  assert.equal(view.review.length, 0);
  assert.equal(view.steps[0].target, 'examen');
  // Zoals op de site: met een eigen bestelpagina gaat de eerste stap direct naar de voucher.
  assert.equal(view.steps[0].label, 'Bestel je examenvoucher');
  assert.match(view.steps[0].url, /\/checkout\/examenvoucher\/az-900\//);
  assert.match(view.stepText, /Bestel je voucher/);
  assert.equal(view.domains.reduce((s, d) => s + d.total, 0), keys.length);
});

test('volgende stap: zonder bestelpagina de examenpagina, zonder online betalen geen voucherlinks', () => {
  const level = { id: 'examenklaar', label: 'Examenklaar' } as Parameters<typeof nextSteps>[0];
  const steps = nextSteps(level, [], { examUrl: 'https://x/examen/', practiceUrl: 'https://x/oefen/' });
  assert.deepEqual(steps.map((s) => s.label), ['Examen en voucher', 'Oefen verder met het oefenexamen']);
  const shop = { onlinePayment: { apiBase: 'https://api' }, products: [{ type: 'exam', exam: 'AZ-900', price: 99 }, { type: 'exam', exam: 'AZ-104', price: null }] };
  assert.deepEqual([...voucherCheckouts(shop, 'https://s').entries()], [['AZ-900', { url: 'https://s/checkout/examenvoucher/az-900/', price: 99 }]]);
  assert.equal(voucherCheckouts({ ...shop, onlinePayment: { apiBase: '' } }, 'https://s').size, 0);
  assert.equal(voucherCheckouts(undefined, 'https://s').size, 0);
});

test('skills_check_score: alles fout of overgeslagen is starter, met training, leesbronnen en de juiste letters', async () => {
  const { view: set } = await start('AZ-900');
  const keys = set.questions.map((q) => q.key);
  const answers = keys.map((k, i) => (i % 2 ? '' : wrongLetter(k)));
  const { view, text } = await score(keys, answers);
  assert.equal(view.pct, 0);
  assert.equal(view.level.id, 'starter');
  assert.equal(view.answered, Math.ceil(keys.length / 2));
  assert.equal(view.review.length, keys.length);
  assert.ok(view.steps.length > 0);
  if (content.exams.find((e) => e.code === 'AZ-900')!.trainings.length) assert.equal(view.steps[0].target, 'training');
  for (const r of view.review) assert.equal(r.correct.join(','), rightLetters(r.key));
  assert.ok(view.domains.some((d) => d.reading.length > 0));
  assert.match(text, /utm_source=ai-assistant/);
});

test('skills_check_score: een domein half goed telt per domein, met sterkste en zwakste domein', async () => {
  const { view: set } = await start('AZ-900');
  const keys = set.questions.map((q) => q.key);
  const firstDomain = set.questions[0].domain;
  const answers = set.questions.map((q) => (q.domain === firstDomain ? rightLetters(q.key) : wrongLetter(q.key)));
  const { view } = await score(keys, answers);
  const d = view.domains.find((x) => x.id === firstDomain)!;
  assert.equal(d.pct, 100);
  assert.equal(view.strongest?.label, d.label);
  assert.ok(view.weakest && view.weakest.label !== d.label);
});

test('skills_check_score: foute invoer geeft een duidelijke fout', async () => {
  const az = bankOf('AZ-900').questions.slice(0, 2).map((q) => q.key);
  const ab = bankOf('AB-900').questions[0].key;
  assert.match((await score(['bestaat-niet'], ['A'])).text, /No practice question/);
  assert.match((await score(az, ['A'])).text, /2 keys but 1 answers/);
  assert.match((await score([az[0], ab], ['A', 'B'])).text, /Score one exam at a time/);
  assert.match((await score([az[0], az[0]], ['A', 'B'])).text, /appears twice/);
  assert.match((await score([`${az[0]}~zz`], ['A'])).text, /option order/);
});

test('met widget: beide tools tonen de Skills Check-widget, zonder widget geen koppeling', async () => {
  const listed = await withWidget.listTools();
  for (const name of ['skills_check', 'skills_check_score']) {
    const t = listed.tools.find((x) => x.name === name)!;
    assert.equal((t._meta as { ui?: { resourceUri?: string } }).ui?.resourceUri, SKILL_CHECK_WIDGET_URI);
  }
  const res = await withWidget.readResource({ uri: SKILL_CHECK_WIDGET_URI });
  assert.match((res.contents[0] as { text: string }).text, /skill-check-widget/);
  const plainTools = await plain.listTools();
  assert.ok(!plainTools.tools.find((x) => x.name === 'skills_check')!._meta);
});

test('widgetdata: elke link naar de site heeft de campagne, zodat een klik in de widget in GA4 telt', async () => {
  const { view: set } = await start('AZ-900');
  const keys = set.questions.map((q) => q.key);
  const { view } = await score(keys, keys.map(rightLetters));
  const siteLinks = JSON.stringify(view).match(/https:\/\/www\.skills4-it\.nl[^"\s]*/g) ?? [];
  assert.ok(siteLinks.length >= 3, 'stappen, oefenexamen en volledige check');
  for (const link of siteLinks) assert.match(link, /utm_source=ai-assistant&utm_medium=mcp/, link);
  // De sleutels blijven ongewijzigd: de widget stuurt ze terug naar skills_check_score.
  assert.deepEqual(set.questions.map((q) => q.key), keys);
});
