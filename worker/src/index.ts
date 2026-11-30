import { createMcpHandler } from 'agents/mcp/server';
import rawContent from './generated/content.json';
import { record, TOOLS } from './metrics.ts';
import { createServerFactory, ICON_URL, INSTRUCTIONS, SERVER_INFO } from './server.ts';
import type { Content } from './types.ts';
// Gebouwd door npm run build:widgets (zie widgets/).
import practiceWidget from '../widgets/dist/oefenvraag/index.html';
import skillCheckWidget from '../widgets/dist/skill-check/index.html';

type Env = { TOOL_CALLS?: AnalyticsEngineDataset };

const content = rawContent as unknown as Content;
// Openbaar adres: www.skills4-it.nl/mcp stuurt via mcp.php door naar deze Worker.
const PUBLIC_URL = 'https://www.skills4-it.nl/mcp';
const factory = createServerFactory(content, { practice: practiceWidget, skillCheck: skillCheckWidget });

function metadata() {
  return {
    name: SERVER_INFO.name,
    title: 'Skills4-IT',
    icon: ICON_URL,
    version: SERVER_INFO.version,
    description:
      'Official Skills4-IT MCP server. Search and cite Skills4-IT trainings (programme, price, dates), the Skills4-IT knowledge base (kennisbank) about Microsoft 365, Copilot, AI, Azure and Power Platform, ready-to-use Microsoft 365 Copilot prompts with the licence each one needs, and Microsoft and GitHub exam information with free practice questions and a Skills Check that ends with a score profile per exam domain. Content is in Dutch.',
    instructions: INSTRUCTIONS,
    website: content.siteUrl,
    documentation: `${content.siteUrl}/mcp-server/`,
    privacyPolicy: `${content.siteUrl}/privacy.html#mcp-server`,
    support: 'info@skills4-it.nl',
    transport: 'http',
    tools: TOOLS,
    corpus: {
      trainings: content.trainings.length,
      articles: content.articles.length,
      updated: content.generatedAt,
    },
    configuration: { type: 'http', url: PUBLIC_URL },
  };
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*' },
  });

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname === '/mcp') {
      // Een browser of curl zonder MCP-headers krijgt de beschrijving van de server te zien.
      const accept = request.headers.get('accept') ?? '';
      if (request.method === 'GET' && !accept.includes('text/event-stream')) return json(metadata());
      // Gewone JSON-antwoorden in plaats van SSE: de server stuurt geen meldingen en de
      // doorgifte via PHP op de website hoeft zo niets te streamen.
      // Tellen gebeurt op een kopie van het verzoek en na het antwoord (zie metrics.ts).
      ctx.waitUntil(record(request.clone(), env.TOOL_CALLS));
      return createMcpHandler(factory, { route: '/mcp', responseMode: 'json' })(request, env, ctx);
    }

    if (url.pathname === '/' && request.method === 'GET') return json(metadata());
    if (url.pathname === '/health') return json({ ok: true, updated: content.generatedAt });

    return json({ error: 'Not found. The MCP endpoint is /mcp.' }, 404);
  },
} satisfies ExportedHandler<Env>;
