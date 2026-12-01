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
- **Gleiche Ordnung auf allen drei Reitern:** oben, was heute los ist, darunter die ganze Liste eingeklappt mit Suche. Projekte: das Projekt mit den meisten Nachrichten und Terminen heute zuerst. Kontakte: mit wem du heute geschrieben hast, auch deine gesendeten WhatsApps und Mails, Gestern und die Tage davor zum Aufklappen; Gesendetes an unbekannte Nummern lässt sich dort zuordnen. Kalender: heute fällige Aufgaben, Überfälliges rot.
- **Sprachnotiz** über das Mikrofon unten, **Fotos** über die Kamera.
- **Vorlesen von überall:** Sprich „Lies mir den Bautenstand M93 vor“ oder „Lies die letzte Nachricht von Kian vor“ ins Mikrofon unten. Oder halte eine Nachricht, eine Aufgabe, einen Termin, den Stand, ein Projekt oder einen Kontakt gedrückt und lass los. Der Balken unten zeigt, was gelesen wird, mit Pause und Stopp.
- Backup als Datei, Startpaket zum Einfügen.
- **Kosten** unter Einstellungen: was Claude, KugelAudio, Twilio, Unipile und das Abschreiben im Monat kosten, mit Fixkosten und als Datei (CSV).

## Konto und Geräte

- Mit dem klaudi-Server (`server/`, Cloudflare Worker + D1) meldest du dich auf jedem Gerät mit deinem Passwort an und hast überall denselben Stand. Änderungen gleichen sich nach 1,5 Sekunden ab, beim Öffnen der App und alle 30 Sekunden. Offline-Änderungen werden nachgereicht.
- Der Anthropic-Schlüssel liegt nur auf dem Server. Auf dem Gerät liegt nur ein Sitzungsschlüssel.
- Einrichtung ohne Terminal: siehe [server/README.md](server/README.md).
- Ohne Server läuft die App auch nur lokal mit eigenem Schlüssel.
- Im Repo stehen keine persönlichen Daten. Projekte kommen per Startpaket.
- iOS: Die Home-Bildschirm-App hat einen eigenen Speicher, getrennt von Safari. Einfach dort ebenfalls anmelden.

## Aufbau

Kein Build-Schritt. `index.html`, `app.css`, `js/*.js`, `sw.js` (Offline), `vendor/anthropic.mjs` (gebündeltes `@anthropic-ai/sdk` 1.8.0).

## Tests

Vor jedem Release läuft die komplette Suite: `npm test` (Server gegen echten Worker mit lokaler D1, End-to-End mit zwei iPhones in Playwright, Attrappen für Claude und WhatsApp). GitHub Actions führt bei jedem Push die Servertests aus, der Server wird nur nach grünen Tests veröffentlicht.
