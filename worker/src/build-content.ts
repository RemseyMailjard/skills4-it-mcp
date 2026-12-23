// Zet de ruwe JSON van de website om naar een compacte vorm voor de MCP-server.
// Draait in het sync-script (Node), niet in de Worker.

import type {
  Article,
  Category,
  Content,
  CopilotPrompt,
  ExamInfo,
  ExamSummary,
  LearningOption,
  LearningPaths,
  LearningRoute,
  Option,
  PracticeExam,
  PromptLibrary,
  Training,
  TrainingEvent,
} from './types.ts';

type Raw = {
  trainingen: any;
  artikelen: any;
  kennisbankIndex: any;
  promptbibliotheek: any;
  promptbibliotheekPrompts: any;
  examens: any;
  githubExamens: any;
  oefenexamens: any;
  samenvattingen: any;
  // Per slug: oefenexamens/<slug>/vragen.json en data/samenvattingen/<slug>.json.
  oefenvragen: Record<string, any>;
  samenvattingInhoud: Record<string, any>;
  // data/leerpad.json; optioneel, zodat een oude sync zonder dit bestand blijft werken.
  leerpad?: any;
  // data/winkel.json, voor de voucherlinks; optioneel om dezelfde reden.
  winkel?: any;
};

type Options = { siteUrl: string; today: string };

// Blokken die alleen interactie of opmaak op de site zijn en geen leesbare inhoud hebben.
const SKIP_BLOCKS = new Set([
  'guide-actions',
  'tipfilter',
  'ai-geletterdheid',
  'cluster',
  'tool',
  'contextual-cta',
  'schema',
  'image',
]);

