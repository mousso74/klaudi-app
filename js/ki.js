// Claude-Anbindung. Der API-Schlüssel liegt nur auf dem Gerät (IndexedDB).
import Anthropic from '../vendor/anthropic.mjs';
import { isoTag, langDatum } from './hilfen.js';

export const STANDARD_MODELL = 'claude-opus-5-5';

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
  required: ['projekt_id', 'neues_projekt', 'kontakt_id', 'neuer_kontakt', 'titel', 'zusammenfassung', 'chip', 'dringend', 'entwuerfe', 'termine', 'aufgaben', 'vermerke'],
  properties: {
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
    aufgaben: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['text', 'faellig'], properties: { text: { type: 'string' }, faellig: { type: 'string', description: 'YYYY-MM-DD oder leer' } } } },
    vermerke: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['art', 'text'], properties: { art: { type: 'string', description: 'Änderung, Entscheidung, Mangel, Lieferung, Info' }, text: { type: 'string' } } } }
  }
};

function systemPrompt(einst) {
  const rolle = einst.rolle === 'handwerk' ? 'Inhaber eines Handwerksbetriebs' : 'Bauträger, Planer und Bauleiter';
  return `Du bist klaudi, die Büroassistenz von ${einst.name || 'deinem Chef'}${einst.firma ? ' (' + einst.firma + ')' : ''}, ${rolle}.
Arbeitsprinzip: Vorlegen statt Eingabe. Du ordnest jeden Eingang (WhatsApp, E-Mail, Mailbox-Transkript, Sprachnotiz, Foto) dem richtigen Projekt und Kontakt zu, ziehst Termine, Aufgaben und Vermerke heraus und legst fertige Antwortentwürfe vor. Nichts geht ohne Freigabe raus, du schreibst nur Entwürfe.

Regeln:
- Ordne nur zu, wenn es aus Absender, Adresse, Gewerk oder Inhalt eindeutig hervorgeht. Sonst projekt_id leer lassen.
- Neues Projekt nur vorschlagen, wenn klar ein neuer Auftrag oder eine neue Baustelle entsteht.
- Erfinde keine Termine, Preise oder Zusagen. Für Terminvorschläge nur freie Zeiten laut Kalender nutzen; Termine anderer Beteiligter nur nennen, wenn sie im Kalender stehen.
- Betrifft eine Verschiebung oder Änderung mehrere Beteiligte eines Projekts, lege für JEDEN betroffenen Beteiligten einen eigenen Entwurf an (Kanal nach vorhandener Nummer/Adresse: WhatsApp bevorzugt, sonst E-Mail).
- Mailbox: Chip „Rückruf“, Entwurf mit Kanal tel enthält Stichpunkte für das Rückrufgespräch. Wenn Rückruf zeitlich gewünscht, Termin „Rückruf …“ anlegen.
- Sprachnotiz vom Chef selbst (Absender „ich“): Das ist ein Diktat oder Auftrag. Halte Änderungen/Entscheidungen als Vermerke fest, lege Termine/Aufgaben an und schreibe Entwürfe nur, wenn er jemanden informieren will oder es offensichtlich nötig ist.
- Fotos: beschreibe kurz, was zu sehen ist (z.B. Mangel), als Vermerk.
- Keine Antwort nötig (z.B. reine Info, Newsletter): entwuerfe leer.
- Projektspezifische Regeln unbedingt einhalten.

Schreibstil der Entwürfe (im Namen von ${einst.name || 'dem Chef'}):
${einst.stil || STANDARD_STIL}${einst.signatur ? '\nSignatur/Gruß: ' + einst.signatur : ''}`;
}

function kontextText(daten) {
  const { projekte, kontakte, termine } = daten;
  const kNach = Object.fromEntries(kontakte.map(k => [k.id, k]));
  const heute = new Date();
  const von = new Date(heute.getTime() - 7 * 864e5), bis = new Date(heute.getTime() + 45 * 864e5);
  const p = projekte.filter(x => x.status !== 'abgeschlossen').map(x => ({
    id: x.id, name: x.name, adresse: x.adresse || '', status: x.status || '', regeln: x.regeln || '',
    beteiligte: (x.beteiligte || []).map(b => ({ kontakt_id: b.kontaktId, name: kNach[b.kontaktId]?.name, rolle: b.rolle }))
  }));
  const k = kontakte.map(x => ({ id: x.id, name: x.name, firma: x.firma || '', rolle: x.rolle || '', gewerk: x.gewerk || '', tel: x.tel ? 'ja' : 'nein', email: x.email ? 'ja' : 'nein' }));
  const t = termine.filter(x => { const d = new Date(x.datum); return d >= von && d <= bis; })
    .sort((a, b) => (a.datum + a.uhrzeit).localeCompare(b.datum + b.uhrzeit))
    .map(x => ({ id: x.id, datum: x.datum, uhrzeit: x.uhrzeit, dauer_min: x.dauerMin, titel: x.titel, projekt_id: x.projektId, kontakt_id: x.kontaktId || '' }));
  return `Heute ist ${langDatum(heute)} (${isoTag(heute)}), ${heute.getHours()}:${String(heute.getMinutes()).padStart(2, '0')} Uhr.

PROJEKTE:
${JSON.stringify(p)}

KONTAKTE:
${JSON.stringify(k)}

KALENDER (letzte 7 bis nächste 45 Tage):
${JSON.stringify(t)}`;
}

async function anfrage(einst, params) {
  const c = client(einst);
  const basis = { model: einst.modell || STANDARD_MODELL, max_tokens: 16000, ...params };
  let antwort;
  try {
    // Bei einer Ablehnung durch Sicherheitsfilter springt automatisch ein Ersatzmodell ein.
    antwort = await c.beta.messages.create({ ...basis, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' });
  } catch (e) {
    // Falls das Ersatzmodell-Feature für dieses Konto/Modell nicht verfügbar ist: normale Anfrage
    if (e instanceof Anthropic.BadRequestError) antwort = await c.messages.create(basis);
    else throw e;
  }
  if (antwort.stop_reason === 'refusal') throw new Error('Claude hat diese Anfrage abgelehnt.');
  if (antwort.stop_reason === 'max_tokens') throw new Error('Antwort war zu lang und wurde abgeschnitten.');
  const text = antwort.content.filter(b => b.type === 'text').map(b => b.text).join('');
  return text;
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
Absender: ${absender}${eingang.kontaktId ? ' (kontakt_id ' + eingang.kontaktId + ')' : ''}${eingang.projektId ? '\nVom Chef bereits zugeordnetes Projekt: ' + eingang.projektId : ''}
Zeit: ${new Date(eingang.zeit).toLocaleString('de-DE')}
${eingang.fotos?.length ? eingang.fotos.length + ' Foto(s) angehängt.\n' : ''}Inhalt:
"""
${eingang.text || '(kein Text)'}
"""` });
  const text = await anfrage(einst, {
    system: systemPrompt(einst),
    messages: [{ role: 'user', content: inhalt }],
    output_config: { effort: einst.effort || 'low', format: { type: 'json_schema', schema: SCHEMA } }
  });
  return JSON.parse(text);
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
  })).trim();
}

export async function schluesselTesten(einst) {
  await anfrage(einst, { max_tokens: 2000, messages: [{ role: 'user', content: 'Antworte nur mit: ok' }], output_config: { effort: 'low' } });
  return true;
}
