import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ostern, feiertageBayern, feiertag, kw, kwFaelligkeit, wochentagFehler, kollisionen, vorlagePruefen, e164, regelZuordnung, zone, treffer, kalenderHilfe, kontaktDatenImText, ausgehendZuordnung, antwortAdresse } from '../js/rechnen.js';

test('Ostern und Feiertage Bayern', () => {
  assert.equal(ostern(2026).toISOString().slice(0, 10), '2026-04-05');
  assert.equal(ostern(2027).getDate(), 28); // 28.03.2027
  const f = feiertageBayern(2026);
  assert.equal(f['2026-04-03'], 'Karfreitag');
  assert.equal(f['2026-06-04'], 'Fronleichnam');
  assert.equal(f['2026-05-14'], 'Christi Himmelfahrt');
  assert.equal(f['2026-08-15'], 'Mariä Himmelfahrt');
  assert.equal(f['2026-01-06'], 'Heilige Drei Könige');
  assert.equal(Object.keys(f).length, 13);
  assert.equal(feiertag('2026-12-25'), '1. Weihnachtstag');
  assert.equal(feiertag('2026-12-24'), '');
});

test('Kalenderwoche und KW-Fälligkeit (R23)', () => {
  assert.deepEqual(kw(new Date(2026, 10, 30)), { kw: 49, jahr: 2026 });
  assert.deepEqual(kw(new Date(2027, 0, 1)), { kw: 53, jahr: 2026 });
  assert.equal(kwFaelligkeit(47, 2026), '2026-11-20');
  assert.equal(kwFaelligkeit(14, 2026), '2026-04-02'); // Karfreitag 03.04. → Donnerstag
});

test('Wochentag passt nicht zum Datum (AISISTO-136)', () => {
  const heute = new Date(2026, 9, 1);
  assert.equal(wochentagFehler('Passt Ihnen Freitag, den 10.10.?', heute).length, 1);
  assert.match(wochentagFehler('Freitag, den 10.10.', heute)[0], /Samstag/);
  assert.deepEqual(wochentagFehler('Freitag, den 09.10. um 8 Uhr', heute), []);
  assert.deepEqual(wochentagFehler('Do. 8.10.2026', heute), []);
  assert.equal(wochentagFehler('Mo 31.11.', heute).length, 1); // gibt es nicht
  assert.deepEqual(wochentagFehler('Am 10.10. ohne Wochentag', heute), []);
});

test('Kollision, Feiertag, Vergangenheit, Standarddauer', () => {
  const termine = [{ id: 't1', titel: 'Abnahme', datum: '2026-12-01', uhrzeit: '10:00', dauerMin: 60 }];
  assert.equal(kollisionen({ datum: '2026-12-01', uhrzeit: '10:30', dauer_min: 30 }, termine).length, 1);
  assert.equal(kollisionen({ datum: '2026-12-01', uhrzeit: '11:00', dauer_min: 30 }, termine).length, 0);
  assert.equal(kollisionen({ datum: '2026-12-01', uhrzeit: '10:30', ersetzt_termin_id: 't1' }, termine).length, 0);
  const v = vorlagePruefen({ entwuerfe: [{ empfaenger: 'X', text: 'Dienstag, den 1.12. um 10:30' }], termine: [
    { titel: 'Besprechung', datum: '2026-12-01', uhrzeit: '10:30', dauer_min: 0, notiz: '' },
    { titel: 'Weihnachten', datum: '2026-12-25', uhrzeit: '', dauer_min: 60, notiz: '' },
    { titel: 'Alt', datum: '2026-11-01', uhrzeit: '', dauer_min: 60, notiz: '' }] }, termine, new Date(2026, 10, 29));
  assert.equal(v.termine[0].dauer_min, 60);
  assert.ok(v.warnungen.some(w => /überschneidet/.test(w)));
  assert.ok(v.warnungen.some(w => /Weihnachtstag/.test(w)));
  assert.ok(v.warnungen.some(w => /Vergangenheit/.test(w)));
  assert.ok(!v.warnungen.some(w => /Entwurf/.test(w)));
});

