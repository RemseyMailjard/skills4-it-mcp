// Kant-en-klare opdrachten (MCP-prompts). Een app toont ze als opdracht die de gebruiker kiest en invult;
// de tekst gaat daarna als gebruikersbericht naar de assistent. Ze gebruiken alleen de tools van deze server.
// Argumenten van MCP-prompts zijn altijd tekst.

import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { Content } from './types.ts';

const message = (text: string) => ({ messages: [{ role: 'user' as const, content: { type: 'text' as const, text } }] });
const or = (value: string | undefined, fallback: string) => (value && value.trim() ? value.trim() : fallback);

export function copilotCoachText(a: { taak: string; rol?: string; toegang?: string }): string {
  return `Ik wil Microsoft 365 Copilot gebruiken voor deze taak: ${a.taak.trim()}
Mijn rol: ${or(a.rol, 'niet opgegeven')}
Mijn Copilot-toegang: ${or(a.toegang, 'weet ik niet')}

Help me met de Copilot-promptbibliotheek van Skills4-IT:
1. Zoek met search_prompts naar prompts voor deze taak. Filter op mijn rol als die past bij een van de rollen, en op licentie als ik mijn toegang weet.
2. Kies de prompt die het best past en haal hem op met get_prompt.
3. Pas de prompt aan op mijn taak: vul de invulvelden tussen [ ] in met wat ik je vertelde, en laat de rest tussen [ ] staan zodat ik zie wat ik nog moet invullen.
4. Zeg welke Copilot-licentie de prompt nodig heeft. Weet ik mijn toegang niet, of volstaat die niet, leg het verschil dan kort uit met copilot_license_info en geef zo mogelijk een alternatief dat met mijn toegang werkt.
5. Geef twee vervolgprompts en de controlestap uit de bibliotheek, en wat ik niet moet invoeren als de prompt dat noemt.
6. Noem de bron (de URL van de prompt) en de datum waarop de licentie-informatie is gecontroleerd.

Vind je geen passende prompt, zeg dat dan eerlijk. Schrijf er dan zelf een met dezelfde opbouw en zeg erbij dat die niet uit de bibliotheek komt. Antwoord in mijn taal.`;
}

export function examencoachText(a: { examen: string; domein?: string; aantal?: string }): string {
  const count = Math.min(Math.max(Number.parseInt(or(a.aantal, '5'), 10) || 5, 1), 20);
  return `Overhoor me voor het examen ${a.examen.trim()}${a.domein && a.domein.trim() ? `, alleen domein ${a.domein.trim()}` : ''}, met ${count} oefenvragen van Skills4-IT.

Werkwijze:
1. Haal met get_exam op wat het examen toetst en noem in één zin de domeinen met hun gewicht.
2. Haal steeds één vraag op met practice_questions (count 1${a.domein && a.domein.trim() ? `, domain ${a.domein.trim()}` : ''}) en geef de keys van eerdere vragen mee in exclude.
3. Toon alleen de casus, de vraag en de antwoordopties. Geef het antwoord en de uitleg pas nadat ik heb geantwoord.
4. Zeg na mijn antwoord of het goed is, waarom het juiste antwoord klopt en waarom mijn keuze niet klopte, met de link om verder te lezen.
5. Houd de score bij per domein.
6. Geef na de laatste vraag mijn score per domein, mijn zwakste domein en wat ik daarvoor kan doornemen: de onderdelen van de studiegids, de samenvatting van Skills4-IT (get_exam_summary, als die bestaat) of het gratis oefenexamen.

Zeg aan het begin één keer dat dit eigen oefenvragen van Skills4-IT zijn en geen echte examenvragen. De vragen zijn Engels, net als het examen (ITIL 4 Foundation: Nederlands); leg uit in mijn taal.`;
}

