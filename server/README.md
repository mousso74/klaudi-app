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

## Weitere KI: ChatGPT und Kimi (optional)

Zusätzlich die Secrets `OPENAI_API_KEY` (ChatGPT, `sk-…` von platform.openai.com) und/oder `MOONSHOT_API_KEY` (Kimi, von platform.moonshot.ai) anlegen und den Workflow erneut starten. Fehlt ein Schlüssel, ist der Anbieter in der App ausgegraut. Die Schlüssel liegen nur auf dem Server, die App fragt über `/api/ki`. Der Workflow zeigt am Ende („klaudi-Stimme prüfen“), welche Modelle der Anbieter wirklich anbietet.

In der App: Einstellungen → KI → Modell für alles, darunter „Je Aufgabe ein anderes Modell“ und „KI vergleichen“ (dieselbe Frage an bis zu vier Modelle, nichts wird gespeichert). Verbrauch und Kosten je Modell stehen unter Kosten.

## WhatsApp direkt (Stufe 2)

Zusätzlich die Secrets `WA_TOKEN`, `WA_PHONE_ID`, `APP_SECRET` und `VERIFY_TOKEN` (frei wählbar) anlegen und den Workflow erneut starten. Bei Meta unter WhatsApp → Konfiguration → Webhook:
- Callback-URL: `https://klaudi.<name>.workers.dev/webhook`
- Verifizierungstoken: der Wert von `VERIFY_TOKEN`
- Feld `messages` abonnieren.

Grenzen: Eine Nummer der WhatsApp-Business-App braucht den Coexistence-Modus. Freie Antworten gehen nur innerhalb von 24 Stunden nach der letzten Kundennachricht. Sprachnachrichten kommen als Hinweis an.

## WhatsApp über Unipile (Alternative zur Cloud API)

Unipile verbindet ein bestehendes WhatsApp-Konto per QR-Code wie WhatsApp Web (verknüpftes Gerät). Das ist inoffiziell: Ein Sperrrisiko für die Nummer ist nicht auszuschließen, zuerst mit einer Testnummer probieren. Kosten: 7 Tage kostenlos, danach mindestens 49 € im Monat (bis 10 Konten).

klaudi nutzt die Unipile-API v2 (`https://api.unipile.com/v2`, Dashboard dashboardv2.unipile.com).

1. Konto auf dashboardv2.unipile.com anlegen, WhatsApp verbinden (QR-Code mit dem Handy scannen), Status „Operational“.
2. Im Dashboard einen **Service Key** anlegen: Application öffnen → API Keys → Reiter „Service Keys“ → „Create Service Key“ (Name, Ablaufdatum wählen; das Token wird nur einmal angezeigt, sofort kopieren; nur Organization Admins/Owner dürfen das). Ein Account API Key (Global oder Scoped) reicht **nicht**: Unipile v2 lässt Webhooks nur mit Service Keys verwalten. Mit einem Account Key meldet die App „Service Key nötig“. Dazu die Account-ID ablesen (`acc_…`).
3. Als GitHub-Secrets eintragen: `UNIPILE_KEY` (Service Key) und `UNIPILE_ACCOUNT_ID` (`acc_…`). `UNIPILE_DSN` nicht nötig. Workflow „Server einrichten und aktualisieren“ starten.
4. In der App: ••• → Einstellungen → „WhatsApp über Unipile empfangen“. Der Server legt den Webhook-Endpunkt (Ereignis `message.new`) selbst bei Unipile an und prüft jede Zustellung über die Signatur `unipile-signature`. Keinen zweiten Webhook im Dashboard anlegen.

Sind Unipile-Secrets gesetzt, gehen Antworten über Unipile raus (im bestehenden Chat), sonst über die Cloud API.

## Mailbox über Twilio

Twilio nimmt Anrufe an, spielt eine Ansage, nimmt auf; klaudi schreibt die Aufnahme mit Workers AI ab (Twilios eigene Abschrift kann nur Englisch). Deutsche Festnetz- und Mobilnummern gibt Twilio nur an Firmen (Handelsregisterauszug oder Gewerbeanmeldung, Adresse im Vorwahlbereich). Kosten Festnetznummer ca. 1,35 $/Monat plus 1 Cent pro Minute; die Testphase reicht nicht (nur bestätigte Anrufer).

1. Twilio-Konto auf die Firma anlegen, Regulatory Bundle für eine deutsche Ortsnummer einreichen, Nummer kaufen.
2. GitHub-Secrets: `TWILIO_SID` (Account SID), `TWILIO_TOKEN` (Auth Token). Workflow starten.
3. Bei der Nummer unter „A call comes in“: Webhook `https://<dein-worker>.workers.dev/twilio/anruf`, HTTP POST.
4. Am Handy „Rufumleitung bei Nichtannahme / besetzt / nicht erreichbar“ auf die Twilio-Nummer setzen.

Die Ansage lässt sich über das Feld `mailboxAnsage` in den Einstellungen ändern; Standard: „Guten Tag, Sie sind mit der Mailbox von <Name> verbunden …“.

## Verbindungen verwalten

In der App unter ••• → Einstellungen → „Verbindungen“ steht für iPhone-Kalender, Gmail, WhatsApp über Unipile und Mailbox über Twilio, ob sie verbunden sind und wann zuletzt etwas ankam. Jede Verbindung lässt sich dort verbinden und trennen:

- Kalender trennen: Der Abo-Link wird ungültig. Das Abo auf dem iPhone zusätzlich löschen.
- Gmail trennen: klaudi nimmt keine Mails mehr an. Das Skript (ab Fassung 2) schaltet sich beim nächsten Lauf selbst ab. Eine ältere Fassung zeigt die App an, dann das Skript einmal neu einfügen.
- Unipile trennen: Der Webhook bei Unipile wird gelöscht, Antworten gehen nicht mehr über Unipile raus. Das WhatsApp-Konto bleibt bei Unipile verknüpft.
- Twilio verbinden: Gibt es genau eine Nummer im Twilio-Konto, stellt klaudi deren Anruf-Webhook selbst auf `/twilio/anruf`. Trennen: Anrufer hören „Diese Mailbox ist derzeit nicht aktiv“; die Rufumleitung am iPhone ausschalten.

## Kosten

**Kostenübersicht in der App** (Einstellungen → Kosten): Der Server schreibt bei jeder Nutzung den Verbrauch in die Tabelle `verbrauch` (je Monat, Dienst und Posten): Claude-Tokens je Modell (Eingang, Ausgang, Cache, Websuchen; nur Anfragen über `/claude/*` und den Stand-Lauf), KugelAudio-Sekunden und -Zeichen, Mailbox-Anrufe und Aufnahmesekunden, abgeschriebene Aufnahmen (Workers AI), WhatsApp-Nachrichten über Unipile und die Cloud API. `GET /api/kosten?monat=JJJJ-MM` liefert diese Zahlen und bei Twilio zusätzlich die echte Abrechnung des Monats (Usage Records). Bewertet wird in der App mit den Preisen aus `js/kosten.js`; Dollarkurs, KugelAudio-Preis und Fixkosten lassen sich in der App anpassen.

Cloudflare Workers und D1 im kostenlosen Plan: 100.000 Anfragen pro Tag, 5 Mio. gelesene und 100.000 geschriebene Zeilen pro Tag, 5 GB Speicher. Für eine Person mit mehreren Geräten reicht das deutlich.

## Tests

```bash
npm ci
npm test            # Server und End-to-End (braucht Playwright mit Chromium)
npm run test:server # nur Server
```
