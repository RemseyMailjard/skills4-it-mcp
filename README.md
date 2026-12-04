# Skills4-IT MCP-server

Officiële MCP-server en Claude-plugin van [Skills4-IT](https://www.skills4-it.nl). Hiermee kunnen Claude en andere AI-assistenten de trainingen, de kennisbank en de Copilot-promptbibliotheek van Skills4-IT doorzoeken en ernaar verwijzen: programma, leerdoelen, prijs, startdata, praktische artikelen over Microsoft 365, Copilot, AI, Azure en Power Platform, en kant-en-klare Copilot-prompts met de licentie die ze nodig hebben.

- **MCP-endpoint:** `https://mcp.skills4-it.nl/mcp` (Streamable HTTP, geen login nodig, alleen-lezen). Het eerdere adres `https://www.skills4-it.nl/mcp` blijft werken en gaat naar dezelfde server.
- **Inhoud:** Nederlands; de assistent antwoordt in de taal van de gebruiker
- **Documentatie:** https://www.skills4-it.nl/mcp-server/
- **Privacy:** https://www.skills4-it.nl/privacy.html#mcp-server

## Gebruiken

**Claude.ai en Claude Desktop:** ga naar **Customize → Connectors → + Add → Add custom connector**, vul `https://mcp.skills4-it.nl/mcp` in en kies bij Authentication **No sign in**. In Claude Team of Enterprise voegt een eigenaar de connector eerst toe via **Organization settings → Connectors**.

**Claude Code als plugin** (met de MCP-server en de skills `exam-practice`, `copilot-prompt`, `training-advice` en `skills4-it-advies`):

```
/plugin marketplace add RemseyMailjard/skills4-it-mcp
/plugin install skills4-it@skills4-it
```

**Claude Code alleen de server:**

```
claude mcp add --transport http skills4-it https://mcp.skills4-it.nl/mcp
```

**VS Code** (GitHub Copilot, agentmodus), in `.vscode/mcp.json` of via *MCP: Add Server*:

```json
{
  "servers": {
    "skills4-it": { "type": "http", "url": "https://mcp.skills4-it.nl/mcp" }
  }
}
```

**Cursor**, in `~/.cursor/mcp.json` of `.cursor/mcp.json` in je project:

```json
{
  "mcpServers": {
    "skills4-it": { "url": "https://mcp.skills4-it.nl/mcp" }
  }
}
```

**Andere apps:** elke app die externe MCP-servers via HTTP ondersteunt, met dezelfde URL en zonder login. De documentatiepagina beschrijft alleen apps waarin de koppeling getest is. Test een nieuwe app eerst echt: de hosting van de website blokkeert sommige cloudservers (zie *Deployen*), en een geblokkeerde app krijgt een HTML-pagina in plaats van een MCP-antwoord.

## Tools

Elke toolbeschrijving zegt wanneer de assistent de tool gebruikt en wanneer niet, met voorbeeldvragen en hoe de zoekvraag eruitziet: periode, vorm en niveau gaan in de parameters, niet in de zoektekst. `test/tools.test.ts` controleert dat elke beschrijving dat doet en alleen tools noemt die bestaan.

| Tool | Wat het doet |
| --- | --- |
| `search_trainings` | Zoekt trainingen op onderwerp of examencode (bijv. `AB-730`), met filters op vorm, niveau en periode; hooguit 5 resultaten, bij een examencode eerst een examenkaart |
| `upcoming_trainings` | Startdata in een periode, op datum, met filter op vorm; is er niets in de periode, dan de eerstvolgende data daarna |
| `get_training` | Volledige training: doelgroep, voorkennis, leerdoelen, modules, agenda, prijs, startdata, FAQ, gerelateerde artikelen |
| `search_knowledge_base` | Zoekt kennisbankartikelen, met filter op publicatiedatum; zonder zoekvraag de nieuwste eerst |
| `get_article` | Volledige tekst van een artikel in Markdown, lange artikelen in delen |
| `list_categories` | Categorieën van trainingen en kennisbank, als filter voor de zoektools |
| `search_prompts` | Zoekt Copilot-prompts uit de promptbibliotheek op app, rol, taak, licentie en niveau |
| `get_prompt` | Eén Copilot-prompt met invulvelden, uitleg, vervolgprompts, controle en de benodigde licentie |
| `copilot_license_info` | Wat je kunt met Copilot Chat, Copilot in de apps, de licentie, agents en Power Platform, met bronnen en controledatum |
| `get_exam` | Wat een Microsoft- of GitHub-examen toetst: feiten, domeinen met gewicht, voorbereiding, studiegids, trainingen |
| `practice_questions` | Oefenvragen uit de openbare oefenexamens, zonder het antwoord en met de opties per vraag geschud; willekeurig, met `exclude` voor nieuwe vragen |
| `check_answer` | Controleert het antwoord op een oefenvraag: goed of fout, het juiste antwoord, uitleg per optie, achtergrond en links naar Microsoft Learn |
| `skills_check` | Skills Check: een gebalanceerde set vragen over alle examendomeinen, kort (ongeveer 10) of volledig (ongeveer 20), zonder antwoorden |
| `skills_check_score` | Scoort een Skills Check: totaal en niveau (Starter, Op weg, Examenklaar), score en advies per domein, leesbronnen, fout beantwoorde vragen en de volgende stap |
| `study_plan` | Studieplan per week voor een examen tot de examendatum: tijd per domein naar gewicht (focusdomeinen 1,5 keer), leeslinks van Microsoft Learn per domein, oefenen per domein en een laatste week met de volledige Skills Check |
| `learning_path` | Leeradvies zoals de planner op /leerpad-op-maat/: een route van 2 tot 4 trainingen met startdatum, prijs en examen, en een link die hetzelfde advies op de site opent |
| `get_exam_summary` | Samenvatting van alle examenstof (waar die bestaat), in delen |
| `get_page` | Leest een pagina van www.skills4-it.nl vanaf een link (training, artikel, examen, oefenexamen, samenvatting of Copilot-prompt), ook met utm-parameters; fouten beginnen met `not_found` of `invalid_path` |

`get_training` en `get_article` nemen naast een slug ook de URL aan. De instructies van de server vragen de assistent in het Nederlands te zoeken: de zoekfunctie matcht woorden in de Nederlandse tekst, dus een Engelse zoekopdracht vindt minder.

Alle tools zijn alleen-lezen (`readOnlyHint: true`).

**Oefenvragen.** `practice_questions` geeft de vraag zonder het antwoord, zodat de assistent niet kan voorzeggen. Het antwoord en de uitleg komen pas via `check_answer`, nadat de gebruiker heeft geantwoord. De opties worden per vraag geschud, net als op de website: in de vragenbanken staat het juiste antwoord vaak op A (bij AZ-900 in bijna 9 van de 10 vragen). De getoonde volgorde staat in de vraagsleutel, bijvoorbeeld `az900-12~cadb`: getoond A is optie c uit de bank, B is a, enzovoort. Zo vertaalt `check_answer` het antwoord terug zonder sessie. Een sleutel zonder `~` gebruikt de volgorde van de bank, en `exclude` werkt met en zonder volgorde.

**Widget (MCP Apps).** In apps die MCP Apps ondersteunen, verschijnt de oefenvraag als kaart: kiezen, controleren, uitleg, volgende vraag en de score per domein. De widget staat in `worker/widgets/oefenvraag/` en wordt met Vite tot één HTML-bestand gebouwd (`npm run build:widgets`), dat in de Worker wordt meegebundeld. Lokaal bekijken zonder Claude: `npm run widget:preview` en open de URL die het script toont. Apps zonder MCP Apps krijgen dezelfde vraag als tekst.

**Skills Check.** `skills_check` kiest dezelfde soort set als de Skills Check op de website: eerst een minimum per domein (2 bij kort, 4 bij volledig), de rest naar het gewicht van het domein in het examen, en meer vragen als een examen veel domeinen heeft (GH-900: 14 bij kort). De set bevat geen antwoorden. `skills_check_score` krijgt de sleutels en de gekozen letters terug en maakt het profiel; de server bewaart niets. De niveaus zijn die van de website (onder 50% Starter, vanaf 75% Examenklaar) en de volgende stap volgt dezelfde regels: examenklaar zonder zwak domein naar het examen, starter naar de training, anders het oefenexamen. In apps met MCP Apps loopt de hele check in de widget `worker/widgets/skill-check/`: start, vragen zonder tussentijdse feedback, en daarna het scoreprofiel met een scorering, balken per domein, advies, leesbronnen en knoppen naar de volgende stap. Lokaal bekijken: `npm run widget:preview` en open `/?widget=skill-check&tool=skills_check&args={"exam":"AZ-900"}`. Er wordt geen e-mailadres gevraagd; het volledige rapport per mail staat op de website.

**Leeradvies en studieplan.** `learning_path` gebruikt dezelfde vragen, punten en routes als de leerpadplanner op de site (`data/leerpad.json`, logica in `js/leerpad-model.js` op de site en `src/learningpath.ts` hier): ervaring slaat startstappen over, eigen tempo kiest de e-learning, en bij alle zeven antwoorden opent de link (`#leerpad=...`) hetzelfde advies op de site, waar de bezoeker het kan mailen. `study_plan` rekent alleen met data die de server al heeft: domeinen en gewichten, de leeslinks bij de oefenvragen, de samenvatting en de Skills Check. Beide bewaren niets.

## Prompts

Kant-en-klare opdrachten (MCP-prompts) in `worker/src/prompts.ts`. Een app die MCP-prompts ondersteunt, toont ze als opdracht met invulvelden; de ingevulde tekst gaat als gebruikersbericht naar de assistent.

| Prompt | Invulvelden | Wat de assistent doet |
| --- | --- | --- |
| `copilot_coach` | taak, rol, toegang | Zoekt een passende Copilot-prompt, past hem aan op de taak en noemt de licentie, met een alternatief als de toegang niet volstaat |
| `examencoach` | examen, domein, aantal | Overhoort met oefenvragen: één vraag tegelijk, uitleg na het antwoord, score per domein en advies |
| `leerplan` | onderwerp, rol, doel, niveau, tijd | Maakt een plan per week, eerst met gratis bronnen, en noemt hooguit twee trainingen als die echt passen |

Hoe Claude.ai, Claude Desktop en ChatGPT deze prompts tonen, is nog niet getest. Ze staan daarom nog niet op de documentatiepagina.

Voorbeeldvragen:

- "Welke Skills4-IT-training past bij mij als ik het AB-730-examen wil halen, en wanneer start de volgende?"
- "Hoe koppel ik HubSpot aan Copilot Cowork? Gebruik de kennisbank van Skills4-IT."
- "Vergelijk de Power BI-trainingen van Skills4-IT op duur en prijs."
- "Ik werk bij HR. Geef me een Copilot-prompt van Skills4-IT voor een vacaturetekst en zeg welke licentie ik nodig heb."
- "Overhoor me met drie oefenvragen van Skills4-IT voor AZ-900."

## Opbouw

```
.claude-plugin/marketplace.json   marketplace met één plugin
plugins/skills4-it/               de Claude-plugin (.mcp.json + skill)
worker/                           Cloudflare Worker met de MCP-server
  scripts/sync-content.mjs        haalt de data van www.skills4-it.nl op
  src/build-content.ts            maakt er compacte Markdown van
  src/generated/content.json      meegebundelde inhoud
  src/schedule.ts                 startdata, periodes, filters en de examenkaart
  src/search.ts                   zoeken (Nederlands, examencodes, samenstellingen)
  src/server.ts                   de MCP-tools
  src/practice.ts                 oefenvragen zonder antwoord, schudden en check_answer
  src/skillcheck.ts               Skills Check: set per domein, scoren en het profiel
  src/learningpath.ts             leeradvies (learning_path), dezelfde regels als /leerpad-op-maat/
  src/studyplan.ts                studieplan per week (study_plan)
  widgets/oefenvraag/             de oefenvraag-widget (MCP Apps)
  widgets/skill-check/            de Skills Check-widget met het scoreprofiel (MCP Apps)
  src/links.ts                    campagneparameters op links naar de site
  src/metrics.ts                  telt aanroepen per tool, per prompt en per client
  src/prompts.ts                  de kant-en-klare opdrachten (MCP-prompts)
  src/index.ts                    Worker: /mcp, / (beschrijving), /health
```

## Meten

Waarom de server bestaat, de north star metric (leermomenten per week) en de grenzen die niet meebewegen: [docs/north-star.md](docs/north-star.md).

**Bezoeken via een AI-assistent.** Elke link naar `www.skills4-it.nl` in een antwoord van de server krijgt `utm_source=ai-assistant&utm_medium=mcp`. Ankers blijven werken, en een link die al een `utm_source` heeft, houdt die. In GA4 zie je deze bezoeken onder *Acquisitie → Verkeersacquisitie* als bron/medium `ai-assistant / mcp`. Tot versie 1.2.0 was de bron `claude`. De server werkt zonder sessie, dus welke app een link toonde, is per verzoek niet betrouwbaar te zien; welke apps verbinden, staat in de tellingen hieronder.

**Gebruik per tool.** De Worker telt elke `tools/call` met alleen de naam van de tool, en elke `initialize` met de naam van de client (zoals `claude-ai`). De argumenten, dus wat iemand zoekt of vraagt, worden nooit opgeslagen of gelogd. De tellingen gaan naar Workers Analytics Engine (dataset `skills4_it_mcp`, gratis tot 100.000 datapunten per dag) en als logregel `{"event":"mcp",...}` naar Workers Logs.

**Zoekopdrachten zonder resultaat.** Vinden `search_trainings`, `upcoming_trainings`, `search_knowledge_base` of `search_prompts` niets, dan telt de Worker een datapunt met soort `empty` en de naam van de tool. Ook hier gaat de zoektekst nooit mee. Zo zie je waar de server het antwoord niet heeft (de drijver *Kwaliteit* in de north star).

Opvragen met een API-token met het recht *Account Analytics Read*:

```
curl "https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/analytics_engine/sql" \
  -H "Authorization: Bearer $CLOUDFLARE_ANALYTICS_TOKEN" \
  -d "SELECT blob1 AS soort, blob2 AS naam, SUM(_sample_interval) AS aantal
      FROM skills4_it_mcp
      WHERE timestamp > NOW() - INTERVAL '30' DAY
      GROUP BY soort, naam ORDER BY aantal DESC"
```

De inhoud wordt bij het bouwen meegebundeld in plaats van per verzoek opgehaald. Het parsen van de volledige kennisbank kost tientallen milliseconden CPU, meer dan de limiet van 10 ms per verzoek in het gratis Workers-abonnement. Zo blijft de server snel en wordt de website niet bij elke vraag bevraagd.

## Ontwikkelen

```
cd worker
npm install
npm run sync -- --local ../../www.skills4-it.nl   # of zonder --local: vanaf de live site
npm test
npm run dev                                       # http://127.0.0.1:8787/mcp
```

Testen met de MCP Inspector: `npx @modelcontextprotocol/inspector`, transport *Streamable HTTP*, URL `http://127.0.0.1:8787/mcp`.

## Deployen

```
cd worker
npx wrangler login
npm run deploy
```

De Worker draait in Cloudflare-account `40ea2de1…` op `skills4-it-mcp.remsey.workers.dev`. De DNS van `skills4-it.nl` staat bij Cloud86, daarom stuurt `mcp.php` op de website (repo `www.skills4-it.nl`) verzoeken door naar de Worker. Het officiële adres `https://mcp.skills4-it.nl/mcp` is een subdomein bij Cloud86 dat hetzelfde `mcp.php` laadt; het eerdere adres `https://www.skills4-it.nl/mcp` gaat via de route `/mcp` in `.htaccess` naar hetzelfde bestand. Er is bewust geen redirect van oud naar nieuw: MCP-clients volgen een redirect bij een POST niet altijd. Verandert de Worker-URL, pas dan `MCP_UPSTREAM` in `mcp.php` aan. `mcp.php` geeft elke header die met `Mcp-` begint in beide richtingen door (zoals `Mcp-Protocol-Version`, `Mcp-Session-Id`, `Mcp-Method` en `Mcp-Name`): protocolversie 2026-07-28 weigert een verzoek zonder `Mcp-Method` met een 400, en ChatGPT kon de server daardoor niet toevoegen.

De server noemt zijn eigen adres (in de beschrijving op `/` en `/mcp`) via de variabele `PUBLIC_BASE_URL` in `wrangler.jsonc`, nooit via de `Host`-header, want via `mcp.php` is dat `workers.dev`. De test-Worker heeft een eigen waarde. `test/metadata.test.ts` controleert dit. De server heeft geen OAuth, en CORS staat open (`access-control-allow-origin: *`). De bibliotheek `agents` weigert wel een browser-`Origin` die niet van localhost of `workers.dev` komt (bescherming tegen DNS-rebinding). `mcp.php` stuurt geen `Origin` door, dus via de openbare adressen speelt die controle niet en hoeft er voor het nieuwe adres niets bij.

De GitHub Action `sync-deploy.yml` haalt elke nacht de actuele inhoud op en deployt alleen als er iets veranderd is. Een push naar `main` die `worker/` raakt, deployt altijd. Daarvoor zijn twee repository-secrets nodig:

1. Maak in het Cloudflare-dashboard onder *Mijn profiel → API-tokens* een token met de sjabloon **Edit Cloudflare Workers**.
2. Zet in GitHub onder *Settings → Secrets and variables → Actions* het secret `CLOUDFLARE_API_TOKEN` (het token) en `CLOUDFLARE_ACCOUNT_ID` (staat rechts op de overzichtspagina van *Workers & Pages*).

Zonder die secrets mislukt de stap *Deploy*; de inhoud wordt dan wel gesynchroniseerd en gecommit.

**Test-Worker.** De GitHub Action `preview.yml` deployt een push naar de branch `mcp-apps` of `preview/**` naar de aparte Worker `skills4-it-mcp-preview` op `https://skills4-it-mcp-preview.remsey.workers.dev/mcp`, met dezelfde secrets. Zo test je een wijziging, zoals een widget, als losse connector in Claude voordat hij naar `main` gaat.

De hosting van de website blokkeert verzoeken van GitHub-servers (ze krijgen een HTML-pagina in plaats van de JSON). De workflow leest de data daarom uit de privé-repo `RemseyMailjard/www.skills4-it.nl` (branch `master`, die is gelijk aan de live site). Daarvoor is een derde secret nodig:

3. Maak op GitHub onder *Settings → Developer settings → Fine-grained tokens* een token met alleen toegang tot `RemseyMailjard/www.skills4-it.nl` en de permissie *Contents: Read-only*. Zet het als `WEBSITE_REPO_TOKEN`.

Zonder dat secret probeert de workflow de live site, wat meestal mislukt.

Analytics Engine moet één keer per Cloudflare-account worden aangezet (dashboard → *Workers & Pages → Analytics Engine*), anders weigert de deploy met code 10089.

## Aanmelden bij Anthropic

- **Plugin:** controleer met `claude plugin validate ./plugins/skills4-it --strict` en dien hem in via https://claude.ai/directory/manage. Zie de [pre-submission checklist](https://claude.com/docs/plugins/pre-submission-checklist).
- **Connector (MCP-server):** zie https://claude.com/docs/connectors/building en https://claude.com/docs/directory/publish.
