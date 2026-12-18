// Einheitliche Übersicht (1.14): Kontakte „Heute“, Projekte nach Lautstärke, Aufgaben heute fällig
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kommunikation, projekteHeute, aufgabenHeute, ueberfaellig, partnerSchluessel, kuerzen, kommKurz, projektKurz, terminVorbei, rueckrufe, termineHeute, gleichDran } from '../js/uebersicht.js';

const HEUTE = '2026-12-01';
const z = (tag, uhr) => new Date(`${tag}T${uhr}:00`).toISOString();

test('Kontakte heute: je Person eine Zeile, ein- und ausgehend zusammen, neueste zuerst', () => {
  const eingang = [
    { id: 'e1', kanal: 'wa', richtung: 'ein', kontaktId: 'k1', zeit: z(HEUTE, '08:00'), projektId: 'p1' },
    { id: 'e2', kanal: 'wa', richtung: 'aus', kontaktId: 'k1', zeit: z(HEUTE, '08:10'), projektId: 'p1' },
    { id: 'e3', kanal: 'mail', richtung: 'aus', kontaktId: 'k1', zeit: z(HEUTE, '07:00'), projektId: 'p2' },
    { id: 'e4', kanal: 'mail', richtung: 'ein', kontaktId: 'k2', zeit: z(HEUTE, '09:30') },
    { id: 'e5', kanal: 'memo', richtung: 'ein', kontaktId: '', zeit: z(HEUTE, '10:00') }, // eigene Sprachnotiz zählt nicht
    { id: 'e6', kanal: 'wa', richtung: 'aus', kontaktId: 'k3', zeit: z('2026-11-30', '17:00') },
    { id: 'e7', kanal: 'wa', richtung: 'ein', kontaktId: 'k4', zeit: z('2026-11-26', '12:00') },
    { id: 'e8', kanal: 'wa', richtung: 'ein', kontaktId: 'k5', zeit: z('2026-11-20', '12:00') } // älter als 7 Tage
  ];
  const r = kommunikation(eingang, { heute: HEUTE });
  assert.deepEqual(r.heute.map(g => g.kontaktId), ['k2', 'k1']);
  const k1 = r.heute[1];
  assert.equal(k1.anzahl, 3); assert.equal(k1.aus, 2); assert.equal(k1.ein, 1);
  assert.equal(k1.letzte.id, 'e2');
  assert.deepEqual(k1.kanaele.sort(), ['mail', 'wa']);
  assert.deepEqual(k1.projektIds.sort(), ['p1', 'p2']);
  assert.deepEqual(r.gestern.map(g => g.kontaktId), ['k3']);
  assert.deepEqual(r.woche.map(g => g.kontaktId), ['k4']);
});

test('Kontakte heute: Gesendetes ohne Kontakt erscheint, nach Nummer zusammengefasst', () => {
  const eingang = [
    { id: 'a', kanal: 'wa', richtung: 'aus', kontaktId: '', tel: '0170 1234567', von: '+49 170 1234567', zeit: z(HEUTE, '11:00') },
    { id: 'b', kanal: 'wa', richtung: 'aus', kontaktId: '', tel: '+491701234567', zeit: z(HEUTE, '11:05') },
    { id: 'c', kanal: 'wa', richtung: 'aus', kontaktId: 'geloescht', tel: '+491701234567', zeit: z(HEUTE, '11:06') }
  ];
  const r = kommunikation(eingang, { heute: HEUTE, istKontakt: id => id !== 'geloescht' });
  assert.equal(r.heute.length, 1);
  assert.equal(r.heute[0].kontaktId, '');
  assert.equal(r.heute[0].anzahl, 3);
  assert.equal(r.heute[0].letzte.id, 'c');
  assert.equal(partnerSchluessel({ email: 'A@B.de' }), 'm:a@b.de');
});

