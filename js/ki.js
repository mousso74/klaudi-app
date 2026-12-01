// Claude-Anbindung. Der API-Schlüssel liegt nur auf dem Gerät (IndexedDB).
import Anthropic from '../vendor/anthropic.mjs';
import { isoTag, langDatum } from './hilfen.js';
import { kalenderHilfe, vorlagePruefen, kurznamen, nummernVon, adressenVon } from './rechnen.js';
import { STAND_SCHEMA, standAnfrage, standAnwenden, standEintraege } from './stand.js';
import { STANDARD_MODELL, ANBIETER, anbieterVon, modellFuer, mitErsatzmodell, jsonAus } from './anbieter.js';

export { STANDARD_MODELL };

export const STANDARD_STIL = `Kurze, direkte Sätze. Ein Gedanke pro Zeile. Fließtext, keine Aufzählungszeichen, kein Fettdruck.
Keine Floskeln, kein KI-Ton. Nur was dem Empfänger nützt.
Kunden, Käufer, Gewerke und Behörden: Sie-Form. Bitten klar als Frage formulieren, mit Datum, Uhrzeit und Ort.
WhatsApp geschäftlich: „Hallo Herr …,“ bzw. „Hallo Frau …,“ – Schluss „Viele Grüße“ plus Vorname/Name.
E-Mail geschäftlich: „Sehr geehrter Herr …,“ – Schluss „Mit herzlichen Grüßen“.
Nichts versprechen, was nicht im Kalender oder in der Nachricht steht.`;

function client(einst) {
  // Angemeldet: Anfragen laufen über den eigenen Server, der Schlüssel liegt nur dort.
  if (einst.server && einst.token) {
    return new Anthropic({ apiKey: 'ueber-server', baseURL: einst.server + '/claude', defaultHeaders: { 'x-klaudi-token': einst.token }, dangerouslyAllowBrowser: true, maxRetries: 2, timeout: 120000 });
  }
  if (!einst.apiKey) throw new Error('Nicht angemeldet. Bitte unter ••• → Einstellungen anmelden.');
  return new Anthropic({ apiKey: einst.apiKey, dangerouslyAllowBrowser: true, maxRetries: 2, timeout: 120000 });
}

const leerKontakt = { type: 'object', additionalProperties: false, required: ['name', 'firma', 'rolle', 'tel', 'email'],
  properties: { name: { type: 'string' }, firma: { type: 'string' }, rolle: { type: 'string' }, tel: { type: 'string' }, email: { type: 'string' } } };

