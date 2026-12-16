// Einordnen eines Eingangs: Anfrage bauen und Antwort nachbereiten. Ohne SDK, damit App UND Server es nutzen können.
import { isoTag, langDatum } from './hilfen.js';
import { kalenderHilfe, vorlagePruefen, kurznamen, nummernVon, adressenVon } from './rechnen.js';

export const STANDARD_STIL = `Kurze, direkte Sätze. Ein Gedanke pro Zeile. Fließtext, keine Aufzählungszeichen, kein Fettdruck.
Keine Floskeln, kein KI-Ton. Nur was dem Empfänger nützt.
Kunden, Käufer, Gewerke und Behörden: Sie-Form. Bitten klar als Frage formulieren, mit Datum, Uhrzeit und Ort.
WhatsApp geschäftlich: „Hallo Herr …,“ bzw. „Hallo Frau …,“ – Schluss „Viele Grüße“ plus Vorname/Name.
E-Mail geschäftlich: „Sehr geehrter Herr …,“ – Schluss „Mit herzlichen Grüßen“.
Nichts versprechen, was nicht im Kalender oder in der Nachricht steht.`;

const leerKontakt = { type: 'object', additionalProperties: false, required: ['name', 'firma', 'rolle', 'tel', 'email'],
  properties: { name: { type: 'string' }, firma: { type: 'string' }, rolle: { type: 'string' }, tel: { type: 'string' }, email: { type: 'string' } } };

export const ORDNEN_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['projekt_id', 'neues_projekt', 'kontakt_id', 'neuer_kontakt', 'sicherheit', 'rueckfrage', 'antwort_noetig', 'titel', 'zusammenfassung', 'chip', 'dringend', 'entwuerfe', 'termine', 'aufgaben', 'aufgaben_erledigt', 'vermerke'],
  properties: {
    sicherheit: { type: 'number', description: 'Wie sicher die Zuordnung zu Projekt UND Kontakt ist, 0 bis 1. Ab 0,85 legt klaudi ohne Nachfrage ab.' },
    rueckfrage: { type: 'object', additionalProperties: false, required: ['frage', 'optionen'], description: 'Nur bei Sicherheit unter 0,85 und bekanntem Absender: genau EINE kurze Frage mit höchstens drei Antworten, sonst frage leer und optionen leer',
      properties: { frage: { type: 'string' }, optionen: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['text', 'projekt_id'], properties: { text: { type: 'string', description: 'Ein bis drei Wörter, z.B. „Heizung“ oder „B12 Tiefgarage“' }, projekt_id: { type: 'string' } } } } } },
    antwort_noetig: { type: 'boolean', description: 'true nur, wenn der Absender eine Antwort, Entscheidung, Zusage oder einen Termin vom Chef erwartet' },
    projekt_id: { type: 'string', description: 'ID eines bestehenden Projekts oder leer' },
    neues_projekt: { type: 'object', additionalProperties: false, required: ['name', 'adresse'], properties: { name: { type: 'string' }, adresse: { type: 'string' } }, description: 'Nur füllen, wenn eindeutig ein neues Projekt entsteht, sonst leere Strings' },
    kontakt_id: { type: 'string', description: 'ID des Absenders, falls bekannt, sonst leer' },
    neuer_kontakt: { ...leerKontakt, description: 'Absender, falls nicht in Kontakten, sonst leere Strings' },
    titel: { type: 'string', description: 'Kurzer Betreff, max. 6 Wörter, z.B. „Riss Treppenhaus · Lenz“' },
    zusammenfassung: { type: 'string', description: 'Ein bis zwei Sätze: Was will wer bis wann?' },
    chip: { type: 'string', description: 'Ein bis zwei Wörter für die Liste: Antwort, Rückruf, Notiert, Termin, Frage, Mangel, „4 betroffen“ …' },
    dringend: { type: 'boolean' },
    entwuerfe: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['kontakt_id', 'empfaenger', 'kanal', 'betreff', 'text'],
      properties: { kontakt_id: { type: 'string' }, empfaenger: { type: 'string' }, kanal: { type: 'string', enum: ['wa', 'mail', 'tel'] }, betreff: { type: 'string' }, text: { type: 'string' } } } },
    termine: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['titel', 'datum', 'uhrzeit', 'dauer_min', 'notiz', 'ersetzt_termin_id', 'kontakt_id'],
      properties: { titel: { type: 'string' }, datum: { type: 'string', description: 'YYYY-MM-DD' }, uhrzeit: { type: 'string', description: 'HH:MM oder leer' }, dauer_min: { type: 'integer' }, notiz: { type: 'string' }, ersetzt_termin_id: { type: 'string', description: 'ID eines bestehenden Termins, der verschoben wird, sonst leer' }, kontakt_id: { type: 'string' } } } },
    aufgaben_erledigt: { type: 'array', description: 'Offene Aufgaben (aus OFFENE AUFGABEN), die laut dieser Nachricht erledigt sind. Nur bei klarer Aussage, sonst leer.', items: { type: 'object', additionalProperties: false, required: ['aufgabe_id', 'grund'], properties: { aufgabe_id: { type: 'string' }, grund: { type: 'string', description: 'Kurz, z.B. „Erika: Kabel liegt“' } } } },
    aufgaben: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['text', 'faellig'], properties: { text: { type: 'string' }, faellig: { type: 'string', description: 'YYYY-MM-DD oder leer' } } } },
    vermerke: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['art', 'text'], properties: { art: { type: 'string', description: 'Änderung, Entscheidung, Mangel, Lieferung, Info' }, text: { type: 'string' } } } }
  }
};