export function buildContent(raw: Raw, { siteUrl, today }: Options): Content {
  const trainingCategories: Category[] = (raw.trainingen.categories ?? []).map((c: any) => ({
    id: c.id,
    name: c.name,
    description: c.description ?? '',
  }));

  const trainingTitles = new Map<string, string>();
  for (const t of raw.trainingen.trainings ?? []) trainingTitles.set(t.slug, t.title);

  const trainings: Training[] = (raw.trainingen.trainings ?? [])
    .filter((t: any) => t.status === 'published')
    .map((t: any) => toTraining(t, siteUrl, today, trainingCategories));

  const indexUrls = new Map<string, string>();
  for (const a of raw.kennisbankIndex.articles ?? []) if (a.url) indexUrls.set(a.slug, a.url);

  const articleCategories: Category[] = Object.values(raw.artikelen.categories ?? {}).map((c: any) => ({
    id: c.id,
    name: c.name,
    description: c.description ?? '',
  }));

  const articles: Article[] = (raw.artikelen.articles ?? [])
    .filter((a: any) => !a.publishedDate || a.publishedDate <= today)
    .map((a: any) => {
      const url = indexUrls.get(a.slug) ?? `${siteUrl}/kennisbank/${a.slug}/`;
      return {
        slug: a.slug,
        title: a.title,
        excerpt: a.excerpt ?? '',
        category: a.category ?? '',
        tags: a.tags ?? [],
        publishedDate: a.publishedDate ?? '',
        modifiedDate: a.modifiedDate ?? a.publishedDate ?? '',
        readTime: a.readTime ?? '',
        author: a.author?.name ?? '',
        url,
        pdfUrl: a.pdf ? `${siteUrl}/gidsen/${a.slug}.pdf` : undefined,
        relatedTrainings: [] as string[],
        markdown: articleMarkdown(a.content, url, siteUrl),
      };
    });

  // Koppel trainingen aan artikelen in beide richtingen.
  const articleBySlug = new Map(articles.map((a) => [a.slug, a]));
  for (const t of trainings) {
    for (const slug of t.relatedArticles) {
      const a = articleBySlug.get(slug);
      if (a && !a.relatedTrainings.includes(t.slug)) a.relatedTrainings.push(t.slug);
    }
  }
  for (const a of raw.kennisbankIndex.articles ?? []) {
    const art = articleBySlug.get(a.slug);
    if (!art) continue;
    for (const id of a.trainings ?? []) {
      const t = trainings.find((x) => x.slug === id || x.id === id);
      if (t && !art.relatedTrainings.includes(t.slug)) art.relatedTrainings.push(t.slug);
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    siteUrl,
    trainingCategories,
    articleCategories,
    trainings,
    articles,
    promptLibrary: toPromptLibrary(raw.promptbibliotheek, raw.promptbibliotheekPrompts, siteUrl),
    ...toExams(raw, siteUrl, trainings, indexUrls),
    ...(raw.leerpad ? { learningPaths: toLearningPaths(raw.leerpad, siteUrl, trainings) } : {}),
  };
}

// De vragen van de leerpadplanner die learning_path als parameter gebruikt (zie learningpath.ts).
export const LEARNING_QUESTIONS = ['voor', 'rol', 'onderwerp', 'doel', 'niveau', 'lesvorm', 'wanneer'];

// Leerpadplanner: dezelfde vragen en routes als /leerpad-op-maat/. Trainings-id's worden slugs; een stap
// met een training die niet (meer) gepubliceerd is, valt weg, net als een route met minder dan twee stappen.
function toLearningPaths(raw: any, siteUrl: string, trainings: Training[]): LearningPaths {
  const slugOf = (id: string | undefined) => (id ? trainings.find((t) => t.id === id || t.slug === id)?.slug : undefined);
  const questions = (raw.questions ?? []).map((q: any) => ({
    id: q.id,
    text: q.text ?? '',
    teamText: q.teamText ?? q.text ?? '',
    options: (q.options ?? []).map((o: any) => {
      const option: LearningOption = { id: o.id, label: o.label ?? o.id, text: o.text ?? '', reason: o.reason ?? '', scores: o.scores ?? {} };
      for (const key of ['audience', 'onlyFor', 'level', 'withinDays', 'budget', 'certificate'] as const) if (o[key] !== undefined) (option as any)[key] = o[key];
      if ('mode' in o) option.mode = o.mode;
      return option;
    }),
  }));
  const missing = LEARNING_QUESTIONS.filter((id) => !questions.some((q: any) => q.id === id));
  if (missing.length) throw new Error(`leerpad.json: vragen ontbreken: ${missing.join(', ')}`);

  const routes: LearningRoute[] = (raw.routes ?? [])
    .map((r: any) => ({
      id: r.id,
      title: r.title ?? r.id,
      summary: r.summary ?? '',
      steps: (r.steps ?? []).flatMap((s: any) => {
        const trainingSlug = slugOf(s.trainingId);
        if (!trainingSlug) return [];
        const elearningSlug = slugOf(s.elearning);
        return [{ trainingSlug, stage: s.stage, why: s.why ?? '', ...(elearningSlug ? { elearningSlug, elearningWhy: s.elearningWhy ?? '' } : {}) }];
      }),
    }))
    .filter((r: LearningRoute) => r.steps.length >= 2);

  return { url: `${siteUrl}/${raw.slug ?? 'leerpad-op-maat'}/`, disclaimer: raw.disclaimer ?? '', questions, routes };
}

// Sync: welke extra bestanden per oefenexamen en samenvatting nodig zijn (alleen gepubliceerde).
export const livePracticeSlugs = (oefenexamens: any): string[] =>
  (oefenexamens.exams ?? []).filter((x: any) => x.status === 'live').map((x: any) => x.slug);
export const publishedSummarySlugs = (samenvattingen: any): string[] =>
  (samenvattingen.summaries ?? []).filter((s: any) => s.status === 'published').map((s: any) => s.slug);

const codeKey = (code: string) => String(code).toUpperCase().replace(/\s+/g, '');
// Een examen dat zijn gegevens in het oefenexamen heeft (examInfo, zoals ITIL 4 Foundation) heeft een naam in
// plaats van een code; die blijft leesbaar.
const practiceCode = (info: any) => (info.examInfo ? String(info.code) : codeKey(info.code));

/**
 * Examens met een eigen bestelpagina voor de voucher, met dezelfde regel als de site (src/templates/winkelwagen.mjs):
 * een product van type "exam" met een prijs, en online betalen staat aan (onlinePayment.apiBase). Zonder online
 * betalen blijft de winkelwagen de route, en dan verwijzen we naar de examenpagina.
 */
export function voucherCheckouts(winkel: any, siteUrl: string): Map<string, { url: string; price: number }> {
  const out = new Map<string, { url: string; price: number }>();
  if (!winkel?.onlinePayment?.apiBase) return out;
  for (const p of winkel.products ?? []) {
    if (p.type !== 'exam' || !p.exam || typeof p.price !== 'number') continue;
    out.set(codeKey(p.exam), { url: `${siteUrl}/checkout/examenvoucher/${String(p.exam).toLowerCase()}/`, price: p.price });
  }
  return out;
}

function toExams(raw: Raw, siteUrl: string, trainings: Training[], articleUrls: Map<string, string>) {
  const practiceHub = raw.oefenexamens.hub.slug;
  const practiceExams: PracticeExam[] = livePracticeSlugs(raw.oefenexamens)
    .filter((slug) => raw.oefenvragen[slug])
    .map((slug) => {
      const bank = raw.oefenvragen[slug];
      const info = raw.oefenexamens.exams.find((x: any) => x.slug === slug);
      return {
        code: practiceCode(info),
        title: bank.title ?? `${info.code} oefenexamen`,
        url: `${siteUrl}/${practiceHub}/${slug}/`,
        reviewed: bank.reviewed ?? info.lastReviewed ?? '',
        domains: (bank.domains ?? []).map((d: any) => ({ id: Number(d.id), label: d.label ?? d.name, weight: d.weight ?? '' })),
        questions: (bank.questions ?? []).map((q: any) => ({
          key: q.key,
          domain: Number(q.domain),
          stem: q.stem ?? '',
          prompt: q.prompt ?? '',
          selectCount: q.selectCount ?? 1,
          options: (q.options ?? []).map((o: any) => ({ id: o.id, text: o.text })),
          correct: q.correct ?? [],
          explain: q.explain ?? {},
          rationale: q.rationale ?? '',
          reading: (q.reading ?? []).map((r: any) => ({ title: r.title, url: r.url })),
        })),
        ...(info.questionLang === 'nl' ? { questionLang: 'nl' as const } : {}),
        ...(info.skillCheck === false ? { noCheckPage: true } : {}),
      };
    });

  const summaryHub = raw.samenvattingen.hub.slug;
  const examSummaries: ExamSummary[] = (raw.samenvattingen.summaries ?? [])
    .filter((s: any) => s.status === 'published' && raw.samenvattingInhoud[s.slug])
    .map((s: any) => {
      const url = `${siteUrl}/${summaryHub}/${s.slug}/`;
      return {
        code: codeKey(s.code),
        title: s.h1 ?? s.title,
        url,
        examVersion: s.examVersion ?? '',
        reviewedAt: s.reviewedAt ?? '',
        markdown: articleMarkdown(raw.samenvattingInhoud[s.slug].content, url, siteUrl),
      };
    });

  const practiceByCode = new Map(practiceExams.map((p) => [p.code, p.url]));
  const summaryByCode = new Map(examSummaries.map((s) => [s.code, s.url]));
  const trainingSlug = (id: string) => trainings.find((t) => t.id === id || t.slug === id)?.slug;
  const vouchers = voucherCheckouts(raw.winkel, siteUrl);

  const exams: ExamInfo[] = [];
  for (const [data, provider] of [
    [raw.examens, 'Microsoft'],
    [raw.githubExamens, 'GitHub'],
  ] as const) {
    const hub = data.hub.slug;
    // Zoals op de site: een examen met status "concept" heeft nog geen pagina.
    for (const e of (data.exams ?? []).filter((x: any) => x.status !== 'concept')) {
      const code = codeKey(e.code);
      exams.push({
        code,
        name: e.name ?? '',
        certification: e.certification ?? '',
        provider: data.hub.provider ?? provider,
        level: e.level ?? '',
        skillsDate: e.skillsDate ?? '',
        lastChecked: e.lastChecked ?? '',
        intro: e.intro ?? '',
        about: e.about ?? [],
        facts: (e.facts ?? []).map((f: any) => [String(f[0]), String(f[1])] as [string, string]),
        domains: (e.domains ?? []).map((d: any) => ({ name: d.name ?? '', weight: d.weight ?? '', summary: d.summary ?? '' })),
        audience: e.audience ?? [],
        preparation: (e.preparation ?? []).map((p: any) => ({
          title: p.title ?? '',
          text: p.text ?? '',
          url: p.href ?? (p.article ? articleUrls.get(p.article) ?? `${siteUrl}/kennisbank/${p.article}/` : ''),
        })),
        studyGuideUrl: e.studyGuideUrl ?? '',
        certificationUrl: e.certificationUrl ?? '',
        trainings: (e.trainingIds ?? []).map(trainingSlug).filter(Boolean) as string[],
        relatedArticles: e.relatedArticles ?? [],
        url: `${siteUrl}/${hub}/${e.slug}/`,
        ...(practiceByCode.has(code) ? { practiceUrl: practiceByCode.get(code) } : {}),
        ...(summaryByCode.has(code) ? { summaryUrl: summaryByCode.get(code) } : {}),
        ...(vouchers.has(code) ? { voucherUrl: vouchers.get(code)!.url, voucherPrice: vouchers.get(code)!.price } : {}),
      });
    }
  }
  // Oefenexamens zonder examenpagina op de site (ITIL 4 Foundation van PeopleCert): de examengegevens staan bij het
  // oefenexamen zelf (examInfo). Zonder deze stap kent geen enkele examentool ze.
  for (const p of (raw.oefenexamens.exams ?? []).filter((x: any) => x.examInfo && practiceByCode.has(practiceCode(x)))) {
    const code = practiceCode(p);
    if (exams.some((e) => e.code === code)) continue;
    const info = p.examInfo;
    const words = code.split(/\s+/);
    exams.push({
      code,
      name: info.name ?? code,
      certification: info.certification ?? '',
      provider: info.provider ?? '',
      level: info.level ?? '',
      skillsDate: '',
      lastChecked: p.lastReviewed ?? '',
      intro: '',
      about: (p.content ?? []).map((c: any) => [`**${c.title}**`, ...(c.paragraphs ?? [])].join('\n\n')),
      facts: [],
      domains: (info.domains ?? []).map((d: any) => ({ name: d.name ?? '', weight: d.weight ?? '', summary: d.summary ?? '' })),
      audience: [],
      preparation: [],
      studyGuideUrl: info.studyGuideUrl ?? '',
      certificationUrl: info.certificationUrl ?? '',
      trainings: [],
      relatedArticles: p.relatedArticles ?? [],
      url: practiceByCode.get(code)!,
      practiceUrl: practiceByCode.get(code)!,
      practiceOnly: true,
      aliases: words.map((_, i) => words.slice(0, i + 1).join(' ')),
    });
  }
  return { exams, practiceExams, examSummaries };
}

// Invulvelden: {{Label|voorbeeld}} wordt [Label, bijv. voorbeeld], {{Label}} wordt [Label].
export function fillIns(text: string): string {
  return text.replace(/\{\{([^|}]+)(?:\|([^}]*))?\}\}/g, (_, label: string, example?: string) =>
    example ? `[${label.trim()}, bijv. ${example.trim()}]` : `[${label.trim()}]`,
  );
}

