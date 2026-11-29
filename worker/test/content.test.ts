import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { absolutize, htmlToMarkdown } from '../src/build-content.ts';
import { index, normalize, search } from '../src/search.ts';
import { splitParts } from '../src/server.ts';
import type { Content } from '../src/types.ts';

const content: Content = JSON.parse(readFileSync(new URL('../src/generated/content.json', import.meta.url), 'utf8'));
const SITE = 'https://www.skills4-it.nl';

test('examencodes worden gelijk genormaliseerd', () => {
  assert.equal(normalize('AB-730'), 'ab730');
  assert.equal(normalize('ab 730'), 'ab730');
  assert.equal(normalize('Één café'), 'een cafe');
});

test('zoeken op examencode vindt de juiste training eerst', () => {
  const idx = index(content.trainings, (t) => [{ text: `${t.title} ${t.courseCode}`, weight: 6 }]);
  const [first] = search(idx, 'AB-730', 3);
  assert.ok(first, 'geen resultaat');
  assert.match(first.item.title, /AB-730/);
});

test('samenstellingen matchen op deel van een woord', () => {
  const idx = index(content.articles, (a) => [{ text: a.title, weight: 1 }]);
  const hits = search(idx, 'connector', 10);
  assert.ok(hits.some((h) => h.item.slug === 'copilot-cowork-connector-guide'));
});

test('alleen gepubliceerde trainingen en artikelen zitten in de data', () => {
  assert.ok(content.trainings.length > 50);
  assert.ok(content.articles.length > 100);
  const today = new Date().toISOString().slice(0, 10);
  assert.ok(content.articles.every((a) => !a.publishedDate || a.publishedDate <= today));
});

test('links in artikelen zijn absoluut', () => {
  for (const a of content.articles) {
    const relative = [...a.markdown.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]).filter((h) => !/^(https?:|mailto:|tel:)/.test(h));
    assert.deepEqual(relative, [], `${a.slug} heeft relatieve links`);
  }
});

test('absolutize zet kennisbank- en trainingslinks om', () => {
  const url = `${SITE}/kennisbank/x/`;
  assert.equal(absolutize('[a](y.html)', url, SITE), `[a](${SITE}/kennisbank/y/)`);
  assert.equal(absolutize('[a](../trainingen/z/)', url, SITE), `[a](${SITE}/trainingen/z/)`);
  assert.equal(absolutize('[a](#kop)', url, SITE), `[a](${url}#kop)`);
  assert.equal(absolutize('[a](/contact.html)', url, SITE), `[a](${SITE}/contact.html)`);
});

test('htmlToMarkdown verwerkt koppen, links en entiteiten', () => {
  const md = htmlToMarkdown("<h2 id='a'>Titel</h2><p>Zie <a href='https://x.nl'>dit</a> &amp; dat</p>");
  assert.match(md, /^## Titel/);
  assert.match(md, /\[dit\]\(https:\/\/x\.nl\) & dat/);
});

test('lange artikelen worden niet midden in een codeblok geknipt', () => {
  for (const a of content.articles) {
    const parts = splitParts(a.markdown, 30_000);
    assert.equal(parts.join('\n\n'), a.markdown, `${a.slug}: inhoud gaat verloren`);
    for (const p of parts) {
      const fences = (p.match(/^```/gm) ?? []).length;
      assert.equal(fences % 2, 0, `${a.slug}: open codeblok in een deel`);
    }
  }
});