test('Rufnummern E.164 (R19)', () => {
  assert.equal(e164('0170 1234567'), '+491701234567');
  assert.equal(e164('+49 (170) 123-4567'), '+491701234567');
  assert.equal(e164('0049 170 1234567'), '+491701234567');
  assert.equal(e164('491701234567'), '+491701234567');
  assert.equal(e164(''), '');
});

test('Regel-Zuordnung: Nummer, Adresse, einziges Projekt, frühere Entscheidung', () => {
  const kontakte = [{ id: 'k1', name: 'Erika', tel: '0170 1234567' }, { id: 'k2', name: 'Bernd', email: 'b@x.de' }];
  const projekte = [{ id: 'p1', name: 'Alpha', adresse: 'Musterstraße 1, München', beteiligte: [{ kontaktId: 'k1' }] },
    { id: 'p2', name: 'Beta', adresse: 'Lindenweg 4', beteiligte: [{ kontaktId: 'k2' }] }, { id: 'p3', name: 'Gamma', beteiligte: [{ kontaktId: 'k2' }] }];
  let r = regelZuordnung({ tel: '+491701234567', text: 'Kabel liegt' }, { projekte, kontakte });
  assert.deepEqual([r.kontaktId, r.projektId], ['k1', 'p1']);
  r = regelZuordnung({ email: 'B@x.de', text: 'Frage zur Musterstr. 1' }, { projekte, kontakte });
  assert.deepEqual([r.kontaktId, r.projektId], ['k2', 'p1']);
  r = regelZuordnung({ email: 'b@x.de', text: 'Frage' }, { projekte, kontakte });
  assert.deepEqual([r.kontaktId, r.projektId], ['k2', '']); // zwei Projekte → offen
  r = regelZuordnung({ text: 'Zur Lindenweg 4 noch was' }, { projekte, kontakte });
  assert.equal(r.projektId, 'p2');
});

test('Zonen und Suche über alle Merkmale', () => {
  assert.equal(zone(0.9), 'sicher'); assert.equal(zone(0.6), 'rueckfrage'); assert.equal(zone(0.2), 'unklar');
  assert.ok(treffer('musterstr', ['Alpha', 'Musterstraße 1']));
  assert.ok(treffer('1701234567', ['Erika', '+49 170 1234567']));
  assert.ok(treffer('0170 1234567', ['Erika', '+49 170 1234567']));
  assert.ok(treffer('erika elektro', ['Erika', 'Elektro Test GmbH']));
  assert.ok(!treffer('heizung', ['Alpha', 'Musterstraße 1']));
  assert.ok(treffer('musterweg 2', ['Beta', 'Musterweg 2']));
  assert.ok(!treffer('musterweg 2', ['Alpha', 'Musterweg 1', 'Kabel 2026-12-02', '+49 170 1234562']), 'Hausnummer nur als ganzes Wort');
  assert.ok(treffer('12', ['Musterweg 12a'.replace('a', ' a')]));
  assert.match(kalenderHilfe(new Date(2026, 11, 24), 3), /2026-12-25 Fr KW52 Feiertag: 1\. Weihnachtstag/);
});

