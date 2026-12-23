import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { absolutize, connectorsMd, fillIns, htmlToMarkdown, promptsMd } from '../src/build-content.ts';
import { tagLinks, withUtm } from '../src/links.ts';
import { metricsFrom, PROMPTS, recordEmpty, TOOLS } from '../src/metrics.ts';
import { copilotCoachText, examencoachText, leerplanText } from '../src/prompts.ts';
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

test('connectoren: wat de catalogus noemt, de waarschuwing, notities en bronnen', () => {
  const md = connectorsMd({
    lead: 'Per app.',
    items: [
      {
        app: 'HubSpot',
        search: 'Hubspot MCP',
        description: 'Deals ophalen',
        can: { read: true, create: null, modify: null, send: null },
        note: 'Niet wijzigen.',
      },
    ],
    notes: ['**Beheer:** eerst de beheerder.'],
    sources: [{ label: 'Plugins', url: 'https://learn.microsoft.com/x' }],
  });
  const lines = md.split('\n');
  assert.ok(lines.includes('- **HubSpot** (zoek op "Hubspot MCP"): Deals ophalen'));
  assert.ok(
    lines.includes(
      '  - Lezen: Ja · Aanmaken of opslaan: Niet genoemd · Wijzigen in de app: Niet genoemd · Versturen of publiceren: Niet genoemd',
    ),
  );
  assert.ok(lines.includes('  - Let op: Niet wijzigen.'));
  assert.ok(lines.includes('- **Beheer:** eerst de beheerder.'));
  assert.ok(lines.includes('- [Plugins](https://learn.microsoft.com/x)'));
});

test('prompts: nummer, type, apps, labels en wat de prompt oplevert', () => {
  const md = promptsMd({
    safety: 'Vraag akkoord.',
    categories: [
      {
        title: 'Sales',
        items: [
          {
            nr: 1,
            title: 'Offerte',
            apps: ['HubSpot', 'Word'],
            type: 'concept',
            workflow: true,
            schedule: true,
            outputs: ['Offerte in Word', 'Conceptmail'],
            code: 'Maak een offerte.',
          },
        ],
      },
    ],
  });
  assert.ok(md.includes('### Sales'));
  assert.ok(md.includes('**1. Offerte**'));
  assert.ok(md.includes('_Type: Maakt concepten (jij beslist wat er wordt verstuurd) · Apps: HubSpot, Word'));
  assert.ok(md.includes(' · Gecombineerde workflow · Geschikt om te plannen · Levert op: Offerte in Word, Conceptmail_'));
  assert.ok(md.includes('```text\nMaak een offerte.\n```'));
  assert.ok(md.includes('veiligheidsinstructie'));
  assert.ok(!md.includes('Vraag akkoord'), 'de veiligheidstekst staat al als codeblok in het artikel');
});

test('de Cowork-gids geeft per connector en per prompt de details door', () => {
  const guide = content.articles.find((a) => a.slug === 'copilot-cowork-connector-guide');
  assert.ok(guide);
  assert.match(guide.markdown, /Lezen: Ja/);
  assert.match(guide.markdown, /Let op: /);
  assert.match(guide.markdown, /Levert op: /);
  assert.match(guide.markdown, /Type: (Leest en rapporteert|Maakt concepten|Actie na jouw akkoord)/);
});

