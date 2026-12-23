// Oefenvragen: de vraag zonder antwoord (voor het model en de widget) en het controleren van een antwoord.
// Het juiste antwoord gaat nooit mee met de vraag. Het model en de widget krijgen het pas via check_answer,
// nadat de gebruiker heeft geantwoord. Zo kan het model niet voorzeggen, ook niet in alleen-tekst.

import type { PracticeExam, PracticeQuestion } from './types.ts';

export const PRACTICE_WIDGET_URI = 'ui://skills4-it/oefenvraag-v1.html';

export type QuestionView = {
  key: string;
  domain: number;
  domainLabel: string;
  stem: string;
  prompt: string;
  selectCount: number;
  options: { id: string; text: string }[];
};

export type PracticeView = {
  kind: 'practice';
  exam: string;
  title: string;
  url: string;
  reviewed: string;
  available: number;
  domainFilter: number | null;
  domains: { id: number; label: string; weight: string }[];
  questions: QuestionView[];
  note: string;
  questionLang?: 'nl';
};

export type AnswerView = {
  kind: 'answer';
  key: string;
  exam: string;
  domain: number;
  domainLabel: string;
  isCorrect: boolean;
  chosen: string[];
  correct: string[];
  options: { id: string; text: string; correct: boolean; chosen: boolean; explanation: string }[];
  rationale: string;
  reading: { title: string; url: string }[];
  url: string;
};

// Voor een vragenbank die niet Engels is (ITIL 4 Foundation).
export const DUTCH_QUESTIONS = 'The questions of this exam are in Dutch: show them in Dutch, as they are.';

const NOTE =
  'Show the case, the question and the options only, in the order given. The correct answer is not included: after the user has answered, call check_answer with the full question key (including the part after "~", which records the option order) and the letters the user chose, to get the correct answer and the explanation.';

const domainLabel = (bank: PracticeExam, id: number) => bank.domains.find((d) => d.id === id)?.label ?? `Domain ${id}`;

// De opties worden per vraag geschud, net als op de website: in de vragenbank staat het juiste antwoord vaak
// op A. De getoonde volgorde staat in de sleutel ("az900-12~cadb": getoond A is optie c uit de bank, B is a, ...),
// zodat check_answer het antwoord zonder sessie terugvertaalt. Een sleutel zonder volgorde is de volgorde
// van de bank.
const LETTERS = 'abcdefghij';

export function shuffleOrder(q: PracticeQuestion, random: () => number = Math.random): string[] {
  const ids = q.options.map((o) => o.id.toLowerCase());
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids;
}

export function splitKey(key: string): { base: string; order: string | null } {
  const [base, order] = key.trim().toLowerCase().split('~');
  return { base, order: order ?? null };
}

// De bank-id's in getoonde volgorde, of null als de volgorde niet bij de vraag past.
export function displayOrder(q: PracticeQuestion, order: string | null): string[] | null {
  const ids = q.options.map((o) => o.id.toLowerCase());
  if (order === null) return ids;
  const list = [...order];
  return list.length === ids.length && ids.every((id) => list.includes(id)) ? list : null;
}

export function questionView(bank: PracticeExam, q: PracticeQuestion, order: string[] = shuffleOrder(q)): QuestionView {
  const byId = new Map(q.options.map((o) => [o.id.toLowerCase(), o]));
  return {
    key: `${q.key}~${order.join('')}`,
    domain: q.domain,
    domainLabel: domainLabel(bank, q.domain),
    stem: q.stem,
    prompt: q.prompt,
    selectCount: q.selectCount,
    options: order.map((id, i) => ({ id: LETTERS[i], text: byId.get(id)!.text })),
  };
}

export function practiceView(bank: PracticeExam, questions: PracticeQuestion[], available: number, domain?: number): PracticeView {
  return {
    kind: 'practice',
    exam: bank.code,
    title: bank.title,
    url: bank.url,
    reviewed: bank.reviewed,
    available,
    domainFilter: domain ?? null,
    domains: bank.domains,
    questions: questions.map((q) => questionView(bank, q)),
    note: NOTE,
    ...(bank.questionLang ? { questionLang: bank.questionLang } : {}),
  };
}

