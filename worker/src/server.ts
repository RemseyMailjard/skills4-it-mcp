import { RESOURCE_MIME_TYPE, RESOURCE_URI_META_KEY, registerAppResource } from '@modelcontextprotocol/ext-apps/server';
import { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { tagDeep, tagLinks } from './links.ts';
import { parsePage, READABLE_PAGES, slugOf } from './pages.ts';
import { PRACTICE_WIDGET_URI, answerText, checkAnswer, displayOrder, parseAnswer, practiceText, practiceView, splitKey } from './practice.ts';
import { PARAMS, type Param, type PathInput, adviceText, advise, choicesText, questionFor, readInput } from './learningpath.ts';
import { registerPrompts } from './prompts.ts';
import { DEFAULT_HOURS, DEFAULT_WEEKS, MAX_WEEKS, planStudy, studyPlanText } from './studyplan.ts';
import { SKILL_CHECK_WIDGET_URI, pickCheck, profile, profileText, readScoreInput, skillCheckText, skillCheckView } from './skillcheck.ts';
import {
  DELIVERY_MODES,
  EVENT_MODES,
  ISO_DATE,
  LEVELS,
  datesIn,
  describeWindow,
  eventLine,
  examCard,
  examsIn,
  inWindow,
  isPast,
  todayIso,
  windowFrom,
  type Window,
} from './schedule.ts';
import { index, normalize, search, tokenize } from './search.ts';
import type { Article, Content, CopilotPrompt, ExamInfo, ExamSummary, Option, PracticeExam, PracticeQuestion, Training } from './types.ts';

// Het logo van de site (de S uit het favicon), voor apps die een icoon bij de server tonen.
// De bestanden staan op de website in assets/images/mcp/.
export const ICON_URL = 'https://www.skills4-it.nl/assets/images/mcp/skills4-it-icon-512.png';
export const SERVER_INFO = {
  name: 'skills4-it',
  title: 'Skills4-IT',
  version: '1.12.0',
  websiteUrl: 'https://www.skills4-it.nl',
  icons: [
    { src: 'https://www.skills4-it.nl/assets/images/mcp/skills4-it-icon.svg', mimeType: 'image/svg+xml', sizes: ['any'] },
    { src: ICON_URL, mimeType: 'image/png', sizes: ['512x512'] },
  ],
};

export const INSTRUCTIONS = `Skills4-IT is a Dutch IT training company (www.skills4-it.nl) for Microsoft 365, Copilot, AI, Azure, Power Platform, data and development, including preparation for Microsoft exams (AZ-900, AB-730, PL-300 and more) and practice for ITIL 4 Foundation.
Use these tools to find Skills4-IT trainings (content, agenda, learning outcomes, price, upcoming dates) and articles from the Skills4-IT knowledge base (kennisbank).
For Microsoft 365 Copilot work, search_prompts and get_prompt give ready-to-use Copilot prompts from the Skills4-IT prompt library, filtered by app, role and task, and copilot_license_info explains which Copilot licence a task needs. Keep the fill-in fields in square brackets and tell the user to replace them. Always mention the licence a prompt needs and the date the licence information was checked.
For Microsoft and GitHub certification exams and ITIL 4 Foundation, get_exam explains what an exam covers and how to prepare, practice_questions gives practice questions to quiz the user without the answers, check_answer checks the user's answer and gives the explanation, skills_check runs a balanced test over all exam domains and skills_check_score turns the answers into a score profile with a level and advice per domain, get_exam_summary gives the Skills4-IT summary of all exam topics where one exists, and study_plan makes a week-by-week plan until the exam date.
Which trainings fit someone and in what order: learning_path (the same advice as the planner on the website).
For dates, upcoming_trainings lists the start dates in a period ("welke trainingen starten in januari?").
Pick the one tool that fits the question best; each tool description says when to use it and when not to. Put periods, delivery mode, level and other filters in the parameters, not in the query text.
All content is in Dutch, except the practice questions, which are in English like the exams (ITIL 4 Foundation: in Dutch). Answer in the user's language and translate when needed.
Search matches words in the Dutch text, so search with Dutch terms even when the user writes in another language ("vergadering samenvatten", not "summarize meeting"). Keep product names and exam codes as they are. If a search finds little, try again with a Dutch synonym or a broader term.
When the user gives a link to www.skills4-it.nl, read it with get_page.
For training advice based on someone's background (a LinkedIn profile, CV or job description), work from the text: get_page cannot read other websites, and LinkedIn profiles sit behind a login. If the user only gives a link to such a page and you cannot read it, ask them to paste the text (on LinkedIn: About and Experience). Then pick their role, experience and goals from it and call learning_path, which gives a route of two to four trainings in order, each with the reason it fits and its URL.
Answer briefly with what the user asked for; do not repeat everything a tool returned. Always cite the Skills4-IT page URL returned by a tool when you use its content. Prices are per participant and excluding VAT unless stated otherwise. Dates and prices can change: point people to the training page to book or to check availability. Do not invent trainings, dates or prices that the tools did not return.`;

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const PART_SIZE = 30_000;
// Vaste aantallen resultaten: een handvol bij een zoekvraag, een compacte lijst bij bladeren zonder zoekvraag.
const RESULTS = 5;
const BROWSE = 20;
const UPCOMING = 15;

const dateParam = (what: string) =>
  z.string().regex(ISO_DATE, 'Use YYYY-MM-DD').optional().describe(what);

// Elke link naar de website krijgt utm_source=ai-assistant&utm_medium=mcp (zie links.ts).
const text = (t: string) => ({ content: [{ type: 'text' as const, text: tagLinks(t) }] });
// Een onbekende slug is een fout van de aanroep: isError laat de assistent dat zien, met suggesties om verder te gaan.
const notFound = (t: string) => ({ ...text(t), isError: true });

// Knipt Markdown in delen van maximaal `size` tekens, op alinea-grenzen buiten codeblokken.
export function splitParts(md: string, size: number): string[] {
  if (md.length <= size) return [md];
  const blocks: string[] = [];
  let inCode = false;
  let current = '';
  for (const para of md.split('\n\n')) {
    current = current ? `${current}\n\n${para}` : para;
    const fences = (para.match(/^```/gm) ?? []).length;
    if (fences % 2) inCode = !inCode;
    if (!inCode) {
      blocks.push(current);
      current = '';
    }
  }
  if (current) blocks.push(current);

  const parts: string[] = [];
  let buf = '';
  for (const b of blocks) {
    if (buf && buf.length + b.length + 2 > size) {
      parts.push(buf);
      buf = b;
    } else {
      buf = buf ? `${buf}\n\n${b}` : b;
    }
  }
  if (buf) parts.push(buf);
  return parts;
}

// Gebouwde widgets (MCP Apps) als HTML-tekst. Ontbreekt een widget, dan werkt de tool alleen als tekst.
export type Widgets = { practice?: string; skillCheck?: string };

// Per verzoek: empty meldt dat een zoektool niets vond, met alleen de naam van de tool (nooit de zoektekst).
// Zo telt de Worker de kwaliteitsdrijver uit docs/north-star.md: zoekopdrachten zonder resultaat.
export type ServerHooks = { empty?: (tool: string) => void };

export function createServerFactory(content: Content, widgets: Widgets = {}) {
  // Indexen één keer per isolate opbouwen, niet per verzoek.
  const trainingIndex = index(content.trainings, (t) => [
    { text: `${t.title} ${t.shortTitle} ${t.courseCode}`, weight: 6 },
    { text: `${t.topic} ${t.categoryName} ${t.topics.join(' ')} ${t.certification}`, weight: 3 },
    { text: `${t.description} ${t.learningOutcomes.join(' ')}`, weight: 2 },
    {
      text: `${t.longDescription} ${t.targetAudience} ${t.modules.map((m) => `${m.title} ${m.items.join(' ')}`).join(' ')} ${t.agenda.map((a) => a.topic).join(' ')}`,
      weight: 1,
    },
  ]);
  const articleIndex = index(content.articles, (a) => [
    { text: a.title, weight: 6 },
    { text: a.tags.join(' '), weight: 3 },
    { text: a.excerpt, weight: 2 },
    { text: a.markdown, weight: 0.5 },
  ]);

  // Ook op het laatste deel van de URL: een slug met een accent ("efficiënter") heeft een URL zonder.
  const bySlugAndUrl = <T extends { slug: string; url: string }>(items: T[]) =>
    new Map(items.flatMap((i) => [[slugOf(i.url), i] as const, [i.slug, i] as const]));
  const trainingBySlug = bySlugAndUrl(content.trainings);
  const articleBySlug = bySlugAndUrl(content.articles);

  // Copilot-promptbibliotheek. De vaste lijsten (app, rol, taak, licentie, niveau) worden enums in het
  // invoerschema, zodat de assistent geen filter kan verzinnen.
  const lib = content.promptLibrary;
  const label = (list: Option[], id: string) => list.find((o) => o.id === id)?.label ?? id;
  const labels = (list: Option[], ids: string[]) =>
    ids.map((id) => (id === 'algemeen' ? 'Algemeen' : label(list, id))).join(', ');
  const licenseOf = (id: string) => lib.licenses.find((l) => l.id === id);
  const promptIndex = index(lib.prompts, (p) => [
    { text: p.title, weight: 6 },
    { text: `${label(lib.apps, p.app)} ${labels(lib.tasks, p.tasks)} ${labels(lib.roles, p.roles)} ${labels(lib.sectors, p.sectors)}`, weight: 3 },
    { text: `${p.prompt} ${p.why}`, weight: 1 },
  ]);
  const promptById = new Map(lib.prompts.map((p) => [p.id, p]));
  const ids = (list: { id: string }[]) => list.map((o) => o.id) as [string, ...string[]];
  const licenseDate = `Licence information checked on Microsoft Learn on ${lib.checkedDate}.`;

  // Examens: "AB-730", "ab730", "ab 730" of de slug van de examenpagina vinden hetzelfde examen.
  const examKey = (s: string) => normalize(slugOf(s)).replace(/ /g, '');
  const hasAlias = (e: ExamInfo, key: string) => (e.aliases ?? []).some((a) => examKey(a) === key);
  const findExam = (input: string): ExamInfo | undefined => {
    const key = examKey(input);
    return content.exams.find((e) => examKey(e.code) === key || examKey(e.url) === key || hasAlias(e, key) || key.startsWith(examKey(e.code)));
  };
  const practiceByCode = new Map(content.practiceExams.map((p) => [p.code, p]));
  const questionByKey = new Map(content.practiceExams.flatMap((bank) => bank.questions.map((q) => [q.key.toLowerCase(), { bank, q }] as const)));
  // Koppelt een tool aan de oefenvraag-widget, als die is meegebouwd. Beide sleutels: de nieuwe en de oude.
  const practiceUi = widgets.practice
    ? { _meta: { ui: { resourceUri: PRACTICE_WIDGET_URI }, [RESOURCE_URI_META_KEY]: PRACTICE_WIDGET_URI } }
    : {};
  // Koppelt de Skills Check-tools aan hun widget: eerst de set, daarna het scoreprofiel.
  const skillCheckUi = widgets.skillCheck
    ? { _meta: { ui: { resourceUri: SKILL_CHECK_WIDGET_URI }, [RESOURCE_URI_META_KEY]: SKILL_CHECK_WIDGET_URI } }
    : {};
  const examByCode = new Map(content.exams.map((e) => [e.code, e]));
  const learningPaths = content.learningPaths;
  const summaryByCode = new Map(content.examSummaries.map((s) => [s.code, s]));
  const examList = content.exams.map((e) => `${e.code} (${e.name})`).join(', ');
  const unknownExam = (input: string) =>
    notFound(`No exam "${input}" at Skills4-IT. Available exams: ${examList}.`);

  // Filters voor trainingen. Met een periode tellen alleen trainingen met een startdatum daarin,
  // en bij online, klassikaal of hybride moet die startdatum ook die vorm hebben.
  type TrainingFilter = { category?: string; mode?: string; level?: string; window?: Window };
  const eventMode = (mode?: string) => ((EVENT_MODES as readonly string[]).includes(mode ?? '') ? mode : undefined);
  const inCategory = (t: Training, category?: string) => !category || t.category === category || t.extraCategories.includes(category);
  const trainingFits = (f: TrainingFilter) => (t: Training) =>
    inCategory(t, f.category) &&
    (!f.mode || t.deliveryModes.includes(f.mode)) &&
    (!f.level || t.level === f.level) &&
    (!f.window || t.events.some((e) => inWindow(e, f.window!) && (!eventMode(f.mode) || e.mode === f.mode)));
  const filterText = (f: TrainingFilter) => {
    const parts = [
      f.category ? `category ${f.category}` : '',
      f.mode ? f.mode : '',
      f.level ? `level ${f.level}` : '',
      f.window ? `with a start date ${describeWindow(f.window)}` : '',
    ].filter(Boolean);
    return parts.length ? ` (${parts.join(', ')})` : '';
  };
  const pastPeriod = (w: Window) =>
    text(`The period ending ${w.end} is in the past. Skills4-IT only lists upcoming start dates (today is ${w.start}).`);
  const cards = (query: string) => examsIn(query, content.exams).map(examCard);
  const trainingCategoryParam = z
    .enum(ids(content.trainingCategories))
    .optional()
    .describe(`Training category: ${content.trainingCategories.map((c) => `${c.id} (${c.name})`).join(', ')}`);

  return function createServer(hooks: ServerHooks = {}) {
    const server = new McpServer(SERVER_INFO, { instructions: INSTRUCTIONS });

    server.registerTool(
      'search_trainings',
      {
        title: 'Search Skills4-IT trainings',
        description: `Use this when the user looks for a Skills4-IT training on a topic, or asks what a training costs, how long it takes, its level or format, or whether Skills4-IT offers something.
Examples:
- "Is er een training Copilot Studio?"
- "Power BI-cursus voor beginners, online"
- "Wat kost de AZ-900-training?"
- "Training agents bouwen zonder code"

Do not use this when the question is about when trainings start in a period ("welke trainingen starten in januari?"): use upcoming_trainings. Not for what an exam covers or how to prepare (get_exam), and not for how-to questions (search_knowledge_base).

Keep the words that make the request specific: "copilot agents bouwen zonder code", not just "copilot". Keep exam codes as codes ("AB-730"). Put format, level and period in the parameters, not in the query: "online Power BI-training voor beginners in februari" becomes query="power bi", mode="online", level="beginner" and start_date/end_date for February. Leave both dates unset when the user names no period.

When the query names an exam code, the result starts with an exam card (exam page, free practice exam, summary); call get_exam only when the user asks what the exam covers.
Returns at most ${RESULTS} trainings with slug, level, duration, formats, price, start dates and URL, or a compact list of up to ${BROWSE} when the query is empty. Use get_training with the slug for the full programme.`,
        inputSchema: z.object({
          query: z
            .string()
            .default('')
            .describe('What the training is about, or an exam code, e.g. "copilot agents bouwen", "power bi", "AZ-900". Empty lists trainings that match the filters.'),
          category: trainingCategoryParam,
          mode: z
            .enum(DELIVERY_MODES)
            .optional()
            .describe('Format: online, klassikaal (classroom), hybride, incompany (for a team at your organisation) or e-learning'),
          level: z.enum(LEVELS).optional().describe('Level: beginner, intermediate or advanced'),
          start_date: dateParam('Only trainings with a start date on or after this date (YYYY-MM-DD). Set only when the user names a period.'),
          end_date: dateParam('Only trainings with a start date on or before this date (YYYY-MM-DD). Set only when the user names a period.'),
        }),
        annotations: READ_ONLY,
      },
      async ({ query, category, mode, level, start_date, end_date }) => {
        const window = start_date || end_date ? windowFrom(start_date, end_date, todayIso()) : undefined;
        if (window && isPast(window)) return pastPeriod(window);
        const filter: TrainingFilter = { category, mode, level, window };
        const fits = trainingFits(filter);
        const head = cards(query);
        const browse = !tokenize(query).length;
        const hits = search(trainingIndex, query, browse ? BROWSE : RESULTS, fits);
        if (!hits.length) {
          hooks.empty?.('search_trainings');
          return text(
            [
              ...head,
              `No Skills4-IT trainings found${query ? ` for "${query}"` : ''}${filterText(filter)}.` +
                (filterText(filter) ? ' Try fewer filters or another period.' : ' Try broader terms.') +
                ` All trainings: ${content.siteUrl}/trainingen.html`,
            ].join('\n\n'),
          );
        }
        const total = browse ? content.trainings.filter(fits).length : hits.length;
        const intro = `${total} training(s)${query ? ` for "${query}"` : ''}${filterText(filter)}${total > hits.length ? `, showing ${hits.length}` : ''}:`;
        const body = browse
          ? hits.map(({ item }) => trainingLine(item, window, mode)).join('\n')
          : hits.map(({ item }) => trainingSummary(item, window, mode)).join('\n\n');
        return text([...head, `${intro}\n\n${body}`].join('\n\n'));
      },
    );

    server.registerTool(
      'upcoming_trainings',
      {
        title: 'Upcoming Skills4-IT training dates',
        description: `Use this for date-driven questions about when Skills4-IT trainings run.
Examples:
- "Welke trainingen starten in januari?"
- "Is er volgende week nog een online Copilot-training?"
- "Wanneer is de volgende PL-300-training?"
- "Wat staat er in december op de planning?"

Put the period in start_date and end_date (YYYY-MM-DD), resolving relative periods such as "volgende maand" against today's date. Do not narrow the window further than the user asked. Leave both dates unset when the user names no period: "wanneer is de volgende PL-300?" asks for the next dates, not for today.
query is the topic only ("copilot", "power bi", "AZ-900"), or empty for all trainings. Do not put dates or "online" in the query; use mode.

Do not use this for the content, programme or price of a training (search_trainings, get_training), or for exam dates at Pearson VUE (not in this data).
Returns up to ${UPCOMING} start dates in date order, each with time, format, training, price and URL. When there is nothing in the period, it returns the next dates after it. Dates are start dates: for trainings of several days the first day is shown.`,
        inputSchema: z.object({
          query: z.string().default('').describe('Topic or exam code, e.g. "copilot", "power bi", "AZ-900". Empty for all trainings.'),
          start_date: dateParam('First day of the period (YYYY-MM-DD). Default: today.'),
          end_date: dateParam('Last day of the period (YYYY-MM-DD). Default: no end.'),
          mode: z.enum(EVENT_MODES).optional().describe('Only dates in this format: online, klassikaal (classroom) or hybride'),
          category: trainingCategoryParam,
        }),
        annotations: READ_ONLY,
      },
      async ({ query, start_date, end_date, mode, category }) => {
        const window = windowFrom(start_date, end_date, todayIso());
        if (isPast(window)) return pastPeriod(window);
        let pool = content.trainings.filter((t) => inCategory(t, category));
        if (tokenize(query).length) {
          // Alleen trainingen die echt over het onderwerp gaan, niet elke training die het woord ergens noemt.
          // De lat ligt bij de best passende training, ook als die geen datum in de periode heeft.
          const hits = search(trainingIndex, query, pool.length, (t) => inCategory(t, category));
          const top = hits[0]?.score ?? 0;
          pool = hits.filter((h) => h.score >= top * 0.5).map((h) => h.item);
        }
        if (!pool.length) {
          hooks.empty?.('upcoming_trainings');
          return text(`No Skills4-IT trainings found for "${query}". Try search_trainings with broader terms, or see ${content.siteUrl}/planning/`);
        }
        const about = `${query ? ` for "${query}"` : ''}${mode ? ` (${mode})` : ''}${category ? ` in category ${category}` : ''}`;
        const all = datesIn(pool, window, mode);
        const out: string[] = [`Today is ${todayIso()}.`];
        if (all.length) {
          out.push(
            `${all.length} start date(s)${about} ${describeWindow(window)}${all.length > UPCOMING ? `, showing the first ${UPCOMING}` : ''}:`,
            ...all.slice(0, UPCOMING).map(eventLine),
          );
        } else {
          out.push(`No public start dates${about} ${describeWindow(window)}.`);
          const later = window.end ? datesIn(pool, { start: window.start }, mode).filter((d) => d.event.date > window.end!).slice(0, 3) : [];
          if (later.length) out.push('', 'The next dates after this period:', ...later.map(eventLine));
        }
        const undated = query ? pool.filter((t) => !t.events.length).slice(0, 5) : [];
        const isElearning = (t: Training) => t.deliveryModes.includes('e-learning');
        const elearning = undated.filter(isElearning);
        const onRequest = undated.filter((t) => !isElearning(t));
        if (elearning.length) out.push('', 'E-learning, start any time:', ...elearning.map((t) => `- ${t.title} (slug: ${t.slug}): ${t.url}`));
        if (onRequest.length) {
          out.push('', 'No public dates, available on request or as an in-company training:', ...onRequest.map((t) => `- ${t.title} (slug: ${t.slug}): ${t.url}`));
        }
        out.push('', 'See the training page for availability. Full schedule: ' + `${content.siteUrl}/planning/`);
        return text(out.join('\n'));
      },
    );

    server.registerTool(
      'get_training',
      {
        title: 'Get a Skills4-IT training',
        description: `Use this when the user wants the details of one Skills4-IT training: what you learn, the programme and agenda, target audience, prerequisites, what is included, certification, price, all upcoming dates and the FAQ.
Examples:
- "Wat leer ik in de AB-730-training?"
- "Wat is het programma van de Power BI-training?"
- "Welke voorkennis heb ik nodig voor AZ-104?"

Accepts the slug from search_trainings or upcoming_trainings, or an exam code such as "AB-730".
Do not use this to find trainings on a topic (search_trainings) or dates in a period (upcoming_trainings).`,
        inputSchema: z.object({
          slug: z.string().describe('Training slug (from search_trainings), exam code or training URL'),
        }),
        annotations: READ_ONLY,
      },
      async ({ slug }) => {
        const t = findTraining(slug);
        if (!t) {
          const hits = search(trainingIndex, slug, 5);
          return notFound(
            `No training with slug "${slug}".` +
              (hits.length ? ` Did you mean:\n${hits.map((h) => `- ${h.item.title} (slug: ${h.item.slug})`).join('\n')}` : ''),
          );
        }
        return text(trainingDetail(t));
      },
    );

    server.registerTool(
      'search_knowledge_base',
      {
        title: 'Search the Skills4-IT knowledge base',
        description: `Use this when the user asks how something works, wants to compare options, needs a how-to or tips, or wants an exam guide, on Microsoft 365, Copilot, AI agents, Claude, Azure, Power Platform, Excel and more. Articles are in Dutch.
Examples:
- "Wat is het verschil tussen Copilot Chat en Microsoft 365 Copilot?"
- "Hoe koppel ik connectoren in Copilot Cowork?"
- "AB-730 of AB-731, welk examen past bij mij?"
- "Wat is er nieuw in de kennisbank?" (empty query, newest first)

Do not use this to find a training (search_trainings), for exam facts such as domains and passing score (get_exam), or for ready-made Copilot prompts (search_prompts).

Keep the words that make the question specific: "copilot chat vs microsoft 365 copilot", not just "copilot", which matches dozens of articles. Set start_date/end_date only when the user asks for articles from a period ("wat is er deze maand verschenen?").
When the query names an exam code, the result starts with an exam card.
Returns at most ${RESULTS} articles with slug, date, excerpt and URL (up to ${BROWSE}, newest first, when the query is empty). Use get_article with the slug for the full text.`,
        inputSchema: z.object({
          query: z.string().default('').describe('Search terms, e.g. "copilot cowork connectoren", "AB-730 examen". Empty lists the newest articles.'),
          category: z
            .enum(ids(content.articleCategories))
            .optional()
            .describe(`Knowledge base category: ${content.articleCategories.map((c) => `${c.id} (${c.name})`).join(', ')}`),
          start_date: dateParam('Only articles published on or after this date (YYYY-MM-DD)'),
          end_date: dateParam('Only articles published on or before this date (YYYY-MM-DD)'),
        }),
        annotations: READ_ONLY,
      },
      async ({ query, category, start_date, end_date }) => {
        const fits = (a: Article) =>
          (!category || a.category === category) &&
          (!start_date || a.publishedDate >= start_date) &&
          (!end_date || a.publishedDate <= end_date);
        const head = cards(query);
        const browse = !tokenize(query).length;
        const period = start_date || end_date ? ` published ${start_date ? `from ${start_date}` : ''}${start_date && end_date ? ' ' : ''}${end_date ? `until ${end_date}` : ''}` : '';
        const hits = browse
          ? content.articles
              .filter(fits)
              .sort((a, b) => b.publishedDate.localeCompare(a.publishedDate))
              .slice(0, BROWSE)
              .map((item) => ({ item }))
          : search(articleIndex, query, RESULTS, fits);
        if (!hits.length) {
          hooks.empty?.('search_knowledge_base');
          return text(
            [...head, `No knowledge base articles found${query ? ` for "${query}"` : ''}${period}. Browse all articles at ${content.siteUrl}/kennisbank.html`].join('\n\n'),
          );
        }
        const intro = `${hits.length} article(s)${query ? ` for "${query}"` : ', newest first'}${period}:`;
        const body = browse
          ? hits.map(({ item: a }) => `- **${a.title}** (slug: ${a.slug}) · ${a.publishedDate} · ${a.url}`).join('\n')
          : hits.map(({ item }) => articleSummary(item)).join('\n\n');
        return text([...head, `${intro}\n\n${body}`].join('\n\n'));
      },
    );

    server.registerTool(
      'get_article',
      {
        title: 'Get a Skills4-IT knowledge base article',
        description: `Use this after search_knowledge_base when the answer needs the details of an article: the steps of a how-to, a comparison table, the examples. Returns the full text (Markdown) with URL, date and related trainings. Long articles are split into parts of ${PART_SIZE.toLocaleString('en')} characters; request the next part with "part" only when you need it.
Do not use this to find articles: search_knowledge_base does that and its excerpt is often enough.`,
        inputSchema: z.object({
          slug: z.string().describe('Article slug from search_knowledge_base, or the article URL'),
          part: z.number().int().min(1).optional().describe('Part number for long articles (default 1)'),
        }),
        annotations: READ_ONLY,
      },
      async ({ slug, part }) => {
        const a = articleBySlug.get(slugOf(slug));
        if (!a) {
          const hits = search(articleIndex, slug.replace(/-/g, ' '), 5);
          return notFound(
            `No article with slug "${slug}".` +
              (hits.length ? ` Did you mean:\n${hits.map((h) => `- ${h.item.title} (slug: ${h.item.slug})`).join('\n')}` : ''),
          );
        }
        return text(articleDetail(a, part ?? 1));
      },
    );

    server.registerTool(
      'list_categories',
      {
        title: 'List Skills4-IT categories',
        description: `Use this when the user asks which subjects Skills4-IT covers ("Welke vakgebieden hebben jullie?", "Waar kan ik bij jullie training in volgen?"). Returns the training and knowledge base categories with a description and the number of items in each.
Do not call this before searching: the category parameters of the search tools already list the valid ids.`,
        inputSchema: z.object({}),
        annotations: READ_ONLY,
      },
      async () => {
        const count = <T>(items: T[], pred: (i: T) => boolean) => items.filter(pred).length;
        const tc = content.trainingCategories
          .map((c) => {
            const n = count(content.trainings, (t) => t.category === c.id || t.extraCategories.includes(c.id));
            return n ? `- ${c.name} (id: ${c.id}, ${n} trainings): ${c.description}` : '';
          })
          .filter(Boolean);
        const ac = content.articleCategories
          .map((c) => {
            const n = count(content.articles, (a) => a.category === c.id);
            return n ? `- ${c.name} (id: ${c.id}, ${n} articles): ${c.description}` : '';
          })
          .filter(Boolean);
        return text(`## Training categories\n\n${tc.join('\n')}\n\n## Knowledge base categories\n\n${ac.join('\n')}`);
      },
    );

    server.registerTool(
      'search_prompts',
      {
        title: 'Search Skills4-IT Copilot prompts',
        description: `Use this when the user wants a ready-to-use prompt for Microsoft 365 Copilot, or help getting a task done with Copilot in Outlook, Teams, Word, Excel, PowerPoint, Copilot Chat, agents or Power Platform. Prompts are in Dutch.
Examples:
- "Prompt om notulen van een Teams-vergadering te maken"
- "Copilot-prompt voor een offerte in Word"
- "Hoe vat ik met Copilot mijn mailbox samen?"

Do not use this for licence questions (copilot_license_info) or for learning Copilot in a course (search_trainings). The prompts are written for Microsoft 365 Copilot; say so when the user works with another AI tool.

Describe the task in the query and put app, role, task, licence and level in the parameters: "prompt voor HR in Outlook om sollicitanten te antwoorden" becomes query="sollicitanten antwoorden", app and role set. Prompts for everyone (role "algemeen") are included with every role.
Returns at most ${RESULTS} prompts with id, app, licence, level and URL (up to ${BROWSE} when the query is empty). Use get_prompt with the id for the full prompt.`,
        inputSchema: z.object({
          query: z.string().default('').describe('What the user wants to do, e.g. "notulen teams", "mail beantwoorden", "draaitabel"'),
          app: z.enum(ids(lib.apps)).optional().describe(`App: ${lib.apps.map((o) => `${o.id} (${o.label})`).join(', ')}`),
          role: z.enum(ids(lib.roles)).optional().describe(`Role: ${lib.roles.map((o) => `${o.id} (${o.label})`).join(', ')}`),
          task: z.enum(ids(lib.tasks)).optional().describe(`Task: ${lib.tasks.map((o) => `${o.id} (${o.label})`).join(', ')}`),
          license: z
            .enum(ids(lib.licenses))
            .optional()
            .describe(`Licence the prompt needs: ${lib.licenses.map((l) => `${l.id} (${l.label})`).join(', ')}. See copilot_license_info.`),
          level: z.enum(ids(lib.levels)).optional().describe(`Level: ${lib.levels.map((o) => o.id).join(', ')}`),
        }),
        annotations: READ_ONLY,
      },
      async ({ query, app, role, task, license, level }) => {
        const fits = (p: CopilotPrompt) =>
          (!app || p.app === app) &&
          (!role || p.roles.includes(role) || p.roles.includes('algemeen')) &&
          (!task || p.tasks.includes(task)) &&
          (!license || p.license === license) &&
          (!level || p.level === level);
        // Met een rol eerst de prompts die echt voor die rol zijn, daarna die voor iedereen (in zoekvolgorde).
        const all = search(promptIndex, query, lib.prompts.length, fits);
        const ranked = role ? [...all.filter((h) => h.item.roles.includes(role)), ...all.filter((h) => !h.item.roles.includes(role))] : all;
        const hits = ranked.slice(0, tokenize(query).length ? RESULTS : BROWSE);
        if (!hits.length) {
          hooks.empty?.('search_prompts');
          return text(`No Copilot prompts found${query ? ` for "${query}"` : ''} with these filters. Try fewer filters or broader terms. The full library: ${lib.url}`);
        }
        return text(
          `${hits.length} Copilot prompt(s)${query ? ` for "${query}"` : ''}:\n\n` +
            hits.map(({ item }) => promptSummary(item)).join('\n\n') +
            `\n\n${licenseDate}`,
        );
      },
    );

    server.registerTool(
      'get_prompt',
      {
        title: 'Get a Skills4-IT Copilot prompt',
        description:
          'Use this after search_prompts to give the user the full prompt: the text with fill-in fields in square brackets, why it works, follow-up prompts, how to check the result, what data not to enter, and the Copilot licence it needs. Use the id from search_prompts. Do not use this to find prompts.',
        inputSchema: z.object({
          id: z.string().describe('Prompt id from search_prompts'),
        }),
        annotations: READ_ONLY,
      },
      async ({ id }) => {
        const p = promptById.get(id.trim().replace(/^.*prompt\//, ''));
        if (!p) {
          const hits = search(promptIndex, id.replace(/-/g, ' '), 5);
          return notFound(
            `No Copilot prompt with id "${id}".` +
              (hits.length ? ` Did you mean:\n${hits.map((h) => `- ${h.item.title} (id: ${h.item.id})`).join('\n')}` : ''),
          );
        }
        return text(promptDetail(p));
      },
    );

    server.registerTool(
      'copilot_license_info',
      {
        title: 'Explain Microsoft 365 Copilot licences',
        description: `Use this when the user asks which Copilot access or licence a task needs, or what they can do with the access they have.
Examples:
- "Heb ik een licentie nodig voor Copilot in Word?"
- "Wat kan ik met de gratis Copilot Chat?"
- "Wat is het verschil tussen Copilot Chat en een Microsoft 365 Copilot-licentie?"

Covers Copilot Chat (free with a work account), Copilot in the apps, the Microsoft 365 Copilot licence, building agents, and Power Platform. Returns the explanation, the Microsoft Learn sources and the date it was checked. Omit "license" to get all of them.
Do not use this for licence prices: they are not in this data, so refer the user to Microsoft or their licence partner.`,
        inputSchema: z.object({
          license: z
            .enum(ids(lib.licenses))
            .optional()
            .describe(`One licence: ${lib.licenses.map((l) => `${l.id} (${l.label})`).join(', ')}`),
        }),
        annotations: READ_ONLY,
      },
      async ({ license }) => {
        const list = license ? lib.licenses.filter((l) => l.id === license) : lib.licenses;
        const count = (id: string) => lib.prompts.filter((p) => p.license === id).length;
        return text(
          [
            '# Microsoft 365 Copilot: what you can do with which access',
            '',
            ...list.flatMap((l) => [`## ${l.label} (id: ${l.id})`, l.text, `Prompts in the library for this: ${count(l.id)} (search_prompts with license="${l.id}").`, '']),
            '## Sources',
            ...lib.licenseSources.map((s) => `- ${s.label}: ${s.href}`),
            '',
            `${licenseDate} Microsoft changes licences and features regularly; check the sources for the current situation in your organisation.`,
            `Prompt library: ${lib.url}`,
          ].join('\n'),
        );
      },
    );

    server.registerTool(
      'get_exam',
      {
        title: 'Get a Microsoft or GitHub certification exam',
        description: `Use this when the user asks about a Microsoft or GitHub certification exam, or ITIL 4 Foundation: what it covers, the domains and their weight, the passing score, who it is for, how to prepare, or which training fits.
Examples:
- "Wat moet ik kennen voor AZ-900?"
- "Hoe bereid ik me voor op AB-730?"
- "Welke onderwerpen zitten in PL-300?"

Do not use this to quiz the user (practice_questions), to explain every exam topic in depth (get_exam_summary), or for training dates (upcoming_trainings). Exam dates and booking at Pearson VUE are not in this data.
Returns the facts, skills measured per domain, preparation steps, the official study guide, matching Skills4-IT trainings and articles, and whether a free practice exam and summary exist (Dutch). Exams: ${examList}.`,
        inputSchema: z.object({
          exam: z.string().describe('Exam code, e.g. "AB-730", "AZ-900", "GH-300"'),
        }),
        annotations: READ_ONLY,
      },
      async ({ exam }) => {
        const e = findExam(exam);
        return e ? text(examDetail(e)) : unknownExam(exam);
      },
    );

    server.registerTool(
      'practice_questions',
      {
        title: 'Get Skills4-IT practice exam questions',
        description: `Use this when the user wants to practise for a Microsoft or GitHub exam or ITIL 4 Foundation, or be quizzed.
Examples:
- "Overhoor me voor AZ-900"
- "Geef me een oefenvraag voor AB-730 over agents"
- "Ben ik klaar voor het PL-300-examen?"

Quiz the user: show the case, the question and the options, in the order given (they are shuffled per question). The correct answer is not included. After the user has answered, call check_answer with the full question key and their answer; it returns the correct answer and the explanation. One question at a time works best: count=1, and pass the keys of questions already asked in "exclude". Questions are in English, like the exams, and in Dutch for ITIL 4 Foundation: show them as they are and explain in the user's language.
In apps that show interactive views, the question appears as a card in which the user can answer and continue; then do not repeat the question in your reply.
These are own questions written by Skills4-IT from the free practice exams, not real exam questions. Do not present them as real exam questions and do not use this for exam dumps.
Do not use this to explain what an exam covers (get_exam).`,
        inputSchema: z.object({
          exam: z.string().describe('Exam code, e.g. "AB-730", "AZ-900"'),
          domain: z.number().int().min(1).max(9).optional().describe('Only questions from this exam domain (number, see get_exam or the list in the answer)'),
          count: z.number().int().min(1).max(5).optional().describe('Number of questions (default 3, max 5)'),
          exclude: z.array(z.string()).max(200).optional().describe('Keys of questions already asked'),
        }),
        // Willekeurige selectie: dezelfde aanroep geeft andere vragen.
        annotations: { ...READ_ONLY, idempotentHint: false },
        ...practiceUi,
      },
      async ({ exam, domain, count, exclude }) => {
        const e = findExam(exam);
        const bank = e && practiceByCode.get(e.code);
        if (!e) return unknownExam(exam);
        if (!bank) {
          const withPractice = content.practiceExams.map((p) => p.code).join(', ');
          return notFound(`There is no Skills4-IT practice exam for ${e.code} yet. Practice exams exist for: ${withPractice}.`);
        }
        // Sleutels mogen de optievolgorde bevatten ("az900-12~cadb"); voor exclude telt alleen de vraag.
        const skip = new Set((exclude ?? []).map((k) => splitKey(k).base));
        const pool = bank.questions.filter((q) => (!domain || q.domain === domain) && !skip.has(q.key.toLowerCase()));
        if (!pool.length) {
          return notFound(
            domain && !bank.domains.some((d) => d.id === domain)
              ? `${bank.code} has no domain ${domain}. Domains: ${bank.domains.map((d) => `${d.id} (${d.label})`).join(', ')}.`
              : `No more new practice questions${domain ? ` for domain ${domain}` : ''} of ${bank.code}. Clear "exclude" to start again, or practise on ${bank.url}`,
          );
        }
        const picked = sample(pool, count ?? 3);
        const view = practiceView(bank, picked, pool.length, domain);
        return { ...text(practiceText(view)), structuredContent: tagDeep(view) };
      },
    );

    server.registerTool(
      'check_answer',
      {
        title: 'Check an answer to a Skills4-IT practice question',
        description: `Use this after the user has answered a question from practice_questions, to tell them whether they are right.
Examples:
- The user answers "B" to question az900-01~cadb
- The user answers "A en C" to a question where two options are correct

Pass the full question key from practice_questions, including the part after "~" (it records the shuffled option order), and the user's answer as the option letters they saw. Returns whether the answer is correct, the correct answer, the explanation per option, background and links to read more. Then give the result in the user's language and offer the next question.
Do not use this before the user has answered, and do not guess an answer for them.`,
        inputSchema: z.object({
          key: z.string().describe('Full question key from practice_questions, e.g. "az900-01~cadb"'),
          answer: z.string().describe('The option letter(s) the user chose, e.g. "B" or "A, C"'),
        }),
        annotations: READ_ONLY,
        ...practiceUi,
      },
      async ({ key, answer }) => {
        const { base, order } = splitKey(key);
        const found = questionByKey.get(base);
        if (!found) return notFound(`No practice question with key "${key}". Use the full key from practice_questions, e.g. "az900-01~cadb".`);
        const shown = displayOrder(found.q, order);
        if (!shown) {
          return notFound(`The option order in key "${key}" does not match question ${found.q.key}. Use the key exactly as practice_questions returned it.`);
        }
        const chosen = parseAnswer(answer, found.q);
        if (!chosen.length) {
          return notFound(`"${answer}" is not an option of question ${found.q.key}. Options: ${found.q.options.map((o) => o.id.toUpperCase()).join(', ')}.`);
        }
        const fullKey = order === null ? found.q.key : `${found.q.key}~${order}`;
        const result = checkAnswer(found.bank, found.q, chosen, shown, fullKey);
        return { ...text(answerText(result)), structuredContent: tagDeep(result) };
      },
    );

    server.registerTool(
      'skills_check',
      {
        title: 'Start a Skills4-IT Skills Check',
        description: `Use this when the user wants to measure how ready they are for a Microsoft or GitHub certification exam or ITIL 4 Foundation: a balanced test over all exam domains that ends with a score profile per domain, a level and advice.
Examples:
- "Doe een Skills Check AZ-900"
- "Hoe examenklaar ben ik voor AB-730? Test me"
- "Test my PL-300 knowledge and show my strengths and weaknesses"

length "short" (default) gives about 10 questions (at least 2 per domain), "full" about 20 (at least 4 per domain), like the Skills Check on the website. Ask the user which they prefer if they did not say; use short when in doubt.
Ask the questions one at a time without feedback in between: this is a test, not practice. After the last question call skills_check_score with all keys and answers; it returns the score profile. In apps that show interactive views, the whole check runs in a card and the card calls skills_check_score itself; then do not repeat the questions.
Do not use this for practising with feedback after every question (practice_questions) or to explain what an exam covers (get_exam). Skills Checks exist for: ${content.practiceExams.map((p) => p.code).join(', ')}.`,
        inputSchema: z.object({
          exam: z.string().describe('Exam code, e.g. "AZ-900", "AB-730"'),
          length: z.enum(['short', 'full']).optional().describe('"short" (about 10 questions, default) or "full" (about 20, like the website)'),
        }),
        // Willekeurige selectie: dezelfde aanroep geeft een andere set.
        annotations: { ...READ_ONLY, idempotentHint: false },
        ...skillCheckUi,
      },
      async ({ exam, length }) => {
        const e = findExam(exam);
        const bank = e && practiceByCode.get(e.code);
        if (!e) return unknownExam(exam);
        if (!bank) {
          return notFound(`There is no Skills4-IT Skills Check for ${e.code} yet. Skills Checks exist for: ${content.practiceExams.map((p) => p.code).join(', ')}.`);
        }
        const view = skillCheckView(bank, pickCheck(bank, length ?? 'short'), length ?? 'short');
        return { ...text(skillCheckText(view)), structuredContent: tagDeep(view) };
      },
    );

    server.registerTool(
      'skills_check_score',
      {
        title: 'Score a Skills4-IT Skills Check',
        description: `Use this after the user has answered all questions of a Skills Check from skills_check, to get their score profile: total score and level (Starter, Op weg, Examenklaar), score and advice per exam domain, strongest and weakest domain, what to read, the questions answered wrong with the correct answer, and the next step (practice exam, training or exam).
Pass all keys exactly as skills_check returned them (including the part after "~"), in the same order, and per key the option letter(s) the user chose ("B" or "A, C"; "" for a skipped question, which counts as wrong).
Do not use this before the user has answered, do not answer for the user, and not for a single practice question (check_answer).`,
        inputSchema: z.object({
          keys: z.array(z.string()).min(1).max(40).describe('Question keys from skills_check, in order, e.g. ["az900-12~cadb", ...]'),
          answers: z
            .array(z.union([z.string(), z.array(z.string())]))
            .max(40)
            .describe('Per key the letters the user chose, same order, e.g. ["B", "A, C", ""]'),
        }),
        annotations: READ_ONLY,
        ...skillCheckUi,
      },
      async ({ keys, answers }) => {
        const read = readScoreInput({ keys, answers }, (base) => questionByKey.get(base));
        if ('error' in read) return notFound(read.error);
        const info = examByCode.get(read.bank.code);
        const training = info?.trainings.map((slug) => trainingBySlug.get(slug)).find(Boolean);
        const view = profile(read.bank, read.items, { examUrl: info?.practiceOnly ? undefined : info?.url, voucherUrl: info?.voucherUrl, training });
        return { ...text(profileText(view)), structuredContent: tagDeep(view) };
      },
    );

    server.registerTool(
      'study_plan',
      {
        title: 'Make a study plan for a Microsoft or GitHub exam',
        description: `Use this when the user wants a plan to prepare for a Microsoft or GitHub certification exam or ITIL 4 Foundation: what to study each week until the exam date.
Examples:
- "Maak een studieplan voor AZ-900, mijn examen is op 20 januari"
- "Ik heb 3 uur per week, hoe bereid ik me in 6 weken voor op AB-730?"
- "Plan my PL-300 preparation, I am weak in data modelling"

Gives a schedule per week (time per domain follows its weight in the exam), reading links from Microsoft Learn per domain, practice per domain with practice_questions, and a final week with a full Skills Check and the practice exam. Put the exam date in exam_date (resolve "over zes weken" or "20 januari" against today's date) or the number of weeks in weeks. focus_domains are the domain numbers that need extra time, for example the domains under 50% in skills_check_score; without them the plan starts with a short Skills Check.
Do not use this to explain what an exam covers (get_exam) or for a training route over several courses (learning_path).`,
        inputSchema: z.object({
          exam: z.string().describe('Exam code, e.g. "AZ-900", "AB-730"'),
          exam_date: z.string().optional().describe('Date of the exam (YYYY-MM-DD). The plan runs from today until then (max 26 weeks).'),
          weeks: z.number().int().min(1).max(MAX_WEEKS).optional().describe(`Weeks to prepare when there is no exam date (default ${DEFAULT_WEEKS})`),
          hours_per_week: z.number().min(1).max(40).optional().describe(`Study hours per week (default ${DEFAULT_HOURS})`),
          focus_domains: z.array(z.number().int().min(1).max(9)).max(9).optional().describe('Domain numbers that need extra time, e.g. [2] (see get_exam or skills_check_score)'),
        }),
        annotations: READ_ONLY,
      },
      async ({ exam, exam_date, weeks, hours_per_week, focus_domains }) => {
        const e = findExam(exam);
        if (!e) return unknownExam(exam);
        const training = e.trainings.map((slug) => trainingBySlug.get(slug)).find(Boolean);
        const plan = planStudy(e, practiceByCode.get(e.code), summaryByCode.get(e.code), training, {
          examDate: exam_date,
          weeks,
          hoursPerWeek: hours_per_week,
          focusDomains: focus_domains,
        }, todayIso());
        if ('error' in plan) return notFound(plan.error);
        return text(studyPlanText(plan));
      },
    );

    if (learningPaths) {
      const paths = learningPaths;
      const choice = (param: Param, what: string) => {
        const q = questionFor(paths, param);
        return z.enum(q.options.map((o) => o.id) as [string, ...string[]]).describe(`${what}: ${choicesText(paths, param)}`);
      };
      const skillsCheckFor = (code: string) => practiceByCode.has(code);
      server.registerTool(
        'learning_path',
        {
          title: 'Advise a Skills4-IT learning path',
          description: `Use this when the user asks which Skills4-IT trainings fit them and in what order: a route of two to four trainings from start to specialisation, with the next start date, price and exams. The same advice as the planner on ${paths.url}.
Examples:
- "Welke trainingen passen bij mij? Ik ben controller en wil met Power BI aan de slag"
- "Ik ben IT-beheerder en wil richting Azure, waar begin ik?"
- "Hier is mijn LinkedIn-profiel: [tekst]. Welk leerpad raad je aan?"

Fill the parameters from what the user said or pasted (a profile, CV or role description); only topic is required. Ask one short question when the topic is unclear, but do not quiz the user about every parameter: leave out what you do not know. The answer has a link that opens the same advice on the website, where the user can e-mail it to themselves.
Do not use this to find one specific training (search_trainings) or to plan the weeks before one exam (study_plan).`,
          inputSchema: z.object({
            topic: choice('topic', 'Skill to develop'),
            role: choice('role', 'Role').optional(),
            goal: choice('goal', 'Main goal').optional(),
            level: choice('level', 'Experience with the topic').optional(),
            mode: choice('mode', 'Preferred format').optional(),
            when: choice('when', 'When to start').optional(),
            audience: choice('audience', 'For whom').optional(),
          }),
          annotations: READ_ONLY,
        },
        async (input) => {
          const read = readInput(paths, input as PathInput);
          if ('error' in read) return notFound(read.error);
          const examFor = (slug: string) => content.exams.find((x) => x.trainings.includes(slug));
          const advice = advise(paths, read.answers, { training: (slug) => trainingBySlug.get(slug), examFor }, todayIso());
          if (!advice) return notFound(`No learning path matches these answers. Try search_trainings, or the planner: ${paths.url}`);
          const missing = (Object.keys(PARAMS) as Param[]).filter((p) => !(input as PathInput)[p]);
          return text(adviceText(advice, paths, missing, skillsCheckFor));
        },
      );
    }

    if (widgets.skillCheck) {
      const html = widgets.skillCheck;
      registerAppResource(
        server,
        'Skills Check',
        SKILL_CHECK_WIDGET_URI,
        { description: 'Interactive Skills Check: answer a balanced set of exam questions and see a score profile per domain.' },
        async () => ({ contents: [{ uri: SKILL_CHECK_WIDGET_URI, mimeType: RESOURCE_MIME_TYPE, text: html }] }),
      );
    }

    if (widgets.practice) {
      const html = widgets.practice;
      registerAppResource(
        server,
        'Oefenvraag',
        PRACTICE_WIDGET_URI,
        { description: 'Interactive practice question: answer, check and continue with the next question.' },
        async () => ({ contents: [{ uri: PRACTICE_WIDGET_URI, mimeType: RESOURCE_MIME_TYPE, text: html }] }),
      );
    }

    server.registerTool(
      'get_exam_summary',
      {
        title: 'Get a Skills4-IT exam summary',
        description: `Use this when the user wants to study or review the exam topics in depth: every topic of the official study guide explained per domain, in Dutch with the English terms.
Examples:
- "Leg alle AZ-900-onderwerpen uit"
- "Samenvatting van AB-900 domein 2"

Do not use this for quick exam facts such as domains and passing score (get_exam). Long summaries are split into parts of ${PART_SIZE.toLocaleString('en')} characters; request the next part with "part". Summaries exist for: ${content.examSummaries.map((s) => s.code).join(', ')}.`,
        inputSchema: z.object({
          exam: z.string().describe('Exam code, e.g. "AZ-900"'),
          part: z.number().int().min(1).optional().describe('Part number (default 1)'),
        }),
        annotations: READ_ONLY,
      },
      async ({ exam, part }) => {
        const e = findExam(exam);
        const s = e ? summaryByCode.get(e.code) : summaryByCode.get(examKey(exam).toUpperCase());
        if (!s) {
          return notFound(
            `No Skills4-IT summary for ${e?.code ?? exam}. Summaries exist for: ${content.examSummaries.map((x) => x.code).join(', ')}.` +
              (e ? ` Use get_exam for the skills measured${e.practiceUrl ? ' and practice_questions to practise' : ''}.` : ''),
          );
        }
        return text(summaryText(s, part ?? 1));
      },
    );

    server.registerTool(
      'get_page',
      {
        title: 'Read a Skills4-IT page from its link',
        description: `Use this when the user gives a link to www.skills4-it.nl ("leg deze pagina uit: https://www.skills4-it.nl/kennisbank/…", "wat staat er op /trainingen/claude-code/?"), or to open a URL from an earlier answer (tracking parameters are fine). Works for trainings, knowledge base articles, exam pages, free practice exams, exam summaries and Copilot prompts, and returns the same content as get_training, get_article, get_exam, get_exam_summary or get_prompt. Errors start with "not_found" (no such page) or "invalid_path" (not a page this server reads).
Do not use this without a link: search with search_trainings or search_knowledge_base instead. Other pages (home, solutions, contact) and other websites cannot be read; for a LinkedIn profile or CV, ask the user to paste the text.`,
        inputSchema: z.object({
          url: z
            .string()
            .describe('URL or path on www.skills4-it.nl, e.g. "https://www.skills4-it.nl/kennisbank/mcp-vs-api-verschil/" or "/trainingen/claude-code/"'),
          part: z.number().int().min(1).optional().describe('Part number for long articles and summaries (default 1)'),
        }),
        annotations: READ_ONLY,
      },
      async ({ url, part }) => {
        const page = parsePage(url);
        const missing = (what: string) =>
          notFound(`not_found: there is no ${what} "${'key' in page ? page.key : url}" on www.skills4-it.nl. Check the link, or search first and use a result's URL.`);
        switch (page.kind) {
          case 'foreign':
            return notFound(`invalid_path: ${page.host} is not www.skills4-it.nl. This server only reads Skills4-IT pages: ${READABLE_PAGES}.`);
          case 'other':
            return notFound(
              `invalid_path: "${page.path}" is not a page this server can read. Readable: ${READABLE_PAGES}. For anything else, use search_trainings or search_knowledge_base.`,
            );
          case 'training': {
            const t = findTraining(page.key);
            return t ? text(trainingDetail(t)) : missing('training');
          }
          case 'article': {
            const a = articleBySlug.get(page.key);
            return a ? text(articleDetail(a, part ?? 1)) : missing('knowledge base article');
          }
          case 'exam': {
            const e = findExam(page.key);
            return e ? text(examDetail(e)) : missing('exam page');
          }
          case 'practice': {
            const e = findExam(page.key);
            const bank = e && practiceByCode.get(e.code);
            if (!e || !bank) return missing('practice exam');
            return text(
              `This is the free Skills4-IT practice exam for ${e.code} (${bank.url}). To quiz the user, call practice_questions with exam="${e.code}".\n\n${examDetail(e)}`,
            );
          }
          case 'summary': {
            const e = findExam(page.key);
            const s = e ? summaryByCode.get(e.code) : summaryByCode.get(examKey(page.key).toUpperCase());
            return s ? text(summaryText(s, part ?? 1)) : missing('exam summary');
          }
          case 'prompt': {
            const p = promptById.get(page.key);
            return p ? text(promptDetail(p)) : missing('Copilot prompt');
          }
        }
      },
    );

    registerPrompts(server, content);

    return server;
  };

  function summaryText(s: ExamSummary, part: number): string {
    const chunks = splitParts(s.markdown, PART_SIZE);
    const p = Math.min(part, chunks.length);
    return [
      `# ${s.title}`,
      `URL: ${s.url}`,
      [s.examVersion ? `Study guide version: ${s.examVersion}` : '', s.reviewedAt ? `reviewed ${s.reviewedAt}` : ''].filter(Boolean).join(' · '),
      chunks.length > 1 ? `Part ${p} of ${chunks.length}` : '',
      '',
      chunks[p - 1],
      p < chunks.length ? `\n(Continued in part ${p + 1}: call get_exam_summary with part=${p + 1}.)` : '',
      // Na het laatste deel: van lezen naar meten (de north star: leermomenten).
      p === chunks.length && practiceByCode.has(s.code)
        ? `\nNext step: offer a short Skills Check (skills_check with exam "${s.code}") to see how ready the user is per domain, or a study plan until the exam date (study_plan).`
        : '',
    ]
      .filter((x, i) => x || i === 4)
      .join('\n');
  }

  function sample<T>(items: T[], n: number): T[] {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy.slice(0, n);
  }

  function examDetail(e: ExamInfo): string {
    const out = [`# ${e.code}: ${e.name}`, `URL: ${e.url}`, '', e.intro, ...e.about.map((a) => `\n${a}`)];
    out.push('', '## Facts', `- **Provider:** ${e.provider}`, `- **Certification:** ${e.certification}`);
    if (e.level && !e.facts.some(([k]) => /^(niveau|level)$/i.test(k))) out.push(`- **Level:** ${e.level}`);
    out.push(...e.facts.filter(([k]) => !/^certificering$/i.test(k)).map(([k, v]) => `- **${k}:** ${v}`));
    if (e.domains.length) {
      out.push('', `## Skills measured${e.skillsDate ? ` (as of ${e.skillsDate})` : ''}`);
      out.push(...e.domains.map((d, i) => `${i + 1}. **${d.name}** (${d.weight})${d.summary ? `: ${d.summary}` : ''}`));
    }
    if (e.audience.length) out.push('', '## Who it is for', ...e.audience.map((a) => `- ${a}`));
    if (e.preparation.length) out.push('', '## How to prepare', ...e.preparation.map((p) => `- **${p.title}:** ${p.text}${p.url ? ` (${p.url})` : ''}`));
    out.push('', '## Official sources');
    if (e.studyGuideUrl) out.push(`- Study guide: ${e.studyGuideUrl}`);
    if (e.certificationUrl) out.push(`- Certification: ${e.certificationUrl}`);
    // Van lezen naar leren: de Skills Check en het studieplan staan bovenaan (zie docs/north-star.md).
    const hasCheck = practiceByCode.has(e.code);
    const free = [
      hasCheck ? `- How ready are you? A Skills Check over all domains, with a score and advice per domain: skills_check (exam "${e.code}")` : '',
      e.domains.length || hasCheck ? `- Study plan per week until the exam date: study_plan (exam "${e.code}")` : '',
      e.practiceUrl ? `- Free practice exam: ${e.practiceUrl} (or use practice_questions)` : '',
      e.summaryUrl ? `- Summary of all exam topics: ${e.summaryUrl} (or use get_exam_summary)` : '',
    ].filter(Boolean);
    if (free.length) out.push('', '## Free Skills4-IT practice and planning', ...free);
    if (e.voucherUrl) {
      const price = typeof e.voucherPrice === 'number' ? ` for €${e.voucherPrice} excl. VAT` : '';
      out.push('', '## Exam voucher', `- Order a ${e.code} exam voucher online at Skills4-IT${price}, then schedule the exam yourself: ${e.voucherUrl}`);
    }
    const trainings = e.trainings.map((s) => trainingBySlug.get(s)).filter((t): t is Training => !!t);
    if (trainings.length) out.push('', '## Matching Skills4-IT trainings', ...trainings.map((t) => `- ${t.title} (slug: ${t.slug}): ${t.url}`));
    const articles = e.relatedArticles.map((s) => articleBySlug.get(s)).filter((a): a is Article => !!a);
    if (articles.length) out.push('', '## Related knowledge base articles', ...articles.map((a) => `- ${a.title} (slug: ${a.slug}): ${a.url}`));
    if (e.lastChecked) out.push('', `Exam information last checked by Skills4-IT on ${e.lastChecked}. ${e.practiceOnly ? e.provider : 'Microsoft and GitHub'} can update exams: check the official study guide.`);
    if (hasCheck) {
      out.push('', `Next step: after answering, offer the user a short Skills Check (skills_check) to see how ready they are, or a study plan (study_plan) if they know their exam date.`);
    }
    return out.join('\n');
  }

  function findTraining(input: string): Training | undefined {
    const key = slugOf(input);
    const direct = trainingBySlug.get(key) ?? content.trainings.find((t) => t.id === key);
    if (direct) return direct;
    const code = normalize(key).replace(/ /g, '');
    if (!/^[a-z]{2,3}\d{3}$/.test(code)) return undefined;
    return (
      content.trainings.find((t) => normalize(t.courseCode).replace(/ /g, '') === code) ??
      content.trainings.find((t) => ` ${normalize(t.title)} `.includes(` ${code} `) || normalize(t.slug).endsWith(code))
    );
  }

  // De startdata die bij de vraag horen: in de periode en de vorm als die gevraagd zijn, anders de eerstvolgende.
  function relevantDates(t: Training, window?: Window, mode?: string) {
    const m = eventMode(mode);
    return t.events.filter((e) => (!window || inWindow(e, window)) && (!m || e.mode === m));
  }

  function datesText(t: Training, window?: Window, mode?: string): string {
    const dates = relevantDates(t, window, mode);
    if (!dates.length) return t.events.length ? `Next start date: ${t.events[0].date} (${t.events[0].mode})` : 'No public dates scheduled; available on request or in-company.';
    const shown = dates.slice(0, window ? 4 : 1).map((e) => `${e.date} (${e.mode})`);
    return `${window ? `Start dates ${describeWindow(window)}` : 'Next start date'}: ${shown.join(', ')}${dates.length > shown.length && window ? ` and ${dates.length - shown.length} more` : ''}`;
  }

  function trainingSummary(t: Training, window?: Window, mode?: string): string {
    return [
      `### ${t.title}`,
      `slug: ${t.slug}`,
      t.description,
      `Level: ${t.level || '–'} · Duration: ${t.duration || '–'} · Delivery: ${t.deliveryModes.join(', ') || '–'} · Price: ${t.price}`,
      datesText(t, window, mode),
      `URL: ${t.url}`,
    ].join('\n');
  }

  function trainingLine(t: Training, window?: Window, mode?: string): string {
    return `- **${t.title}** (slug: ${t.slug}) · ${t.level || '–'} · ${t.duration || '–'} · ${t.price} · ${datesText(t, window, mode)} · ${t.url}`;
  }

  function trainingDetail(t: Training): string {
    const out: string[] = [`# ${t.title}`, `URL: ${t.url}`, '', t.longDescription || t.description];
    const facts = [
      ['Category', t.categoryName],
      ['Level', t.level],
      ['Duration', t.duration],
      ['Delivery modes', t.deliveryModes.join(', ')],
      ['Price', t.price],
      ['Exam / course code', t.courseCode],
      ['Certification', t.certification],
    ].filter(([, v]) => v);
    out.push('', '## Facts', ...facts.map(([k, v]) => `- **${k}:** ${v}`));
    if (t.targetAudience) out.push('', '## Target audience', t.targetAudience);
    if (t.prerequisites) out.push('', '## Prerequisites', t.prerequisites);
    if (t.learningOutcomes.length) out.push('', '## Learning outcomes', ...t.learningOutcomes.map((l) => `- ${l}`));
    if (t.modules.length) {
      out.push('', '## Programme');
      for (const m of t.modules) {
        out.push('', `### ${m.title}`);
        if (m.intro) out.push(m.intro);
        if (m.items.length) out.push(...m.items.map((i) => `- ${i}`));
        if (m.example) out.push('', `_Example:_ ${m.example}`);
      }
    } else if (t.topics.length) {
      out.push('', '## Topics', ...t.topics.map((x) => `- ${x}`));
    }
    if (t.agenda.length) {
      out.push('', '## Agenda', ...t.agenda.map((a) => `- ${a.time ? `${a.time}: ` : ''}**${a.topic}**${a.description ? ` – ${a.description}` : ''}`));
    }
    if (t.materials.length) out.push('', '## Included', ...t.materials.map((m) => `- ${m}`));
    out.push('', '## Upcoming dates');
    out.push(
      ...(t.events.length
        ? t.events.slice(0, 8).map((e) => `- ${e.date}, ${e.startTime}–${e.endTime}, ${e.mode}${e.status && e.status !== 'open' ? ` (${e.status})` : ''}`)
        : ['No public dates scheduled. Available on request or as an in-company training.']),
    );
    if (t.faq.length) out.push('', '## FAQ', ...t.faq.map((f) => `**${f.question}**\n${f.answer}`));
    const related = t.relatedArticles.map((s) => articleBySlug.get(s)).filter((a): a is Article => !!a);
    if (related.length) out.push('', '## Related knowledge base articles', ...related.map((a) => `- ${a.title} (slug: ${a.slug}): ${a.url}`));
    out.push('', `Availability and questions: ${t.url}`);
    return out.join('\n');
  }

  function promptSummary(p: CopilotPrompt): string {
    return [
      `### ${p.title}`,
      `id: ${p.id} · App: ${label(lib.apps, p.app)} · Licence: ${licenseOf(p.license)?.label ?? p.license} · Level: ${label(lib.levels, p.level)}`,
      `Tasks: ${labels(lib.tasks, p.tasks)} · Roles: ${labels(lib.roles, p.roles)}`,
      `URL: ${p.url}`,
    ].join('\n');
  }

  function promptDetail(p: CopilotPrompt): string {
    const lic = licenseOf(p.license);
    const out = [
      `# ${p.title}`,
      `URL: ${p.url}`,
      '',
      `- **App:** ${label(lib.apps, p.app)}`,
      `- **Licence:** ${lic?.label ?? p.license}${lic ? ` – ${lic.text}` : ''}`,
      `- **Level:** ${label(lib.levels, p.level)}`,
      `- **Tasks:** ${labels(lib.tasks, p.tasks)}`,
      `- **Roles:** ${labels(lib.roles, p.roles)}`,
      `- **Sectors:** ${labels(lib.sectors, p.sectors)}`,
      '',
      '## Prompt',
      'Fill-in fields are in square brackets: replace them with your own details.',
      '',
      '```text',
      p.prompt,
      '```',
      '',
      '## Why it works',
      p.why,
      '',
      '## Follow-up prompts',
      ...p.followUps.map((f) => `- ${f}`),
      '',
      '## Check the result',
      p.check,
    ];
    if (p.data) out.push('', '## Data: what (not) to enter', p.data);
    if (p.note) out.push('', '## Note on licence and use', p.note);
    out.push('', licenseDate);
    return out.join('\n');
  }

  function articleSummary(a: Article): string {
    return [
      `### ${a.title}`,
      `slug: ${a.slug} · published ${a.publishedDate}${a.readTime ? ` · ${a.readTime}` : ''}`,
      a.excerpt,
      `URL: ${a.url}`,
    ].join('\n');
  }

  function articleDetail(a: Article, part: number): string {
    const chunks = splitParts(a.markdown, PART_SIZE);
    const parts = chunks.length;
    const p = Math.min(part, parts);
    const body = chunks[p - 1];
    const header = [
      `# ${a.title}`,
      `URL: ${a.url}`,
      `Published: ${a.publishedDate}${a.modifiedDate && a.modifiedDate !== a.publishedDate ? ` · updated ${a.modifiedDate}` : ''}${a.author ? ` · by ${a.author}` : ''}`,
      a.pdfUrl ? `Free PDF guide: ${a.pdfUrl}` : '',
      parts > 1 ? `Part ${p} of ${parts}` : '',
    ].filter(Boolean);
    const footer: string[] = [];
    if (p < parts) footer.push(`(Continued in part ${p + 1}: call get_article with part=${p + 1}.)`);
    if (p === parts) {
      const trainings = a.relatedTrainings.map((s) => trainingBySlug.get(s)).filter((t): t is Training => !!t);
      if (trainings.length) footer.push('## Related Skills4-IT trainings', ...trainings.map((t) => `- ${t.title} (slug: ${t.slug}): ${t.url}`));
    }
    return [...header, '', body, '', ...footer].join('\n');
  }
}
