import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ostern, feiertageBayern, feiertag, kw, kwFaelligkeit, wochentagFehler, kollisionen, vorlagePruefen, e164, regelZuordnung, zone, treffer, kalenderHilfe } from '../js/rechnen.js';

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
