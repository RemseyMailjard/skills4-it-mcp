# Skills4-IT plugin voor Claude Code

Met deze plugin oefent Claude met je voor Microsoft- en GitHub-examens (AZ-900, AB-730, PL-300 en meer), geeft hij kant-en-klare Copilot-prompts met de licentie die ze nodig hebben, en vindt hij trainingen (programma, prijs, startdata) en praktische artikelen van [Skills4-IT](https://www.skills4-it.nl), een Nederlandse IT-opleider. Claude noemt altijd de pagina waar het antwoord vandaan komt. Gratis, zonder login en alleen-lezen.

Volledige documentatie met alle stappen: https://www.skills4-it.nl/mcp-server/

## Wat de plugin bevat

- **MCP-server** `skills4-it` op `https://www.skills4-it.nl/mcp` (Streamable HTTP, geen login, alleen-lezen), met de tools `search_trainings`, `upcoming_trainings`, `get_training`, `search_knowledge_base`, `get_article`, `list_categories`, `search_prompts`, `get_prompt`, `copilot_license_info`, `get_exam`, `practice_questions`, `check_answer`, `get_exam_summary` en `get_page`.
- **Skill** `skills4-it-advies`: zegt Claude hoe hij een trainingsadvies geeft. Eerst zoeken, dan één concreet advies met de bron erbij, en nooit een training, prijs of datum verzinnen.

## Installeren

```
/plugin marketplace add RemseyMailjard/skills4-it-mcp
/plugin install skills4-it@skills4-it
```

## Wat de plugin wel en niet doet

De plugin voert geen code uit op je computer en verandert geen instellingen. Claude stuurt alleen de zoekwoorden of de naam van een training of artikel naar de server, en krijgt openbare informatie van www.skills4-it.nl terug. De server slaat je vragen niet op; hij telt alleen welke tool is gebruikt en welke app verbond. Zie de [privacyverklaring](https://www.skills4-it.nl/privacy.html#mcp-server).

## Voorbeeldvragen

- "Ik wil het AB-730-examen halen. Welke training van Skills4-IT past daarbij en wanneer start de volgende?"
- "Hoe koppel ik HubSpot aan Copilot Cowork? Gebruik de kennisbank van Skills4-IT."
- "Vergelijk de Power BI-trainingen van Skills4-IT op niveau, duur en prijs."
- "Geef me een Copilot-prompt van Skills4-IT om notulen uit Teams te halen, en zeg welke licentie ik nodig heb."
- "Overhoor me met drie oefenvragen van Skills4-IT voor het AB-730-examen."

## Support

Mail naar info@skills4-it.nl of open een issue op https://github.com/RemseyMailjard/skills4-it-mcp/issues.
