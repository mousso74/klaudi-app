# klaudi

Persönliche klaudi-App fürs iPhone: WhatsApp, E-Mail, Mailbox, Sprachnotizen und Fotos landen im richtigen Projekt, die Antwort liegt bereit, du gibst frei.

Läuft als Web-App (PWA) über GitHub Pages: in Safari öffnen → Teilen → „Zum Home-Bildschirm“.

## Funktionen

- **Bitte kurz prüfen:** Jeder Eingang wird von Claude dem Projekt und Kontakt zugeordnet, mit Zusammenfassung, Terminen, Aufgaben, Vermerken und fertigen Antwortentwürfen.
- **Freigabe:** Ein Tipp öffnet WhatsApp, Mail oder Telefon mit dem fertigen Text. Mit WhatsApp-Server (siehe `server/`) geht die Antwort direkt raus. Ohne Freigabe geht nichts raus.
- **Korrektur per Sprache:** „Donnerstag lieber um 9“ → Entwurf wird angepasst.
- **Verschiebungen:** Betrifft eine Änderung mehrere Gewerke, liegt für jeden Beteiligten ein eigener Entwurf bereit.
- **Projekte** mit Verlauf, Beteiligten, Terminen, Aufgaben, Vermerken, Fotos und eigenen Regeln für die Entwürfe.
- **Kontakte** mit allen Projekten und dem letzten Austausch.
- **Kalender** mit Wochenansicht und Export in den iPhone-Kalender (.ics).
- **Sprachnotiz** über das Mikrofon unten, **Fotos** über die Kamera.
- Backup als Datei, Startpaket zum Einfügen.

## Daten und Schlüssel

- Alle Daten liegen nur auf dem Gerät (IndexedDB). Im Repo stehen keine persönlichen Daten.
- Der Anthropic-API-Schlüssel wird in der App eingegeben und bleibt auf dem Gerät. Anfragen gehen direkt vom iPhone an die Claude API.
- Achtung iOS: Die Home-Bildschirm-App hat einen eigenen Speicher, getrennt von Safari.

## Aufbau

Kein Build-Schritt. `index.html`, `app.css`, `js/*.js`, `sw.js` (Offline), `vendor/anthropic.mjs` (gebündeltes `@anthropic-ai/sdk` 1.8.0).