const options = (list: any): Option[] => (list ?? []).map((o: any) => ({ id: o.id, label: o.label }));

export function toPromptLibrary(config: any, raw: any, siteUrl: string): PromptLibrary {
  const url = `${siteUrl}/${String(config.slug).replace(/^\/|\/$/g, '')}/`;
  const prompts: CopilotPrompt[] = (raw.prompts ?? []).map((p: any) => ({
    id: p.id,
    title: p.title,
    app: p.app,
    license: p.license,
    level: p.level,
    tasks: p.tasks ?? [],
    roles: p.roles ?? [],
    sectors: p.sectors ?? [],
    prompt: fillIns(p.prompt),
    why: p.why ?? '',
    followUps: (p.followUps ?? []).map(fillIns),
    check: p.check ?? '',
    ...(p.data ? { data: p.data } : {}),
    ...(p.note ? { note: p.note } : {}),
    url: `${url}#prompt/${p.id}`,
  }));
  return {
    url,
    checkedDate: config.checkedDate ?? '',
    apps: options(config.apps),
    roles: options(config.roles),
    sectors: options(config.sectors),
    tasks: options(config.tasks),
    levels: options(config.levels),
    licenses: Object.entries(config.licenses ?? {}).map(([id, l]: [string, any]) => ({ id, label: l.label, text: l.text })),
    licenseSources: (config.licenseSources ?? []).map((s: any) => ({ label: s.label, href: s.href })),
    prompts,
  };
}