test('Absender-Vorschläge: Nummer sicher, WhatsApp-Name findet Mail-Kontakt, Suche über Firma', async () => {
  const { kontaktVorschlaege } = await import('../js/rechnen.js');
  const kontakte = [
    { id: 'k1', name: 'Erika Elektro', firma: 'Elektro Erika GmbH', email: 'erika@example.com', tel: '' },
    { id: 'k2', name: 'Bernd Berger', firma: 'Berger Bau', tel: '0170 1234567' },
    { id: 'k3', name: 'Dr. Anna Schmidt', firma: 'Statik Schmidt', tel: '' },
    { id: 'k4', name: 'Max Muster', firma: '', tel: '' },
  ];
  // gleiche Nummer gewinnt, unabhängig vom Namen
  let v = kontaktVorschlaege({ tel: '+491701234567', von: 'Bernie', waName: 'Bernie' }, kontakte);
  assert.equal(v[0].kontakt.id, 'k2'); assert.equal(v[0].grund, 'gleiche Nummer');
  // WhatsApp-Profilname passt zum Kontakt aus den Mails (ohne Titel)
  v = kontaktVorschlaege({ tel: '+491515555555', von: 'Anna Schmidt', waName: 'Anna Schmidt' }, kontakte);
  assert.equal(v[0].kontakt.id, 'k3'); assert.equal(v[0].grund, 'ähnlicher Name');
  // nur Vorname im Profil: schwacher Vorschlag
  v = kontaktVorschlaege({ tel: '+491515555555', von: 'Erika', waName: 'Erika' }, kontakte);
  assert.equal(v[0].kontakt.id, 'k1');
  // nur Nummer, kein Name: keine Vorschläge ohne Suche
  assert.deepEqual(kontaktVorschlaege({ tel: '+491515555555', von: '+49 151 5555555' }, kontakte), []);
  // Suche über Firma
  v = kontaktVorschlaege({ tel: '+491515555555', von: '+49 151 5555555' }, kontakte, 'statik');
  assert.deepEqual(v.map(x => x.kontakt.id), ['k3']);
  // höchstens max Treffer
  assert.equal(kontaktVorschlaege({}, kontakte, 'e', 2).length, 2);
});

test('Kontakte: mehrere Nummern, Sammeladressen, sichere und unsichere Doppelte, Vereinen', async () => {
  const m = await import('../js/rechnen.js');
  const cemMail = { id: 'k1', name: 'Cem Aydin', email: 'cem@fliesen-y.de', tel: '', erstellt: '2026-11-01' };
  const cemWa = { id: 'k2', name: 'Cem', tel: '0170 5555555', firma: '', erstellt: '2026-11-20' };
  const cemWa2 = { id: 'k3', name: 'C. Aydin', tel: '+491705555555', erstellt: '2026-11-25' };
  const info1 = { id: 'k4', name: 'Hans Bau', email: 'info@bau.de' }, info2 = { id: 'k5', name: 'Grete Bau', email: 'info@bau.de' };
  const thomas1 = { id: 'k6', name: 'Thomas Müller', firma: 'Elektro A' }, thomas2 = { id: 'k7', name: 'Dr. Thomas Müller', firma: 'Statik B' };
  const zentral1 = { id: 'k8', name: 'Büro Berger', tel: '089 1234567' }, zentral2 = { id: 'k9', name: 'Berger Disposition', tel: '+49 89 1234567' };
  assert.ok(m.istSammeladresse('info@bau.de')); assert.ok(m.istSammeladresse('Buero@x.de')); assert.ok(!m.istSammeladresse('cem@fliesen-y.de'));
  assert.ok(m.istMobil('0170 5555555')); assert.ok(!m.istMobil('089 1234567'));
  const paare = m.doppelteFinden([cemMail, cemWa, cemWa2, info1, info2, thomas1, thomas2, zentral1, zentral2]);
  const art = (a, b) => paare.find(x => [x.a.id, x.b.id].sort().join() === [a, b].sort().join())?.art;
  assert.equal(art('k2', 'k3'), 'sicher', 'gleiche Handynummer');
  assert.equal(art('k4', 'k5'), undefined, 'Sammeladresse nie');
  assert.equal(art('k8', 'k9'), undefined, 'Zentralnummer nie');
  assert.equal(art('k6', 'k7'), 'name', 'gleicher Name nur als Vorschlag');
  assert.equal(m.doppelteFinden([thomas1, thomas2], ['k6|k7']).length, 0, 'als verschieden markiert');
  // Vereinen: Nummern und Adressen sammeln, älterer bleibt, vollständigerer Name
  const [ziel, quelle] = m.zielVonPaar(cemWa2, cemWa);
  assert.equal(ziel.id, 'k2');
  let k = m.kontakteVereinen(ziel, quelle);
  k = m.kontakteVereinen(cemMail, k);
  assert.equal(k.id, 'k1'); assert.equal(k.name, 'Cem Aydin');
  assert.deepEqual(m.nummernVon(k), ['+491705555555']); assert.deepEqual(m.adressenVon(k), ['cem@fliesen-y.de']);
  assert.ok(m.hatNummer(k, '0170-5555555')); assert.deepEqual(k.vereint.sort(), ['k2', 'k3']);
  // Beteiligte einmalig
  assert.deepEqual(m.beteiligteEinmalig([{ kontaktId: 'a' }, { kontaktId: 'b', rolle: 'Elektro' }, { kontaktId: 'a', rolle: 'Fliesen' }]), [{ kontaktId: 'a', rolle: 'Fliesen' }, { kontaktId: 'b', rolle: 'Elektro' }]);
});