export function practiceText(view: PracticeView): string {
  const out = [
    `# ${view.title}: ${view.questions.length} practice question(s)`,
    `Free practice exam: ${view.url} · questions reviewed ${view.reviewed}`,
    `Domains: ${view.domains.map((d) => `${d.id} ${d.label} (${d.weight})`).join('; ')}`,
    `${view.available} matching question(s) available. Own questions by Skills4-IT, not real exam questions.`,
    ...(view.questionLang === 'nl' ? [DUTCH_QUESTIONS] : []),
    `Quiz mode: ${NOTE}`,
  ];
  for (const q of view.questions) {
    out.push(
      '',
      `## Question ${q.key} · domain ${q.domain}: ${q.domainLabel}`,
      q.stem,
      '',
      `**${q.prompt}**${q.selectCount > 1 ? ` (choose ${q.selectCount})` : ''}`,
      ...q.options.map((o) => `- ${o.id.toUpperCase()}. ${o.text}`),
    );
  }
  out.push('', `Keys asked so far: ${view.questions.map((q) => q.key).join(', ')} (pass them in "exclude" for new questions).`);
  return out.join('\n');
}

// "B", "a, c", "A en C" en ["a","c"] worden allemaal een lijst optie-ids. "AC" alleen als het hele antwoord
// één woord is, zodat een woord als "bad" in een zin niet als B, A en D telt.
export function parseAnswer(answer: string | string[], q: PracticeQuestion): string[] {
  const ids = new Set(q.options.map((o) => o.id.toLowerCase()));
  const raw = (Array.isArray(answer) ? answer.join(' ') : answer).toLowerCase();
  const tokens = raw.split(/[^a-z0-9]+/).filter(Boolean);
  const picked =
    tokens.length === 1 && !ids.has(tokens[0]) && [...tokens[0]].every((c) => ids.has(c))
      ? [...tokens[0]]
      : tokens.filter((t) => ids.has(t));
  return [...new Set(picked)].sort();
}

// chosen: getoonde letters. order: de bank-id's in getoonde volgorde (displayOrder). Het resultaat gebruikt
// de getoonde letters, ook in een uitleg die naar een optie verwijst ("like option A").
export function checkAnswer(bank: PracticeExam, q: PracticeQuestion, chosen: string[], order: string[], key = q.key): AnswerView {
  const shown = (bankId: string) => LETTERS[order.indexOf(bankId.toLowerCase())];
  const relabel = (s: string) => s.replace(/\b(option|optie|answer|antwoord) ([A-J])\b/g, (m, word: string, l: string) =>
    order.includes(l.toLowerCase()) ? `${word} ${shown(l).toUpperCase()}` : m);
  const correct = q.correct.map(shown).sort();
  const pick = new Set(chosen);
  const byId = new Map(q.options.map((o) => [o.id.toLowerCase(), o]));
  return {
    kind: 'answer',
    key,
    exam: bank.code,
    domain: q.domain,
    domainLabel: domainLabel(bank, q.domain),
    isCorrect: correct.length === chosen.length && correct.every((c) => pick.has(c)),
    chosen,
    correct,
    options: order.map((id, i) => {
      const o = byId.get(id)!;
      return {
        id: LETTERS[i],
        text: o.text,
        correct: correct.includes(LETTERS[i]),
        chosen: pick.has(LETTERS[i]),
        explanation: relabel(q.explain[o.id] ?? ''),
      };
    }),
    rationale: relabel(q.rationale),
    reading: q.reading,
    url: bank.url,
  };
}

export function answerText(a: AnswerView): string {
  const up = (ids: string[]) => ids.map((i) => i.toUpperCase()).join(', ');
  const out = [
    `# Question ${a.key} (${a.exam}, domain ${a.domain}: ${a.domainLabel})`,
    `${a.isCorrect ? 'Correct' : 'Not correct'}. The user chose ${up(a.chosen) || 'nothing'}; the correct answer is ${up(a.correct)}.`,
    '',
    '## Explanation per option',
    ...a.options.filter((o) => o.explanation).map((o) => `- ${o.id.toUpperCase()}${o.correct ? ' (correct)' : ''}: ${o.explanation}`),
  ];
  if (a.rationale) out.push('', `Background: ${a.rationale}`);
  if (a.reading.length) out.push('', 'Read more:', ...a.reading.map((r) => `- ${r.title}: ${r.url}`));
  out.push('', `More practice: ${a.url}`);
  return out.join('\n');
}