test('links naar de site krijgen utm_source=ai-assistant en utm_medium=mcp, ankers blijven werken', () => {
  const utm = 'utm_source=ai-assistant&utm_medium=mcp';
  assert.equal(withUtm(`${SITE}/trainingen/ab-730/`), `${SITE}/trainingen/ab-730/?${utm}`);
  assert.equal(withUtm(`${SITE}/kennisbank/x/#prompt-03`), `${SITE}/kennisbank/x/?${utm}#prompt-03`);
  assert.equal(withUtm(`${SITE}/x/?a=1`), `${SITE}/x/?a=1&${utm}`);
  assert.equal(withUtm(`${SITE}/x/?utm_source=nieuwsbrief`), `${SITE}/x/?utm_source=nieuwsbrief`);
  assert.equal(
    tagLinks(`URL: ${SITE}/trainingen/a/\nZie [b](${SITE}/kennisbank/b/). Of ${SITE}/contact.html. En [c](https://learn.microsoft.com/c).`),
    `URL: ${SITE}/trainingen/a/?${utm}\nZie [b](${SITE}/kennisbank/b/?${utm}). Of ${SITE}/contact.html?${utm}. En [c](https://learn.microsoft.com/c).`,
  );
  assert.equal(tagLinks(SITE), `${SITE}/?${utm}`);
});

test('tellen: alleen toolnaam en clientnaam, nooit de argumenten', () => {
  const metrics = metricsFrom([
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { clientInfo: { name: 'claude-ai', version: '1' } } },
    { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'search_trainings', arguments: { query: 'geheim' } } },
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'iets anders' } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
  ]);
  assert.deepEqual(metrics, [
    { kind: 'initialize', name: 'claude-ai' },
    { kind: 'tool', name: 'search_trainings' },
    { kind: 'tool', name: 'unknown' },
  ]);
  assert.ok(!JSON.stringify(metrics).includes('geheim'));
  const long = metricsFrom({ method: 'initialize', params: { clientInfo: { name: `<script>${'x'.repeat(80)}` } } });
  assert.equal(long[0].name, 'script' + 'x'.repeat(34));
  assert.deepEqual(metricsFrom(null), []);
});

test('tellen: een zoekopdracht zonder resultaat telt alleen de toolnaam', () => {
  const points: { blobs?: string[] }[] = [];
  const dataset = { writeDataPoint: (p: { blobs?: string[] }) => points.push(p) };
  recordEmpty('search_knowledge_base', dataset);
  recordEmpty('verzonnen', dataset);
  assert.deepEqual(points.map((p) => p.blobs), [['empty', 'search_knowledge_base'], ['empty', 'unknown']]);
});

test('invulvelden worden [Label, bijv. voorbeeld]', () => {
  assert.equal(fillIns('Vat samen in {{Aantal punten|vijf}} punten voor {{Doelgroep}}.'), 'Vat samen in [Aantal punten, bijv. vijf] punten voor [Doelgroep].');
});