test('Projekte heute: das lauteste zuerst, nicht das zuletzt aktive', () => {
  const projekte = [{ id: 'leise' }, { id: 'laut' }, { id: 'still', erstellt: '2026-11-02T08:00:00Z' }, { id: 'ungelesen' }, { id: 'frisch', erstellt: z(HEUTE, '09:00') }, { id: 'archiv', status: 'abgeschlossen' }];
  const eingang = [
    ...Array.from({ length: 5 }, (_, i) => ({ id: 'l' + i, projektId: 'laut', kanal: 'wa', zeit: z(HEUTE, '08:0' + i) })),
    { id: 's1', projektId: 'leise', kanal: 'wa', zeit: z(HEUTE, '12:00') }, // jüngste Nachricht, aber nur eine
    { id: 'ar', projektId: 'archiv', kanal: 'wa', zeit: z(HEUTE, '12:30') }, // abgeschlossen: bleibt im Archiv
    { id: 'alt', projektId: 'still', kanal: 'wa', zeit: z('2026-11-28', '12:00') },
    { id: 'u1', projektId: 'ungelesen', kanal: 'mail', zeit: z('2026-11-29', '12:00'), neu: true }
  ];
  const termine = [{ id: 't1', projektId: 'leise', datum: HEUTE }];
  const r = projekteHeute(projekte, { eingang, termine }, { heute: HEUTE, istNeu: e => !!e.neu });
  assert.deepEqual(r.map(x => x.p.id), ['laut', 'leise', 'frisch', 'ungelesen']);
  assert.equal(r[0].anzahl, 5);
  assert.equal(r[1].anzahl, 2); assert.equal(r[1].termine, 1);
  assert.equal(r[2].anzahl, 1, 'heute angelegt');
  assert.equal(r[3].anzahl, 0); assert.equal(r[3].neu, 1);
});

test('Aufgaben: heute fällig mit Überfälligem zuerst, Rest nach Datum, ohne Datum am Ende', () => {
  const aufgaben = [
    { id: 'a', text: 'Ohne Datum' },
    { id: 'b', text: 'Morgen', faellig: '2026-12-02' },
    { id: 'c', text: 'Heute', faellig: HEUTE },
    { id: 'd', text: 'Überfällig', faellig: '2026-11-27' },
    { id: 'e', text: 'Erledigt', faellig: '2026-11-20', erledigt: true }
  ];
  const r = aufgabenHeute(aufgaben, { heute: HEUTE });
  assert.deepEqual(r.faellig.map(a => a.id), ['d', 'c']);
  assert.equal(r.ueberfaellig, 1);
  assert.deepEqual(r.rest.map(a => a.id), ['b', 'a']);
  assert.equal(ueberfaellig(aufgaben[3], HEUTE), true);
  assert.equal(ueberfaellig(aufgaben[2], HEUTE), false);
  assert.equal(ueberfaellig(aufgaben[4], HEUTE), false);
});

test('Heute knapp: Zusammenfassung statt Text, höchstens 4 Einträge', () => {
  assert.equal(kommKurz({ proKanal: { wa: 2 }, ein: 1, aus: 1 }), '2 WhatsApp');
  assert.equal(kommKurz({ proKanal: { mail: 1, wa: 3 }, ein: 0, aus: 4 }), '3 WhatsApp · 1 Mail · von dir');
  assert.equal(projektKurz({ anzahl: 13, nachrichten: 12, termine: 1, neu: 2 }, 3), '12 Nachrichten · 1 Termin · 2 neu · 3 Aufgaben');
  assert.equal(projektKurz({ anzahl: 1, nachrichten: 1 }), '1 Nachricht');
  assert.equal(projektKurz({ anzahl: 1 }), 'heute angelegt');
  const l = [1, 2, 3, 4, 5, 6];
  assert.deepEqual(kuerzen(l), { zeigen: [1, 2, 3, 4], weitere: 2 });
  assert.deepEqual(kuerzen(l, true), { zeigen: l, weitere: 0 });
  assert.deepEqual(kuerzen([1, 2, 3, 4]), { zeigen: [1, 2, 3, 4], weitere: 0 });
});

