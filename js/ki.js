// Claude-Anbindung. Der API-Schlüssel liegt nur auf dem Gerät (IndexedDB).
import Anthropic from '../vendor/anthropic.mjs';
import { isoTag, langDatum } from './hilfen.js';
import { kalenderHilfe, vorlagePruefen, kurznamen, nummernVon, adressenVon } from './rechnen.js';
import { STAND_SCHEMA, standAnfrage, standAnwenden, standEintraege } from './stand.js';
import { STANDARD_MODELL, ANBIETER, anbieterVon, modellFuer, mitErsatzmodell, jsonAus } from './anbieter.js';
import { STANDARD_STIL, systemPrompt, kontextText, ordnenAnfrage, ordnenNachbereiten } from './ordnen.js';

export { STANDARD_MODELL, STANDARD_STIL };


function client(einst) {
  // Angemeldet: Anfragen laufen über den eigenen Server, der Schlüssel liegt nur dort.
  if (einst.server && einst.token) {
    return new Anthropic({ apiKey: 'ueber-server', baseURL: einst.server + '/claude', defaultHeaders: { 'x-klaudi-token': einst.token }, dangerouslyAllowBrowser: true, maxRetries: 2, timeout: 120000 });
  }
  if (!einst.apiKey) throw new Error('Nicht angemeldet. Bitte unter ••• → Einstellungen anmelden.');
  return new Anthropic({ apiKey: einst.apiKey, dangerouslyAllowBrowser: true, maxRetries: 2, timeout: 120000 });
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
  const a = ordnenAnfrage(einst, daten, eingang);
  const text = await anfrage(einst, {
    system: a.system,
    messages: a.messages,
    output_config: { effort: a.effort, format: { type: 'json_schema', schema: a.schema } }
  }, 'ordnen');
  return ordnenNachbereiten(jsonAus(text), daten, eingang);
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