test('Zuordnung: Kurzname genannt, einziges aktives Projekt, Gewährleistung, mehrere Projekte, laufendes Gespräch, gesetztes Projekt', async () => {
  const { regelZuordnung, kurznamenVorschlag, projekteImText } = await import('../js/rechnen.js');
  assert.deepEqual(kurznamenVorschlag({ name: 'B12 Birkenstraße 12' }), ['B12', 'Birken']);
  assert.deepEqual(kurznamenVorschlag({ name: 'Lindenstraße 5 Lena' }), ['Linden', 'Lena']);
  const projekte = [
    { id: 'b12', name: 'B12 Birkenstraße 12', status: 'läuft', beteiligte: [{ kontaktId: 'cem' }, { kontaktId: 'erika' }] },
    { id: 'ost', name: 'Lindenstraße 5 Lena', status: 'läuft', beteiligte: [{ kontaktId: 'cem' }] },
    { id: 'obb', name: 'Ahornweg 7', status: 'Gewährleistung', beteiligte: [{ kontaktId: 'erika' }] },
    { id: 'alt', name: 'Altbau Lindenweg', status: 'abgeschlossen', beteiligte: [{ kontaktId: 'erika' }] },
    { id: 'ta', name: 'Testhaus Alpha', status: 'läuft', beteiligte: [] }, { id: 'tb', name: 'Testhaus Beta', status: 'läuft', beteiligte: [] }];
  const kontakte = [{ id: 'cem', name: 'Cem', tel: '0170 5555555', tels: ['089 777'] }, { id: 'erika', name: 'Erika', email: 'erika@x.de' }];
  const d = { projekte, kontakte };
  // ausdrücklich genannt (Kurzname), auch über eine zweite Nummer erkannt
  let r = regelZuordnung({ tel: '089 777', text: 'Fliesen für Lena kommen Freitag' }, d);
  assert.deepEqual([r.kontaktId, r.projektId, r.grund.at(-1)], ['cem', 'ost', 'Projekt genannt']);
  // Erika: B12 aktiv, Ahornweg nur Gewährleistung, Altbau abgeschlossen → einziges aktives Projekt
  r = regelZuordnung({ email: 'erika@x.de', text: 'Kabel liegt' }, d);
  assert.equal(r.projektId, 'b12');
  // Gewährleistung ausdrücklich genannt → zählt
  r = regelZuordnung({ email: 'erika@x.de', text: 'Riss im Haus Ahornweg 7' }, d);
  assert.equal(r.projektId, 'obb');
  // Cem hat zwei aktive Projekte → offen, Kandidaten für die Rückfrage, laufendes Gespräch als Hinweis
  const jetzt = new Date('2026-11-30T10:00:00Z');
  const eingang = [{ id: 'x1', kontaktId: 'cem', projektId: 'b12', zeit: '2026-11-30T09:00:00Z', status: 'abgelegt' }];
  r = regelZuordnung({ id: 'n', tel: '0170 5555555', text: 'passt, mach ich', zeit: jetzt.toISOString() }, { ...d, eingang });
  assert.equal(r.projektId, ''); assert.deepEqual(r.kandidaten.sort(), ['b12', 'ost']); assert.deepEqual(r.gespraech, { projektId: 'b12', minuten: 60 });
  // Gemeinsames Wort („Testhaus“) entscheidet nichts, eindeutiges schon
  assert.deepEqual(projekteImText('Im Testhaus fehlt was', projekte).map(p => p.id), []);
  assert.deepEqual(projekteImText('Testhaus Beta: Fenster', projekte).map(p => p.id), ['tb']);
  // Auf der Projektseite gesprochen: gesetzt, außer ein anderes Projekt wird genannt
  assert.equal(regelZuordnung({ text: 'Fenster bestellt' }, d, { gesetzt: 'tb' }).projektId, 'tb');
  assert.equal(regelZuordnung({ text: 'Für B12: Fenster bestellt' }, d, { gesetzt: 'tb' }).projektId, 'b12');
});