test('Termin vorbei: nach dem Ende, ganztägig ab 18 Uhr', () => {
  const um = h => new Date(`${HEUTE}T${h}:00`);
  const t = { datum: HEUTE, uhrzeit: '10:00', dauerMin: 90 };
  assert.equal(terminVorbei(t, um('11:29')), false);
  assert.equal(terminVorbei(t, um('11:30')), true);
  assert.equal(terminVorbei({ datum: HEUTE, uhrzeit: '10:00' }, um('10:59')), false, 'ohne Dauer 60 Min.');
  assert.equal(terminVorbei({ datum: HEUTE, uhrzeit: '10:00' }, um('11:00')), true);
  assert.equal(terminVorbei({ datum: HEUTE, uhrzeit: '' }, um('17:59')), false);
  assert.equal(terminVorbei({ datum: HEUTE }, um('18:00')), true);
  assert.equal(terminVorbei({ datum: '2026-11-30' }, um('08:00')), true, 'gestern ganztägig');
  assert.equal(terminVorbei({ datum: '2026-12-02', uhrzeit: '07:00' }, um('23:00')), false);
  assert.equal(terminVorbei({}), false);
});

// ---------- 1.18 Home ----------
test('Zurückrufen: Mailbox-Anrufe der letzten 7 Tage, bis abgehakt, angerufen oder dem Anrufer geschrieben', () => {
  const ein = (id, x) => ({ id, richtung: 'ein', kanal: 'tel', tel: '+491700000001', zeit: '2026-12-18T08:00:00Z', status: 'vorgelegt', ...x });
  const liste = [
    ein('r1'),
    ein('r2', { tel: '+491700000002', zurueckgerufen: '2026-12-18T09:00:00Z' }),
    ein('r3', { tel: '+491700000003', vorlage: { entwuerfe: [{ kanal: 'tel', gesendet: '2026-12-18T09:00:00Z' }] } }),
    ein('r4', { tel: '+491700000004' }), { id: 'a4', richtung: 'aus', kanal: 'wa', tel: '+49 170 0000004', zeit: '2026-12-18T09:00:00Z' },
    ein('r5', { tel: '+491700000005', zeit: '2026-12-01T08:00:00Z' }),
    ein('r6', { kanal: 'wa', tel: '+491700000006' }),
    ein('r7', { tel: '+491700000007', status: 'nichtzugeordnet' }),
    ein('r8', { tel: '+491700000008', zeit: '2026-12-18T10:00:00Z' })];
  assert.deepEqual(rueckrufe(liste, { heute: '2026-12-18' }).map(e => e.id), ['r8', 'r1']);
});
test('Home: Termin in weniger als 60 Minuten rückt nach oben, Termine von heute nach Uhrzeit', () => {
  const t = [{ id: 'a', datum: '2026-12-18', uhrzeit: '14:30' }, { id: 'b', datum: '2026-12-18', uhrzeit: '10:00' }, { id: 'c', datum: '2026-12-18', uhrzeit: '' }, { id: 'd', datum: '2026-12-19', uhrzeit: '09:00' }];
  assert.deepEqual(termineHeute(t, '2026-12-18').map(x => x.id), ['c', 'b', 'a']);
  assert.deepEqual(gleichDran(t, new Date('2026-12-18T09:20:00')), { t: t[1], min: 40 });
  assert.equal(gleichDran(t, new Date('2026-12-18T08:50:00')), null, '70 Min: noch nicht');
  assert.equal(gleichDran(t, new Date('2026-12-18T10:03:00')).min, -3, 'läuft gerade an');
  assert.equal(gleichDran(t, new Date('2026-12-18T10:10:00')), null, 'schon 10 Min drin: nicht mehr oben');
});
