#!/usr/bin/env node
// Haalt de openbare data van www.skills4-it.nl op en schrijft een compacte versie
// naar src/generated/content.json, die in de Worker wordt meegebundeld.
//
//   node scripts/sync-content.mjs                 # vanaf de live site
//   node scripts/sync-content.mjs --local <map>   # vanaf een lokale checkout van de site
//
// De verzoeken naar de live site gaan na elkaar, met een korte pauze ertussen.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildContent, livePracticeSlugs, publishedSummarySlugs } from '../src/build-content.ts';

const SITE = 'https://www.skills4-it.nl';
const FILES = {
  trainingen: 'data/trainingen.json',
  artikelen: 'kennisbank/data/artikelen.json',
  kennisbankIndex: 'data/kennisbank.json',
  promptbibliotheek: 'data/promptbibliotheek.json',
  promptbibliotheekPrompts: 'data/promptbibliotheek-prompts.json',
  examens: 'data/examens.json',
  githubExamens: 'data/github-examens.json',
  oefenexamens: 'data/oefenexamens.json',
  samenvattingen: 'data/samenvattingen.json',
  leerpad: 'data/leerpad.json',
  winkel: 'data/winkel.json',
};

const here = path.dirname(fileURLToPath(import.meta.url));
const outFile = path.join(here, '..', 'src', 'generated', 'content.json');

const args = process.argv.slice(2);
const localIndex = args.indexOf('--local');
const localDir = localIndex >= 0 ? args[localIndex + 1] : null;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function load(rel) {
  if (localDir) {
    // Sommige bestanden in de website-repo beginnen met een BOM.
    return JSON.parse((await readFile(path.join(localDir, rel), 'utf8')).replace(/^﻿/, ''));
  }
  const res = await fetch(`${SITE}/${rel}`, {
    headers: { 'User-Agent': 'skills4-it-mcp-sync/1.0' },
  });
  if (!res.ok) throw new Error(`${rel}: HTTP ${res.status}`);
  // De hosting geeft servers van bijvoorbeeld GitHub soms een HTML-pagina met status 200 in plaats van de data.
  if (!(res.headers.get('content-type') ?? '').includes('json')) {
    throw new Error(`${rel}: geen JSON maar ${res.headers.get('content-type')} (geblokkeerd door de hosting?). Gebruik --local.`);
  }
  const json = await res.json();
  await sleep(1500);
  return json;
}

const raw = {};
for (const [key, rel] of Object.entries(FILES)) {
  raw[key] = await load(rel);
}
// Per gepubliceerd oefenexamen de openbare vragen, per gepubliceerde samenvatting de inhoud.
raw.oefenvragen = {};
for (const slug of livePracticeSlugs(raw.oefenexamens)) raw.oefenvragen[slug] = await load(`oefenexamens/${slug}/vragen.json`);
raw.samenvattingInhoud = {};
for (const slug of publishedSummarySlugs(raw.samenvattingen)) raw.samenvattingInhoud[slug] = await load(`data/samenvattingen/${slug}.json`);

const today = new Date().toISOString().slice(0, 10);
const content = buildContent(raw, { siteUrl: SITE, today });

await mkdir(path.dirname(outFile), { recursive: true });
await writeFile(outFile, JSON.stringify(content));

const kb = Buffer.byteLength(JSON.stringify(content)) / 1024;
console.log(
  `Geschreven: ${content.trainings.length} trainingen, ${content.articles.length} artikelen, ` +
    `${content.promptLibrary.prompts.length} Copilot-prompts, ${content.exams.length} examens, ` +
    `${content.practiceExams.reduce((n, p) => n + p.questions.length, 0)} oefenvragen, ${content.examSummaries.length} samenvattingen, ` +
    `${kb.toFixed(0)} kB (${localDir ? 'lokaal' : SITE}).`,
);