test('Projektstand: nur zugeordnete Nachrichten, Fortschreiben, Hand-Aussagen bleiben, Quellen geprüft', async () => {
  const { standEintraege, standVeraltet, standAnwenden, standAnfrage } = await import('../js/stand.js');
  const p = { id: 'p1', name: 'B12', stand: { bis: '2026-11-29T00:00:00Z', zeit: '2026-11-29T00:00:00Z', punkte: [{ id: 'h1', thema: 'Stand Bau', text: 'Estrich trocknet bis 10.12.', vonHand: true, quellen: [] }, { id: 'a1', thema: 'Offene Punkte', text: 'Fliesen fehlen', quellen: ['e0'] }] } };
  const eingang = [
    { id: 'e0', projektId: 'p1', zeit: '2026-11-28T10:00:00Z', status: 'abgelegt' },
    { id: 'e1', projektId: 'p1', zeit: '2026-11-30T08:00:00Z', status: 'abgelegt', text: 'Fliesen kommen Freitag' },
    { id: 'e2', projektId: 'p1', zeit: '2026-11-30T09:00:00Z', status: 'vorgelegt', text: 'noch nicht bestätigt' },
    { id: 'e3', projektId: 'p1', zeit: '2026-11-20T09:00:00Z', zugeordnet: '2026-11-30T09:30:00Z', zuordnungBestaetigt: true, status: 'nichtzugeordnet', text: 'alt, heute zugeordnet' },
    { id: 'e4', projektId: 'p2', zeit: '2026-11-30T09:00:00Z', status: 'abgelegt' }];
  assert.deepEqual(standEintraege(p, eingang).map(e => e.id), ['e3', 'e1']);
  assert.ok(standVeraltet(p, eingang)); assert.ok(!standVeraltet({ ...p, stand: { ...p.stand, bis: '2026-12-01' } }, eingang));
  const { user } = standAnfrage(p, { eintraege: standEintraege(p, eingang) });
  assert.match(user, /"von_hand":true/); assert.match(user, /Fliesen kommen Freitag/); assert.doesNotMatch(user, /noch nicht bestätigt/);
  // Claude lässt die Hand-Aussage weg und erfindet eine Quelle → Hand-Aussage kommt zurück, fremde Quelle fällt raus
  let n = standAnwenden(p, { punkte: [{ thema: 'Offene Punkte', text: 'Fliesen kommen Freitag', quellen: ['e1', 'erfunden'], von_hand_id: '', widerspruch: false, hinweis: '' }] }, { eintraege: standEintraege(p, eingang), alleIds: eingang.map(e => e.id), jetzt: '2026-11-30T10:00:00Z' });
  assert.deepEqual(n.stand.punkte.map(x => x.text), ['Fliesen kommen Freitag', 'Estrich trocknet bis 10.12.']);
  assert.deepEqual(n.stand.punkte[0].quellen, ['e1']);
  assert.equal(n.stand.bis, '2026-11-30T09:30:00Z'); assert.equal(n.stand.zeit, '2026-11-30T10:00:00Z');
  // Widerspruch: Text bleibt, wird markiert
  n = standAnwenden(p, { punkte: [{ thema: 'x', text: 'egal', quellen: [], von_hand_id: 'h1', widerspruch: true, hinweis: 'Estrich erst am 20.12. trocken' }] }, { eintraege: [], alleIds: [] });
  assert.equal(n.stand.punkte[0].text, 'Estrich trocknet bis 10.12.'); assert.equal(n.stand.punkte[0].widerspruch, true); assert.match(n.stand.punkte[0].hinweis, /20\.12\./);
});

