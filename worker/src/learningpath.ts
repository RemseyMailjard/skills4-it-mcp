// learning_path: het leeradvies van /leerpad-op-maat/ als tool. Dezelfde regels als js/leerpad-model.js op de
// site (punten per route, ervaring slaat startstappen over, eigen tempo kiest de e-learning), zodat Claude en
// de website hetzelfde advies geven. Geen AI-model en geen opslag: de antwoorden zijn de toolparameters.

import type { ExamInfo, LearningOption, LearningPaths, LearningQuestion, LearningRoute, LearningStage, Training, TrainingEvent } from './types.ts';

// Toolparameter → vraag in data/leerpad.json.
export const PARAMS = { audience: 'voor', role: 'rol', topic: 'onderwerp', goal: 'doel', level: 'niveau', mode: 'lesvorm', when: 'wanneer' } as const;
export type Param = keyof typeof PARAMS;
export type PathInput = Partial<Record<Param, string>>;

const STAGES: LearningStage[] = ['start', 'verdieping', 'expert'];
export const STAGE_LABELS: Record<LearningStage, string> = { start: 'Start', verdieping: 'Verdieping', expert: 'Specialisatie' };
// Sessies die passen bij een voorkeur: hybride kun je in het lokaal of online volgen.
const MODE_MATCH: Record<string, string[]> = { klassikaal: ['klassikaal', 'hybride'], online: ['online', 'hybride'] };

export const questionFor = (paths: LearningPaths, param: Param) => paths.questions.find((q) => q.id === PARAMS[param]) as LearningQuestion;

type Answers = Record<string, string>;
const optionOf = (q: LearningQuestion, answers: Answers) => q.options.find((o) => o.id === answers[q.id]);

function audienceOf(paths: LearningPaths, answers: Answers): 'self' | 'team' {
  for (const q of paths.questions) {
    const a = optionOf(q, answers)?.audience;
    if (a) return a;
  }
  return 'self';
}

// De gekozen opties die gelden voor deze doelgroep ("eigen tempo" alleen voor jezelf, "op kantoor" alleen voor een team).
function selected(paths: LearningPaths, answers: Answers) {
  const audience = audienceOf(paths, answers);
  return paths.questions.flatMap((q) => {
    const option = optionOf(q, answers);
    return option && (!option.onlyFor || option.onlyFor === audience) ? [{ question: q, option }] : [];
  });
}

export type Profile = { audience: 'self' | 'team'; level: number; mode: string | null; withinDays: number | null; budget: boolean; certificate: boolean };

function profileOf(paths: LearningPaths, answers: Answers): Profile {
  const p: Profile = { audience: audienceOf(paths, answers), level: 0, mode: null, withinDays: null, budget: false, certificate: false };
  for (const { option } of selected(paths, answers)) {
    if (Number.isInteger(option.level)) p.level = option.level as number;
    if ('mode' in option) p.mode = option.mode ?? null;
    if (option.withinDays) p.withinDays = option.withinDays;
    if (option.budget) p.budget = true;
    if (option.certificate) p.certificate = true;
  }
  return p;
}

// De beste route, en een tweede als die ook punten heeft en hooguit vier punten achterligt.
// Gelijke scores houden de volgorde van data/leerpad.json aan.
function recommend(paths: LearningPaths, answers: Answers) {
  const scores = new Map(paths.routes.map((r) => [r.id, 0]));
  for (const { option } of selected(paths, answers)) {
    for (const [id, points] of Object.entries(option.scores)) if (scores.has(id)) scores.set(id, (scores.get(id) as number) + points);
  }
  const ranked = paths.routes.map((route, i) => ({ route, score: scores.get(route.id) as number, i })).sort((a, b) => b.score - a.score || a.i - b.i);
  const [first, second] = ranked;
  if (!first || first.score <= 0) return { primary: null, secondary: null };
  return { primary: first.route, secondary: second && second.score > 0 && first.score - second.score <= 4 ? second.route : null };
}

function reasonsFor(paths: LearningPaths, answers: Answers, routeId: string, limit = 3): string[] {
  return selected(paths, answers)
    .filter(({ option }) => (option.scores[routeId] ?? 0) > 0 && option.reason)
    .sort((a, b) => b.option.scores[routeId] - a.option.scores[routeId])
    .slice(0, limit)
    .map(({ option }) => option.reason);
}

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);

