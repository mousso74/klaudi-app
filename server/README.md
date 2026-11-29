# klaudi-Server

Cloudflare Worker mit D1-Datenbank. Er sorgt dafür, dass jedes Gerät, auf dem du dich anmeldest, denselben Stand hat.

- **Anmeldung:** ein Passwort (`APP_PASSWORT`), jedes Gerät bekommt einen eigenen Sitzungsschlüssel (400 Tage gültig, „Abmelden“ macht ihn ungültig). Nach 10 Fehlversuchen ist die IP 15 Minuten gesperrt.
- **Sync:** Projekte, Kontakte, Eingang, Termine, Aufgaben und Einstellungen. Die letzte Änderung gewinnt. Offline-Änderungen werden nachgereicht. Fotos werden in Stücke geteilt gespeichert.
- **Claude:** Die App fragt über `/claude/v1/messages` an, der Server hängt den Anthropic-Schlüssel an. Der Schlüssel liegt nur hier, nie auf dem Gerät.
- **WhatsApp (optional):** Meta schickt Nachrichten an `/webhook`, der Server legt sie direkt als Eingang ab. Sie erscheinen auf allen Geräten, ein Gerät ordnet sie mit Claude ein. Antworten gehen über `/api/senden`.

## Einrichtung (einmalig, ohne Terminal)

### 1. Cloudflare-Konto
1. Konto auf dash.cloudflare.com anlegen (kostenlos).
2. Links **Workers & Pages** einmal öffnen, damit die Adresse `<name>.workers.dev` angelegt wird.
3. **Account-ID** kopieren: steht auf der Übersichtsseite rechts unten (oder in der Adresszeile nach `dash.cloudflare.com/`).
4. **API-Token** anlegen: Profil (oben rechts) → API Tokens → Create Token → Vorlage **„Edit Cloudflare Workers“** → bei Permissions eine Zeile hinzufügen: **Account · D1 · Edit** → Continue → Create. Token kopieren.

### 2. Secrets im GitHub-Repo
github.com/mousso74/klaudi-app → Settings → Secrets and variables → Actions → **New repository secret**, viermal:

| Name | Inhalt |
|---|---|
| `CLOUDFLARE_API_TOKEN` | das Token aus 1.4 |
| `CLOUDFLARE_ACCOUNT_ID` | die Account-ID aus 1.3 |
| `APP_PASSWORT` | dein Passwort für die App, mindestens 10 Zeichen |
| `ANTHROPIC_API_KEY` | dein Anthropic-Schlüssel (`sk-ant-…`) |

### 3. Starten
Actions → **Server einrichten und aktualisieren** → Run workflow. Nach ca. 2 Minuten ist alles grün. Der Workflow legt die Datenbank an, veröffentlicht den Server, setzt die Secrets und trägt die Server-Adresse selbst in die App ein.

### 4. Anmelden
App auf jedem Gerät öffnen (bei Bedarf einmal neu laden), Passwort eingeben. Fertig.

Passwort oder Schlüssel ändern: Secret in GitHub ändern und den Workflow erneut starten.

## WhatsApp direkt (Stufe 2)

Zusätzlich die Secrets `WA_TOKEN`, `WA_PHONE_ID`, `APP_SECRET` und `VERIFY_TOKEN` (frei wählbar) anlegen und den Workflow erneut starten. Bei Meta unter WhatsApp → Konfiguration → Webhook:
- Callback-URL: `https://klaudi.<name>.workers.dev/webhook`
- Verifizierungstoken: der Wert von `VERIFY_TOKEN`
- Feld `messages` abonnieren.

Grenzen: Eine Nummer der WhatsApp-Business-App braucht den Coexistence-Modus. Freie Antworten gehen nur innerhalb von 24 Stunden nach der letzten Kundennachricht. Sprachnachrichten kommen als Hinweis an.

## Kosten

Cloudflare Workers und D1 im kostenlosen Plan: 100.000 Anfragen pro Tag, 5 Mio. gelesene und 100.000 geschriebene Zeilen pro Tag, 5 GB Speicher. Für eine Person mit mehreren Geräten reicht das deutlich.

## Tests

```bash
npm ci
npm test            # Server und End-to-End (braucht Playwright mit Chromium)
npm run test:server # nur Server
```
