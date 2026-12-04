# North star van de Skills4-IT MCP-server

Vastgesteld op 4 december 2026. Dit document zegt waarom de server bestaat, waaraan we zien dat hij werkt en welke grenzen niet meebewegen. Gebruik het om nieuwe tools en wijzigingen te beoordelen.

## De north star

**Iedereen die met Microsoft werkt, ontwikkelt zijn skills op de plek waar hij al werkt: in zijn AI-assistent.**

Je ziet waar je staat, je oefent meteen, en je weet wat je volgende stap is: een oefenvraag, een studieplan, een training of een examen.

De website laat mensen naar Skills4-IT komen. De MCP-server brengt Skills4-IT naar hen toe.

## North star metric: leermomenten per week

Een leermoment is een aanroep waarbij iemand echt iets leert of meet:

| Tool | Wat er gebeurde |
|---|---|
| `check_answer` | iemand beantwoordde een oefenvraag |
| `skills_check_score` | iemand rondde een Skills Check af |
| `study_plan` | iemand kreeg een studieplan tot het examen |
| `learning_path` | iemand kreeg een leerpad van trainingen |

Waarom deze en niet het totaal aantal aanroepen:

- **Het meet waarde, geen nieuwsgierigheid.** Zoeken en een pagina lezen tellen niet mee; antwoorden, meten en plannen wel.
- **Het is nu al te meten.** De Worker telt elke aanroep per tool, zonder argumenten en zonder persoonsgegevens (zie *Meten* in de README).
- **Het loopt vooruit op omzet.** Wie oefent, meet en plant, boekt eerder een voucher of training dan wie alleen zoekt.

Opvragen voor de afgelopen zeven dagen (zelfde token als in de README):

```
curl "https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/analytics_engine/sql" \
  -H "Authorization: Bearer $CLOUDFLARE_ANALYTICS_TOKEN" \
  -d "SELECT blob2 AS tool, SUM(_sample_interval) AS aantal
      FROM skills4_it_mcp
      WHERE timestamp > NOW() - INTERVAL '7' DAY
        AND blob1 = 'tool'
        AND blob2 IN ('check_answer', 'skills_check_score', 'study_plan', 'learning_path')
      GROUP BY tool ORDER BY aantal DESC"
```

Tel de aantallen op voor het weektotaal. De server werkt zonder sessies en accounts, dus dit telt aanroepen, geen personen.

## Wat de north star omhoog duwt

| Drijver | Vraag | Hoe we het meten |
|---|---|---|
| **Bereik** | Gebruiken meer mensen de connector? | verbindingen (`initialize`) per app, zoals `claude-ai` en Claude Code |
| **Activatie** | Gaan mensen van zoeken naar oefenen? | aandeel leermomenten in alle tool-aanroepen |
| **Diepgang** | Gaan ze door na de eerste vraag? | `check_answer` tegenover `practice_questions`; `skills_check_score` tegenover `skills_check` |
| **Volgende stap** | Leidt leren tot actie op de site? | bezoek met `utm_medium=mcp` in GA4, gemailde leerpaden, vouchers en inschrijvingen |
| **Kwaliteit** | Heeft de server het antwoord? | zoekopdrachten zonder resultaat per tool (`blob1 = 'empty'`, sinds 1.11.0; de zoektekst wordt niet opgeslagen) |

## Grenzen die niet meebewegen

Geen groeidoel is een reden om deze regels los te laten:

1. **Alleen lezen.** De server boekt, verstuurt en wijzigt niets. Een lead komt altijd via de website, nooit via de server.
2. **Geen persoonsgegevens en geen opslag van vragen.** We tellen alleen de naam van de tool en van de app, zoals in de privacyverklaring en de aanmelding bij de Claude-directory staat.
3. **Niets verzinnen.** Geen prijs, datum of examenfeit die niet uit de data komt, en elk antwoord noemt de bron op skills4-it.nl.
4. **Eerlijk over de Skills Check.** Het is een indicatie van de kennis, geen voorspelling van de officiële examenscore en geen meting van praktijkvaardigheid.

## Zo gebruik je dit

Bij elk nieuw idee: **zorgt het voor meer leermomenten of een betere volgende stap, binnen de grenzen?** Zo ja, dan komt het in aanmerking. Zo nee, dan niet, hoe handig het ook lijkt.

Voorbeelden van de lijst op het moment van schrijven:

- **Voucherlink na een goede Skills Check:** volgende stap. Past. *Gebouwd in 1.11.0: examenklaar gaat direct naar de bestelpagina van de voucher, en get_exam noemt de voucher met prijs.*
- **Rapportlink naar `/skills-check/`, waar de bezoeker zijn rapport kan mailen:** volgende stap, en de lead blijft op de site. Past. *Deels: het scoreprofiel verwijst naar de volledige Skills Check op de site. Het rapport van een check in de assistent meenemen naar de site vraagt eerst een aanpassing aan de site.*
- **Zoekopdrachten zonder resultaat tellen:** kwaliteit. Past, zolang de zoektekst niet wordt opgeslagen. *Gebouwd in 1.11.0.*
- **Een inschrijving of terugbelverzoek via de server:** botst met grens 1 en 2. Niet doen; geef een link naar het formulier op de site.

Herzie dit document als de north star metric een kwartaal lang niet meer zegt hoe goed de server mensen helpt leren.