function toTraining(t: any, siteUrl: string, today: string, cats: Category[]): Training {
  const url = `${siteUrl}/trainingen/${t.slug}/`;
  const events: TrainingEvent[] = (t.scheduledEvents ?? [])
    .filter((e: any) => e.date >= today && e.status !== 'cancelled' && e.status !== 'geannuleerd')
    .sort((a: any, b: any) => a.date.localeCompare(b.date))
    .map((e: any) => ({
      date: e.date,
      mode: e.mode ?? '',
      startTime: e.startTime ?? '',
      endTime: e.endTime ?? '',
      status: e.status ?? '',
    }));

  return {
    id: t.id,
    slug: t.slug,
    title: t.title,
    shortTitle: t.shortTitle ?? '',
    description: t.description ?? '',
    longDescription: t.longDescription ?? '',
    category: t.category,
    categoryName: cats.find((c) => c.id === t.category)?.name ?? t.category,
    extraCategories: t.extraCategories ?? [],
    topic: t.topic ?? '',
    level: t.level ?? '',
    duration: t.duration ?? '',
    deliveryModes: t.deliveryModes ?? [],
    price: priceText(t),
    courseCode: t.courseCode ?? '',
    certification: typeof t.certification === 'string' ? t.certification : t.certification?.name ?? '',
    targetAudience: t.targetAudience ?? '',
    prerequisites: t.prerequisites ?? '',
    learningOutcomes: t.learningOutcomes ?? [],
    topics: t.topics ?? [],
    agenda: (t.agenda ?? []).map((a: any) => ({
      time: a.time ?? '',
      topic: a.topic ?? '',
      description: a.description ?? '',
    })),
    modules: (t.contentSections ?? []).map((s: any) => ({
      title: s.title ?? '',
      intro: s.intro ?? '',
      items: s.items ?? [],
      example: s.example ?? '',
    })),
    materials: t.materials ?? [],
    faq: (t.faq ?? []).map((f: any) => ({ question: f.question, answer: f.answer })),
    events,
    relatedArticles: t.relatedArticles ?? [],
    url,
  };
}