test('Kontaktdaten aus der Nachricht: nur was beim Kontakt fehlt, keine Beträge oder Daten als Nummer', () => {
  const k = { tel: '+491701234567', emails: ['alt@muster.de'] };
  const r = kontaktDatenImText(['Hier meine Mail: Max.Muster@Muster-Bau.de. Büro 089 12345678, mobil 0170 1234567', 'Rechnung vom 2026-11-30 über 12.500,00 €, alt@muster.de'], k);
  assert.deepEqual(r.emails, ['max.muster@muster-bau.de']);
  assert.deepEqual(r.tels, ['+498912345678']);
  assert.deepEqual(kontaktDatenImText(['Danke, passt so.'], k), { emails: [], tels: [] });
});

test('Selbst gesendete Nachricht: Kontakt über Nummer/Adresse/Chat, Projekt über Gespräch, aus klaudi Gesendetes wird ersetzt', () => {
  const projekte = [{ id: 'p1', name: 'Haus Alpha', adresse: 'Musterweg 1', status: 'läuft', beteiligte: [{ kontaktId: 'k1' }] },
    { id: 'p2', name: 'Haus Beta', adresse: 'Musterweg 2', status: 'läuft', beteiligte: [{ kontaktId: 'k1' }, { kontaktId: 'k2' }] }];
  const kontakte = [{ id: 'k1', name: 'Erika', tel: '0170 1234567', email: 'erika@example.com' }, { id: 'k2', name: 'Bernd', tel: '0171 1111111' }];
  const jetzt = new Date('2026-11-30T18:00:00Z');
  const vor = min => new Date(jetzt.getTime() - min * 60000).toISOString();
  const aus = x => ({ id: 'up_x', richtung: 'aus', kanal: 'wa', zeit: jetzt.toISOString(), roh: true, text: 'Passt, komme morgen.', ...x });
  // laufendes Gespräch: letzte Nachricht von Erika gehörte zu Beta
  let eingang = [{ id: 'e1', richtung: 'ein', kanal: 'wa', kontaktId: 'k1', projektId: 'p2', zeit: vor(30), text: 'Fliesen Beta?' }];
  assert.deepEqual(ausgehendZuordnung(aus({ tel: '+491701234567' }), { projekte, kontakte, eingang }), { kontaktId: 'k1', projektId: 'p2', doppelt: '', bezug: '' });
  // Gespräch älter als 24 h zählt nicht; Erika hat zwei Projekte → kein Projekt
  eingang = [{ ...eingang[0], zeit: vor(60 * 30) }];
  assert.equal(ausgehendZuordnung(aus({ tel: '+491701234567' }), { projekte, kontakte, eingang }).projektId, '');
  // Projekt im Text genannt gewinnt
  assert.equal(ausgehendZuordnung(aus({ tel: '+491701234567', text: 'Zu Alpha: passt.' }), { projekte, kontakte, eingang }).projektId, 'p1');
  // einziges Projekt des Kontakts
  assert.equal(ausgehendZuordnung(aus({ tel: '+491711111111' }), { projekte, kontakte, eingang: [] }).projektId, 'p2');
  // Mail: Kontakt über Adresse
  assert.equal(ausgehendZuordnung(aus({ kanal: 'mail', email: 'erika@example.com', text: 'Betreff: Abnahme\n\nHallo' }), { projekte, kontakte, eingang: [] }).kontaktId, 'k1');
  // unbekannte Nummer, aber früher im selben Chat zugeordnet
  eingang = [{ id: 'e2', richtung: 'ein', kanal: 'wa', kontaktId: 'k2', projektId: 'p2', unipileChat: 'chat_9', zeit: vor(10), text: 'Hallo' }];
  assert.deepEqual(ausgehendZuordnung(aus({ tel: '', unipileChat: 'chat_9' }), { projekte, kontakte, eingang }), { kontaktId: 'k2', projektId: 'p2', doppelt: '', bezug: '' });
  // aus klaudi über den WhatsApp-Link gesendet: dieser Eintrag wird ersetzt, Projekt und Bezug bleiben
  eingang = [{ id: 'e_k', richtung: 'aus', kanal: 'wa', kontaktId: 'k1', projektId: 'p1', zeit: vor(2), text: 'Passt,  komme morgen.', ausKlaudi: true, bezug: 'e0' }];
  assert.deepEqual(ausgehendZuordnung(aus({ tel: '+491701234567' }), { projekte, kontakte, eingang }), { kontaktId: 'k1', projektId: 'p1', doppelt: 'e_k', bezug: 'e0' });
  // Mail aus klaudi (mailto): Gmail liefert Betreff, Text und Signatur → trotzdem erkannt
  eingang = [{ id: 'e_m', richtung: 'aus', kanal: 'mail', kontaktId: 'k1', projektId: 'p2', zeit: vor(20), text: 'Sehr geehrte Frau Erika,\nanbei der Plan.', ausKlaudi: true }];
  assert.equal(ausgehendZuordnung(aus({ kanal: 'mail', email: 'erika@example.com', text: 'Betreff: Plan\n\nSehr geehrte Frau Erika,\r\nanbei der Plan.\n\nViele Grüße' }), { projekte, kontakte, eingang }).doppelt, 'e_m');
  // anderer Text, anderer Kontakt oder zu alt: kein Ersetzen
  assert.equal(ausgehendZuordnung(aus({ tel: '+491701234567', text: 'Etwas anderes' }), { projekte, kontakte, eingang: [{ ...eingang[0], kanal: 'wa', text: 'Passt' }] }).doppelt, '');
  assert.equal(ausgehendZuordnung(aus({ tel: '+491711111111' }), { projekte, kontakte, eingang: [{ id: 'x', richtung: 'aus', kanal: 'wa', kontaktId: 'k1', zeit: vor(2), text: 'Passt, komme morgen.', ausKlaudi: true }] }).doppelt, '');
  assert.equal(ausgehendZuordnung(aus({ tel: '+491701234567' }), { projekte, kontakte, eingang: [{ id: 'x', richtung: 'aus', kanal: 'wa', kontaktId: 'k1', zeit: vor(60 * 8), text: 'Passt, komme morgen.', ausKlaudi: true }] }).doppelt, '');
});

