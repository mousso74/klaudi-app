// Testdaten für lange Mails (1.15), erfunden
// Erfundene Testdaten
export const BOUNCE = `Betreff: Mail delivery failed: returning message to sender

Your email could not be delivered

The following recipient address(es) could not be reached:

* max@example.org

-------------------------------------------------------------------

Possible reasons:

${Array.from({ length: 12 }, (_, i) => `- Possible reason number ${i + 1} that makes this message long.`).join('\n\n')}

-------------------------------------------------------------------

Technical details:

- Error message for [max@example.org]
    SMTP error from remote server: 550-5.7.1 blocked
Final-Recipient:rfc822;max@example.org`;
export const LANG = `Betreff: Baubesprechung KW 49

Hallo Herr Muster,

${Array.from({ length: 30 }, (_, i) => `Punkt ${i + 1}: Zum Gewerk ${i + 1} gibt es folgenden Stand, bitte prüfen und Rückmeldung bis Freitag.`).join('\n\n')}

Ende des Protokolls.

Viele Grüße
Erika Beispiel

Beispiel Planung GmbH
Musterweg 1, 12345 Musterstadt
Geschäftsführer: E. Beispiel · Amtsgericht Musterstadt HRB 1

Am Mo., 30. Nov. 2026 um 10:00 Uhr schrieb Max Muster <max@example.org>:
> Bitte das Protokoll schicken.`;
export const VORLAGE = { titel: 'Baubesprechung KW 49', zusammenfassung: 'Protokoll der Baubesprechung', vermerke: [], entwuerfe: [], termine: [], aufgaben: [], aufgaben_erledigt: [], sicherheit: 0.9, rueckfrage: { frage: '', optionen: [] } };
export const daten = () => ({
  kontakte: [{ id: 'k_e', name: 'Erika Beispiel', email: 'erika@example.org' }],
  projekte: [{ id: 'p_m', name: 'Musterweg 3', status: 'läuft', beteiligte: [{ kontaktId: 'k_e' }], vermerke: [] }],
  eingang: [
    { id: 'e_bounce', richtung: 'ein', kanal: 'mail', von: 'Mail Delivery System', email: 'mailer-daemon@example.net', kontaktId: '', projektId: '', text: BOUNCE, zeit: new Date().toISOString(), status: 'neu', fotos: [] },
    { id: 'e_lang', richtung: 'ein', kanal: 'mail', von: 'Erika Beispiel', email: 'erika@example.org', kontaktId: 'k_e', projektId: 'p_m', text: LANG, zeit: new Date().toISOString(), status: 'vorgelegt', vorlage: VORLAGE, fotos: [] },
    { id: 'e_kurz', richtung: 'ein', kanal: 'wa', von: 'Erika Beispiel', kontaktId: 'k_e', projektId: 'p_m', text: 'Gerüst steht.', zeit: new Date().toISOString(), status: 'vorgelegt', vorlage: VORLAGE, fotos: [] }
  ]
});