function priceText(t: any): string {
  if (t.priceLabel) return t.priceNote ? `${t.priceLabel} (${t.priceNote})` : t.priceLabel;
  if (typeof t.price !== 'number') return 'Prijs op aanvraag';
  if (t.price === 0) return 'Gratis';
  const euro = new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(
    t.price,
  );
  return `${euro} per deelnemer, ${t.priceIncludesVat ? 'incl.' : 'excl.'} btw`;
}

// ---------- Artikelinhoud naar Markdown ----------

export function articleMarkdown(content: unknown, articleUrl: string, siteUrl: string): string {
  if (typeof content === 'string') return absolutize(htmlToMarkdown(content), articleUrl, siteUrl);
  if (!Array.isArray(content)) return '';
  const out: string[] = [];
  for (const block of content) {
    if (!block || typeof block !== 'object') continue;
    if (block.type === 'gate') {
      out.push(
        `_De rest van dit artikel staat op de website achter een gratis aanmelding: ${articleUrl}_`,
      );
      break;
    }
    const md = blockToMarkdown(block, siteUrl);
    if (md) out.push(md.trim());
  }
  return absolutize(out.filter(Boolean).join('\n\n'), articleUrl, siteUrl);
}

function blockToMarkdown(b: any, siteUrl: string): string {
  if (SKIP_BLOCKS.has(b.type)) return '';
  switch (b.type) {
    case 'intro':
    case 'text':
      return b.text ?? '';
    case 'heading':
      return `${'#'.repeat(Math.min(Math.max(b.level ?? 2, 2), 4))} ${b.text}`;
    case 'quote':
      return `> ${b.text}`;
    case 'list':
      return listMd(b.items, b.ordered);
    case 'box':
    case 'guide':
    case 'cta':
    case 'result': {
      const parts = [b.title || b.name ? `**${b.title ?? b.name}**` : '', b.text ?? b.content ?? '', listMd(b.items)];
      if (b.button?.href) parts.push(`[${b.button.label ?? 'Meer informatie'}](${b.button.href})`);
      return parts.filter(Boolean).join('\n\n');
    }
    case 'gate-end': {
      const links = (b.links ?? []).map((l: any) => `- [${l.label}](${l.href})`).join('\n');
      return [b.title ? `**${b.title}**` : '', b.text ?? '', links].filter(Boolean).join('\n\n');
    }
    case 'table':
      return tableMd(b.headers ?? [], b.rows ?? []);
    case 'code':
      return [b.label ? `**${b.label}**` : '', '```' + (b.language === 'prompt' ? 'text' : b.language ?? ''), b.code ?? '', '```']
        .filter((x, i) => i > 0 || x)
        .join('\n');
    case 'faq':
      return [
        '## Veelgestelde vragen',
        ...(b.items ?? []).map((f: any) => `**${f.question}**\n\n${f.answer}`),
      ].join('\n\n');
    case 'sources':
      return ['**Bronnen**', ...(b.items ?? []).map((s: any) => `- [${s.label}](${s.url})`)].join('\n');
    case 'recall':
      return [`**${b.title ?? 'Controleer jezelf'}**`, ...(b.items ?? []).map((q: any) => `- **${q.question}** ${q.answer}`)].join('\n');
    case 'readmore':
      return [
        b.heading ? `**${b.heading}**` : '',
        b.lead ?? '',
        ...(b.items ?? []).map((i: any) => `- [${i.slug}](${siteUrl}/kennisbank/${i.slug}/): ${i.text ?? ''}`),
      ]
        .filter(Boolean)
        .join('\n');
    case 'video':
      return [
        b.heading ? `**${b.heading}**` : '',
        `${b.title ?? 'Video'}: https://www.youtube.com/watch?v=${b.youtubeId}`,
        b.description ?? '',
      ]
        .filter(Boolean)
        .join('\n\n');
    case 'dialogue':
      return [b.label ? `**${b.label}**` : '', ...(b.items ?? []).map((d: any) => `- **${d.who}:** ${d.text}`)]
        .filter(Boolean)
        .join('\n');
    case 'compare':
      return [
        b.title ? `**${b.title}**` : '',
        b.lead ?? '',
        ...(b.columns ?? []).map(
          (c: any) => `**${c.name}**${c.summary ? ` – ${c.summary}` : ''}\n${listMd(c.points)}`,
        ),
      ]
        .filter(Boolean)
        .join('\n\n');
    case 'connectors':
      return connectorsMd(b);
    case 'prompts':
      return promptsMd(b);
    case 'examples':
      return (b.items ?? [])
        .map((e: any) => [`### ${e.nr ? `${e.nr}. ` : ''}${e.title}`, e.intro ?? e.card ?? ''].filter(Boolean).join('\n\n'))
        .join('\n\n');
    case 'tags':
      return '';
    default:
      return genericText(b);
  }
}

