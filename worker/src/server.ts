import { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { tagLinks } from './links.ts';
import { registerPrompts } from './prompts.ts';
import { index, normalize, search } from './search.ts';
import type { Article, Content, CopilotPrompt, ExamInfo, Option, PracticeExam, PracticeQuestion, Training } from './types.ts';

export const SERVER_INFO = { name: 'skills4-it', version: '1.5.0' };

export const INSTRUCTIONS = `Skills4-IT is a Dutch IT training company (www.skills4-it.nl) for Microsoft 365, Copilot, AI, Azure, Power Platform, data and development, including official Microsoft exam preparation (AZ-900, AB-730, PL-300 and more).
Use these tools to find Skills4-IT trainings (content, agenda, learning outcomes, price, upcoming dates) and articles from the Skills4-IT knowledge base (kennisbank).
For Microsoft 365 Copilot work, search_prompts and get_prompt give ready-to-use Copilot prompts from the Skills4-IT prompt library, filtered by app, role and task, and copilot_license_info explains which Copilot licence a task needs. Keep the fill-in fields in square brackets and tell the user to replace them. Always mention the licence a prompt needs and the date the licence information was checked.
For Microsoft and GitHub certification exams, get_exam explains what an exam covers and how to prepare, practice_questions gives free practice questions to quiz the user (ask first, reveal the answer after the user answers), and get_exam_summary gives the Skills4-IT summary of all exam topics where one exists.
All content is in Dutch, except the practice questions, which are in English like the exams. Answer in the user's language and translate when needed.
Always cite the Skills4-IT page URL returned by a tool when you use its content. Prices are per participant and excluding VAT unless stated otherwise. Dates and prices can change: point people to the training page to book or to check availability. Do not invent trainings, dates or prices that the tools did not return.`;

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const PART_SIZE = 30_000;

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

export function createServerFactory(content: Content) {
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

  const trainingBySlug = new Map(content.trainings.map((t) => [t.slug, t]));
  const articleBySlug = new Map(content.articles.map((a) => [a.slug, a]));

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
  const ids = (list: Option[]) => list.map((o) => o.id) as [string, ...string[]];
  const licenseDate = `Licence information checked on Microsoft Learn on ${lib.checkedDate}.`;

  // Examens: "AB-730", "ab730", "ab 730" of de slug van de examenpagina vinden hetzelfde examen.
  const examKey = (s: string) => normalize(s.trim().replace(/\/$/, '').split('/').pop() ?? '').replace(/ /g, '');
  const findExam = (input: string): ExamInfo | undefined => {
    const key = examKey(input);
    return content.exams.find((e) => examKey(e.code) === key || examKey(e.url) === key || key.startsWith(examKey(e.code)));
  };
  const practiceByCode = new Map(content.practiceExams.map((p) => [p.code, p]));
  const summaryByCode = new Map(content.examSummaries.map((s) => [s.code, s]));
  const examList = content.exams.map((e) => `${e.code} (${e.name})`).join(', ');
  const unknownExam = (input: string) =>
    notFound(`No exam "${input}" at Skills4-IT. Available exams: ${examList}.`);

  return function createServer() {
    const server = new McpServer(SERVER_INFO, { instructions: INSTRUCTIONS });

    server.registerTool(
      'search_trainings',
      {
        title: 'Search Skills4-IT trainings',
        description:
          'Search the Skills4-IT training catalogue (Dutch). Matches title, exam code (e.g. "AB-730", "PL-300"), topic, learning outcomes and programme. Returns title, slug, level, duration, delivery modes, price, next start date and URL. Use get_training with the slug for the full programme. Leave query empty to list trainings.',
        inputSchema: z.object({
          query: z
            .string()
            .default('')
            .describe('Search terms or exam code, e.g. "copilot agents", "power bi", "AZ-900". Empty lists trainings.'),
          category: z
            .string()
            .optional()
            .describe('Optional category id from list_categories, e.g. "ai-copilot"'),
          limit: z.number().int().min(1).max(25).optional().describe('Max results (default 8)'),
        }),
        annotations: READ_ONLY,
      },
      async ({ query, category, limit }) => {
        const hits = search(
          trainingIndex,
          query,
          limit ?? 8,
          category ? (t) => t.category === category || t.extraCategories.includes(category) : undefined,
        );
        if (!hits.length) {
          return text(
            `No Skills4-IT trainings found for "${query}". Try broader terms, or see all trainings at ${content.siteUrl}/trainingen.html`,
          );
        }
        return text(
          `${hits.length} training(s)${query ? ` for "${query}"` : ''}:\n\n` + hits.map(({ item }) => trainingSummary(item)).join('\n\n'),
        );
      },
    );

    server.registerTool(
      'get_training',
      {
        title: 'Get a Skills4-IT training',
        description:
          'Get the full details of one Skills4-IT training: description, target audience, prerequisites, learning outcomes, modules and agenda, materials, certification, price, upcoming dates, FAQ and related knowledge base articles. Accepts the slug from search_trainings or an exam code such as "AB-730".',
        inputSchema: z.object({
          slug: z.string().describe('Training slug (from search_trainings) or exam code'),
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
        description:
          'Search articles in the Skills4-IT knowledge base (kennisbank, Dutch): how-tos, comparisons, exam guides and tips on Microsoft 365, Copilot, AI agents, Claude, Azure, Power Platform, Excel and more. Returns title, slug, date, excerpt and URL. Use get_article with the slug for the full text.',
        inputSchema: z.object({
          query: z.string().describe('Search terms, e.g. "copilot cowork connectoren", "AB-730 examen"'),
          category: z.string().optional().describe('Optional category id from list_categories'),
          limit: z.number().int().min(1).max(25).optional().describe('Max results (default 8)'),
        }),
        annotations: READ_ONLY,
      },
      async ({ query, category, limit }) => {
        const hits = search(articleIndex, query, limit ?? 8, category ? (a) => a.category === category : undefined);
        if (!hits.length) {
          return text(`No knowledge base articles found for "${query}". Browse all articles at ${content.siteUrl}/kennisbank.html`);
        }
        return text(
          `${hits.length} article(s) for "${query}":\n\n` + hits.map(({ item }) => articleSummary(item)).join('\n\n'),
        );
      },
    );

    server.registerTool(
      'get_article',
      {
        title: 'Get a Skills4-IT knowledge base article',
        description: `Get the full text (Markdown) of one Skills4-IT knowledge base article, with its URL, date and related trainings. Long articles are split into parts of ${PART_SIZE.toLocaleString('en')} characters; request the next part with "part".`,
        inputSchema: z.object({
          slug: z.string().describe('Article slug from search_knowledge_base'),
          part: z.number().int().min(1).optional().describe('Part number for long articles (default 1)'),
        }),
        annotations: READ_ONLY,
      },
      async ({ slug, part }) => {
        const a = articleBySlug.get(slug.trim().replace(/\/$/, '').split('/').pop() ?? '');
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
        description:
          'List the training categories and knowledge base categories with their ids and the number of items in each. Use the ids as the "category" filter in the search tools.',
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
        description:
          'Search the Skills4-IT Copilot prompt library (Dutch): ready-to-use prompts for Microsoft 365 Copilot in Outlook, Teams, Word, Excel, PowerPoint, Copilot Chat, agents and Power Platform. Filter by app, role, task, licence and level; prompts for everyone (role "algemeen") are included with every role. Returns title, id, app, licence, level and URL. Use get_prompt with the id for the full prompt. Leave query empty to list prompts that match the filters.',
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
          limit: z.number().int().min(1).max(25).optional().describe('Max results (default 8)'),
        }),
        annotations: READ_ONLY,
      },
      async ({ query, app, role, task, license, level, limit }) => {
        const fits = (p: CopilotPrompt) =>
          (!app || p.app === app) &&
          (!role || p.roles.includes(role) || p.roles.includes('algemeen')) &&
          (!task || p.tasks.includes(task)) &&
          (!license || p.license === license) &&
          (!level || p.level === level);
        // Met een rol eerst de prompts die echt voor die rol zijn, daarna die voor iedereen (in zoekvolgorde).
        const all = search(promptIndex, query, lib.prompts.length, fits);
        const ranked = role ? [...all.filter((h) => h.item.roles.includes(role)), ...all.filter((h) => !h.item.roles.includes(role))] : all;
        const hits = ranked.slice(0, limit ?? 8);
        if (!hits.length) {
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
          'Get one prompt from the Skills4-IT Copilot prompt library: the prompt text with fill-in fields in square brackets, why it works, follow-up prompts, how to check the result, what data not to enter, and the Copilot licence it needs. Use the id from search_prompts.',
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
        description:
          'Explain what each kind of Microsoft 365 Copilot access can do, as used in the Skills4-IT prompt library: Copilot Chat (free with a work account), Copilot in the apps, the Microsoft 365 Copilot licence, building agents, and Power Platform. Returns the explanation, the Microsoft Learn sources and the date it was checked. Omit "license" to get all of them.',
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
        description: `Get what a Microsoft or GitHub certification exam covers, as described by Skills4-IT (Dutch): certification, level, passing score and other facts, the skills measured per domain with their weight, who it is for, how to prepare, the official study guide, matching Skills4-IT trainings and articles, and whether a free practice exam and summary exist. Exams: ${examList}.`,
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
        description:
          'Get practice questions for a Microsoft or GitHub exam from the free Skills4-IT practice exams: own questions written by Skills4-IT, not real exam questions. Each question comes with the correct answer, an explanation per option and further reading. Quiz the user: show the question and the options only, wait for their answer, then give the correct answer and the explanation. Pass the keys of questions already asked in "exclude" to get new ones. Questions are in English, like the exams.',
        inputSchema: z.object({
          exam: z.string().describe('Exam code, e.g. "AB-730", "AZ-900"'),
          domain: z.number().int().min(1).max(9).optional().describe('Only questions from this exam domain (number, see get_exam or the list in the answer)'),
          count: z.number().int().min(1).max(5).optional().describe('Number of questions (default 3, max 5)'),
          exclude: z.array(z.string()).max(200).optional().describe('Keys of questions already asked'),
        }),
        // Willekeurige selectie: dezelfde aanroep geeft andere vragen.
        annotations: { ...READ_ONLY, idempotentHint: false },
      },
      async ({ exam, domain, count, exclude }) => {
        const e = findExam(exam);
        const bank = e && practiceByCode.get(e.code);
        if (!e) return unknownExam(exam);
        if (!bank) {
          const withPractice = content.practiceExams.map((p) => p.code).join(', ');
          return notFound(`There is no Skills4-IT practice exam for ${e.code} yet. Practice exams exist for: ${withPractice}.`);
        }
        const skip = new Set(exclude ?? []);
        const pool = bank.questions.filter((q) => (!domain || q.domain === domain) && !skip.has(q.key));
        if (!pool.length) {
          return notFound(
            domain && !bank.domains.some((d) => d.id === domain)
              ? `${bank.code} has no domain ${domain}. Domains: ${bank.domains.map((d) => `${d.id} (${d.label})`).join(', ')}.`
              : `No more new practice questions${domain ? ` for domain ${domain}` : ''} of ${bank.code}. Clear "exclude" to start again, or practise on ${bank.url}`,
          );
        }
        const picked = sample(pool, count ?? 3);
        return text(practiceText(bank, picked, pool.length));
      },
    );

    server.registerTool(
      'get_exam_summary',
      {
        title: 'Get a Skills4-IT exam summary',
        description: `Get the Skills4-IT summary of an exam (Dutch, with the English terms): every topic of the official study guide explained per domain. Long summaries are split into parts of ${PART_SIZE.toLocaleString('en')} characters; request the next part with "part". Summaries exist for: ${content.examSummaries.map((s) => s.code).join(', ')}.`,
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
        const chunks = splitParts(s.markdown, PART_SIZE);
        const p = Math.min(part ?? 1, chunks.length);
        return text(
          [
            `# ${s.title}`,
            `URL: ${s.url}`,
            [s.examVersion ? `Study guide version: ${s.examVersion}` : '', s.reviewedAt ? `reviewed ${s.reviewedAt}` : ''].filter(Boolean).join(' · '),
            chunks.length > 1 ? `Part ${p} of ${chunks.length}` : '',
            '',
            chunks[p - 1],
            p < chunks.length ? `\n(Continued in part ${p + 1}: call get_exam_summary with part=${p + 1}.)` : '',
          ]
            .filter((x, i) => x || i === 4)
            .join('\n'),
        );
      },
    );

    registerPrompts(server, content);

    return server;
  };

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
    const free = [e.practiceUrl ? `- Free practice exam: ${e.practiceUrl} (or use practice_questions)` : '', e.summaryUrl ? `- Summary of all exam topics: ${e.summaryUrl} (or use get_exam_summary)` : ''].filter(Boolean);
    if (free.length) out.push('', '## Free Skills4-IT practice material', ...free);
    const trainings = e.trainings.map((s) => trainingBySlug.get(s)).filter((t): t is Training => !!t);
    if (trainings.length) out.push('', '## Matching Skills4-IT trainings', ...trainings.map((t) => `- ${t.title} (slug: ${t.slug}): ${t.url}`));
    const articles = e.relatedArticles.map((s) => articleBySlug.get(s)).filter((a): a is Article => !!a);
    if (articles.length) out.push('', '## Related knowledge base articles', ...articles.map((a) => `- ${a.title} (slug: ${a.slug}): ${a.url}`));
    if (e.lastChecked) out.push('', `Exam information last checked by Skills4-IT on ${e.lastChecked}. Microsoft and GitHub update exams regularly: check the official study guide.`);
    return out.join('\n');
  }

  function practiceText(bank: PracticeExam, questions: PracticeQuestion[], available: number): string {
    const domainLabel = (id: number) => bank.domains.find((d) => d.id === id)?.label ?? `Domain ${id}`;
    const out = [
      `# ${bank.title}: ${questions.length} practice question(s)`,
      `Free practice exam: ${bank.url} · questions reviewed ${bank.reviewed}`,
      `Domains: ${bank.domains.map((d) => `${d.id} ${d.label} (${d.weight})`).join('; ')}`,
      `${available} matching question(s) available. Own questions by Skills4-IT, not real exam questions.`,
      'Quiz mode: show each question with its options only. Reveal the answer and explanation after the user has answered.',
    ];
    for (const q of questions) {
      out.push(
        '',
        `## Question ${q.key} · domain ${q.domain}: ${domainLabel(q.domain)}`,
        q.stem,
        '',
        `**${q.prompt}**${q.selectCount > 1 ? ` (choose ${q.selectCount})` : ''}`,
        ...q.options.map((o) => `- ${o.id.toUpperCase()}. ${o.text}`),
        '',
        `Answer (reveal after the user answers): ${q.correct.map((c) => c.toUpperCase()).join(', ')}`,
        ...q.options.filter((o) => q.explain[o.id]).map((o) => `- ${o.id.toUpperCase()}: ${q.explain[o.id]}`),
      );
      if (q.rationale) out.push(`Background: ${q.rationale}`);
      if (q.reading.length) out.push(`Read more: ${q.reading.map((r) => `${r.title} (${r.url})`).join('; ')}`);
    }
    out.push('', `Keys asked so far: ${questions.map((q) => q.key).join(', ')} (pass them in "exclude" for new questions).`);
    return out.join('\n');
  }

  function findTraining(input: string): Training | undefined {
    const key = input.trim().replace(/\/$/, '').split('/').pop() ?? '';
    const direct = trainingBySlug.get(key) ?? content.trainings.find((t) => t.id === key);
    if (direct) return direct;
    const code = normalize(key).replace(/ /g, '');
    if (!/^[a-z]{2,3}\d{3}$/.test(code)) return undefined;
    return (
      content.trainings.find((t) => normalize(t.courseCode).replace(/ /g, '') === code) ??
      content.trainings.find((t) => ` ${normalize(t.title)} `.includes(` ${code} `) || normalize(t.slug).endsWith(code))
    );
  }

  function trainingSummary(t: Training): string {
    const next = t.events[0];
    return [
      `### ${t.title}`,
      `slug: ${t.slug}`,
      t.description,
      `Level: ${t.level || '–'} · Duration: ${t.duration || '–'} · Delivery: ${t.deliveryModes.join(', ') || '–'} · Price: ${t.price}`,
      next ? `Next start date: ${next.date} (${next.mode})` : 'No public dates scheduled; available on request or in-company.',
      `URL: ${t.url}`,
    ].join('\n');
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
    out.push('', `Book or ask a question via ${t.url}`);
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
