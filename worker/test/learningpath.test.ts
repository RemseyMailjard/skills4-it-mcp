// learning_path: dezelfde regels als de leerpadplanner op /leerpad-op-maat/ (js/leerpad-model.js op de site).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { advise, readInput } from '../src/learningpath.ts';
import type { Content, LearningPaths } from '../src/types.ts';

const content: Content = JSON.parse(readFileSync(new URL('../src/generated/content.json', import.meta.url), 'utf8'));
const paths = content.learningPaths as LearningPaths;
const bySlug = new Map(content.trainings.map((t) => [t.slug, t]));
const lookup = { training: (slug: string) => bySlug.get(slug), examFor: (slug: string) => content.exams.find((e) => e.trainings.includes(slug)) };
const today = '2026-12-04';

function run(input: Record<string, string>) {
  const read = readInput(paths, input);
  assert.ok(!('error' in read), JSON.stringify(read));
  const advice = advise(paths, read.answers, lookup, today);
  assert.ok(advice, 'geen advies');
  return advice;
}

test('leerpad: de data is compleet en elke stap is een gepubliceerde training', () => {
  assert.ok(paths, 'learningPaths ontbreekt in content.json');
  assert.deepEqual(paths.questions.map((q) => q.id), ['voor', 'rol', 'onderwerp', 'doel', 'niveau', 'lesvorm', 'wanneer']);
  assert.ok(paths.routes.length >= 10);
  for (const r of paths.routes) {
    assert.ok(r.steps.length >= 2, r.id);
    for (const s of r.steps) {
      assert.ok(bySlug.has(s.trainingSlug), `${r.id}: ${s.trainingSlug}`);
      if (s.elearningSlug) assert.ok(bySlug.has(s.elearningSlug), `${r.id}: ${s.elearningSlug}`);
    }
  }
  // Elke route is te bereiken: een onderwerp of rol geeft er punten aan.
  const scored = new Set(paths.questions.flatMap((q) => q.options.flatMap((o) => Object.keys(o.scores))));
  for (const r of paths.routes) assert.ok(scored.has(r.id), `route ${r.id} krijgt nooit punten`);
});

test('leerpad: onderwerp is verplicht en onbekende keuzes geven de geldige keuzes', () => {
  const none = readInput(paths, {});
  assert.ok('error' in none && none.error.includes('topic is required'));
  const wrong = readInput(paths, { topic: 'data', role: 'astronaut' });
  assert.ok('error' in wrong && wrong.error.includes('analist'));
});

test('leerpad: ervaring slaat startstappen over, maar er blijven altijd twee stappen', () => {
  const nieuw = run({ topic: 'data', role: 'analist', level: 'nieuw' });
  const basis = run({ topic: 'data', role: 'analist', level: 'basis' });
  const gevorderd = run({ topic: 'data', role: 'analist', level: 'gevorderd' });
  assert.equal(nieuw.route.id, 'data');
  assert.equal(nieuw.steps[0].stage, 'start');
  assert.ok(basis.steps.every((s) => s.stage !== 'start'));
  assert.equal(basis.skipped.length, nieuw.steps.length - basis.steps.length);
  assert.ok(gevorderd.steps.length >= 2);
});

test('leerpad: eigen tempo kiest de e-learning, op kantoor alleen voor een team', () => {
  const selfPaced = run({ audience: 'mezelf', topic: 'data', role: 'analist', mode: 'eigen-tempo' });
  assert.ok(selfPaced.steps.some((s) => s.swapped));
  const swapped = selfPaced.steps.find((s) => s.swapped);
  assert.ok(swapped && swapped.training.deliveryModes.includes('e-learning'));

  const team = run({ audience: 'team', topic: 'cloud', mode: 'incompany' });
  assert.ok(team.steps.every((s) => s.start.kind === 'incompany'));
  assert.equal(team.profile.audience, 'team');
  // "Bij ons op kantoor" geldt niet voor één persoon: dan geen incompany-start.
  const alone = run({ audience: 'mezelf', topic: 'cloud', mode: 'incompany' });
  assert.ok(alone.steps.every((s) => s.start.kind !== 'incompany'));
});

test('leerpad: startdatum vanaf vandaag, in de gekozen vorm als die er is', () => {
  const advice = run({ topic: 'ai-werk', role: 'medewerker', mode: 'online' });
  for (const s of advice.steps) {
    if (s.start.kind !== 'session') continue;
    assert.ok(s.start.session.date >= today);
    if (!s.start.session.otherMode) assert.ok(['online', 'hybride'].includes(s.start.session.mode));
  }
});

test('leerpad: alle zeven antwoorden geven een link die het advies op de site opent', () => {
  const full = run({ audience: 'mezelf', role: 'it-beheer', topic: 'cloud', goal: 'certificaat', level: 'nieuw', mode: 'online', when: 'snel' });
  assert.ok(full.complete);
  assert.equal(full.link, `${paths.url}#leerpad=mezelf.it-beheer.cloud.certificaat.nieuw.online.snel`);
  const partial = run({ topic: 'cloud' });
  assert.ok(!partial.complete);
  assert.equal(partial.link, paths.url);
});
