# MCP Registry: Skills4-IT

De server staat in de officiële MCP Registry (https://registry.modelcontextprotocol.io) onder de naam `nl.skills4-it/mcp`. Clients en directories die de registry lezen, vinden hem daar. De gegevens staan in [server.json](../server.json) in de root van deze repo.

## Wat waar staat

| Onderdeel | Plek |
|---|---|
| Manifest | `server.json` (deze repo) |
| Publicatietool | `mcp-publisher` (`C:\Users\PC\bin\mcp-publisher.exe`) |
| Privésleutel (ed25519) | `~/.mcp-registry/skills4-it-key.pem`, **buiten de repo**; `.gitignore` vangt `*.pem` en `.mcpregistry_*` af |
| Domeinbewijs | TXT-record op `skills4-it.nl`: `v=MCPv1; k=ed25519; p=UqwfYTx0+iI6aCk+0pe0LgPryPc0sejLW+gRwHaSu00=` |

De naam begint met `nl.skills4-it`, dus de registry wil bewijs dat het domein `skills4-it.nl` van ons is. Dat gaat met DNS: het TXT-record hierboven bevat de publieke sleutel die bij de privésleutel hoort. HTTP (`/.well-known/mcp-registry-auth`) gebruiken we niet, omdat `skills4-it.nl` met een 301 doorstuurt naar `www`.

## Een nieuwe versie publiceren

Doe dit na een release die de beschrijving, iconen of URL verandert, of als je de versie in de registry gelijk wilt houden met `worker/package.json`.

1. Zet `version` in `server.json` gelijk aan `worker/package.json`. De registry weigert een versie die er al staat.
2. Controleer: `mcp-publisher validate`
3. Log in met de sleutel (de token is ongeveer vijf minuten geldig). In Git Bash, vanuit de repo:

   ```bash
   export MCP_PRIVATE_KEY=$(openssl pkey -in ~/.mcp-registry/skills4-it-key.pem -noout -text | sed -n '/priv:/,/pub:/p' | grep -v -e priv: -e pub: | tr -d ' :\n')
   mcp-publisher login dns --domain skills4-it.nl
   unset MCP_PRIVATE_KEY
   ```

4. Publiceer: `mcp-publisher publish`
5. Controleer: https://registry.modelcontextprotocol.io/v0/servers?search=skills4-it

`mcp-publisher login` zet een tokenbestand (`.mcpregistry_*`) in de map waar je het draait. Dat staat in `.gitignore`. Gooi het na afloop weg met `mcp-publisher logout`.

## Sleutel kwijt of gelekt

Maak een nieuwe sleutel (`openssl genpkey -algorithm ed25519 -out ~/.mcp-registry/skills4-it-key.pem`), haal de publieke sleutel eruit (`openssl pkey -in ~/.mcp-registry/skills4-it-key.pem -pubout -outform DER | tail -c 32 | base64`) en vervang de `p=`-waarde in het TXT-record en in deze pagina.
