// study_plan: een studieplan per week voor een Microsoft- of GitHub-examen. Rekent alleen met data die de server
// al heeft: de domeinen met hun gewicht, de leeslinks bij de oefenvragen, de samenvatting en de Skills Check.
// Zwakke domeinen (focus) krijgen anderhalf keer zoveel tijd. Tijd wordt verdeeld in halve uren.

import type { ExamInfo, ExamSummary, PracticeExam, Training } from './types.ts';

export const MAX_WEEKS = 26;
export const DEFAULT_WEEKS = 6;
export const DEFAULT_HOURS = 4;
const FOCUS_FACTOR = 1.5;
const READING_PER_DOMAIN = 3;

export type StudyInput = { weeks?: number; examDate?: string; hoursPerWeek?: number; focusDomains?: number[] };

type Domain = { id: number; name: string; weight: string; mid: number };

export type DomainPlan = Domain & { units: number; focus: boolean; reading: { title: string; url: string }[] };
export type Week = { n: number; from?: string; baseline: boolean; review: boolean; parts: { domain: number; units: number }[] };

export type StudyPlan = {
  exam: ExamInfo;
  weeks: number;
  hoursPerWeek: number;
  examDate?: string;
  start?: string;
  capped: boolean;
  domains: DomainPlan[];
  schedule: Week[];
  practice: boolean;
  summaryUrl?: string;
  training?: Training;
};

const DAY = 86_400_000;
const addDays = (iso: string, days: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + days * DAY).toISOString().slice(0, 10);
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / DAY);

// "25–30%" → 27,5; "ca. 5 van 40 vragen" → 5; zonder getallen 0 (dan krijgt elk domein evenveel).
export function weightMid(weight: string): number {
  const count = weight.match(/(\d+)\s+(?:van|of)\s+\d+/);
  if (count) return Number(count[1]);
  const nums = (weight.match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) => Number(n.replace(',', '.')));
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0;
}

// Verdeel `total` eenheden naar verhouding (grootste rest), met minstens één per domein.
export function apportion(shares: number[], total: number): number[] {
  // Zonder gewichten krijgt elk domein evenveel.
  const weights = shares.some((s) => s > 0) ? shares : shares.map(() => 1);
  const sum = weights.reduce((a, b) => a + b, 0);
  const exact = weights.map((s) => (s / sum) * total);
  const units = exact.map(Math.floor);
  let rest = total - units.reduce((a, b) => a + b, 0);
  const order = exact.map((x, i) => ({ i, frac: x - Math.floor(x) })).sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const { i } of order) {
    if (rest <= 0) break;
    units[i]++;
    rest--;
  }
  // Geen domein zonder tijd: neem een eenheid van het grootste domein.
  for (let i = 0; i < units.length; i++) {
    if (units[i] > 0) continue;
    const max = units.indexOf(Math.max(...units));
    if (units[max] > 1) units[max]--;
    units[i] = 1;
  }
  return units;
}

export function planStudy(
  exam: ExamInfo,
  bank: PracticeExam | undefined,
  summary: ExamSummary | undefined,
  training: Training | undefined,
  input: StudyInput,
  today: string,
): StudyPlan | { error: string } {
  const domains: Domain[] = bank?.domains.length
    ? bank.domains.map((d) => ({ id: d.id, name: d.label, weight: d.weight, mid: weightMid(d.weight) }))
    : exam.domains.map((d, i) => ({ id: i + 1, name: d.name, weight: d.weight, mid: weightMid(d.weight) }));
  if (!domains.length) return { error: `There is no domain information for ${exam.code} yet. See ${exam.url}` };

  const focus = [...new Set(input.focusDomains ?? [])];
  const unknown = focus.filter((id) => !domains.some((d) => d.id === id));
  if (unknown.length) {
    return { error: `Unknown domain ${unknown.join(', ')} for ${exam.code}. Domains: ${domains.map((d) => `${d.id} ${d.name}`).join('; ')}.` };
  }

  const hoursPerWeek = input.hoursPerWeek ?? DEFAULT_HOURS;
  let weeks = input.weeks ?? DEFAULT_WEEKS;
  let start: string | undefined;
  let capped = false;
  if (input.examDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.examDate) || Number.isNaN(Date.parse(input.examDate))) {
      return { error: `exam_date must be a date as YYYY-MM-DD, e.g. "${addDays(today, 42)}".` };
    }
    const days = daysBetween(today, input.examDate);
    if (days < 1) return { error: `The exam date ${input.examDate} is not after today (${today}). Give a later date, or weeks instead.` };
    const needed = Math.ceil(days / 7);
    capped = needed > MAX_WEEKS;
    weeks = Math.min(needed, MAX_WEEKS);
    start = capped ? addDays(input.examDate, -weeks * 7) : today;
  } else {
    start = today;
  }
  weeks = Math.max(1, Math.min(MAX_WEEKS, Math.round(weeks)));

  // In halve uren. De laatste week is voor herhalen en de volledige check; bij één week een kwart daarvan.
  const weekUnits = Math.round(hoursPerWeek * 2);
  const total = weeks * weekUnits;
  const reviewUnits = weeks >= 2 ? weekUnits : Math.max(1, Math.floor(total / 4));
  const studyUnits = Math.max(domains.length, total - reviewUnits);
  const units = apportion(domains.map((d) => d.mid * (focus.includes(d.id) ? FOCUS_FACTOR : 1)), studyUnits);

  // Leeslinks per domein: de pagina's waar de oefenvragen het vaakst naar verwijzen.
  // Een link die al bij een eerder domein staat, komt niet nog een keer.
  const used = new Set<string>();
  const reading = (id: number) => {
    const count = new Map<string, { title: string; url: string; n: number }>();
    for (const q of bank?.questions ?? []) {
      if (q.domain !== id) continue;
      for (const r of q.reading) {
        const hit = count.get(r.url) ?? { ...r, n: 0 };
        hit.n++;
        count.set(r.url, hit);
      }
    }
    const picked = [...count.values()].filter((r) => !used.has(r.url)).sort((a, b) => b.n - a.n).slice(0, READING_PER_DOMAIN);
    for (const r of picked) used.add(r.url);
    return picked.map(({ title, url }) => ({ title, url }));
  };
  const planned: DomainPlan[] = domains.map((d, i) => ({ ...d, units: units[i], focus: focus.includes(d.id), reading: reading(d.id) }));

  // Weken vullen in de volgorde van het examen; wat niet past, komt in de laatste studieweek.
  const studyWeeks = weeks >= 2 ? weeks - 1 : 1;
  const capacity = weeks >= 2 ? weekUnits : total - reviewUnits;
  const schedule: Week[] = Array.from({ length: weeks }, (_, i) => ({
    n: i + 1,
    from: start ? addDays(start, i * 7) : undefined,
    // Bij één week geen aparte nulmeting: de week eindigt al met de volledige Skills Check.
    baseline: i === 0 && weeks >= 2 && !focus.length && Boolean(bank),
    review: weeks >= 2 ? i === weeks - 1 : true,
    parts: [],
  }));
  let w = 0;
  let free = Math.max(1, capacity);
  for (const d of planned) {
    let left = d.units;
    while (left > 0) {
      const take = w < studyWeeks - 1 ? Math.min(left, free) : left;
      schedule[w].parts.push({ domain: d.id, units: take });
      left -= take;
      free -= take;
      if (free <= 0 && w < studyWeeks - 1) {
        w++;
        free = capacity;
      }
    }
  }

  return {
    exam,
    weeks,
    hoursPerWeek,
    examDate: input.examDate,
    start,
    capped,
    domains: planned,
    schedule,
    practice: Boolean(bank),
    summaryUrl: summary?.url,
    training,
  };
}

