// Examens die niet uit examens.json komen (ITIL 4 Foundation van PeopleCert): alle examentools moeten werken,
// met Nederlandse vragen en zonder verwijzing naar een examenpagina of Skills Check-pagina die niet bestaat.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { splitKey } from '../src/practice.ts';
import { createServerFactory } from '../src/server.ts';
import { weightMid } from '../src/studyplan.ts';
import type { Content } from '../src/types.ts';

const content: Content = JSON.parse(readFileSync(new URL('../src/generated/content.json', import.meta.url), 'utf8'));
const CODE = 'ITIL 4 Foundation';
const bank = content.practiceExams.find((p) => p.code === CODE)!;
let client: Client;
before(async () => {
  client = new Client({ name: 'test', version: '1' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await createServerFactory(content)().connect(a);
  await client.connect(b);
});
after(() => client.close());
const call = async (name: string, args: Record<string, unknown>) => {
  const r = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean; structuredContent?: any };
  return { text: r.content[0].text, isError: Boolean(r.isError), view: r.structuredContent };
};

test('elk live oefenexamen heeft een examen, ook zonder eigen examenpagina', () => {
  const codes = new Set(content.exams.map((e) => e.code));
  assert.deepEqual(content.practiceExams.filter((p) => !codes.has(p.code)).map((p) => p.code), []);
});

test('ITIL 4: gevonden onder de gangbare namen, ITIL 5 niet', async () => {
  for (const exam of ['ITIL 4 Foundation', 'itil 4', 'ITIL', 'ITIL4', 'itil-4-foundation', 'ITIL 4 Foundation exam']) {
    const r = await call('get_exam', { exam });
    assert.ok(!r.isError && r.text.startsWith(`# ${CODE}`), exam);
  }
  assert.ok((await call('get_exam', { exam: 'ITIL 5 Foundation' })).isError);
  const e = (await call('get_exam', { exam: 'ITIL 4' })).text;
  assert.match(e, /PeopleCert/);
  assert.match(e, /65%/);
  assert.doesNotMatch(e, /Microsoft|Exam voucher/);
});

test('ITIL 4: oefenvraag in het Nederlands en nagekeken', async () => {
  const r = await call('practice_questions', { exam: 'ITIL 4', count: 1 });
  assert.match(r.text, /in Dutch/);
  const key = r.view.questions[0].key;
  const { base, order } = splitKey(key);
  const q = bank.questions.find((x) => x.key === base)!;
  const right = q.correct.map((c) => 'abcdefghij'[order!.indexOf(c)]).join(',');
  assert.match((await call('check_answer', { key, answer: right })).text, /\nCorrect\./);
  assert.doesNotMatch((await call('practice_questions', { exam: 'AZ-900', count: 1 })).text, /in Dutch/);
});

test('ITIL 4: Skills Check over alle zeven onderdelen, zonder link naar een pagina die niet bestaat', async () => {
  const r = await call('skills_check', { exam: CODE });
  assert.equal(r.view.domains.length, 7);
  assert.match(r.view.fullCheckUrl, /\/oefenexamens\/itil-4-foundation\//);
  const keys = r.view.questions.map((q: any) => q.key);
  for (const answers of [keys.map(() => ''), keys.map((k: string) => {
    const { base, order } = splitKey(k);
    return bank.questions.find((x) => x.key === base)!.correct.map((c) => 'abcdefghij'[order!.indexOf(c)]).join(',');
  })]) {
    const score = await call('skills_check_score', { keys, answers });
    assert.ok(!score.isError, score.text);
    assert.doesNotMatch(score.text, /skills-check\/itil|Microsoft|voucher/i);
  }
});

test('ITIL 4: studieplan volgt het aantal vragen per onderdeel', async () => {
  assert.equal(weightMid('ca. 17 van 40 vragen'), 17);
  assert.equal(weightMid('25–30%'), 27.5);
  const r = await call('study_plan', { exam: 'ITIL 4', weeks: 6, hours_per_week: 4 });
  assert.ok(!r.isError);
  const hours = [...r.text.matchAll(/^### (\d) .*: ([\d.]+) h/gm)].map((m) => Number(m[2]));
  assert.equal(hours.length, 7);
  assert.equal(Math.max(...hours), hours[6]);
  assert.doesNotMatch(r.text, /Microsoft|voucher/);
});

test('SC-900: oefenvragen en Skills Check', async () => {
  assert.ok(!(await call('practice_questions', { exam: 'SC-900', count: 1 })).isError);
  assert.equal((await call('skills_check', { exam: 'SC-900' })).view.domains.length, bank ? 4 : 0);
});
