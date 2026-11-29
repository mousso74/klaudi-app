# klaudi-Server (WhatsApp direkt)

Kleiner Cloudflare Worker zwischen der WhatsApp Business Cloud API und der klaudi-App.

- Meta schickt jede eingehende WhatsApp-Nachricht an `/webhook`. Der Server prüft die Signatur und puffert die Nachricht 30 Tage.
- Die App holt neue Nachrichten über `/api/eingang` ab (beim Öffnen und jede Minute, solange sie offen ist).
- Nach deiner Freigabe sendet die App die Antwort über `/api/senden`.
- Alle Schlüssel liegen nur im Worker, nicht auf dem iPhone und nicht im Code.

## Grenzen

- Eine private WhatsApp-Nummer lässt sich nicht anbinden. Es braucht eine Nummer auf der WhatsApp Business Platform (neu, oder eine WhatsApp-Business-App-Nummer im Coexistence-Modus).
- Freie Antworten gehen nur innerhalb von 24 Stunden nach der letzten Nachricht des Kunden. Danach öffnet klaudi den Chat in WhatsApp oder es braucht eine freigegebene Vorlage.
- Sprachnachrichten kommen als Hinweis an, nicht als Text.

## Einrichtung (einmalig, ca. 1 bis 2 Stunden)

### 1. Meta
1. Unter business.facebook.com ein Business-Portfolio anlegen (falls nicht vorhanden).
2. Unter developers.facebook.com eine App vom Typ „Business“ anlegen und das Produkt „WhatsApp“ hinzufügen.
3. Unter WhatsApp → API-Setup die Telefonnummer hinzufügen und verifizieren. Die **Phone-Number-ID** notieren.
4. Unter Business-Einstellungen → System-User einen System-User anlegen, der App zuweisen und ein **dauerhaftes Token** mit `whatsapp_business_messaging` und `whatsapp_business_management` erzeugen.
5. Unter App-Einstellungen → Allgemein das **App-Geheimnis** notieren.

### 2. Cloudflare
```bash
cd server
npm i -g wrangler          # oder npx wrangler …
wrangler login
wrangler kv namespace create KLAUDI   # id in wrangler.toml eintragen
wrangler secret put WA_TOKEN
wrangler secret put WA_PHONE_ID
wrangler secret put APP_SECRET
wrangler secret put VERIFY_TOKEN      # frei wählen
wrangler secret put APP_TOKEN         # langer Zufallswert, z.B. openssl rand -hex 32
wrangler deploy
```
Die Adresse lautet danach `https://klaudi.<dein-name>.workers.dev`.

### 3. Webhook bei Meta eintragen
WhatsApp → Konfiguration → Webhook:
- Callback-URL: `https://klaudi.<dein-name>.workers.dev/webhook`
- Verifizierungstoken: der Wert von `VERIFY_TOKEN`
- Feld `messages` abonnieren.

### 4. App verbinden
klaudi → ••• → Einstellungen → „WhatsApp direkt“: Server-Adresse und `APP_TOKEN` eintragen, speichern.
