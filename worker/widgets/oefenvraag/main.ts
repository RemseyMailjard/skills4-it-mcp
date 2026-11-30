// Oefenvraag-widget (MCP Apps). Toont een oefenvraag van Skills4-IT, laat de gebruiker kiezen,
// controleert het antwoord met check_answer en haalt daarna een nieuwe vraag op met practice_questions.
// Het juiste antwoord komt pas binnen na het controleren; de vraag zelf bevat het niet.

import {
  App,
  applyDocumentTheme,
  applyHostFonts,
  applyHostStyleVariables,
  type McpUiHostContext,
} from '@modelcontextprotocol/ext-apps';
import type { AnswerView, PracticeView, QuestionView } from '../../src/practice.ts';

type Result = { structuredContent?: unknown; content?: { type: string; text?: string }[]; isError?: boolean };

const root = document.getElementById('app')!;
const app = new App({ name: 'skills4-it-oefenvraag', version: '1.0.0' }, {}, { autoResize: true });

const state = {
  exam: '',
  title: '',
  url: '',
  domainFilter: null as number | null,
  domains: [] as PracticeView['domains'],
  queue: [] as QuestionView[],
  current: null as QuestionView | null,
  selected: new Set<string>(),
  answer: null as AnswerView | null,
  asked: [] as string[],
  score: new Map<number, { right: number; total: number }>(),
  busy: false,
  notice: '',
};

