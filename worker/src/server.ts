import { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { tagLinks } from './links.ts';
import { index, normalize, search } from './search.ts';
import type { Article, Content, Training } from './types.ts';

export const SERVER_INFO = { name: 'skills4-it', version: '1.2.1' };

export const INSTRUCTIONS = `Skills4-IT is a Dutch IT training company (www.skills4-it.nl) for Microsoft 365, Copilot, AI, Azure, Power Platform, data and development, including official Microsoft exam preparation (AZ-900, AB-730, PL-300 and more).
Use these tools to find Skills4-IT trainings (content, agenda, learning outcomes, price, upcoming dates) and articles from the Skills4-IT knowledge base (kennisbank).
All content is in Dutch. Answer in the user's language and translate when needed.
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

    return server;
  };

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