// De eerste open, openbare sessie vanaf vandaag; met een voorkeur eerst een sessie in die vorm, anders de eerste andere.
function nextSession(training: Training, mode: string | null, today: string): (TrainingEvent & { otherMode: boolean }) | null {
  const open = training.events
    .filter((ev) => ev.date >= today && ev.status !== 'full' && !['incompany', 'e-learning'].includes(ev.mode))
    .sort((a, b) => a.date.localeCompare(b.date));
  if (!open.length) return null;
  const wanted = mode ? MODE_MATCH[mode] : undefined;
  const match = wanted ? open.find((ev) => wanted.includes(ev.mode)) : open[0];
  return match ? { ...match, otherMode: false } : { ...open[0], otherMode: true };
}

export type Start =
  | { kind: 'incompany' }
  | { kind: 'self-paced' }
  | { kind: 'on-request' }
  | { kind: 'session'; session: TrainingEvent & { otherMode: boolean } };

export type PathStep = { stage: LearningStage; why: string; training: Training; swapped: boolean; start: Start; exam?: { code: string; practiceUrl?: string } };

export type Advice = {
  route: LearningRoute;
  reasons: string[];
  steps: PathStep[];
  skipped: Training[];
  late: boolean;
  profile: Profile;
  secondary: LearningRoute | null;
  // Open dit advies op de site (met "mail mijn leerpad"); alleen als alle zeven vragen beantwoord zijn.
  link: string;
  complete: boolean;
};

// De antwoorden uit de toolparameters. Onbekende waarden geven een fout met de geldige keuzes.
export function readInput(paths: LearningPaths, input: PathInput): { answers: Answers } | { error: string } {
  const answers: Answers = {};
  for (const param of Object.keys(PARAMS) as Param[]) {
    const value = input[param];
    if (value === undefined || value === '') continue;
    const q = questionFor(paths, param);
    if (!q.options.some((o) => o.id === value)) {
      return { error: `Unknown ${param} "${value}". Choose one of: ${q.options.map((o) => o.id).join(', ')}.` };
    }
    answers[q.id] = value;
  }
  if (!answers[PARAMS.topic]) return { error: `topic is required. Choose one of: ${questionFor(paths, 'topic').options.map((o) => o.id).join(', ')}.` };
  return { answers };
}

// Het leerpad voor deze antwoorden: de route met de meeste punten en de stappen die bij niveau en lesvorm passen.
export function advise(
  paths: LearningPaths,
  answers: Answers,
  lookup: { training: (slug: string) => Training | undefined; examFor: (slug: string) => ExamInfo | undefined },
  today: string,
): Advice | null {
  const { primary, secondary } = recommend(paths, answers);
  if (!primary) return null;
  const profile = profileOf(paths, answers);

  // Ervaring slaat de stappen onder het niveau over, maar een leerpad houdt altijd twee stappen.
  const kept = primary.steps.filter((s) => STAGES.indexOf(s.stage) >= profile.level);
  const chosen = kept.length >= 2 ? kept : primary.steps.slice(-2);
  const steps: PathStep[] = chosen.flatMap((step) => {
    const swapTo = profile.mode === 'e-learning' && step.elearningSlug ? lookup.training(step.elearningSlug) : undefined;
    const training = swapTo ?? lookup.training(step.trainingSlug);
    if (!training) return [];
    const selfPaced = training.deliveryModes.includes('e-learning') && !training.events.length;
    let start: Start;
    if (profile.mode === 'incompany') start = { kind: 'incompany' };
    else if (selfPaced) start = { kind: 'self-paced' };
    else {
      const session = nextSession(training, profile.mode, today);
      start = session ? { kind: 'session', session } : { kind: 'on-request' };
    }
    const exam = lookup.examFor(training.slug);
    return [{
      stage: step.stage,
      why: (swapTo && step.elearningWhy) || step.why,
      training,
      swapped: Boolean(swapTo),
      start,
      ...(exam ? { exam: { code: exam.code, practiceUrl: exam.practiceUrl } } : {}),
    }];
  });
  const skipped = primary.steps.filter((s) => !chosen.includes(s)).flatMap((s) => lookup.training(s.trainingSlug) ?? []);

  // "Zo snel mogelijk" terwijl de eerste datum later valt dan iemand wil wachten.
  const first = steps[0]?.start;
  const late = Boolean(profile.withinDays) && (
    (first?.kind === 'session' && daysBetween(today, first.session.date) > (profile.withinDays as number)) || first?.kind === 'on-request');

  // Een volledig beantwoorde planner opent op de site direct dit advies (#leerpad=..., zoals de deelknop daar).
  const complete = paths.questions.every((q) => selected(paths, answers).some((s) => s.question === q));
  const encoded = paths.questions.map((q) => answers[q.id] ?? '').join('.');
  const link = complete ? `${paths.url}#leerpad=${encodeURIComponent(encoded)}` : paths.url;

  return { route: primary, reasons: reasonsFor(paths, answers, primary.id), steps, skipped, late, profile, secondary, link, complete };
}

