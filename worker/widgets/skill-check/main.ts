// Skills Check-widget (MCP Apps). Toont een set vragen van skills_check zonder tussentijdse feedback, laat
// skills_check_score het resultaat berekenen en toont het scoreprofiel: totaal en niveau, score per domein,
// advies met leesbronnen, de volgende stap en de fout beantwoorde vragen. De antwoorden blijven in de widget
// tot het scoren; de server bewaart niets.

import {
  App,
  applyDocumentTheme,
  applyHostFonts,
  applyHostStyleVariables,
  type McpUiHostContext,
} from '@modelcontextprotocol/ext-apps';
import type { ProfileView, SkillCheckView } from '../../src/skillcheck.ts';

type Result = { structuredContent?: unknown; content?: { type: string; text?: string }[]; isError?: boolean };
type Screen = 'loading' | 'intro' | 'question' | 'profile' | 'error';

const root = document.getElementById('app')!;
const live = document.getElementById('live')!;
const app = new App({ name: 'skills4-it-skill-check', version: '1.0.0' }, {}, { autoResize: true });

const state = {
  screen: 'loading' as Screen,
  check: null as SkillCheckView | null,
  index: 0,
  answers: [] as string[][],
  profile: null as ProfileView | null,
  busy: false,
  notice: '',
};