// Wat de connectorenkaarten op de site tonen: per app wat de catalogus van Microsoft noemt.
// `true` is "Ja", `null` is "Niet genoemd" (niet: "kan niet").
const CAPABILITIES: [string, string][] = [
  ['read', 'Lezen'],
  ['create', 'Aanmaken of opslaan'],
  ['modify', 'Wijzigen in de app'],
  ['send', 'Versturen of publiceren'],
];

export function connectorsMd(b: any): string {
  const out: string[] = [];
  if (b.lead) out.push(b.lead);
  const items = (b.items ?? []).map((c: any) => {
    const lines = [`- **${c.app}**${c.search ? ` (zoek op "${c.search}")` : ''}: ${c.description ?? ''}`];
    if (c.can) {
      const caps = CAPABILITIES.filter(([k]) => k in c.can).map(([k, label]) => `${label}: ${c.can[k] === true ? 'Ja' : 'Niet genoemd'}`);
      if (caps.length) lines.push(`  - ${caps.join(' · ')}`);
    }
    if (c.note) lines.push(`  - Let op: ${c.note}`);
    return lines.join('\n');
  });
  if (items.length) out.push(items.join('\n'));
  if (b.notes?.length) out.push(listMd(b.notes));
  if (b.sources?.length) out.push(['**Bronnen**', ...b.sources.map((s: any) => `- [${s.label}](${s.url})`)].join('\n'));
  return out.join('\n\n');
}

// Dezelfde woorden als de labels in de promptbibliotheek (js/prompt-explorer-model.js op de site).
const PROMPT_TYPES: Record<string, string> = {
  lezen: 'Leest en rapporteert (verstuurt en wijzigt niets)',
  concept: 'Maakt concepten (jij beslist wat er wordt verstuurd)',
  akkoord: 'Actie na jouw akkoord (kan na goedkeuring iets aanmaken, publiceren of versturen)',
};