const SCHEMA = {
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

function systemPrompt(einst) {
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

function kontextText(daten) {
  const { projekte, kontakte, termine } = daten;
  const kNach = Object.fromEntries(kontakte.map(k => [k.id, k]));
  const heute = new Date();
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

// aufgabe: ordnen, sprechen, ueberarbeiten, stand (je Aufgabe ein eigenes Modell möglich, siehe Einstellungen)
// info: wird mit dem tatsächlich benutzten Modell gefüllt (für „KI vergleichen“)
async function anfrage(einst, params, aufgabe = '', info = null) {
  const modell = params.model || modellFuer(einst, aufgabe);
  const anbieter = anbieterVon(modell);
  if (info) Object.assign(info, { modell, anbieter });
  if (anbieter !== 'claude') return anfrageServer(einst, modell, params, info);
  const c = client(einst);
  const basis = { max_tokens: 16000, ...params, model: modell };
  let antwort;
  if (!mitErsatzmodell(modell)) antwort = await c.messages.create(basis); // Haiku: kein Ersatzmodell
  else try {
    // Bei einer Ablehnung durch Sicherheitsfilter springt automatisch ein Ersatzmodell ein.
    antwort = await c.beta.messages.create({ ...basis, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' });
  } catch (e) {
    // Falls das Ersatzmodell-Feature für dieses Konto/Modell nicht verfügbar ist: normale Anfrage
    if (e instanceof Anthropic.BadRequestError) antwort = await c.messages.create(basis);
    else throw e;
  }
  if (info) Object.assign(info, { modell: antwort.model || modell, verbrauch: antwort.usage || null });
  if (antwort.stop_reason === 'refusal') throw new Error('Claude hat diese Anfrage abgelehnt.');
  if (antwort.stop_reason === 'max_tokens') throw new Error('Antwort war zu lang und wurde abgeschnitten.');
  const text = antwort.content.filter(b => b.type === 'text').map(b => b.text).join('');
  return text;
}

// ChatGPT und Kimi: immer über den eigenen Server, die Schlüssel liegen nur dort
async function anfrageServer(einst, modell, params, info) {
  const name = ANBIETER[anbieterVon(modell)].name;
  if (!(einst.server && einst.token)) throw new Error(`${name} geht nur über den klaudi-Server. Bitte anmelden oder Claude wählen.`);
  let r;
  try {
    r = await fetch(einst.server + '/api/ki', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + einst.token },
      body: JSON.stringify({ modell, system: params.system || '', messages: params.messages, schema: params.output_config?.format?.schema || null, effort: params.output_config?.effort || 'low', max_tokens: params.max_tokens || 16000 }) });
  } catch { throw new Error(`Keine Verbindung zum Server. Bist du online?`); }
  const t = await r.text(); let d = {}; try { d = JSON.parse(t); } catch {}
  if (!r.ok) throw new Error(d.fehler || (r.status === 404 ? 'Der Server ist noch nicht auf dem neuesten Stand (ChatGPT/Kimi fehlen dort).' : `${name}-Fehler (${r.status})`));
  if (info) Object.assign(info, { modell: d.modell || modell });
  if (d.stop === 'refusal') throw new Error(`${name} hat diese Anfrage abgelehnt.`);
  if (d.stop === 'max_tokens') throw new Error('Antwort war zu lang und wurde abgeschnitten.');
  return d.text || '';
}

export function fehlerText(e) {
  if (e instanceof Anthropic.AuthenticationError) return 'API-Schlüssel ungültig. Bitte in den Einstellungen prüfen.';
  if (e instanceof Anthropic.PermissionDeniedError) return 'Der API-Schlüssel hat keine Berechtigung für dieses Modell.';
  if (e instanceof Anthropic.RateLimitError) return 'Zu viele Anfragen. Bitte in einer Minute nochmal.';
  if (e instanceof Anthropic.APIConnectionError) return 'Keine Verbindung zu Claude. Bist du online?';
  if (e instanceof Anthropic.APIError) return `Claude-Fehler (${e.status ?? '?'}): ${e.message}`;
  return e?.message || String(e);
}

// Einen Eingang einordnen und Vorlage erzeugen
export async function ordnen(einst, daten, eingang) {
  const absender = eingang.von || (eingang.kanal === 'memo' ? 'ich (Chef, eigene Sprachnotiz)' : 'unbekannt');
  const inhalt = [];
  for (const f of (eingang.fotos || []).slice(0, 6)) {
    const m = /^data:(image\/\w+);base64,(.*)$/.exec(f);
    if (m) inhalt.push({ type: 'image', source: { type: 'base64', media_type: m[1], data: m[2] } });
  }
  inhalt.push({ type: 'text', text: `${kontextText(daten)}

NEUER EINGANG:
Kanal: ${eingang.kanal}
Absender: ${absender}${eingang.kontaktId ? ' (kontakt_id ' + eingang.kontaktId + ')' : ''}${eingang.tel ? ' · Nummer ' + eingang.tel : ''}${eingang.email ? ' · E-Mail ' + eingang.email : ''}${eingang.cc ? '\nCC: ' + eingang.cc : ''}${eingang.sprachnachricht ? '\n(Automatisch abgeschriebene Sprachaufnahme, Namen und Zahlen können verhört sein.)' : ''}${eingang.projektId ? '\nVom Chef bereits zugeordnetes Projekt: ' + eingang.projektId : ''}${eingang.regel?.gespraech ? '\nLAUFENDES GESPRÄCH: letzte Nachricht mit diesem Kontakt vor ' + eingang.regel.gespraech.minuten + ' Min. gehörte zu projekt_id ' + eingang.regel.gespraech.projektId : ''}${eingang.regel?.kandidaten?.length > 1 ? '\nAKTIVE PROJEKTE DES ABSENDERS: ' + eingang.regel.kandidaten.join(', ') : ''}${eingang.regel?.grund?.length ? '\nREGEL-TREFFER: ' + eingang.regel.grund.join(', ') + (eingang.regel.kontaktId ? ' · kontakt_id ' + eingang.regel.kontaktId : '') + (eingang.regel.projektId ? ' · projekt_id ' + eingang.regel.projektId : '') : ''}
Zeit: ${new Date(eingang.zeit).toLocaleString('de-DE')}
${eingang.fotos?.length ? eingang.fotos.length + ' Foto(s) angehängt.\n' : ''}Inhalt:
"""
${eingang.text || '(kein Text)'}
"""` });
  const text = await anfrage(einst, {
    system: systemPrompt(einst),
    messages: [{ role: 'user', content: inhalt }],
    output_config: { effort: einst.effort || 'low', format: { type: 'json_schema', schema: SCHEMA } }
  }, 'ordnen');
  const v = jsonAus(text);
  const offenIds = new Set((daten.aufgaben || []).filter(a => !a.erledigt).map(a => a.id));
  v.aufgaben_erledigt = (v.aufgaben_erledigt || []).filter(x => offenIds.has(x.aufgabe_id));
  if (!v.antwort_noetig && eingang.kanal !== 'memo') v.entwuerfe = (v.entwuerfe || []).filter(x => x.kanal === 'tel');
  return vorlagePruefen(v, daten.termine || []);
}

// ---------- Abrufen per Sprache (aisisto: Fragen mit Quelle, Vorlesen) ----------
const SPRECH_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['art', 'antwort', 'quellen', 'projekt_id', 'kontakt_id', 'nachricht', 'termin', 'vorlesen'],
  properties: {
    art: { type: 'string', enum: ['frage', 'ablage', 'nachricht', 'termin', 'vorlesen'], description: 'frage = er will etwas wissen; ablage = Diktat/Notiz zum Festhalten; nachricht = er verlangt ausdrücklich, dass jemandem geschrieben wird; termin = er verlangt ausdrücklich einen Termin oder eine Erinnerung; vorlesen = er will sich eine Nachricht, den Stand, Aufgaben, Termine oder Vermerke vorlesen lassen' },
    antwort: { type: 'string', description: 'Kurz und zum Vorlesen geeignet, ganze Sätze, ohne Listen. Bei frage: die Antwort. Weißt du es nicht aus den Daten: das ehrlich sagen. Bei nachricht/termin: ein Satz, was du vorbereitet hast.' },
    quellen: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['eingang_id', 'beschreibung'], properties: { eingang_id: { type: 'string' }, beschreibung: { type: 'string', description: 'z.B. „WhatsApp von Berger, 12.11.“' } } } },
    projekt_id: { type: 'string' }, kontakt_id: { type: 'string' },
    nachricht: { type: 'object', additionalProperties: false, required: ['kontakt_id', 'empfaenger', 'kanal', 'betreff', 'text'], properties: { kontakt_id: { type: 'string' }, empfaenger: { type: 'string' }, kanal: { type: 'string', enum: ['wa', 'mail', ''] }, betreff: { type: 'string' }, text: { type: 'string' } } },
    termin: { type: 'object', additionalProperties: false, required: ['titel', 'datum', 'uhrzeit', 'dauer_min', 'notiz', 'kontakt_id', 'erinnerung_min'], properties: { titel: { type: 'string' }, datum: { type: 'string' }, uhrzeit: { type: 'string' }, dauer_min: { type: 'integer' }, notiz: { type: 'string' }, kontakt_id: { type: 'string' }, erinnerung_min: { type: 'integer', description: 'Minuten vorher erinnern, 0 = keine' } } },
    vorlesen: { type: 'object', additionalProperties: false, required: ['was', 'eingang_ids', 'projekt_id'], properties: {
      was: { type: 'string', enum: ['nachrichten', 'stand', 'aufgaben', 'termine', 'vermerke', ''] },
      eingang_ids: { type: 'array', items: { type: 'string' }, description: 'Bei nachrichten: IDs der vorzulesenden Nachrichten, neueste zuerst, höchstens 5' },
      projekt_id: { type: 'string' } } }
  }
};

