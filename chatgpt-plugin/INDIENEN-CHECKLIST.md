# Skills4-IT plugin indienen bij ChatGPT: checklist

## 1. Nog aanvullen in het pakket
- [x] `assets/logo.png`: Skills4-IT-icoon, 512×512 PNG (3,7 KB), gelijk aan https://www.skills4-it.nl/assets/images/mcp/skills4-it-icon-512.png.
- [x] `assets/icon.png`: hetzelfde beeld, voor de composer.
- [ ] `demo_recording_url` in `plugin.json`: vervang `https://REPLACE-WITH-YOUR-DEMO-VIDEO-URL` door een publieke link (bijv. een niet-vermelde YouTube- of Loom-video) waarin je de 5 positieve testcases in ChatGPT laat zien.
- [ ] Controleer of de categorie `Education` in het dashboard voorkomt. Zo niet, pas `category` aan naar de titel die het dashboard toont.
- [ ] Landen: nu `NL` en `BE`. Breid dit uit als je wereldwijd wilt verschijnen.
- [ ] Zip de **inhoud** van `package/` (dus `plugin.json` in de root van de ZIP, niet in een submap). Op Windows werkt `tar` uit de doos:
      `cd chatgpt-plugin/package && tar -a -c -f ../skills4-it-plugin.zip plugin.json mcp.json assets`
      De ZIP staat in `.gitignore`; maak hem opnieuw na elke wijziging in `package/`.

## 2. Vóór je indient
- [ ] Verifieer de organisatie op platform.openai.com: Settings → Organization → verificatie als bedrijf (Skills4-IT).
- [ ] Zet in ChatGPT de Developer Mode aan, koppel `https://mcp.skills4-it.nl/mcp` als custom plugin en draai alle 5 positieve en 3 negatieve prompts. Werkt het resultaat niet zoals in `expected_behavior` staat, pas dan de tekst aan.
- [ ] Zorg dat het privacybeleid (`/privacy.html#mcp-server-en`) en de voorwaarden in het Engels leesbaar zijn voor de reviewer.

## 3. Indienen
1. Ga naar platform.openai.com/plugins → **Upload new or existing plugin** → kies je geverifieerde identiteit → **Upload plugin**.
2. Bekijk **Metadata & Skills** en los eventuele bevindingen op.
3. Onder **MCPs**: koppel de server en kies **No auth**.
4. Domeinverificatie: zet het challenge-token als platte tekst op
   `https://mcp.skills4-it.nl/.well-known/openai-apps-challenge`
   (alleen het token, `Content-Type: text/plain`). Wacht daarna op de toolscan.
5. Vul **Review details** in (reviewer-credentials zijn niet nodig: de server is publiek) → **Save details**.
6. Klik **Submit for review** en bevestig de beleidsverklaringen. Feedback komt per e-mail.
7. Na goedkeuring: kies de versie → **Publish plugin**.

## Let op
- Tools wijzigen? De server wordt dagelijks opnieuw gescand, dus daarvoor is geen nieuwe review nodig. Metadata wijzigen vraagt wel om een nieuwe ZIP en een nieuwe review.
- De server-URL wijzigen kan alleen via OpenAI-support.
- Tool-annotaties: alle tools zijn al gemarkeerd als `readOnlyHint: true`, `destructiveHint: false` (`READ_ONLY` in `worker/src/server.ts`). Houd dat zo bij nieuwe tools.