const hours = (units: number) => `${units / 2} h`;

export function studyPlanText(plan: StudyPlan): string {
  const { exam } = plan;
  const name = (id: number) => plan.domains.find((d) => d.id === id) as DomainPlan;
  const lines = [
    `# Study plan ${exam.code}${exam.name ? ` (${exam.name})` : ''}: ${plan.weeks} week${plan.weeks === 1 ? '' : 's'}, ${plan.hoursPerWeek} h a week`,
  ];
  if (plan.examDate) lines.push(`Exam date: ${plan.examDate}. Start: ${plan.start}.${plan.capped ? ` The exam is more than ${MAX_WEEKS} weeks away, so the plan starts later.` : ''}`);
  const focus = plan.domains.filter((d) => d.focus);
  if (focus.length) lines.push(`More time for: ${focus.map((d) => `${d.id} ${d.name}`).join('; ')}.`);
  lines.push('Time per domain follows the weight of the domain in the exam. This is a guideline by Skills4-IT, not an official plan of the exam provider.', '', '## Week by week');

  for (const week of plan.schedule) {
    const items: string[] = [];
    if (week.baseline) items.push('start with a short Skills Check to measure your starting point (skills_check, about 15 minutes)');
    for (const p of week.parts) items.push(`domain ${p.domain} ${name(p.domain).name}: ${hours(p.units)}`);
    if (week.review) {
      items.push(
        plan.practice
          ? 'review: a full Skills Check (skills_check, length "full"), extra practice in the domains under 75%, then the full practice exam on the website'
          : 'review: go over the domains again with the official study guide',
      );
    }
    lines.push(`- Week ${week.n}${week.from ? ` (from ${week.from})` : ''}: ${items.join('; ')}.`);
  }

  lines.push('', '## Per domain');
  for (const d of plan.domains) {
    lines.push(`### ${d.id} ${d.name}${d.weight ? ` (${d.weight})` : ''}: ${hours(d.units)}${d.focus ? ', extra time' : ''}`);
    if (d.reading.length) lines.push(...d.reading.map((r) => `- Read: ${r.title} ${r.url}`));
    if (plan.practice) lines.push(`- Practise: practice_questions with exam "${exam.code}" and domain ${d.id}, until you get 75% or more right (the Examenklaar level of the Skills Check).`);
  }
  if (plan.summaryUrl) lines.push('', `Skills4-IT summary of all exam topics: ${plan.summaryUrl} (get_exam_summary).`);
  if (exam.studyGuideUrl) lines.push(`Official study guide: ${exam.studyGuideUrl}`);

  lines.push('', '## Next');
  if (plan.schedule[0]?.baseline) lines.push('After the first Skills Check: make a new plan with study_plan and focus_domains set to the domains under 50%.');
  if (exam.practiceUrl) lines.push(`Free practice exam: ${exam.practiceUrl}`);
  lines.push(exam.practiceOnly ? `Exam information: ${exam.certificationUrl || exam.url}` : `Exam information and voucher: ${exam.url}`);
  if (plan.training) lines.push(`Prefer to prepare with a trainer: ${plan.training.title} ${plan.training.url}`);
  lines.push('', 'Show the plan as a short schedule. Offer to start the Skills Check or the practice questions for the first domain.');
  return lines.join('\n');
}