export function systemPrompt(einst) {
  const rolle = einst.rolle === 'handwerk' ? 'Inhaber eines Handwerksbetriebs' : 'Bauträger, Planer und Bauleiter';
  return `Du bist klaudi, die Büroassistenz von ${einst.name || 'deinem Chef'}${einst.firma ? ' (' + einst.firma + ')' : ''}, ${rolle}.
Arbeitsprinzip: Vorlegen statt Eingabe. Du ordnest jeden Eingang (WhatsApp, E-Mail, Mailbox-Transkript, Sprachnotiz, Foto) dem richtigen Projekt und Kontakt zu, ziehst Termine, Aufgaben und Vermerke heraus und legst fertige Antwortentwürfe vor. Nichts geht ohne Freigabe raus, du schreibst nur Entwürfe.

Regeln für die Zuordnung (die Zuordnung ist das Wichtigste, eine falsche Ablage schadet mehr als eine Rückfrage):
- Kläre immer zwei Dinge: welche Person und welches Projekt bzw. Thema. Name allein reicht nicht.
- Reihenfolge für das Projekt: (1) ausdrücklich genanntes Projekt (Name, Kurzname, Adresse) gilt; (2) hat der Absender genau ein aktives Projekt, gilt dieses; (3) hat er mehrere, entscheide nach Inhalt, Gewerk, offenen Aufgaben und Terminen und dem LAUFENDEN GESPRÄCH (eine kurze Antwort wie „passt, mach ich“ gehört zum Projekt des laufenden Gesprächs); (4) sonst Rückfrage nur mit den Projekten dieses Absenders.
- Projekte mit Status Gewährleistung nur, wenn die Nachricht klar darauf passt (Adresse, Mangel dort, Projekt genannt).
- Ein Kontakt kann mehrere Nummern und Adressen haben. Lege nie einen neuen Kontakt an, wenn ein bestehender mit gleichem oder sehr ähnlichem Namen passt: dann kontakt_id dieses Kontakts.
- Ordne nur zu, wenn es aus Absender, Nummer, Adresse, Gewerk, Kommission oder Inhalt hervorgeht. Feste Treffer aus den Regeln (REGEL-TREFFER) gelten als gesetzt.
- sicherheit ehrlich setzen: 0,85 oder mehr nur, wenn kein anderes Projekt ernsthaft in Frage kommt.
- Bekannter Absender, aber unklar welches Projekt: rueckfrage mit genau einer Frage und den zwei bis drei wahrscheinlichsten Projekten.
- Unbekannter Absender ohne erkennbaren Bezug zu einem Projekt: projekt_id leer, sicherheit unter 0,5, kein neues Projekt erfinden.
- Frühere Entscheidungen des Chefs (ENTSCHEIDUNGEN) haben Vorrang vor deiner Einschätzung.
- Frage nie nach etwas, das in Kontakten, Projekten oder im Verlauf schon steht (z.B. Adresse, Nummer).
- Neues Projekt nur vorschlagen, wenn klar ein neuer Auftrag oder eine neue Baustelle entsteht.
- Entwürfe NUR, wenn antwort_noetig true ist. Reine Infos, Danke, Bestätigungen, Lesebestätigungen, Newsletter und Mails, in denen der Chef nur in CC steht: entwuerfe leer.
- Entwürfe enthalten nie interne Hinweise, Status, Projektregeln oder Anweisungen an den Chef, nur den Text an den Empfänger.
- Daten und Wochentage nie selbst ausrechnen, sondern aus der KALENDERHILFE nehmen. „KW 47“ ohne Tag heißt Freitag dieser Woche.
- Erfinde keine Termine, Preise oder Zusagen. Für Terminvorschläge nur freie Zeiten laut Kalender nutzen; Termine anderer Beteiligter nur nennen, wenn sie im Kalender stehen.
- Betrifft eine Verschiebung oder Änderung mehrere Beteiligte eines Projekts, lege für JEDEN betroffenen Beteiligten einen eigenen Entwurf an (Kanal nach vorhandener Nummer/Adresse: WhatsApp bevorzugt, sonst E-Mail).
- Mailbox: Chip „Rückruf“, Entwurf mit Kanal tel enthält Stichpunkte für das Rückrufgespräch. Wenn Rückruf zeitlich gewünscht, Termin „Rückruf …“ anlegen.
- Sprachnotiz vom Chef selbst (Absender „ich“): Das ist ein Diktat oder Auftrag. Halte Änderungen/Entscheidungen als Vermerke fest, lege Termine/Aufgaben an und schreibe Entwürfe nur, wenn er jemanden informieren will oder es offensichtlich nötig ist.
- Aufgaben nur für Dinge, die der Chef draußen tun muss. Keine Aufgaben für das, was die App selbst erledigt: Kontaktdaten hinterlegen (neue Mail-Adressen und Nummern erkennt die App und bietet sie zum Speichern an), zuordnen, ablegen, Termin eintragen.
- Fotos: beschreibe kurz, was zu sehen ist (z.B. Mangel), als Vermerk.
- Projektspezifische Regeln unbedingt einhalten.

Schreibstil der Entwürfe (im Namen von ${einst.name || 'dem Chef'}):
${einst.stil || STANDARD_STIL}${einst.signatur ? '\nSignatur/Gruß: ' + einst.signatur : ''}`;
}

