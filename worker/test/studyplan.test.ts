// study_plan: tijd per domein naar gewicht, focusdomeinen meer tijd, en een laatste week om te herhalen.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { apportion, planStudy, studyPlanText, weightMid, type StudyPlan } from '../src/studyplan.ts';
import type { Content } from '../src/types.ts';

const content: Content = JSON.parse(readFileSync(new URL('../src/generated/content.json', import.meta.url), 'utf8'));
const today = '2026-12-04';
const exam = content.exams.find((e) => e.code === 'AZ-900')!;
const bank = content.practiceExams.find((p) => p.code === 'AZ-900');
const summary = content.examSummaries.find((s) => s.code === 'AZ-900');

function plan(input: Parameters<typeof planStudy>[4]): StudyPlan {
  const p = planStudy(exam, bank, summary, undefined, input, today);
  assert.ok(!('error' in p), JSON.stringify(p));
  return p;
}
const studied = (p: StudyPlan) => p.schedule.flatMap((w) => w.parts).reduce((n, x) => n + x.units, 0);

test('studieplan: gewicht uit "25–30%" en verdeling in halve uren', () => {
  assert.equal(weightMid('25–30%'), 27.5);
  assert.equal(weightMid('15-20 %'), 17.5);
  assert.equal(weightMid(''), 0);
  const units = apportion([27.5, 37.5, 32.5], 20);
  assert.equal(units.reduce((a, b) => a + b, 0), 20);
  assert.ok(units[1] > units[0]);
  assert.deepEqual(apportion([0, 0, 0], 6), [2, 2, 2]);
  assert.ok(apportion([90, 5, 5], 3).every((u) => u >= 1));
});

test('studieplan: alle studietijd zit in het rooster, de laatste week is herhalen', () => {
  const p = plan({ weeks: 6, hoursPerWeek: 4 });
  assert.equal(p.schedule.length, 6);
  assert.equal(studied(p), p.domains.reduce((n, d) => n + d.units, 0));
  assert.equal(studied(p), 5 * 4 * 2);
  assert.ok(p.schedule[5].review && p.schedule[5].parts.length === 0);
  assert.ok(p.schedule[0].baseline, 'zonder focus begint het plan met een Skills Check');
  // Elke studieweek is niet voller dan de uren per week.
  for (const w of p.schedule.slice(0, -1)) assert.ok(w.parts.reduce((n, x) => n + x.units, 0) <= 8, `week ${w.n}`);
});

test('studieplan: een focusdomein krijgt meer tijd en dan geen nulmeting', () => {
  const plain = plan({ weeks: 6 });
  const focus = plan({ weeks: 6, focusDomains: [1] });
  assert.ok(focus.domains[0].units > plain.domains[0].units);
  assert.ok(!focus.schedule[0].baseline);
});

test('studieplan: examendatum bepaalt het aantal weken, met grenzen', () => {
  const p = plan({ examDate: '2027-01-15' });
  assert.equal(p.weeks, 6);
  assert.equal(p.start, today);
  const far = plan({ examDate: '2028-01-01' });
  assert.equal(far.weeks, 26);
  assert.ok(far.capped && (far.start as string) > today);
  const past = planStudy(exam, bank, summary, undefined, { examDate: '2026-12-01' }, today);
  assert.ok('error' in past && past.error.includes('not after today'));
  const bad = planStudy(exam, bank, summary, undefined, { examDate: '15-01-2027' }, today);
  assert.ok('error' in bad);
  const domain = planStudy(exam, bank, summary, undefined, { focusDomains: [7] }, today);
  assert.ok('error' in domain && domain.error.includes('Domains:'));
});

test('studieplan: één week en de tekst met leeslinks zonder dubbele links', () => {
  const one = plan({ weeks: 1, hoursPerWeek: 2 });
  assert.equal(one.schedule.length, 1);
  assert.ok(one.schedule[0].review && !one.schedule[0].baseline);
  const text = studyPlanText(plan({ weeks: 4 }));
  assert.match(text, /## Week by week/);
  assert.match(text, /practice_questions with exam "AZ-900" and domain 2/);
  const links = [...text.matchAll(/- Read: .* (https:\/\/\S+)/g)].map((m) => m[1]);
  assert.ok(links.length > 0);
  assert.equal(new Set(links).size, links.length);
});
