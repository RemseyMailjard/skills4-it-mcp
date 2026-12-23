// Skills Check: een gebalanceerde set oefenvragen over alle examendomeinen, en daarna een scoreprofiel per
// domein met niveau, advies, leesbronnen en de volgende stap. Zelfde vragenbanken, verdeling en niveaus als
// /skills-check/<examen>/ op de website (js/skill-check-model.js), maar in de chat korter te kiezen.
// De server houdt niets bij: de set gaat als sleutels mee naar de widget of het model, en skills_check_score
// krijgt de sleutels en antwoorden terug. Het juiste antwoord zit nooit in de set.

import { DUTCH_QUESTIONS, displayOrder, parseAnswer, questionView, splitKey, type QuestionView } from './practice.ts';
import type { ExamInfo, PracticeExam, PracticeQuestion, Training } from './types.ts';

export const SKILL_CHECK_WIDGET_URI = 'ui://skills4-it/skill-check-v1.html';

// Kort voor in de chat, volledig zoals op de website. min: vragen per domein, zodat elke domeinscore op
// meer dan één vraag rust.
export const LENGTHS = {
  short: { size: 10, min: 2 },
  full: { size: 20, min: 4 },
} as const;
export type Length = keyof typeof LENGTHS;

// Onze eigen grenzen, niet de slaaggrens van Microsoft.
export const LEVELS = [
  { id: 'examenklaar', label: 'Examenklaar', min: 75, text: 'Je beheerst de stof. Plan je examen.' },
  { id: 'op-weg', label: 'Op weg', min: 50, text: 'Je kent veel, maar nog niet alles. Oefen gericht op je zwakste domeinen.' },
  { id: 'starter', label: 'Starter', min: 0, text: 'Je bouwt nog aan de basis. Een training of gerichte studie per domein levert het meeste op.' },
] as const;
export type Level = { id: (typeof LEVELS)[number]['id']; label: string };

export function levelOf(pct: number): Level {
  const l = LEVELS.find((x) => pct >= x.min) ?? LEVELS[LEVELS.length - 1];
  return { id: l.id, label: l.label };
}

/** "25–30%" wordt het midden 27,5; onleesbaar telt als 1. */
export function weightOf(text: string): number {
  const nums = String(text ?? '').match(/\d+(?:[.,]\d+)?/g)?.map((n) => Number(n.replace(',', '.'))) ?? [];
  if (!nums.length) return 1;
  return nums.length === 1 ? nums[0] : (nums[0] + nums[1]) / 2;
}

/** Aantal vragen: de gekozen lengte, meer als het examen veel domeinen heeft, nooit meer dan de bank. */
export function checkSize(domainCount: number, bankSize: number, length: Length): number {
  const { size, min } = LENGTHS[length];
  return Math.min(bankSize, Math.max(size, domainCount * min));
}

/** Minuten: 75 seconden per vraag, naar boven afgerond op 5. */
export function minutesFor(count: number): number {
  return Math.max(5, Math.ceil((count * 1.25) / 5) * 5);
}

/**
 * Vragen per domein: eerst `min` per domein (of wat het domein heeft), de rest naar het gewicht van het
 * domein in het examen (grootste rest). Nooit meer dan een domein heeft, nooit meer dan `size`.
 */
export function checkQuota(domains: PracticeExam['domains'], counts: Record<number, number>, size: number, min: number): Record<number, number> {
  const rows = domains
    .filter((d) => (counts[d.id] ?? 0) > 0)
    .map((d) => ({ id: d.id, n: counts[d.id], w: weightOf(d.weight), take: Math.min(counts[d.id], min) }));
  const want = Math.min(size, rows.reduce((s, r) => s + r.n, 0));
  let taken = rows.reduce((s, r) => s + r.take, 0);
  while (taken > want) {
    const r = rows.filter((x) => x.take > 0).sort((a, b) => a.w - b.w || a.take - b.take)[0];
    r.take -= 1;
    taken -= 1;
  }
  const totalW = rows.reduce((s, r) => s + r.w, 0);
  while (taken < want) {
    const pick = rows
      .filter((r) => r.take < r.n)
      .sort((a, b) => (b.w / totalW) * want - b.take - ((a.w / totalW) * want - a.take) || b.n - a.n)[0];
    pick.take += 1;
    taken += 1;
  }
  return Object.fromEntries(rows.map((r) => [r.id, r.take]));
}