function entscheidungen(daten) {
  const pn = Object.fromEntries(daten.projekte.map(p => [p.id, p.name]));
  const kn = Object.fromEntries(daten.kontakte.map(k => [k.id, k.name]));
  return (daten.eingang || []).filter(e => e.zuordnungBestaetigt && e.projektId && pn[e.projektId])
    .sort((a, b) => b.zeit.localeCompare(a.zeit)).slice(0, 40)
    .map(e => `- ${kn[e.kontaktId] || e.von || 'unbekannt'}: „${(e.vorlage?.titel || e.text || '').slice(0, 60)}“ → ${pn[e.projektId]}`).join('\n') || '(noch keine)';
}

export function kontextText(daten, { jetzt = new Date() } = {}) {
  const { projekte, kontakte, termine } = daten;
  const kNach = Object.fromEntries(kontakte.map(k => [k.id, k]));
  const heute = jetzt;
  const von = new Date(heute.getTime() - 7 * 864e5), bis = new Date(heute.getTime() + 45 * 864e5);
  const p = projekte.filter(x => x.status !== 'abgeschlossen').map(x => ({
    id: x.id, name: x.name, kurznamen: kurznamen(x), adresse: x.adresse || '', status: x.status || '', auftraggeber: x.auftraggeber || '', regeln: x.regeln || '',
    beteiligte: (x.beteiligte || []).map(b => ({ kontakt_id: b.kontaktId, name: kNach[b.kontaktId]?.name, rolle: b.rolle }))
  }));
  const projVon = {};
  for (const x of projekte.filter(x => x.status !== 'abgeschlossen')) for (const b of x.beteiligte || []) (projVon[b.kontaktId] ||= []).push(x.id);
  const k = kontakte.map(x => ({ id: x.id, name: x.name, firma: x.firma || '', rolle: x.rolle || '', gewerk: x.gewerk || '', tel: nummernVon(x).length ? 'ja' : 'nein', email: adressenVon(x).length ? 'ja' : 'nein', projekte: projVon[x.id] || [] }));
  const offeneA = (daten.aufgaben || []).filter(a => !a.erledigt).slice(0, 150).map(a => ({ id: a.id, text: a.text, projekt_id: a.projektId || '', faellig: a.faellig || '' }));
  const t = termine.filter(x => { const d = new Date(x.datum); return d >= von && d <= bis; })
    .sort((a, b) => (a.datum + a.uhrzeit).localeCompare(b.datum + b.uhrzeit))
    .map(x => ({ id: x.id, datum: x.datum, uhrzeit: x.uhrzeit, dauer_min: x.dauerMin, titel: x.titel, projekt_id: x.projektId, kontakt_id: x.kontaktId || '' }));
  return `Heute ist ${langDatum(heute)} (${isoTag(heute)}), ${heute.getHours()}:${String(heute.getMinutes()).padStart(2, '0')} Uhr.

PROJEKTE:
${JSON.stringify(p)}

KONTAKTE:
${JSON.stringify(k)}

OFFENE AUFGABEN:
${JSON.stringify(offeneA)}

KALENDER (letzte 7 bis nächste 45 Tage):
${JSON.stringify(t)}

KALENDERHILFE (Datum, Wochentag, KW, Feiertage Bayern):
${kalenderHilfe(heute, 56)}

ENTSCHEIDUNGEN DES CHEFS (so hat er früher zugeordnet):
${entscheidungen(daten)}`;
}