// ---------- helpers ----------

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function md(text: string): string {
  const inline = (s: string) =>
    esc(s)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/`([^`]+)`/g, '<code>$1</code>');
  return text
    .split(/\n{2,}/)
    .map((block) => {
      const lines = block.split('\n');
      if (lines.every((l) => /^\s*[-*] /.test(l))) return `<ul>${lines.map((l) => `<li>${inline(l.replace(/^\s*[-*] /, ''))}</li>`).join('')}</ul>`;
      return `<p>${lines.map(inline).join('<br>')}</p>`;
    })
    .join('');
}

const textOf = (r: Result) => (r.content ?? []).map((c) => c.text ?? '').join('\n').trim();
const isCheck = (v: unknown): v is SkillCheckView => !!v && typeof v === 'object' && (v as { kind?: string }).kind === 'skillcheck';
const isProfile = (v: unknown): v is ProfileView => !!v && typeof v === 'object' && (v as { kind?: string }).kind === 'skillprofile';
const letters = (list: string[]) => list.map((l) => l.toUpperCase()).join(', ');

function announce(msg: string) {
  live.textContent = '';
  requestAnimationFrame(() => (live.textContent = msg));
}

function focus(id: string) {
  requestAnimationFrame(() => document.getElementById(id)?.focus());
}

// ---------- data in ----------

function loadCheck(v: SkillCheckView) {
  state.check = v;
  state.index = 0;
  state.answers = v.questions.map(() => []);
  state.profile = null;
  state.notice = '';
  state.screen = 'intro';
  render();
}

function loadProfile(p: ProfileView) {
  state.profile = p;
  state.notice = '';
  state.screen = 'profile';
  render();
  focus('profile-title');
  announce(`Je score: ${p.pct} procent, niveau ${p.level.label}.`);
}

// ---------- acties ----------

function start() {
  state.screen = 'question';
  state.index = 0;
  render();
  focus('q-title');
}

function toggle(id: string) {
  const q = state.check?.questions[state.index];
  if (!q) return;
  const chosen = new Set(state.answers[state.index]);
  if (q.selectCount <= 1) {
    chosen.clear();
    chosen.add(id);
  } else if (chosen.has(id)) chosen.delete(id);
  else if (chosen.size < q.selectCount) chosen.add(id);
  state.answers[state.index] = [...chosen].sort();
  render();
  // De focus blijft op de gekozen optie, ook na het opnieuw tekenen.
  focus(`opt-${id}`);
}

function go(step: number) {
  if (!state.check) return;
  const next = state.index + step;
  if (next < 0) return;
  if (next >= state.check.questions.length) return void score();
  state.index = next;
  render();
  focus('q-title');
}

async function score() {
  if (!state.check || state.busy) return;
  state.busy = true;
  state.notice = '';
  render();
  try {
    const r = (await app.callServerTool({
      name: 'skills_check_score',
      arguments: { keys: state.check.questions.map((q) => q.key), answers: state.answers.map((a) => a.join(',')) },
    })) as Result;
    state.busy = false;
    if (r.isError || !isProfile(r.structuredContent)) {
      state.notice = textOf(r) || 'Het scoren lukte niet. Probeer het opnieuw.';
      render();
      return;
    }
    loadProfile(r.structuredContent);
    void tellModel(r.structuredContent);
  } catch {
    state.busy = false;
    state.notice = 'Het scoren lukte niet. Probeer het opnieuw, of vraag in de chat om je antwoorden te scoren.';
    render();
  }
}

// Het model krijgt het profiel mee, zodat het in de chat advies kan geven.
async function tellModel(p: ProfileView) {
  try {
    await app.updateModelContext({
      content: [
        {
          type: 'text',
          text:
            `Skills Check ${p.exam} completed in the Skills4-IT widget: ${p.pct}% (${p.correct}/${p.total}), level ${p.level.label}. ` +
            `Per domain: ${p.domains.map((d) => `${d.label} ${d.pct}% (${d.correct}/${d.total})`).join('; ')}. ` +
            (p.weakest ? `Weakest: ${p.weakest.label}. ` : '') +
            (p.steps[0] ? `Suggested next step: ${p.steps[0].label} ${p.steps[0].url}.` : ''),
        },
      ],
    });
  } catch {
    // Niet elke host ondersteunt dit.
  }
}

async function again() {
  const c = state.check;
  const exam = c?.exam ?? state.profile?.exam;
  if (!exam || state.busy) return;
  state.busy = true;
  render();
  try {
    const r = (await app.callServerTool({ name: 'skills_check', arguments: { exam, length: c?.length ?? 'short' } })) as Result;
    state.busy = false;
    if (r.isError || !isCheck(r.structuredContent)) {
      state.notice = textOf(r) || 'Een nieuwe Skills Check ophalen lukte niet.';
      render();
      return;
    }
    loadCheck(r.structuredContent);
    focus('intro-title');
  } catch {
    state.busy = false;
    state.notice = 'Een nieuwe Skills Check ophalen lukte niet. Vraag er in de chat om.';
    render();
  }
}

async function discuss() {
  const p = state.profile;
  if (!p) return;
  const weak = p.weakest ? ` Mijn zwakste domein is ${p.weakest.label} (${p.weakest.pct}%).` : '';
  try {
    await app.sendMessage({
      role: 'user',
      content: [{ type: 'text', text: `Ik scoorde ${p.pct}% op de Skills Check ${p.exam} (niveau ${p.level.label}).${weak} Wat moet ik nu het beste doen?` }],
    });
  } catch {
    state.notice = 'Stel je vraag over je profiel in de chat.';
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

// ---------- weergave ----------

const notice = () => (state.notice ? `<div class="notice small" role="status">${esc(state.notice)}</div>` : '');
const linkBtn = (url: string, label: string, cls = 'link') => `<button class="${cls}" data-url="${esc(url)}">${esc(label)}</button>`;

function renderIntro(c: SkillCheckView) {
  return `<div class="intro">
    <div class="meta small"><span class="chip">${esc(c.exam)}</span><span class="muted">Skills Check van Skills4-IT</span></div>
    <h2 id="intro-title" tabindex="-1">Hoe examenklaar ben je voor ${esc(c.exam)}?</h2>
    <ul class="facts small" role="list">
      <li class="chip">${c.questions.length} vragen</li>
      <li class="chip">ongeveer ${c.minutes} minuten</li>
      <li class="chip">${c.domains.length} domeinen</li>
    </ul>
    <ul class="rules small">
      <li>Vragen uit alle examendomeinen, naar hun gewicht in het examen.</li>
      <li>Je ziet pas aan het eind wat goed was, net als bij het examen.</li>
      <li>Daarna krijg je je profiel: score en niveau per domein, advies en je volgende stap.</li>
    </ul>
    <p class="small muted">De vragen zijn Engels, net als het examen. Eigen vragen van Skills4-IT, geen echte examenvragen.</p>
    ${notice()}
    <div class="actions"><button class="btn primary" id="start">Start de Skills Check</button></div>
  </div>`;
}

function renderQuestion(c: SkillCheckView) {
  const q = c.questions[state.index];
  const n = c.questions.length;
  const chosen = new Set(state.answers[state.index]);
  const done = state.answers.filter((a) => a.length).length;
  const last = state.index === n - 1;
  const need = q.selectCount > 1 ? `<p class="small muted">Kies ${q.selectCount} antwoorden.</p>` : '';
  const options = q.options
    .map(
      (o) => `<li><button class="option" id="opt-${esc(o.id)}" data-id="${esc(o.id)}" aria-pressed="${chosen.has(o.id)}">
        <span class="letter" aria-hidden="true">${esc(o.id.toUpperCase())}</span><span>${esc(o.text)}</span></button></li>`,
    )
    .join('');
  const pct = Math.round(((state.index + 1) / n) * 100);
  return `<div class="progress">
      <div class="progress__row small">
        <span><strong>Vraag ${state.index + 1} van ${n}</strong> <span class="muted">· ${esc(q.domainLabel)}</span></span>
        <span class="muted">${done} beantwoord</span>
      </div>
      <div class="progress__track" aria-hidden="true"><div class="progress__fill" style="width:${pct}%"></div></div>
    </div>
    ${q.stem ? `<div class="stem">${md(q.stem)}</div>` : ''}
    <h2 class="prompt" id="q-title" tabindex="-1">${esc(q.prompt)}</h2>
    ${need}
    <ul class="options" aria-labelledby="q-title">${options}</ul>
    ${notice()}
    <div class="actions">
      ${state.index > 0 ? '<button class="btn" id="prev">Vorige</button>' : ''}
      <button class="btn primary" id="next" ${state.busy ? 'disabled' : ''}>${state.busy ? 'Profiel berekenen…' : last ? 'Bekijk mijn profiel' : chosen.size ? 'Volgende' : 'Overslaan'}</button>
    </div>
    ${last && done < n ? `<p class="small muted">${n - done} ${n - done === 1 ? 'vraag' : 'vragen'} nog open; die tellen als fout. Ga terug met Vorige.</p>` : ''}`;
}

function renderProfile(p: ProfileView) {
  const lvl = `lvl-${p.level.id}`;
  const on = (id: string) => (p.level.id === id ? 'on' : '');
  const domains = p.domains
    .map(
      (d) => `<li class="lvl-${d.level.id}">
        <div class="domain__head"><span class="domain__label">${esc(d.label)}</span><span class="domain__score"><strong>${d.pct}%</strong> <span class="muted small">(${d.correct}/${d.total})</span></span></div>
        <div class="meter" aria-hidden="true"><div class="meter__fill" style="width:${d.pct}%"></div></div>
        <div class="domain__meta small"><span class="domain__lvl">${esc(d.level.label)}</span>${d.weight ? `<span class="muted">· ${esc(d.weight)} van het examen</span>` : ''}</div>
      </li>`,
    )
    .join('');
  const [first, ...rest] = p.steps;
  const step = first
    ? `<div class="section step"><h3>Je volgende stap</h3><p class="small">${esc(p.stepText)}</p>
        <div class="actions">${linkBtn(first.url, first.label, 'btn primary')}${rest.map((s) => linkBtn(s.url, s.label, 'btn')).join('')}</div></div>`
    : '';
  const advice = p.domains
    .map(
      (d) => `<li><strong>${esc(d.label)}</strong> <span class="muted small">${d.pct}%</span><p class="small">${esc(d.advice)}</p>${
        d.reading.length ? `<ul class="reading small">${d.reading.map((r) => `<li>${linkBtn(r.url, r.title)}</li>`).join('')}</ul>` : ''
      }</li>`,
    )
    .join('');
  const review = p.review.length
    ? `<details class="section"><summary><strong>Fout beantwoord (${p.review.length})</strong></summary><ol class="review small">${p.review
        .map(
          (r) => `<li><strong>${esc(r.prompt)}</strong><p class="muted">${esc(r.domainLabel)} · jouw antwoord: ${r.chosen.length ? esc(letters(r.chosen)) : 'overgeslagen'} · juist: ${esc(letters(r.correct))}</p><p>${esc(r.correctText.join('; '))}</p></li>`,
        )
        .join('')}</ol></details>`
    : '<p class="small">Alles goed beantwoord.</p>';
  const strongWeak = [
    p.strongest ? `Sterkst: <strong>${esc(p.strongest.label)}</strong> (${p.strongest.pct}%)` : '',
    p.weakest ? `zwakst: <strong>${esc(p.weakest.label)}</strong> (${p.weakest.pct}%)` : '',
  ]
    .filter(Boolean)
    .join(', ');

  return `<div class="hero ${lvl}">
      <div class="ring" style="--pct:${p.pct}" role="img" aria-label="Score ${p.pct} procent"><span class="ring__value">${p.pct}%</span></div>
      <div class="hero__text">
        <div class="meta small"><span class="chip">${esc(p.exam)}</span><span class="muted">Skills Check-profiel</span></div>
        <h2 id="profile-title" tabindex="-1">Niveau: ${esc(p.level.label)}</h2>
        <span class="badge">${p.correct} van ${p.total} goed</span>
        <p class="small">${esc(p.levelText)}</p>
        <div class="scale lvl-starter" aria-hidden="true"><span class="${on('starter')}"></span><span class="lvl-op-weg ${on('op-weg')}"></span><span class="lvl-examenklaar ${on('examenklaar')}"></span></div>
        <div class="scale__labels small muted" aria-hidden="true"><span>Starter</span><span>Op weg</span><span>Examenklaar</span></div>
      </div>
    </div>
    <div class="section"><h3>Score per domein</h3>${strongWeak ? `<p class="small muted">${strongWeak[0].toUpperCase()}${strongWeak.slice(1)}.</p>` : ''}<ul class="domains" role="list">${domains}</ul></div>
    ${step}
    <div class="section"><h3>Wat je per domein kunt doen</h3><ul class="advice" role="list">${advice}</ul></div>
    ${review}
    ${notice()}
    <div class="actions">
      <button class="btn" id="discuss">Bespreek mijn profiel</button>
      <button class="btn" id="again" ${state.busy ? 'disabled' : ''}>${state.busy ? 'Laden…' : 'Nieuwe Skills Check'}</button>
    </div>
    <p class="small muted">${esc(p.disclaimer)} ${linkBtn(p.fullCheckUrl, p.fullCheckUrl === p.practiceUrl ? 'Oefenexamen op de website' : 'Volledige Skills Check op de website')}</p>`;
}

function render() {
  const c = state.check;
  if (state.screen === 'profile' && state.profile) root.innerHTML = renderProfile(state.profile);
  else if (state.screen === 'intro' && c) root.innerHTML = renderIntro(c);
  else if (state.screen === 'question' && c) root.innerHTML = renderQuestion(c);
  else if (state.screen === 'error') root.innerHTML = `<div class="notice">${esc(state.notice)}</div>`;
}

root.addEventListener('click', (e) => {
  const el = (e.target as HTMLElement).closest('button');
  if (!el || el.disabled) return;
  if (el.dataset.id) toggle(el.dataset.id);
  else if (el.dataset.url) void open(el.dataset.url);
  else if (el.id === 'start') start();
  else if (el.id === 'next') go(1);
  else if (el.id === 'prev') go(-1);
  else if (el.id === 'discuss') void discuss();
  else if (el.id === 'again') void again();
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
  if (isCheck(sc)) loadCheck(sc);
  else if (isProfile(sc)) loadProfile(sc);
  else {
    state.notice = textOf(r as Result) || 'Er is geen Skills Check gevonden.';
    state.screen = 'error';
    render();
  }
};
app.onhostcontextchanged = (ctx) => applyHost(ctx as McpUiHostContext);

await app.connect();
applyHost(app.getHostContext());