function wissen(daten, budget = 160000) {
  const pn = Object.fromEntries(daten.projekte.map(p => [p.id, p.name]));
  const kn = Object.fromEntries(daten.kontakte.map(k => [k.id, k.name]));
  const zeilen = [];
  let n = 0;
  for (const e of (daten.eingang || []).slice().sort((a, b) => b.zeit.localeCompare(a.zeit))) {
    const z = JSON.stringify({ id: e.id, zeit: e.zeit.slice(0, 16), kanal: e.kanal, richtung: e.richtung === 'aus' ? 'gesendet' : 'eingang', von: kn[e.kontaktId] || e.von || '', projekt: pn[e.projektId] || '', titel: e.vorlage?.titel || '', zusammenfassung: e.vorlage?.zusammenfassung || '', text: (e.text || '').slice(0, 700) });
    if (n + z.length > budget) break;
    zeilen.push(z); n += z.length;
  }
  const vermerke = daten.projekte.flatMap(p => (p.vermerke || []).map(v => ({ projekt: p.name, art: v.art, text: v.text, zeit: (v.zeit || '').slice(0, 10), quelle: v.quelle || '' })));
  const aufgaben = (daten.aufgaben || []).map(a => ({ text: a.text, faellig: a.faellig || '', erledigt: !!a.erledigt, projekt: pn[a.projektId] || '' }));
  return `NACHRICHTEN (neueste zuerst):\n${zeilen.join('\n')}\n\nVERMERKE:\n${JSON.stringify(vermerke)}\n\nAUFGABEN:\n${JSON.stringify(aufgaben)}`;
}