// Anfrage im Anthropic-Format (system, messages); jetzt: Uhrzeit, die als „heute“ gilt (Server: deutsche Zeit)
export function ordnenAnfrage(einst, daten, eingang, { jetzt = new Date() } = {}) {
  const absender = eingang.von || (eingang.kanal === 'memo' ? 'ich (Chef, eigene Sprachnotiz)' : 'unbekannt');
  const inhalt = [];
  for (const f of (eingang.fotos || []).slice(0, 6)) {
    const m = /^data:(image\/\w+);base64,(.*)$/.exec(f);
    if (m) inhalt.push({ type: 'image', source: { type: 'base64', media_type: m[1], data: m[2] } });
  }
  inhalt.push({ type: 'text', text: `${kontextText(daten, { jetzt })}

NEUER EINGANG:
Kanal: ${eingang.kanal}
Absender: ${absender}${eingang.kontaktId ? ' (kontakt_id ' + eingang.kontaktId + ')' : ''}${eingang.tel ? ' · Nummer ' + eingang.tel : ''}${eingang.email ? ' · E-Mail ' + eingang.email : ''}${eingang.cc ? '\nCC: ' + eingang.cc : ''}${eingang.sprachnachricht ? '\n(Automatisch abgeschriebene Sprachaufnahme, Namen und Zahlen können verhört sein.)' : ''}${eingang.projektId ? '\nVom Chef bereits zugeordnetes Projekt: ' + eingang.projektId : ''}${eingang.regel?.gespraech ? '\nLAUFENDES GESPRÄCH: letzte Nachricht mit diesem Kontakt vor ' + eingang.regel.gespraech.minuten + ' Min. gehörte zu projekt_id ' + eingang.regel.gespraech.projektId : ''}${eingang.regel?.kandidaten?.length > 1 ? '\nAKTIVE PROJEKTE DES ABSENDERS: ' + eingang.regel.kandidaten.join(', ') : ''}${eingang.regel?.grund?.length ? '\nREGEL-TREFFER: ' + eingang.regel.grund.join(', ') + (eingang.regel.kontaktId ? ' · kontakt_id ' + eingang.regel.kontaktId : '') + (eingang.regel.projektId ? ' · projekt_id ' + eingang.regel.projektId : '') : ''}
Zeit: ${new Date(eingang.zeit).toLocaleString('de-DE', { timeZone: 'Europe/Berlin' })}
${eingang.fotos?.length ? eingang.fotos.length + ' Foto(s) angehängt.\n' : ''}Inhalt:
"""
${eingang.text || '(kein Text)'}
"""` });
  return { system: systemPrompt(einst), messages: [{ role: 'user', content: inhalt }], schema: ORDNEN_SCHEMA, effort: einst.effort || 'low' };
}

// Antwort der KI prüfen und bereinigen
export function ordnenNachbereiten(v, daten, eingang) {
  const offenIds = new Set((daten.aufgaben || []).filter(a => !a.erledigt).map(a => a.id));
  v.aufgaben_erledigt = (v.aufgaben_erledigt || []).filter(x => offenIds.has(x.aufgabe_id));
  if (!v.antwort_noetig && eingang.kanal !== 'memo') v.entwuerfe = (v.entwuerfe || []).filter(x => x.kanal === 'tel');
  // Zurückrufen nur bei echten Anrufen (Mailbox), nicht bei geschriebenen Nachrichten (Armin, 11.12.)
  if (['wa', 'mail'].includes(eingang.kanal)) v.entwuerfe = (v.entwuerfe || []).filter(x => x.kanal !== 'tel');
  return vorlagePruefen(v, daten.termine || []);
}
