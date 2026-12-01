// Lange Mails kürzer zeigen: Kern und Beiwerk (Signatur, Verlauf, Fehlerdetails) trennen (1.15)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nachrichtTeilen, beiwerkTitel, istUnzustellbar } from '../js/nachricht.js';
import { nachrichtText } from '../js/vorlesen.js';

// Erfundene Beispiele, keine echten Adressen
export const BOUNCE = `Betreff: Mail delivery failed: returning message to sender

Your email could not be delivered

The following recipient address(es) could not be reached:

* max@example.org

-------------------------------------------------------------------

Possible reasons:

- There may be a typo in the email address.

- The email address may no longer exist or may no longer be in use.

-------------------------------------------------------------------

Technical details:

- Error message for [max@example.org]
    SMTP error from remote server for TEXT command, host: mx.example.net reason: 550-5.7.1 blocked
Final-Recipient:rfc822;max@example.org
Action:failed
Status:5.0.0`;

export const LANGE_MAIL = `Betreff: AW: Fenster Musterweg 3

Hallo Herr Muster,

die Fenster für das 2. OG kommen am Donnerstag, Anlieferung ab 7 Uhr. Bitte den Kran bis 9 Uhr freihalten.

Mit freundlichen Grüßen
Erika Beispiel

Beispiel Fensterbau GmbH
Musterweg 1, 12345 Musterstadt
Tel. 0000 000000
Geschäftsführer: E. Beispiel · Amtsgericht Musterstadt HRB 1
Diese E-Mail enthält vertrauliche Informationen. Wenn Sie nicht der richtige Adressat sind, informieren Sie bitte sofort den Absender.

Am Mo., 30. Nov. 2026 um 10:00 Uhr schrieb Max Muster <
max@example.org>:
> Hallo Frau Beispiel,
> wann kommen die Fenster?
> Gruß Max Muster`;

test('Unzustellbar-Meldung: nur die Kernaussage, technische Details eingeklappt', () => {
  const e = { kanal: 'mail', von: 'Mail Delivery System', email: 'mailer-daemon@example.net', text: BOUNCE };
  assert.ok(istUnzustellbar(e));
  const r = nachrichtTeilen(e);
  assert.match(r.kern, /could not be delivered[\s\S]*\* max@example\.org$/);
  assert.doesNotMatch(r.kern, /Possible reasons|SMTP|Final-Recipient/);
  assert.match(r.rest, /^-{10,}[\s\S]*Possible reasons[\s\S]*Status:5\.0\.0$/);
  assert.deepEqual(r.was, ['Fehlerdetails']);
  assert.equal(beiwerkTitel(r.was), 'Technische Details');
  // erkannt auch nur am Betreff (Absender unbekannt)
  assert.ok(istUnzustellbar({ text: 'Betreff: Unzustellbar: Angebot\n\nDie Nachricht konnte nicht zugestellt werden.' }));
  assert.ok(!istUnzustellbar({ email: 'erika@example.org', von: 'Erika', text: 'Betreff: Fenster\n\nHallo' }));
});

test('Normale Mail: Gruß und Name bleiben, Firmenfuß und Zitatverlauf eingeklappt', () => {
  const r = nachrichtTeilen({ kanal: 'mail', text: LANGE_MAIL });
  assert.match(r.kern, /^Betreff: AW: Fenster[\s\S]*Kran bis 9 Uhr freihalten\.\n\nMit freundlichen Grüßen\nErika Beispiel$/);
  assert.match(r.rest, /^Beispiel Fensterbau GmbH[\s\S]*wann kommen die Fenster\?/);
  assert.deepEqual(r.was, ['Signatur', 'Verlauf']);
  assert.equal(beiwerkTitel(r.was), 'Signatur und älterer Verlauf');
});

