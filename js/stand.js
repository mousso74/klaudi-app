// Laufender Projektstand: gemeinsam für App (beim Öffnen der Projektseite) und Server (stündlich im Hintergrund).
// Nur zugeordnete Nachrichten zählen; Claude schreibt den bisherigen Stand fort; von Hand geänderte Aussagen haben Vorrang.

export const STAND_THEMEN = ['Stand Bau', 'Offene Punkte', 'Wer wartet worauf', 'Geld und Nachträge'];

export const STAND_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['punkte'],
  properties: {
    punkte: { type: 'array', description: 'Der fortgeschriebene Projektstand, 3 bis 12 kurze Aussagen', items: {
      type: 'object', additionalProperties: false, required: ['thema', 'text', 'quellen', 'von_hand_id', 'widerspruch', 'hinweis'],
      properties: {
        thema: { type: 'string', description: STAND_THEMEN.join(', ') + ' oder ein anderes kurzes Thema' },
        text: { type: 'string', description: 'Eine Aussage, ein Satz, mit Namen und Datum, wo bekannt' },
        quellen: { type: 'array', items: { type: 'string' }, description: 'IDs der Nachrichten, auf die sich die Aussage stützt' },
        von_hand_id: { type: 'string', description: 'ID der vom Chef von Hand geschriebenen Aussage, die diese Zeile ist, sonst leer' },
        widerspruch: { type: 'boolean', description: 'true nur, wenn eine neuere Nachricht der Hand-Aussage klar widerspricht' },
        hinweis: { type: 'string', description: 'Bei Widerspruch: was die neuere Nachricht sagt, sonst leer' }
      } } }
  }
};

// Zeitpunkt, ab dem ein Eintrag im Projekt zählt (Zuordnung kann später als die Nachricht passieren)
export const zugeordnetZeit = e => e.zugeordnet || e.erledigt || e.zeit;
export const zaehltFuerStand = (e, pid) => e.projektId === pid && (e.richtung === 'aus' || e.zuordnungBestaetigt || ['abgelegt', 'erledigt'].includes(e.status));

export function standEintraege(p, eingang) {
  const bis = p.stand?.bis || '';
  return eingang.filter(e => zaehltFuerStand(e, p.id) && zugeordnetZeit(e) > bis).sort((a, b) => a.zeit.localeCompare(b.zeit));
}
export const standVeraltet = (p, eingang) => standEintraege(p, eingang).length > 0;

const tag = z => String(z || '').slice(0, 10);
export function standAnfrage(p, { eintraege, kontakte = [], aufgaben = [], termine = [], einst = {} }) {
  const kn = Object.fromEntries(kontakte.map(k => [k.id, k.name]));
  const neu = eintraege.slice(-60).map(e => ({ id: e.id, zeit: String(e.zeit).slice(0, 16), kanal: e.kanal, richtung: e.richtung === 'aus' ? 'gesendet' : 'eingang', von: kn[e.kontaktId] || e.von || '',
    zusammenfassung: e.vorlage?.zusammenfassung || '', vermerke: (e.vorlage?.vermerke || []).map(v => v.art + ': ' + v.text), text: String(e.text || '').slice(0, 700) }));
  const heute = new Date().toISOString().slice(0, 10);
  const offen = aufgaben.filter(a => a.projektId === p.id && !a.erledigt).map(a => ({ text: a.text, faellig: a.faellig || '' }));
  const tm = termine.filter(t => t.projektId === p.id && t.datum >= heute).sort((a, b) => (a.datum + a.uhrzeit).localeCompare(b.datum + b.uhrzeit)).slice(0, 8).map(t => ({ datum: t.datum, uhrzeit: t.uhrzeit, titel: t.titel }));
  const bisher = (p.stand?.punkte || []).map(x => ({ id: x.id, thema: x.thema, text: x.text, quellen: x.quellen || [], von_hand: !!x.vonHand }));
  const system = `Du führst für ${einst.name || 'den Chef'} den laufenden Stand eines Bauprojekts. Er will auf einen Blick sehen, wo das Projekt steht.
Regeln:
- Schreibe den BISHERIGEN STAND fort. Nimm nur auf, was aus den NEUEN NACHRICHTEN, offenen Aufgaben und Terminen sicher hervorgeht. Nichts erfinden.
- 3 bis 12 kurze Aussagen, je ein Satz, sortiert nach Thema (${STAND_THEMEN.join(', ')}). Erledigtes oder Überholtes fällt raus.
- Jede Aussage nennt in quellen die IDs der Nachrichten, auf die sie sich stützt. Übernommene Aussagen behalten ihre Quellen.
- Aussagen mit von_hand true hat der Chef selbst geschrieben. Übernimm sie wörtlich mit von_hand_id = ihre id. Nur wenn eine neuere Nachricht klar widerspricht: widerspruch true und in hinweis kurz, was die Nachricht sagt. Lass sie nie weg.
- Keine Antwortentwürfe, keine Ratschläge, keine Floskeln.`;
  const user = `PROJEKT: ${JSON.stringify({ name: p.name, adresse: p.adresse || '', status: p.status || '', auftraggeber: p.auftraggeber || '', art: p.art || '', eckdaten: p.eckdaten || '' })}
Heute: ${heute}

BISHERIGER STAND (vom ${tag(p.stand?.zeit) || 'noch keiner'}):
${JSON.stringify(bisher)}

NEUE NACHRICHTEN (älteste zuerst):
${neu.map(x => JSON.stringify(x)).join('\n') || '(keine)'}

OFFENE AUFGABEN:
${JSON.stringify(offen)}

NÄCHSTE TERMINE:
${JSON.stringify(tm)}`;
  return { system, user };
}

// Antwort von Claude einarbeiten; Hand-Aussagen bleiben immer erhalten
export function standAnwenden(p, antwort, { eintraege, alleIds, jetzt = new Date().toISOString(), neueId = () => 's' + Math.random().toString(36).slice(2, 10) }) {
  const gueltig = new Set(alleIds);
  const hand = new Map((p.stand?.punkte || []).filter(x => x.vonHand).map(x => [x.id, x]));
  const punkte = [];
  for (const x of antwort.punkte || []) {
    const h = x.von_hand_id && hand.get(x.von_hand_id);
    if (h) { punkte.push({ ...h, widerspruch: !!x.widerspruch, hinweis: x.widerspruch ? String(x.hinweis || '') : '' }); hand.delete(h.id); continue; }
    if (!String(x.text || '').trim()) continue;
    punkte.push({ id: neueId(), thema: String(x.thema || 'Stand').slice(0, 40), text: String(x.text).trim(), quellen: (x.quellen || []).filter(q => gueltig.has(q)) });
  }
  for (const h of hand.values()) punkte.push(h); // weggelassene Hand-Aussagen kommen zurück
  const bis = eintraege.reduce((m, e) => zugeordnetZeit(e) > m ? zugeordnetZeit(e) : m, p.stand?.bis || '');
  return { ...p, stand: { punkte, zeit: jetzt, bis } };
}