test('Antwort auf Mail: geht an die Absenderadresse der Mail (Reply-To vor From), nicht an die Hauptadresse des Kontakts', () => {
  const k = { id: 'k1', name: 'Max Muster', email: 'max@firma.example', emails: ['max.privat@example.com'] };
  const e = { kanal: 'mail', richtung: 'ein', email: 'max.privat@example.com', kontaktId: 'k1' };
  // Kontakt hat andere Hauptadresse: Antwort trotzdem an die Adresse, von der die Mail kam
  assert.equal(antwortAdresse(e, { kanal: 'mail', kontakt_id: 'k1' }, k), 'max.privat@example.com');
  // Claude hat den Kontakt erkannt, Zuordnung noch nicht gespeichert
  assert.equal(antwortAdresse({ ...e, kontaktId: '', vorlage: { kontakt_id: 'k1' } }, { kanal: 'mail', kontakt_id: 'k1' }, k), 'max.privat@example.com');
  // Kontakt hat gar keine Adresse (z.B. nur aus WhatsApp bekannt)
  assert.equal(antwortAdresse(e, { kanal: 'mail', kontakt_id: 'k1' }, { id: 'k1', name: 'Max', tel: '+49170' }), 'max.privat@example.com');
  // ohne Kontakt-ID: erster Entwurf antwortet dem Absender
  assert.equal(antwortAdresse(e, { kanal: 'mail', kontakt_id: '' }, null, 0), 'max.privat@example.com');
  // Reply-To hat Vorrang
  assert.equal(antwortAdresse({ ...e, antwortAn: 'assistenz@example.com' }, { kanal: 'mail', kontakt_id: 'k1' }, k), 'assistenz@example.com');
  // Entwurf an einen anderen Beteiligten: dessen Kontaktadresse
  const b = { id: 'k2', name: 'Bea Bau', email: 'bea@example.com' };
  assert.equal(antwortAdresse(e, { kanal: 'mail', kontakt_id: 'k2' }, b, 1), 'bea@example.com');
  assert.equal(antwortAdresse(e, { kanal: 'mail', kontakt_id: '' }, null, 1), '');
  // Eingang war keine Mail (WhatsApp): Kontaktadresse
  assert.equal(antwortAdresse({ kanal: 'wa', richtung: 'ein', tel: '+49170', kontaktId: 'k1' }, { kanal: 'mail', kontakt_id: 'k1' }, k), 'max@firma.example');
  // WhatsApp-Entwurf: keine Adresse
  assert.equal(antwortAdresse(e, { kanal: 'wa', kontakt_id: 'k1' }, k), '');
});