test('Verlaufsmarken: Outlook-Kopf, Weitergeleitet, Zitat, „-- “, iPhone', () => {
  const fall = (text, kernEnde, art) => {
    const r = nachrichtTeilen({ kanal: 'mail', text });
    assert.ok(r.kern.endsWith(kernEnde), `Kern endet nicht auf „${kernEnde}“: ${JSON.stringify(r.kern)}`);
    assert.equal(r.was[0], art);
  };
  fall('Betreff: AW: Termin\n\nPasst, bis Mittwoch.\n\nVon: Max Muster <max@example.org>\nGesendet: Montag, 30. November 2026 10:00\nAn: Erika\nBetreff: Termin\n\nGeht Mittwoch?', 'Passt, bis Mittwoch.', 'Verlauf');
  fall('Betreff: WG: Angebot\n\nZur Info.\n\n---------- Forwarded message ---------\nFrom: Anbieter <a@example.org>\nDate: Mon\n\nAngebot anbei, gültig 4 Wochen.', 'Zur Info.', 'Verlauf');
  fall('Betreff: Re: Gerüst\n\nJa, steht ab Freitag.\n\n> Steht das Gerüst ab Freitag?\n> Danke und Gruß\n> Max', 'Ja, steht ab Freitag.', 'Verlauf');
  fall('Betreff: Rechnung\n\nRechnung kommt morgen.\n-- \nMax Muster\nMusterfirma GmbH\nMusterweg 1\n12345 Musterstadt', 'Rechnung kommt morgen.', 'Signatur');
  fall('Betreff: Schlüssel\n\nSchlüssel liegt im Briefkasten.\n\nVon meinem iPhone gesendet\n\n> Wo ist der Schlüssel?\n> Danke', 'Schlüssel liegt im Briefkasten.', 'Signatur');
});

test('Nichts eingeklappt: kurze Mails, WhatsApp, kurzer Fuß, reine Weiterleitung ohne eigenen Text', () => {
  const kurz = 'Betreff: Ok\n\nPasst.\n\nGruß\nMax';
  assert.deepEqual(nachrichtTeilen({ kanal: 'mail', text: kurz }), { kern: kurz, rest: '', was: [] });
  const wa = 'Hallo, die Fenster kommen Donnerstag.\n\nViele Grüße\nErika\nBeispiel Fensterbau GmbH\nMusterweg 1\n12345 Musterstadt';
  assert.equal(nachrichtTeilen({ kanal: 'wa', text: wa }).rest, '');
  // Fuß nur eine kurze Zeile: lohnt nicht
  const r = nachrichtTeilen({ kanal: 'mail', text: 'Betreff: Abnahme\n\nDie Abnahme ist am Freitag um 10 Uhr, bitte Protokoll mitbringen.\n\nViele Grüße\nErika\nTel. 0000' });
  assert.equal(r.rest, '');
  // Weiterleitung ohne eigenen Text: das Weitergeleitete ist der Inhalt
  const fw = 'Betreff: WG: Angebot\n\n---------- Forwarded message ---------\nFrom: Anbieter <a@example.org>\nDate: Mon\n\nAngebot anbei, gültig 4 Wochen. Bitte bis Freitag Bescheid geben.';
  assert.ok(nachrichtTeilen({ kanal: 'mail', text: fw }).kern.includes('Angebot anbei'));
});

test('Windows-Zeilenumbrüche und viele Leerzeilen', () => {
  const r = nachrichtTeilen({ kanal: 'mail', text: LANGE_MAIL.replace(/\n/g, '\r\n').replace('Hallo Herr Muster,', 'Hallo Herr Muster,\r\n\r\n\r\n\r\n') });
  assert.doesNotMatch(r.kern, /\r|\n{3}/);
  assert.match(r.kern, /Erika Beispiel$/);
});

test('Vorlesen liest bei Mails nur den Kern, nicht Signatur und Verlauf', () => {
  const d = { kontakte: [], projekte: [] };
  const t = nachrichtText({ kanal: 'mail', richtung: 'ein', von: 'Erika Beispiel', text: LANGE_MAIL, zeit: new Date().toISOString() }, d);
  assert.match(t, /Kran bis 9 Uhr freihalten/);
  assert.doesNotMatch(t, /Amtsgericht|wann kommen die Fenster/);
  const b = nachrichtText({ kanal: 'mail', richtung: 'ein', von: 'Mail Delivery System', email: 'mailer-daemon@example.net', text: BOUNCE, zeit: new Date().toISOString() }, d);
  assert.doesNotMatch(b, /SMTP|Possible reasons/);
});
