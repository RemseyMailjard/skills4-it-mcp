// Eenvoudige, voorspelbare zoekfunctie voor Nederlandse tekst.
// Velden krijgen een gewicht; woorden van 4+ tekens matchen ook als deel van een
// samenstelling ("connector" vindt "connectoren").

const STOPWORDS = new Set(
  'de het een en of in op van voor met naar bij aan om te is zijn wat hoe welke wie waar ik je jij mijn mij we wij ons onze die dat dit deze er als ook niet wel kan kun kunnen moet wil the a an of to for and in on with how what is are'.split(
    ' ',
  ),
);

export function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    // Examencodes: "AB-730", "ab 730" en "ab730" worden allemaal "ab730".
    .replace(/\b([a-z]{2,3})[-\s]?(\d{3})\b/g, '$1$2')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function tokenize(query: string): string[] {
  return [...new Set(normalize(query).split(' '))].filter((t) => t && !STOPWORDS.has(t));
}

export type Field = { text: string; weight: number };

export type Indexed<T> = { item: T; fields: { words: Set<string>; text: string; weight: number }[] };

export function index<T>(items: T[], fieldsOf: (item: T) => Field[]): Indexed<T>[] {
  return items.map((item) => ({
    item,
    fields: fieldsOf(item).map((f) => {
      const text = normalize(f.text);
      return { text: ` ${text} `, words: new Set(text.split(' ')), weight: f.weight };
    }),
  }));
}

export function search<T>(
  docs: Indexed<T>[],
  query: string,
  limit: number,
  filter?: (item: T) => boolean,
): { item: T; score: number }[] {
  const tokens = tokenize(query);
  const phrase = normalize(query);
  const pool = filter ? docs.filter((d) => filter(d.item)) : docs;
  if (!tokens.length) return pool.slice(0, limit).map((d) => ({ item: d.item, score: 0 }));

  const results: { item: T; score: number }[] = [];
  for (const doc of pool) {
    let score = 0;
    let matched = 0;
    for (const token of tokens) {
      let best = 0;
      for (const f of doc.fields) {
        let hit = 0;
        if (f.words.has(token)) hit = 1;
        else if (token.length >= 4 && f.text.includes(token)) hit = 0.6;
        if (hit) best = Math.max(best, hit * f.weight);
      }
      if (best) matched++;
      score += best;
    }
    if (!matched) continue;
    // Documenten die alle zoekwoorden bevatten gaan voor.
    score *= 0.5 + 0.5 * (matched / tokens.length);
    if (phrase.length > 3 && doc.fields[0] && doc.fields[0].text.includes(` ${phrase} `)) score += 10;
    results.push({ item: doc.item, score });
  }
  return results.sort((a, b) => b.score - a.score).slice(0, limit);
}