const MODE_NAMES: Record<string, string> = { klassikaal: 'classroom', online: 'online live', hybride: 'hybrid' };

function startText(start: Start): string {
  if (start.kind === 'incompany') return 'In-company: date by arrangement';
  if (start.kind === 'self-paced') return 'Start any time, at your own pace (e-learning)';
  if (start.kind === 'on-request') return 'No public date planned; new dates on request';
  const { date, mode, startTime, otherMode } = start.session;
  return `Next start: ${date}${startTime ? ` ${startTime}` : ''}, ${MODE_NAMES[mode] ?? mode}${otherMode ? ' (no date in the preferred format)' : ''}`;
}

export function adviceText(advice: Advice, paths: LearningPaths, missing: Param[], skillsCheckFor: (code: string) => boolean): string {
  const { route, profile } = advice;
  const lines = [`# Learning path: ${route.title}${profile.audience === 'team' ? ' (for a team)' : ''}`, route.summary, ''];
  if (advice.reasons.length) lines.push(`Why this path: ${advice.reasons.join(' ')}`, '');
  advice.steps.forEach((step, i) => {
    lines.push(`${i + 1}. ${STAGE_LABELS[step.stage]}: ${step.training.title}${step.swapped ? ' (e-learning)' : ''}`);
    lines.push(`   ${step.why}`);
    lines.push(`   ${startText(step.start)}. ${step.training.duration ? `Duration: ${step.training.duration}. ` : ''}Price: ${step.training.price || 'see the training page'}.`);
    if (step.exam) {
      const extras = [step.exam.practiceUrl ? `free practice exam ${step.exam.practiceUrl}` : '', skillsCheckFor(step.exam.code) ? `Skills Check with skills_check (exam "${step.exam.code}")` : '']
        .filter(Boolean)
        .join('; ');
      lines.push(`   Exam ${step.exam.code}${extras ? `: ${extras}` : ''}.`);
    }
    lines.push(`   ${step.training.url}`);
  });
  if (advice.skipped.length) lines.push('', `Skipped because of experience: ${advice.skipped.map((t) => t.title).join(', ')}.`);
  if (advice.late) lines.push('', 'Note: the first date is later than the user wants to start. Mention the e-learning or in-company option, or suggest asking Skills4-IT for an earlier option.');
  if (profile.budget) lines.push('', 'Budget of this year: check that the first start date falls in this year before booking.');
  if (advice.secondary) lines.push('', `Also a good fit: ${advice.secondary.title}. ${advice.secondary.summary}`);
  lines.push('');
  if (advice.complete) {
    lines.push(`Open this learning path on the website (to compare dates or e-mail it): ${advice.link}`);
  } else {
    lines.push(`Not answered: ${missing.join(', ')}. The advice uses defaults for these (level: start from the first step; any format). Ask about them if it matters, or let the user complete the planner: ${advice.link}`);
  }
  if (paths.disclaimer) lines.push('', paths.disclaimer);
  lines.push('', 'Present the steps in this order with the reason and the link. Dates and prices can change: point to the training page to book.');
  return lines.join('\n');
}

// Voor de toolbeschrijving: de keuzes per parameter met hun label ("it-beheer = IT-beheerder of IT-specialist").
export function choicesText(paths: LearningPaths, param: Param): string {
  return questionFor(paths, param)
    .options.map((o: LearningOption) => `${o.id} = ${o.label}${o.onlyFor ? ` (${o.onlyFor === 'team' ? 'team only' : 'one person only'})` : ''}`)
    .join('; ');
}