test('Schon selbst beantwortet (1.16): eigene Antwort danach an denselben Kontakt, nicht aus klaudi, nicht anderes Projekt, höchstens 7 Tage', async () => {
  const { eigeneAntwort } = await import('../js/rechnen.js');
  const h = n => new Date(Date.UTC(2026, 11, 14, 8) + n * 3600e3).toISOString();
  const e = { id: 'e1', richtung: 'ein', kanal: 'mail', kontaktId: 'k1', email: 'max@example.org', projektId: 'p1', zeit: h(0) };
  const aus = (id, x) => ({ id, richtung: 'aus', kanal: 'mail', kontaktId: 'k1', projektId: 'p1', zeit: h(2), ...x });
  assert.equal(eigeneAntwort(e, [e, aus('a1')])?.id, 'a1');
  assert.equal(eigeneAntwort(e, [e, aus('a0', { zeit: h(-1) })]), null, 'vorher geschrieben zählt nicht');
  assert.equal(eigeneAntwort(e, [e, aus('a2', { ausKlaudi: true })]), null, 'aus klaudi gesendet: läuft über den Entwurf');
  assert.equal(eigeneAntwort(e, [e, aus('a3', { projektId: 'p2' })]), null, 'anderes Projekt');
  assert.equal(eigeneAntwort(e, [e, aus('a4', { zeit: h(24 * 8) })]), null, 'nach mehr als 7 Tagen');
  assert.equal(eigeneAntwort(e, [e, aus('a5', { kontaktId: 'k2' })]), null, 'anderer Kontakt');
  assert.equal(eigeneAntwort(e, [e, aus('a6', { kontaktId: '', email: 'Max@Example.org', projektId: '' })])?.id, 'a6', 'gleiche Adresse, noch ohne Kontakt');
  const wa = { id: 'w1', richtung: 'ein', kanal: 'wa', kontaktId: '', tel: '+49 170 1234567', zeit: h(0) };
  assert.equal(eigeneAntwort(wa, [wa, { id: 'w2', richtung: 'aus', kanal: 'wa', tel: '01701234567', zeit: h(1) }])?.id, 'w2', 'gleiche Nummer');
  assert.equal(eigeneAntwort({ ...e, richtung: 'aus' }, [aus('a1')]), null);
  // Mails: Betreff muss passen (Re:/AW: zählen nicht)
  const m = { ...e, text: 'Betreff: Fugenfarbe Bad\n\nWelche Farbe?' };
  assert.equal(eigeneAntwort(m, [m, aus('r1', { text: 'Betreff: AW: Re: Fugenfarbe Bad\n\nGrau.' })])?.id, 'r1');
  assert.equal(eigeneAntwort(m, [m, aus('r2', { text: 'Betreff: Rechnung 12\n\nBitte zahlen.' })]), null, 'andere Mail an denselben Kontakt');
  // die früheste Antwort zählt
  assert.equal(eigeneAntwort(e, [aus('spaet', { zeit: h(5) }), e, aus('frueh', { zeit: h(1) })])?.id, 'frueh');
});

test('Gesperrte Absender: Nummer, Adresse oder Name ohne beides', async () => {
  const { istGesperrt } = await import('../js/rechnen.js');
  const g = [{ tel: '0170 1112223' }, { email: 'Werbung@Example.org' }, { name: 'Gruppe Bau' }];
  assert.equal(istGesperrt({ tel: '+491701112223' }, g), true);
  assert.equal(istGesperrt({ email: 'werbung@example.org' }, g), true);
  assert.equal(istGesperrt({ von: 'Gruppe Bau' }, g), true);
  assert.equal(istGesperrt({ von: 'Gruppe Bau', tel: '+4917099' }, g), false);
  assert.equal(istGesperrt({ email: 'x@example.org' }, g), false);
  assert.equal(istGesperrt({ email: 'x@example.org' }, undefined), false);
});