export function leerplanText(a: { onderwerp: string; rol?: string; doel?: string; niveau?: string; tijd?: string }): string {
  return `Stel een leerplan voor me op.
Onderwerp: ${a.onderwerp.trim()}
Mijn rol: ${or(a.rol, 'niet opgegeven')}
Mijn doel: ${or(a.doel, 'niet opgegeven')}
Mijn niveau: ${or(a.niveau, 'niet opgegeven')}
Tijd per week: ${or(a.tijd, 'niet opgegeven')}

Gebruik de tools van Skills4-IT:
1. Zoek passende artikelen in de kennisbank (search_knowledge_base) en, als mijn doel een certificaat is, het passende examen (get_exam) met het gratis oefenexamen.
2. Gaat het om Copilot, zoek dan ook een paar Copilot-prompts om direct mee te oefenen (search_prompts).
3. Zoek met search_trainings of er een training past. Noem hooguit twee trainingen, alleen als ze echt aansluiten, met de prijs en startdatum zoals de tool ze geeft.
4. Maak een plan in stappen van een week, passend bij mijn tijd per week. Zet per stap wat ik doe, met welke bron (met link) en hoe ik weet dat ik klaar ben voor de volgende stap.
5. Begin met wat gratis is (artikelen, oefenvragen, prompts, de officiële studiegids) en zet een training alleen in het plan waar die echt iets toevoegt.

Vraag één keer door als je iets essentieels mist, zoals mijn niveau. Verzin geen trainingen, prijzen of data. Antwoord in mijn taal.`;
}

export function registerPrompts(server: McpServer, content: Content) {
  const roles = content.promptLibrary.roles.map((r) => r.label).join(', ');
  const exams = content.practiceExams.map((p) => p.code).join(', ');

  server.registerPrompt(
    'copilot_coach',
    {
      title: 'Copilot-coach: de juiste prompt voor je taak',
      description:
        'Beschrijf een taak; de assistent zoekt een passende Copilot-prompt in de Skills4-IT-promptbibliotheek, past hem aan en zegt welke licentie je nodig hebt.',
      argsSchema: z.object({
        taak: z.string().describe('Wat je met Copilot wilt doen, bijvoorbeeld "notulen maken van ons teamoverleg in Teams"'),
        rol: z.string().optional().describe(`Je rol, bijvoorbeeld: ${roles}`),
        toegang: z.string().optional().describe('Je Copilot-toegang: alleen Copilot Chat, Copilot in de apps, de Microsoft 365 Copilot-licentie, of "weet ik niet"'),
      }),
    },
    (args) => message(copilotCoachText(args)),
  );

  server.registerPrompt(
    'examencoach',
    {
      title: 'Examencoach: oefenen voor een Microsoft- of GitHub-examen',
      description:
        'De assistent overhoort je met de gratis oefenvragen van Skills4-IT: één vraag tegelijk, uitleg na je antwoord, en aan het eind je score per domein met advies.',
      argsSchema: z.object({
        examen: z.string().describe(`Examencode, bijvoorbeeld AB-730 of AZ-900. Oefenvragen bestaan voor: ${exams}`),
        domein: z.string().optional().describe('Alleen dit domein (nummer), bijvoorbeeld 2'),
        aantal: z.string().optional().describe('Aantal vragen (standaard 5, maximaal 20)'),
      }),
    },
    (args) => message(examencoachText(args)),
  );

  server.registerPrompt(
    'leerplan',
    {
      title: 'Leerplan: van beginner naar gevorderd',
      description:
        'De assistent maakt een leerplan per week met de gratis artikelen, oefenvragen en Copilot-prompts van Skills4-IT, en noemt een training alleen als die echt past.',
      argsSchema: z.object({
        onderwerp: z.string().describe('Wat je wilt leren, bijvoorbeeld "slimmer werken met Copilot", "Power BI" of "AI-agents bouwen"'),
        rol: z.string().optional().describe('Je rol, bijvoorbeeld kantoorprofessional, manager, analist of IT-beheerder'),
        doel: z.string().optional().describe('Direct toepassen in je werk, een certificaat halen, doorgroeien, of AI invoeren in je organisatie'),
        niveau: z.string().optional().describe('Beginner, ik werk er al mee, of ervaren'),
        tijd: z.string().optional().describe('Hoeveel tijd per week, bijvoorbeeld "2 uur"'),
      }),
    },
    (args) => message(leerplanText(args)),
  );
}
