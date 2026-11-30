// Wat een link naar www.skills4-it.nl aanwijst. Een gebruiker plakt een link, of de assistent geeft een
// link uit een eerder antwoord door; die heeft dan onze eigen utm-parameters (links.ts). Querystring en
// anker vallen daarom weg, behalve het anker van een Copilot-prompt (#prompt/<id>).

export type PageKind = 'training' | 'article' | 'exam' | 'practice' | 'summary' | 'prompt';
export type PageRef = { kind: PageKind; key: string } | { kind: 'other'; path: string } | { kind: 'foreign'; host: string };

const SECTIONS: Record<string, PageKind> = {
  trainingen: 'training',
  kennisbank: 'article',
  'microsoft-examens': 'exam',
  'github-examens': 'exam',
  oefenexamens: 'practice',
  samenvattingen: 'summary',
};

// De pagina's die get_page kan lezen, voor de foutmelding bij een andere link.
export const READABLE_PAGES =
  '/trainingen/<slug>/, /kennisbank/<slug>/, /microsoft-examens/<slug>/, /github-examens/<slug>/, /oefenexamens/<exam>/, /samenvattingen/<exam>/ and Copilot prompts (/gratis-tools/copilot-promptbibliotheek/#prompt/<id>)';

export function parsePage(input: string): PageRef {
  const raw = input.trim();
  let url: URL;
  try {
    // Zonder schema ("www.skills4-it.nl/kennisbank/x/") is het een adres, geen relatief pad.
    url = new URL(/^(www\.)?skills4-it\.nl\b/i.test(raw) ? `https://${raw}` : raw, 'https://www.skills4-it.nl/');
  } catch {
    return { kind: 'other', path: raw };
  }
  if (url.hostname.toLowerCase().replace(/^www\./, '') !== 'skills4-it.nl') return { kind: 'foreign', host: url.hostname };

  const prompt = url.hash.match(/^#prompt\/([\w-]+)/);
  if (prompt) return { kind: 'prompt', key: prompt[1] };

  const parts = url.pathname.split('/').filter(Boolean).map((p) => decodeURIComponent(p));
  const kind = SECTIONS[parts[0]];
  // Oude artikellinks: /kennisbank/artikel-detail.html?slug=<slug>.
  if (kind === 'article' && parts[1] === 'artikel-detail.html') {
    const slug = url.searchParams.get('slug');
    return slug ? { kind, key: slug } : { kind: 'other', path: url.pathname };
  }
  if (kind && parts[1]) return { kind, key: parts[1].replace(/\.html$/, '') };
  return { kind: 'other', path: url.pathname };
}

// Het laatste deel van een pad, zonder querystring en anker: "…/kennisbank/x/?utm_source=…" → "x".
// Een losse slug of examencode komt ongewijzigd terug.
export function slugOf(input: string): string {
  return (
    input
      .trim()
      .replace(/[?#].*$/, '')
      .replace(/\/+$/, '')
      .split('/')
      .pop() ?? ''
  );
}
