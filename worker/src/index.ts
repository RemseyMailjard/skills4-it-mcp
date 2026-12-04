import { createMcpHandler } from 'agents/mcp/server';
import rawContent from './generated/content.json';
import { metadata } from './metadata.ts';
import { record, recordEmpty } from './metrics.ts';
import { createServerFactory } from './server.ts';
import type { Content } from './types.ts';
// Gebouwd door npm run build:widgets (zie widgets/).
import practiceWidget from '../widgets/dist/oefenvraag/index.html';
import skillCheckWidget from '../widgets/dist/skill-check/index.html';

// PUBLIC_BASE_URL staat in wrangler.jsonc: het officiële adres, zonder /mcp (zie metadata.ts).
type Env = { TOOL_CALLS?: AnalyticsEngineDataset; PUBLIC_BASE_URL?: string };

const content = rawContent as unknown as Content;
const factory = createServerFactory(content, { practice: practiceWidget, skillCheck: skillCheckWidget });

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
      if (request.method === 'GET' && !accept.includes('text/event-stream')) return json(metadata(content, env.PUBLIC_BASE_URL));
      // responseMode 'json' geldt alleen voor protocolversie 2026-07-28: dan een gewoon JSON-antwoord.
      // Clients op 2025-xx krijgen één SSE-bericht. De server stuurt geen tussentijdse meldingen,
      // dus mcp.php kan dat antwoord in zijn geheel doorgeven.
      // Tellen gebeurt op een kopie van het verzoek en na het antwoord (zie metrics.ts).
      ctx.waitUntil(record(request.clone(), env.TOOL_CALLS));
      // Een zoektool die niets vindt, meldt dat; geteld wordt alleen de naam van de tool.
      const server = () => factory({ empty: (tool) => recordEmpty(tool, env.TOOL_CALLS) });
      return createMcpHandler(server, { route: '/mcp', responseMode: 'json' })(request, env, ctx);
    }

    if (url.pathname === '/' && request.method === 'GET') return json(metadata(content, env.PUBLIC_BASE_URL));
    if (url.pathname === '/health') return json({ ok: true, updated: content.generatedAt });

    return json({ error: 'Not found. The MCP endpoint is /mcp.' }, 404);
  },
} satisfies ExportedHandler<Env>;
