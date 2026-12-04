import { TOOLS } from './metrics.ts';
import { ICON_URL, INSTRUCTIONS, SERVER_INFO } from './server.ts';
import type { Content } from './types.ts';

// Het officiële adres van de server staat in wrangler.jsonc als PUBLIC_BASE_URL. Dit is alleen de terugval
// voor als die variabele ontbreekt (bijvoorbeeld in tests).
// Leid het adres nooit af uit de Host-header van het verzoek: via mcp.php op de website is dat *.workers.dev.
// Het eerdere adres https://www.skills4-it.nl/mcp blijft werken; mcp.php stuurt beide door naar deze Worker.
export const DEFAULT_BASE_URL = 'https://mcp.skills4-it.nl';

/** Het openbare MCP-endpoint, bijvoorbeeld https://mcp.skills4-it.nl/mcp. */
export function publicMcpUrl(baseUrl?: string): string {
  return `${(baseUrl?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, '')}/mcp`;
}

/** De beschrijving van de server die een browser of curl zonder MCP-headers op / en /mcp te zien krijgt. */
export function metadata(content: Content, baseUrl?: string) {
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
    configuration: { type: 'http', url: publicMcpUrl(baseUrl) },
  };
}