export async function sprechen(einst, daten, gesagt, { projektId = '', info = null } = {}) {
  const gesetzt = projektId && daten.projekte.find(p => p.id === projektId);
  const sys = systemPrompt(einst) + `

Aufgabe jetzt: Der Chef hat per Sprache etwas zu dir gesagt. Entscheide, was er will:
- frage: Beantworte sie NUR aus den Daten unten (Nachrichten, Vermerke, Aufgaben, Kalender, Kontakte, Projekte). Nenne in quellen jede Nachricht, auf die sich die Antwort stützt. Steht es nicht in den Daten, sag das ehrlich, rate nicht. Namen und Straßen können falsch erkannt sein: suche auch nach ähnlich klingenden.
- ablage: Er diktiert etwas zum Festhalten (Gesprächsnotiz, Zettel, Entscheidung). antwort: ein Satz, was du festhältst.
- nachricht: Nur wenn er ausdrücklich verlangt, jemandem zu schreiben. Formuliere die Nachricht in seinem Stil. Kanal WhatsApp, wenn eine Nummer bekannt ist, sonst E-Mail.
- termin: Nur wenn er ausdrücklich einen Termin oder eine Erinnerung verlangt. Datum aus der KALENDERHILFE. Ohne Dauer 60 Minuten.
- vorlesen: Er will sich etwas vorlesen lassen („Lies mir … vor“). Setze vorlesen.was (nachrichten, stand, aufgaben, termine, vermerke) und vorlesen.projekt_id; bei nachrichten die passenden eingang_ids (z.B. „die letzte Nachricht vom Elektriker“ → die neueste Nachricht dieses Kontakts). Die App liest den Originaltext vor; antwort: ein Satz für den Fall, dass nichts passt.
Nicht benötigte Felder leer lassen (leere Strings, 0, leere Listen).${gesetzt ? `
Der Chef spricht gerade auf der Seite des Projekts „${gesetzt.name}“ (projekt_id ${gesetzt.id}). Es gilt als gesetzt: projekt_id = ${gesetzt.id}, außer er nennt ausdrücklich ein anderes Projekt.` : ''}`;
  const text = await anfrage(einst, {
    system: sys,
    messages: [{ role: 'user', content: `${kontextText(daten)}\n\n${wissen(daten)}\n\nDER CHEF SAGT:\n"""\n${gesagt}\n"""` }],
    output_config: { effort: einst.effort || 'low', format: { type: 'json_schema', schema: SPRECH_SCHEMA } }
  }, 'sprechen', info);
  const r = jsonAus(text);
  if (gesetzt && !r.projekt_id) r.projekt_id = gesetzt.id;
  if (r.art === 'termin') { const v = vorlagePruefen({ termine: [{ ...r.termin, ersetzt_termin_id: '' }] }, daten.termine || []); r.termin = v.termine[0]; r.warnungen = v.warnungen; }
  if (r.art === 'nachricht') r.warnungen = vorlagePruefen({ entwuerfe: [r.nachricht] }).warnungen;
  return r;
}