// ---------- helpers ----------

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Klein en veilig: eerst escapen, dan **vet**, `code`, opsommingen en alinea's.
function md(text: string): string {
  const inline = (s: string) =>
    esc(s)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/`([^`]+)`/g, '<code>$1</code>');
  return text
    .split(/\n{2,}/)
    .map((block) => {
      const lines = block.split('\n');
      if (lines.every((l) => /^\s*[-*] /.test(l))) {
        return `<ul>${lines.map((l) => `<li>${inline(l.replace(/^\s*[-*] /, ''))}</li>`).join('')}</ul>`;
      }
      return `<p>${lines.map(inline).join('<br>')}</p>`;
    })
    .join('');
}

const textOf = (r: Result) => (r.content ?? []).map((c) => c.text ?? '').join('\n').trim();
const domainLabel = (id: number) => state.domains.find((d) => d.id === id)?.label ?? `Domein ${id}`;
const totals = () => [...state.score.values()].reduce((a, s) => ({ right: a.right + s.right, total: a.total + s.total }), { right: 0, total: 0 });

function isPractice(v: unknown): v is PracticeView {
  return !!v && typeof v === 'object' && (v as { kind?: string }).kind === 'practice';
}
function isAnswer(v: unknown): v is AnswerView {
  return !!v && typeof v === 'object' && (v as { kind?: string }).kind === 'answer';
}

// ---------- data in ----------

function loadPractice(v: PracticeView) {
  state.exam = v.exam;
  state.title = v.title;
  state.url = v.url;
  state.domainFilter = v.domainFilter;
  state.domains = v.domains;
  state.queue = [...v.questions];
  nextFromQueue();
}

function nextFromQueue() {
  state.current = state.queue.shift() ?? null;
  state.selected = new Set();
  state.answer = null;
  if (state.current) state.asked.push(state.current.key);
  render();
}

// Het model heeft check_answer zelf aangeroepen (de gebruiker antwoordde in de chat): toon de uitkomst.
function loadAnswer(a: AnswerView) {
  state.exam = a.exam;
  state.url = a.url;
  state.current = {
    key: a.key,
    domain: a.domain,
    domainLabel: a.domainLabel,
    stem: '',
    prompt: '',
    selectCount: a.correct.length,
    options: a.options.map((o) => ({ id: o.id, text: o.text })),
  };
  state.asked.push(a.key);
  state.selected = new Set(a.chosen);
  applyAnswer(a);
}

function applyAnswer(a: AnswerView) {
  state.answer = a;
  const s = state.score.get(a.domain) ?? { right: 0, total: 0 };
  s.total += 1;
  if (a.isCorrect) s.right += 1;
  state.score.set(a.domain, s);
  render();
  focusVerdict();
  void tellModel(a);
}

// Na het antwoord mag het model het weten: dan kan het advies geven als de gebruiker terugkomt in de chat.
async function tellModel(a: AnswerView) {
  const t = totals();
  const perDomain = [...state.score.entries()]
    .map(([d, s]) => `domain ${d} ${domainLabel(d)}: ${s.right}/${s.total}`)
    .join('; ');
  try {
    await app.updateModelContext({
      content: [
        {
          type: 'text',
          text:
            `Practice session ${a.exam} in the Skills4-IT widget. Last question ${a.key}: the user chose ${a.chosen.join(', ').toUpperCase()}, ` +
            `which is ${a.isCorrect ? 'correct' : `not correct (correct: ${a.correct.join(', ').toUpperCase()})`}. ` +
            `Score so far: ${t.right}/${t.total}. Per domain: ${perDomain}. Questions asked: ${state.asked.join(', ')}.`,
        },
      ],
    });
  } catch {
    // Niet elke host ondersteunt dit; de widget werkt ook zonder.
  }
}

// ---------- acties ----------

async function check() {
  if (!state.current || !state.selected.size || state.busy) return;
  state.busy = true;
  state.notice = '';
  render();
  try {
    const r = (await app.callServerTool({
      name: 'check_answer',
      arguments: { key: state.current.key, answer: [...state.selected].join(',') },
    })) as Result;
    state.busy = false;
    if (r.isError || !isAnswer(r.structuredContent)) {
      state.notice = textOf(r) || 'Controleren lukte niet. Probeer het opnieuw.';
      render();
      return;
    }
    applyAnswer(r.structuredContent);
  } catch {
    state.busy = false;
    state.notice = 'Controleren lukte niet. Probeer het opnieuw, of antwoord in de chat.';
    render();
  }
}

async function next() {
  if (state.busy) return;
  if (state.queue.length) return nextFromQueue();
  state.busy = true;
  state.notice = '';
  render();
  try {
    const args: Record<string, unknown> = { exam: state.exam, count: 1, exclude: state.asked.slice(-200) };
    if (state.domainFilter) args.domain = state.domainFilter;
    const r = (await app.callServerTool({ name: 'practice_questions', arguments: args })) as Result;
    state.busy = false;
    if (r.isError || !isPractice(r.structuredContent) || !r.structuredContent.questions.length) {
      state.notice = textOf(r) || 'Er zijn geen nieuwe vragen meer.';
      render();
      return;
    }
    const v = r.structuredContent;
    state.domains = v.domains;
    state.queue = [...v.questions];
    nextFromQueue();
  } catch {
    state.busy = false;
    state.notice = 'Een nieuwe vraag ophalen lukte niet. Vraag in de chat om de volgende vraag.';
    render();
  }
}

async function discuss() {
  const t = totals();
  const perDomain = [...state.score.entries()].map(([d, s]) => `${domainLabel(d)}: ${s.right}/${s.total}`).join(', ');
  try {
    await app.sendMessage({
      role: 'user',
      content: [
        {
          type: 'text',
          text: `Ik heb ${t.right} van de ${t.total} oefenvragen voor ${state.exam} goed (${perDomain}). Wat moet ik nog doornemen?`,
        },
      ],
    });
  } catch {
    state.notice = 'Stel je vraag over je score in de chat.';
    render();
  }
}

async function open(url: string) {
  try {
    const r = await app.openLink({ url });
    if ((r as { isError?: boolean }).isError) throw new Error('geweigerd');
  } catch {
    state.notice = `De link kon niet worden geopend: ${url}`;
    render();
  }
}

function toggle(id: string) {
  if (!state.current || state.answer || state.busy) return;
  const one = state.current.selectCount <= 1;
  if (one) state.selected = new Set([id]);
  else if (state.selected.has(id)) state.selected.delete(id);
  else if (state.selected.size < state.current.selectCount) state.selected.add(id);
  render();
}

// ---------- weergave ----------

function render() {
  const q = state.current;
  if (!q) {
    root.innerHTML = state.notice
      ? `<div class="notice">${esc(state.notice)}</div>${practiceLink()}`
      : root.innerHTML;
    return;
  }
  const a = state.answer;
  const need = q.selectCount > 1 ? `Kies ${q.selectCount} antwoorden.` : '';
  const options = q.options
    .map((o) => {
      const res = a?.options.find((x) => x.id === o.id);
      const cls = res ? (res.correct ? 'is-correct' : res.chosen ? 'is-wrong' : '') : '';
      const label = res ? (res.correct ? ' (juist)' : res.chosen ? ' (jouw keuze, onjuist)' : '') : '';
      return `<li><button class="option ${cls}" data-id="${esc(o.id)}" aria-pressed="${state.selected.has(o.id)}" ${a ? 'disabled' : ''}>
        <span class="letter" aria-hidden="true">${esc(o.id.toUpperCase())}</span>
        <span><span>${esc(o.text)}</span><span class="sr-only">${label}</span>${res?.explanation ? `<span class="explain">${esc(res.explanation)}</span>` : ''}</span>
      </button></li>`;
    })
    .join('');

  const verdict = a
    ? `<p class="verdict ${a.isCorrect ? 'good' : 'bad'}" tabindex="-1" id="verdict">${a.isCorrect ? 'Goed!' : `Helaas. Het juiste antwoord is ${esc(a.correct.join(', ').toUpperCase())}.`}</p>`
    : '';
  const background =
    a && a.rationale ? `<details><summary>Achtergrond</summary><div class="stem small">${md(a.rationale)}</div></details>` : '';
  const reading =
    a && a.reading.length
      ? `<p class="small muted">Verder lezen op Microsoft Learn:</p><ul class="reading small">${a.reading
          .map((r) => `<li><button class="link" data-url="${esc(r.url)}">${esc(r.title)}</button></li>`)
          .join('')}</ul>`
      : '';
  const actions = a
    ? `<div class="actions"><button class="btn primary" id="next" ${state.busy ? 'disabled' : ''}>${state.busy ? 'Laden…' : 'Volgende vraag'}</button>
       <button class="btn" id="discuss">Bespreek mijn score</button></div>`
    : `<div class="actions"><button class="btn primary" id="check" ${!state.selected.size || state.busy ? 'disabled' : ''}>${state.busy ? 'Controleren…' : 'Controleer'}</button></div>`;

  const t = totals();
  const score = t.total
    ? `<div class="score small"><span class="muted">Score: ${t.right} van ${t.total}</span><br>${[...state.score.entries()]
        .map(([d, s]) => `<span class="chip">${esc(domainLabel(d))}: ${s.right}/${s.total}</span>`)
        .join('')}</div>`
    : '';

  root.innerHTML = `
    <div class="meta small">
      <span class="chip">${esc(state.exam)}</span>
      <span class="muted">${esc(q.domainLabel)}</span>
      <span class="muted">· vraag ${state.asked.length}</span>
    </div>
    ${q.stem ? `<div class="stem">${md(q.stem)}</div>` : ''}
    ${q.prompt ? `<p class="prompt">${esc(q.prompt)}</p>` : ''}
    ${need && !a ? `<p class="small muted">${need}</p>` : ''}
    ${verdict}
    <ul class="options">${options}</ul>
    ${background}
    ${reading}
    ${state.notice ? `<div class="notice small">${esc(state.notice)}</div>` : ''}
    ${actions}
    ${score}
    <p class="small muted">Eigen oefenvragen van Skills4-IT, geen echte examenvragen. ${practiceLink(true)}</p>`;
}

function practiceLink(inline = false) {
  if (!state.url) return '';
  const label = inline ? 'Volledig oefenexamen' : 'Naar het volledige oefenexamen';
  return `<button class="link small" data-url="${esc(state.url)}">${label}</button>`;
}

function focusVerdict() {
  requestAnimationFrame(() => document.getElementById('verdict')?.focus());
}

root.addEventListener('click', (e) => {
  const el = (e.target as HTMLElement).closest('button');
  if (!el) return;
  if (el.dataset.id) toggle(el.dataset.id);
  else if (el.dataset.url) void open(el.dataset.url);
  else if (el.id === 'check') void check();
  else if (el.id === 'next') void next();
  else if (el.id === 'discuss') void discuss();
});

// ---------- host ----------

function applyHost(ctx: McpUiHostContext | undefined) {
  if (!ctx) return;
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  if (ctx.styles?.css?.fonts) applyHostFonts(ctx.styles.css.fonts);
}

app.ontoolresult = (r) => {
  const sc = (r as Result).structuredContent;
  if (isPractice(sc)) loadPractice(sc);
  else if (isAnswer(sc)) loadAnswer(sc);
  else {
    state.notice = textOf(r as Result) || 'Er is geen vraag gevonden.';
    render();
  }
};
app.onhostcontextchanged = (ctx) => applyHost(ctx as McpUiHostContext);

await app.connect();
applyHost(app.getHostContext());
