# Skills4-IT voor Claude

Officiële MCP-server en Claude-plugin van [Skills4-IT](https://www.skills4-it.nl). Hiermee kan Claude de trainingen en de kennisbank van Skills4-IT doorzoeken en ernaar verwijzen: programma, leerdoelen, prijs, startdata en praktische artikelen over Microsoft 365, Copilot, AI, Azure en Power Platform.

- **MCP-endpoint:** `https://www.skills4-it.nl/mcp` (Streamable HTTP, geen login nodig, alleen-lezen)
- **Inhoud:** Nederlands; Claude antwoordt in de taal van de gebruiker

## Gebruiken

**Claude.ai en Claude Desktop:** ga naar **Instellingen → Connectors → Custom connector toevoegen** en vul `https://www.skills4-it.nl/mcp` in.

**Claude Code als plugin** (met de MCP-server en de skill `skills4-it-advies`):

```
/plugin marketplace add RemseyMailjard/skills4-it-mcp
/plugin install skills4-it@skills4-it
```

**Claude Code alleen de server:**

```
claude mcp add --transport http skills4-it https://www.skills4-it.nl/mcp
```

## Tools

| Tool | Wat het doet |
| --- | --- |
| `search_trainings` | Zoekt trainingen op onderwerp of examencode (bijv. `AB-730`), met prijs, duur en eerstvolgende startdatum |
| `get_training` | Volledige training: doelgroep, voorkennis, leerdoelen, modules, agenda, prijs, startdata, FAQ, gerelateerde artikelen |
| `search_knowledge_base` | Zoekt kennisbankartikelen |
| `get_article` | Volledige tekst van een artikel in Markdown, lange artikelen in delen |
| `list_categories` | Categorieën van trainingen en kennisbank, als filter voor de zoektools |

Alle tools zijn alleen-lezen (`readOnlyHint: true`).

Voorbeeldvragen:

- "Welke Skills4-IT-training past bij mij als ik het AB-730-examen wil halen, en wanneer start de volgende?"
- "Hoe koppel ik HubSpot aan Copilot Cowork? Gebruik de kennisbank van Skills4-IT."
- "Vergelijk de Power BI-trainingen van Skills4-IT op duur en prijs."

## Opbouw

```
.claude-plugin/marketplace.json   marketplace met één plugin
plugins/skills4-it/               de Claude-plugin (.mcp.json + skill)
worker/                           Cloudflare Worker met de MCP-server
  scripts/sync-content.mjs        haalt de data van www.skills4-it.nl op
  src/build-content.ts            maakt er compacte Markdown van
  src/generated/content.json      meegebundelde inhoud
  src/search.ts                   zoeken (Nederlands, examencodes, samenstellingen)
  src/server.ts                   de MCP-tools
  src/index.ts                    Worker: /mcp, / (beschrijving), /health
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

De Worker draait op `skills4-it-mcp.remsey-mailjard.workers.dev`. De DNS van `skills4-it.nl` staat bij Cloud86, daarom stuurt `mcp.php` op de website (repo `www.skills4-it.nl`) verzoeken op `https://www.skills4-it.nl/mcp` door naar de Worker. Verandert de Worker-URL, pas dan `MCP_UPSTREAM` in `mcp.php` aan.

De GitHub Action `sync-deploy.yml` haalt elke nacht de actuele inhoud op en deployt alleen als er iets veranderd is. Zet daarvoor de secrets `CLOUDFLARE_API_TOKEN` en `CLOUDFLARE_ACCOUNT_ID` in de repository.

## Aanmelden bij Anthropic

- **Plugin:** controleer met `claude plugin validate ./plugins/skills4-it --strict` en dien hem in via https://claude.ai/directory/manage. Zie de [pre-submission checklist](https://claude.com/docs/plugins/pre-submission-checklist).
- **Connector (MCP-server):** zie https://claude.com/docs/connectors/building en https://claude.com/docs/directory/publish.