// Entwurf per Anweisung überarbeiten („Donnerstag lieber um 9“)
export async function ueberarbeiten(einst, daten, entwurf, anweisung, eingang) {
  return (await anfrage(einst, {
    system: systemPrompt(einst) + '\n\nAufgabe jetzt: Überarbeite den Entwurf nach der Anweisung des Chefs. Gib NUR den neuen Nachrichtentext zurück, ohne Erklärung.',
    messages: [{ role: 'user', content: `${kontextText(daten)}

Ursprüngliche Nachricht (${eingang?.kanal || ''}, von ${eingang?.von || ''}):
"""
${eingang?.text || ''}
"""

Bisheriger Entwurf an ${entwurf.empfaenger}:
"""
${entwurf.text}
"""

Anweisung des Chefs: ${anweisung}` }],
    output_config: { effort: 'low' }
  }, 'ueberarbeiten')).trim();
}

export async function schluesselTesten(einst, modell = '') {
  await anfrage(einst, { max_tokens: 2000, messages: [{ role: 'user', content: 'Antworte nur mit: ok' }], output_config: { effort: 'low' }, ...(modell ? { model: modell } : {}) });
  return true;
}

// Dieselbe Frage an mehrere Modelle (nur lesen, es wird nichts gespeichert)
export async function vergleichen(einst, daten, frage, modelle) {
  return Promise.all(modelle.map(async modell => {
    const info = {}, t0 = Date.now();
    try {
      const r = await sprechen({ ...einst, modelle: { ...(einst.modelle || {}), sprechen: modell } }, daten, frage, { info });
      return { modell, ok: true, antwort: r.antwort, quellen: r.quellen || [], art: r.art, sek: (Date.now() - t0) / 1000 };
    } catch (e) { return { modell, ok: false, fehler: fehlerText(e), sek: (Date.now() - t0) / 1000 }; }
  }));
}

// Projektstand fortschreiben (gesammelt: beim Öffnen der Projektseite, wenn es Neues gibt)
export async function standFortschreiben(einst, p, daten) {
  const eintraege = standEintraege(p, daten.eingang || []);
  const { system, user } = standAnfrage(p, { eintraege, kontakte: daten.kontakte, aufgaben: daten.aufgaben, termine: daten.termine, einst });
  const text = await anfrage(einst, { system, messages: [{ role: 'user', content: user }], output_config: { effort: 'low', format: { type: 'json_schema', schema: STAND_SCHEMA } } }, 'stand');
  return standAnwenden(p, jsonAus(text), { eintraege, alleIds: (daten.eingang || []).filter(e => e.projektId === p.id).map(e => e.id) });
}