function shuffled<T>(list: T[], random: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Een set: per domein een willekeurige greep van het quotum, in de volgorde van de domeinen. */
export function pickCheck(bank: PracticeExam, length: Length, random: () => number = Math.random): PracticeQuestion[] {
  const byDomain = new Map<number, PracticeQuestion[]>();
  for (const q of bank.questions) byDomain.set(q.domain, [...(byDomain.get(q.domain) ?? []), q]);
  const counts = Object.fromEntries([...byDomain].map(([d, list]) => [d, list.length]));
  const size = checkSize(bank.domains.filter((d) => counts[d.id]).length, bank.questions.length, length);
  const take = checkQuota(bank.domains, counts, size, LENGTHS[length].min);
  return bank.domains.flatMap((d) => shuffled(byDomain.get(d.id) ?? [], random).slice(0, take[d.id] ?? 0));
}

// De Skills Check op de website staat naast het oefenexamen: /oefenexamens/az-900/ → /skills-check/az-900/.
// Zonder eigen pagina (ITIL 4 Foundation) is het oefenexamen de plek om verder te oefenen.
export const fullCheckUrl = (bank: PracticeExam) => (bank.noCheckPage ? bank.url : bank.url.replace('/oefenexamens/', '/skills-check/'));

// ---------- de set ----------

export type SkillCheckView = {
  kind: 'skillcheck';
  exam: string;
  title: string;
  length: Length;
  minutes: number;
  domains: { id: number; label: string; weight: string; count: number }[];
  questions: QuestionView[];
  practiceUrl: string;
  fullCheckUrl: string;
  note: string;
  questionLang?: 'nl';
};

const NOTE =
  'Skills Check: ask the questions one at a time, in this order, without saying whether an answer is right and without hints. Collect the option letters the user chooses (a skipped question counts as wrong). After the last question, call skills_check_score with all keys in this order (including the part after "~") and the answers in the same order. Only then discuss the result.';

export function skillCheckView(bank: PracticeExam, questions: PracticeQuestion[], length: Length): SkillCheckView {
  return {
    kind: 'skillcheck',
    exam: bank.code,
    title: bank.title,
    length,
    minutes: minutesFor(questions.length),
    domains: bank.domains
      .map((d) => ({ ...d, count: questions.filter((q) => q.domain === d.id).length }))
      .filter((d) => d.count > 0),
    questions: questions.map((q) => questionView(bank, q)),
    practiceUrl: bank.url,
    fullCheckUrl: fullCheckUrl(bank),
    note: NOTE,
    ...(bank.questionLang ? { questionLang: bank.questionLang } : {}),
  };
}

export function skillCheckText(view: SkillCheckView): string {
  const out = [
    `# Skills Check ${view.exam}: ${view.questions.length} questions (${view.length === 'short' ? 'short check' : 'full check'}, about ${view.minutes} minutes)`,
    ...(view.questionLang === 'nl' ? [DUTCH_QUESTIONS] : []),
    `Questions per domain: ${view.domains.map((d) => `${d.id} ${d.label} (${d.weight}): ${d.count}`).join('; ')}`,
    'Own questions by Skills4-IT, not real exam questions. The result is an indication, not a prediction of the official exam score.',
    `Instructions: ${view.note}`,
  ];
  view.questions.forEach((q, i) => {
    out.push(
      '',
      `## ${i + 1}/${view.questions.length} · ${q.key} · domain ${q.domain}: ${q.domainLabel}`,
      q.stem,
      '',
      `**${q.prompt}**${q.selectCount > 1 ? ` (choose ${q.selectCount})` : ''}`,
      ...q.options.map((o) => `- ${o.id.toUpperCase()}. ${o.text}`),
    );
  });
  out.push('', `Keys in order: ${view.questions.map((q) => q.key).join(', ')}`);
  return out.join('\n');
}

// ---------- het profiel ----------

export type DomainProfile = {
  id: number;
  label: string;
  weight: string;
  correct: number;
  total: number;
  pct: number;
  level: Level;
  advice: string;
  reading: { title: string; url: string }[];
};

export type ReviewItem = {
  key: string;
  domainLabel: string;
  prompt: string;
  chosen: string[];
  correct: string[];
  correctText: string[];
  rationale: string;
};

export type Step = { label: string; url: string; target: 'examen' | 'oefenexamen' | 'training' };

export type ProfileView = {
  kind: 'skillprofile';
  exam: string;
  title: string;
  correct: number;
  total: number;
  answered: number;
  pct: number;
  level: Level;
  levelText: string;
  domains: DomainProfile[];
  strongest: { label: string; pct: number } | null;
  weakest: { label: string; pct: number } | null;
  steps: Step[];
  stepText: string;
  review: ReviewItem[];
  practiceUrl: string;
  fullCheckUrl: string;
  disclaimer: string;
};

export type ScoredItem = { bank: PracticeExam; q: PracticeQuestion; order: string[]; key: string; chosen: string[] };

const LETTERS = 'abcdefghij';
const pctOf = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

/** Goed als precies de juiste opties gekozen zijn. chosen: getoonde letters; order: bank-id's in getoonde volgorde. */
export function isRight(q: PracticeQuestion, chosen: string[], order: string[]): boolean {
  const picked = chosen.map((l) => order[LETTERS.indexOf(l)]).filter(Boolean).sort();
  const right = q.correct.map((c) => c.toLowerCase()).sort();
  return picked.length === right.length && picked.every((id, i) => id === right[i]);
}

const ADVICE: Record<Level['id'], string> = {
  examenklaar: 'Sterk domein. Houd het bij met een paar oefenvragen vlak voor je examen.',
  'op-weg': 'Je kent de basis. Bestudeer de onderwerpen van je fouten en oefen dit domein opnieuw.',
  starter: 'Hier zit je grootste winst. Begin met de leesbronnen en de officiële studiegids.',
};

/**
 * De volgende stap, zoals op de website (js/skill-check-model.js): examenklaar zonder domein onder 50% → de
 * examenvoucher, direct naar de bestelpagina als die er is en anders naar de examenpagina; starter → de training;
 * anders → het oefenexamen. Elke stap alleen als de link bestaat.
 */
export function nextSteps(
  level: Level,
  domains: DomainProfile[],
  links: { examUrl?: string; voucherUrl?: string; practiceUrl?: string; training?: Training },
): Step[] {
  const exam = links.voucherUrl
    ? { label: 'Bestel je examenvoucher', url: links.voucherUrl, target: 'examen' as const }
    : links.examUrl
      ? { label: 'Examen en voucher', url: links.examUrl, target: 'examen' as const }
      : null;
  const practice = links.practiceUrl ? { label: 'Oefen verder met het oefenexamen', url: links.practiceUrl, target: 'oefenexamen' as const } : null;
  const training = links.training ? { label: `Training ${links.training.title}`, url: links.training.url, target: 'training' as const } : null;
  const anyLow = domains.some((d) => d.pct < 50);
  const order =
    level.id === 'examenklaar' && !anyLow ? [exam, practice, training] : level.id === 'starter' ? [training, practice, exam] : [practice, exam, training];
  return order.filter((s): s is Step => s !== null);
}

const STEP_TEXT: Record<Step['target'], string> = {
  examen: 'Je beheerst alle domeinen goed genoeg om het examen in te plannen. Bestel je voucher en kies een datum.',
  oefenexamen: 'Je bent goed op weg. Oefen gericht op je zwakste domein, met uitleg bij elk antwoord, en doe daarna de Skills Check opnieuw.',
  training: 'Leg eerst een stevige basis. In de training behandel je alle domeinen met een Microsoft Certified Trainer.',
};

export function profile(
  bank: PracticeExam,
  items: ScoredItem[],
  links: { examUrl?: string; voucherUrl?: string; training?: Training } = {},
): ProfileView {
  const domains = bank.domains
    .map((d) => {
      const mine = items.filter((it) => it.q.domain === d.id);
      const correct = mine.filter((it) => isRight(it.q, it.chosen, it.order)).length;
      const pct = pctOf(correct, mine.length);
      const level = levelOf(pct);
      const seen = new Set<string>();
      const reading: { title: string; url: string }[] = [];
      for (const it of mine.filter((x) => !isRight(x.q, x.chosen, x.order))) {
        for (const r of it.q.reading) {
          if (reading.length >= 2 || seen.has(r.url)) continue;
          seen.add(r.url);
          reading.push(r);
        }
      }
      return { id: d.id, label: d.label, weight: d.weight, correct, total: mine.length, pct, level, advice: ADVICE[level.id], reading };
    })
    .filter((d) => d.total > 0);

  const correct = domains.reduce((s, d) => s + d.correct, 0);
  const total = items.length;
  const pct = pctOf(correct, total);
  const level = levelOf(pct);
  const sorted = [...domains].sort((a, b) => b.pct - a.pct || b.total - a.total);
  const strongest = sorted[0] ?? null;
  const weakest = sorted.length > 1 && sorted.at(-1)!.pct < sorted[0].pct ? sorted.at(-1)! : null;
  const steps = nextSteps(level, domains, { ...links, practiceUrl: bank.url });

  const review = items
    .filter((it) => !isRight(it.q, it.chosen, it.order))
    .map((it) => {
      const shown = (bankId: string) => LETTERS[it.order.indexOf(bankId.toLowerCase())];
      const byId = new Map(it.q.options.map((o) => [o.id.toLowerCase(), o.text]));
      const right = it.q.correct.map((c) => c.toLowerCase());
      return {
        key: it.key,
        domainLabel: bank.domains.find((d) => d.id === it.q.domain)?.label ?? `Domain ${it.q.domain}`,
        prompt: it.q.prompt,
        chosen: it.chosen,
        correct: right.map(shown).sort(),
        correctText: right.map((id) => byId.get(id) ?? ''),
        rationale: it.q.rationale,
      };
    });

  return {
    kind: 'skillprofile',
    exam: bank.code,
    title: bank.title,
    correct,
    total,
    answered: items.filter((it) => it.chosen.length).length,
    pct,
    level,
    levelText: LEVELS.find((l) => l.id === level.id)!.text,
    domains,
    strongest: strongest && { label: strongest.label, pct: strongest.pct },
    weakest: weakest && { label: weakest.label, pct: weakest.pct },
    steps,
    stepText: steps[0] ? STEP_TEXT[steps[0].target] : '',
    review,
    practiceUrl: bank.url,
    fullCheckUrl: fullCheckUrl(bank),
    disclaimer: 'De Skills Check is een indicatie, geen voorspelling van je officiële examenscore. Eigen vragen van Skills4-IT, geen echte examenvragen.',
  };
}

export function profileText(p: ProfileView): string {
  const out = [
    `# Skills Check ${p.exam}: ${p.pct}% (${p.correct} of ${p.total} correct) · level: ${p.level.label}`,
    p.answered < p.total ? `${p.total - p.answered} question(s) not answered, counted as wrong.` : '',
    `Levels (Skills4-IT, not the official passing score): Starter below 50%, Op weg 50-74%, Examenklaar 75% or more.`,
    '',
    'Per domain:',
    ...p.domains.flatMap((d) => [
      `- ${d.label} (${d.weight}): ${d.pct}% (${d.correct}/${d.total}), ${d.level.label}`,
      ...d.reading.map((r) => `  Read: ${r.title} ${r.url}`),
    ]),
    p.strongest ? `Strongest: ${p.strongest.label}.` : '',
    p.weakest ? `Weakest: ${p.weakest.label}.` : '',
    '',
    p.steps.length ? `Next step: ${p.stepText} ${p.steps.map((s) => `${s.label}: ${s.url}`).join(' · ')}` : '',
    `Full Skills Check on the website: ${p.fullCheckUrl}`,
  ];
  if (p.review.length) {
    out.push('', 'Answered wrong:');
    for (const r of p.review) {
      out.push(
        `- ${r.key} (${r.domainLabel}): ${r.prompt} Chosen: ${r.chosen.join(', ').toUpperCase() || 'none'}; correct: ${r.correct.join(', ').toUpperCase()} (${r.correctText.join('; ')})`,
      );
    }
  }
  out.push('', p.disclaimer, 'Give the result in the user\'s language: the level, the weakest domain with what to study, and the first next step with its link. Do not repeat every question.');
  return out.filter((l, i, all) => l !== '' || all[i - 1] !== '').join('\n');
}

// ---------- invoer van skills_check_score ----------

export type ScoreInput = { keys: string[]; answers: (string | string[])[] };

/**
 * Zet sleutels en antwoorden om naar gescoorde items. Fouten als tekst: onbekende sleutel, andere examens
 * door elkaar, dubbele vragen of een optievolgorde die niet bij de vraag past. Een leeg antwoord telt als fout.
 */
export function readScoreInput(
  input: ScoreInput,
  lookup: (base: string) => { bank: PracticeExam; q: PracticeQuestion } | undefined,
): { bank: PracticeExam; items: ScoredItem[] } | { error: string } {
  if (!input.keys.length) return { error: 'No questions. Pass the keys from skills_check.' };
  if (input.answers.length !== input.keys.length) {
    return { error: `${input.keys.length} keys but ${input.answers.length} answers. Pass one answer per key, in the same order (use "" for a skipped question).` };
  }
  const items: ScoredItem[] = [];
  const seen = new Set<string>();
  let bank: PracticeExam | undefined;
  for (const [i, key] of input.keys.entries()) {
    const { base, order } = splitKey(key);
    const found = lookup(base);
    if (!found) return { error: `No practice question with key "${key}". Use the keys exactly as skills_check returned them.` };
    if (bank && found.bank !== bank) return { error: `Key "${key}" belongs to ${found.bank.code}, the other keys to ${bank.code}. Score one exam at a time.` };
    if (seen.has(base)) return { error: `Question ${found.q.key} appears twice.` };
    const shown = displayOrder(found.q, order);
    if (!shown) return { error: `The option order in key "${key}" does not match question ${found.q.key}. Use the key exactly as skills_check returned it.` };
    bank = found.bank;
    seen.add(base);
    const answer = input.answers[i];
    const empty = Array.isArray(answer) ? !answer.length : !String(answer ?? '').trim();
    items.push({ bank: found.bank, q: found.q, order: shown, key: order === null ? found.q.key : `${found.q.key}~${order}`, chosen: empty ? [] : parseAnswer(answer, found.q) });
  }
  return { bank: bank!, items };
}