export function promptMeta(p: any): string {
  const parts: string[] = [];
  if (PROMPT_TYPES[p.type]) parts.push(`Type: ${PROMPT_TYPES[p.type]}`);
  if (p.apps?.length) parts.push(`Apps: ${p.apps.join(', ')}`);
  if (p.workflow) parts.push('Gecombineerde workflow');
  if (p.schedule) parts.push('Geschikt om te plannen');
  if (p.outputs?.length) parts.push(`Levert op: ${p.outputs.join(', ')}`);
  return parts.join(' · ');
}

export function promptsMd(b: any): string {
  const out: string[] = [];
  // De tekst zelf staat als los codeblok in het artikel; hier alleen het advies om hem mee te sturen.
  if (b.safety) out.push('_Zet de veiligheidsinstructie uit dit artikel onder elke prompt die je gebruikt._');
  for (const cat of b.categories ?? []) {
    out.push(`### ${cat.title ?? cat.name ?? ''}`.trim());
    for (const p of cat.items ?? cat.prompts ?? []) {
      const title = p.title ?? p.label ?? '';
      const text = p.text ?? p.prompt ?? p.code ?? '';
      const meta = promptMeta(p);
      out.push(
        [title ? `**${p.nr ? `${p.nr}. ` : ''}${title}**` : '', meta ? `_${meta}_` : '', text ? '```text\n' + text + '\n```' : '']
          .filter(Boolean)
          .join('\n'),
      );
    }
  }
  for (const p of b.items ?? []) {
    const text = typeof p === 'string' ? p : p.text ?? p.prompt ?? '';
    if (text) out.push('```text\n' + text + '\n```');
  }
  return out.filter((x) => x && x !== '###').join('\n\n');
}

function genericText(b: any): string {
  const parts: string[] = [];
  if (b.title) parts.push(`**${b.title}**`);
  for (const key of ['lead', 'text', 'content']) if (typeof b[key] === 'string') parts.push(b[key]);
  if (Array.isArray(b.items) && b.items.every((i: unknown) => typeof i === 'string')) parts.push(listMd(b.items));
  return parts.filter(Boolean).join('\n\n');
}

function listMd(items: unknown, ordered = false): string {
  if (!Array.isArray(items)) return '';
  return items
    .map((it, i) => {
      const text = typeof it === 'string' ? it : (it as any)?.text ?? (it as any)?.title ?? '';
      return text ? `${ordered ? `${i + 1}.` : '-'} ${text}` : '';
    })
    .filter(Boolean)
    .join('\n');
}

function tableMd(headers: string[], rows: unknown[][]): string {
  if (!headers.length && !rows.length) return '';
  const cell = (v: unknown) => String(v ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
  const head = headers.length ? headers : (rows[0] ?? []).map(() => '');
  return [
    `| ${head.map(cell).join(' | ')} |`,
    `| ${head.map(() => '---').join(' | ')} |`,
    ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`),
  ].join('\n');
}

export function htmlToMarkdown(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_, l, t) => `\n\n${'#'.repeat(Math.max(2, Number(l)))} ${t}\n\n`)
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, '\n- $1')
    .replace(/<a [^>]*href=["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi, '[$2]($1)')
    .replace(/<(strong|b)>([\s\S]*?)<\/\1>/gi, '**$2**')
    .replace(/<(em|i)>([\s\S]*?)<\/\1>/gi, '_$2_')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|ul|ol|table|tr|section)>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Maakt relatieve links in Markdown absoluut, zodat Claude ze als bron kan tonen.
export function absolutize(md: string, articleUrl: string, siteUrl: string): string {
  return md.replace(/\]\(([^)\s]+)\)/g, (_, href: string) => `](${absoluteHref(href, articleUrl, siteUrl)})`);
}

function absoluteHref(href: string, articleUrl: string, siteUrl: string): string {
  if (/^(https?:|mailto:|tel:)/i.test(href)) return href;
  if (href.startsWith('#')) return articleUrl + href;
  if (href.startsWith('/')) return siteUrl + href;
  // Kennisbanklinks staan als "slug.html" of "slug.html#anker" in de bron.
  const kb = href.match(/^(?:\.\/)?([a-z0-9-]+)\.html(#.*)?$/i);
  if (kb) return `${siteUrl}/kennisbank/${kb[1]}/${kb[2] ?? ''}`;
  // Overige relatieve links zijn in de bron geschreven vanuit de map /kennisbank/.
  try {
    return new URL(href, `${siteUrl}/kennisbank/`).toString();
  } catch {
    return href;
  }
}