test('promptbibliotheek: alle prompts, unieke ids, bekende tags, geen ruwe invulvelden', () => {
  const lib = content.promptLibrary;
  assert.ok(lib.prompts.length >= 100, 'te weinig prompts: ' + lib.prompts.length);
  assert.match(lib.checkedDate, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(lib.licenseSources.length > 0);
  assert.equal(new Set(lib.prompts.map((p) => p.id)).size, lib.prompts.length);
  const known = (list: { id: string }[]) => new Set(list.map((o) => o.id).concat('algemeen'));
  const apps = known(lib.apps), roles = known(lib.roles), tasks = known(lib.tasks), licenses = known(lib.licenses), levels = known(lib.levels), sectors = known(lib.sectors);
  for (const p of lib.prompts) {
    assert.ok(apps.has(p.app) && licenses.has(p.license) && levels.has(p.level), 'onbekende tag in ' + p.id);
    assert.ok(p.roles.every((r) => roles.has(r)) && p.tasks.every((t) => tasks.has(t)) && p.sectors.every((s) => sectors.has(s)), 'onbekende tag in ' + p.id);
    assert.ok(!p.prompt.includes('{{') && p.followUps.every((f) => !f.includes('{{')), 'ruw invulveld in ' + p.id);
    assert.ok(p.url.startsWith(SITE + '/gratis-tools/copilot-promptbibliotheek/#prompt/'), p.url);
    assert.ok(p.why && p.check && p.followUps.length >= 2, 'onvolledige prompt ' + p.id);
  }
});

test('zoeken in prompts vindt een Outlook-samenvatting', () => {
  const idx = index(content.promptLibrary.prompts, (p) => [{ text: p.title + ' ' + p.app, weight: 1 }]);
  assert.ok(search(idx, 'e-mailthread samenvatten', 5).some((h) => h.item.id === 'outlook-thread-samenvatten'));
});

test('examens: Microsoft en GitHub, met URL, domeinen en oefenexamen waar dat bestaat', () => {
  assert.ok(content.exams.length >= 20, 'te weinig examens: ' + content.exams.length);
  const codes = content.exams.map((e) => e.code);
  assert.equal(new Set(codes).size, codes.length, 'dubbele examencode');
  assert.ok(codes.includes('AB-730') && codes.includes('GH-300'));
  for (const e of content.exams) {
    assert.ok(e.practiceOnly || e.url.startsWith(SITE + '/microsoft-examens/') || e.url.startsWith(SITE + '/github-examens/'), e.url);
    assert.ok(e.domains.length > 0, 'geen domeinen bij ' + e.code);
  }
  const ab730 = content.exams.find((e) => e.code === 'AB-730');
  assert.ok(ab730?.practiceUrl?.startsWith(SITE + '/oefenexamens/'));
});

test('oefenvragen: elk antwoord bestaat als optie, elke vraag hoort bij een domein', () => {
  assert.ok(content.practiceExams.length >= 20);
  for (const bank of content.practiceExams) {
    const domains = new Set(bank.domains.map((d) => d.id));
    for (const q of bank.questions) {
      const ids = new Set(q.options.map((o) => o.id));
      assert.ok(q.correct.length > 0 && q.correct.every((c) => ids.has(c)), 'antwoord zonder optie in ' + q.key);
      assert.ok(domains.has(q.domain), 'onbekend domein in ' + q.key);
    }
  }
});

test('samenvattingen: Markdown met absolute links en de controlevragen', () => {
  assert.ok(content.examSummaries.length >= 2);
  for (const s of content.examSummaries) {
    assert.ok(s.markdown.length > 10000, s.code + ' te kort');
    assert.ok(!/\]\(#/.test(s.markdown), 'relatief anker in ' + s.code);
  }
  assert.match(content.examSummaries.find((s) => s.code === 'AB-900')!.markdown, /\*\*Controleer jezelf\*\*/);
});

test('prompts: noemen alleen tools die bestaan en vullen de argumenten in', () => {
  const texts = [
    copilotCoachText({ taak: 'notulen van ons teamoverleg', rol: 'HR' }),
    examencoachText({ examen: 'AZ-900', domein: '2', aantal: '50' }),
    leerplanText({ onderwerp: 'Power BI' }),
  ];
  for (const t of texts) {
    const named = t.match(/\b[a-z]+_[a-z_]+\b/g) ?? [];
    for (const n of named) assert.ok(TOOLS.includes(n), 'onbekende tool in prompt: ' + n);
  }
  assert.match(texts[0], /notulen van ons teamoverleg/);
  assert.match(texts[0], /Mijn Copilot-toegang: weet ik niet/);
  assert.match(texts[1], /met 20 oefenvragen/, 'aantal wordt begrensd op 20');
  assert.match(texts[1], /domain 2/);
  assert.equal(PROMPTS.length, 3);
});

test('tellen: prompts/get telt alleen de naam van de prompt', () => {
  const m = metricsFrom({ jsonrpc: '2.0', id: 1, method: 'prompts/get', params: { name: 'examencoach', arguments: { examen: 'geheim' } } });
  assert.deepEqual(m, [{ kind: 'prompt', name: 'examencoach' }]);
  assert.deepEqual(metricsFrom({ method: 'prompts/get', params: { name: 'iets-anders' } }), [{ kind: 'prompt', name: 'unknown' }]);
});
