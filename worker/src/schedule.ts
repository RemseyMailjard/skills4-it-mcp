// Planning en filters voor trainingen: startdata in een periode, uitvoeringsvorm en niveau.
// Pure functies, zodat ze zonder MCP-server te testen zijn.

import { normalize } from './search.ts';
import type { ExamInfo, Training, TrainingEvent } from './types.ts';

export const EVENT_MODES = ['online', 'klassikaal', 'hybride'] as const;
export const DELIVERY_MODES = ['online', 'klassikaal', 'hybride', 'incompany', 'e-learning'] as const;
export const LEVELS = ['beginner', 'intermediate', 'advanced'] as const;

export type Window = { start: string; end?: string };

export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export const todayIso = () => new Date().toISOString().slice(0, 10);

// De periode die een tool gebruikt: nooit vóór vandaag, want eerdere data zijn er niet meer.
// Een einddatum vóór vandaag levert een lege periode op; de tool meldt dat.
export function windowFrom(start: string | undefined, end: string | undefined, today: string): Window {
  return { start: start && start > today ? start : today, end: end || undefined };
}

export const isPast = (w: Window) => !!w.end && w.end < w.start;

export const inWindow = (e: TrainingEvent, w: Window) => e.date >= w.start && (!w.end || e.date <= w.end);

export const describeWindow = (w: Window) => (w.end ? `between ${w.start} and ${w.end}` : `from ${w.start}`);

export type Dated = { training: Training; event: TrainingEvent };

// Alle startdata van de gegeven trainingen in de periode, op datum en daarna op titel.
export function datesIn(trainings: Training[], w: Window, mode?: string): Dated[] {
  return trainings
    .flatMap((training) => training.events.map((event) => ({ training, event })))
    .filter(({ event }) => inWindow(event, w) && (!mode || event.mode === mode))
    .sort((a, b) => a.event.date.localeCompare(b.event.date) || a.training.title.localeCompare(b.training.title));
}

// Examens die in een zoekvraag worden genoemd: "AB-730", "ab 730" en "ab730" tellen allemaal.
export function examsIn(query: string, exams: ExamInfo[]): ExamInfo[] {
  const text = ` ${normalize(query)} `;
  const words = new Set(text.trim().split(' '));
  return exams.filter(
    (e) => words.has(normalize(e.code).replace(/ /g, '')) || (e.aliases ?? []).some((a) => text.includes(` ${normalize(a)} `)),
  );
}

export function examCard(e: ExamInfo): string {
  return [
    `### Exam ${e.code}: ${e.name}`,
    `${e.provider} certification: ${e.certification}${e.level ? ` · Level: ${e.level}` : ''}`,
    e.practiceOnly ? '' : `Exam page: ${e.url}`,
    e.practiceUrl ? `Free practice exam: ${e.practiceUrl} (or practice_questions with exam="${e.code}")` : '',
    e.summaryUrl ? `Summary of all exam topics: ${e.summaryUrl} (or get_exam_summary)` : '',
    `For the skills measured, passing score and how to prepare: get_exam with exam="${e.code}".`,
  ]
    .filter(Boolean)
    .join('\n');
}

export const eventLine = ({ training: t, event: e }: Dated) =>
  `- ${e.date}${e.startTime ? `, ${e.startTime}–${e.endTime}` : ''} · ${e.mode} · **${t.title}** (slug: ${t.slug}) · ${t.price} · ${t.url}`;
