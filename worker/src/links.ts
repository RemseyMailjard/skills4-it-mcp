// Zet campagneparameters op elke link naar de website die een tool teruggeeft, zodat bezoeken via
// een AI-assistent in GA4 te zien zijn (bron "ai-assistant", medium "mcp"). De server werkt zonder sessie,
// dus per verzoek is niet betrouwbaar te zien welke app vraagt; dat staat in de tellingen (metrics.ts).
// De inhoud zelf blijft zonder parameters.

export const UTM = { utm_source: 'ai-assistant', utm_medium: 'mcp' };

const SITE_LINK = /https:\/\/www\.skills4-it\.nl(?:\/[^\s)\]>"'<`]*)?/g;
// Leestekens direct na een kale URL horen bij de zin, niet bij de link.
const TRAILING = /[.,;:!?]+$/;

export function withUtm(href: string): string {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return href;
  }
  // Een link die al een campagne heeft, houdt die.
  if (url.searchParams.has('utm_source')) return href;
  for (const [k, v] of Object.entries(UTM)) url.searchParams.set(k, v);
  return url.toString();
}

/**
 * Zelfde campagne voor de gestructureerde uitvoer (structuredContent) die de widgets tonen: elke tekst in het
 * object krijgt tagLinks, zodat ook een klik op een knop in een widget in GA4 als ai-assistant / mcp telt.
 */
export function tagDeep<T>(value: T): T {
  if (typeof value === 'string') return tagLinks(value) as T;
  if (Array.isArray(value)) return value.map((v) => tagDeep(v)) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, tagDeep(v)])) as T;
  }
  return value;
}

export function tagLinks(text: string): string {
  return text.replace(SITE_LINK, (match) => {
    const tail = match.match(TRAILING)?.[0] ?? '';
    const href = tail ? match.slice(0, -tail.length) : match;
    return withUtm(href) + tail;
  });
}
