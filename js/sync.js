// Abgleich mit dem klaudi-Server: lokale Änderungen hochladen, Änderungen anderer Geräte holen.
import { db, SAMMLUNGEN } from './db.js';

// Felder der Einstellungen, die nur auf diesem Gerät gelten und nie synchronisiert werden
export const NUR_LOKAL = ['server', 'token', 'apiKey', 'letzterAbruf', 'letzterSync', 'syncDb', 'syncZeit', 'eingerichtet', 'workerUrl', 'workerToken', 'claudeServer', 'whatsapp', 'geraet', 'nurLokal', 'unipile', 'stimme', 'tempo', 'stimmeServer', 'stimmeServerGesehen', 'stimmeServerFehlt', 'ki'];
const ohneLokal = o => o && Object.fromEntries(Object.entries(o).filter(([k]) => !NUR_LOKAL.includes(k)));
const PAKET_BYTES = 4 * 1024 * 1024;

export async function vormerken(s, id, obj, geloescht = false, t = Date.now()) {
  await db.speichere('warteschlange', { id: s + ':' + id, s, id, obj: geloescht ? null : obj, geloescht, t });
}

// Bei der Anmeldung: was schon auf dem Gerät liegt, mit Zeitstempel 1 vormerken.
// So füllt es nur Lücken auf dem Server; liegt dort schon eine Fassung, gewinnt die und kommt zurück.
export async function allesVormerken(t = 1) {
  for (const s of SAMMLUNGEN) for (const o of await db.alle(s)) if (t > 1 || !(await db.hole('warteschlange', s + ':' + o.id))) await vormerken(s, o.id, o, false, t);
}

export async function anmelden(server, passwort, geraet) {
  const r = await fetch(server.replace(/\/$/, '') + '/api/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ passwort, geraet })
  }).catch(() => { throw new Error('Server nicht erreichbar. Adresse prüfen.'); });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.fehler || `Anmeldung fehlgeschlagen (${r.status})`);
  return d; // { token, claude, whatsapp }
}

async function anfrage(einst, pfad, opt = {}) {
  const r = await fetch(einst.server + pfad, { ...opt, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + einst.token } })
    .catch(() => { throw new Error('Server nicht erreichbar.'); });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401) { const e = new Error('Bitte neu anmelden.'); e.abgemeldet = true; throw e; }
  if (!r.ok) throw new Error(d.fehler || `Sync fehlgeschlagen (${r.status})`);
  return d;
}

// Warteschlange in Pakete bis ca. 4 MB teilen (Fotos können groß sein)
function pakete(liste) {
  const raus = []; let akt = [], groesse = 0;
  for (const q of liste) {
    const g = JSON.stringify(q.obj || '').length + 200;
    if (akt.length && (groesse + g > PAKET_BYTES || akt.length >= 200)) { raus.push(akt); akt = []; groesse = 0; }
    akt.push(q); groesse += g;
  }
  if (akt.length) raus.push(akt);
  return raus;
}

// Führt einen Abgleich aus. `anwenden(eintrag)` übernimmt eine Änderung vom Server lokal.
// Rückgabe: neuer Stand (laufende Nummer des Servers) und Zähler.
export async function abgleichen(einst, anwenden) {
  const schlange = await db.alle('warteschlange');
  let empfangen = 0;
  const uebernehmen = async liste => {
    const offen = new Set((await db.alle('warteschlange')).map(q => q.id));
    for (const a of liste || []) {
      if (offen.has(a.s + ':' + a.id)) continue; // lokal schon wieder geändert, lokale Fassung gewinnt
      await anwenden(a);
      empfangen++;
    }
  };
  // 1. hochladen
  for (const paket of pakete(schlange)) {
    const aenderungen = paket.map(q => ({ s: q.s, id: q.id, t: q.t, geloescht: q.geloescht, obj: q.s === 'einstellungen' ? ohneLokal(q.obj) : q.obj }));
    const d = await anfrage(einst, '/api/sync', { method: 'POST', body: JSON.stringify({ aenderungen }) });
    // Hochgeladene Einträge aus der Warteschlange nehmen, sofern sie sich nicht inzwischen erneut geändert haben
    for (const q of paket) {
      const aktuell = await db.hole('warteschlange', q.id);
      if (aktuell && aktuell.t === q.t) await db.loesche('warteschlange', q.id);
    }
    await uebernehmen(d.abgelehnt); // auf dem Server lag schon eine neuere Fassung
  }
  // 2. abholen, seitenweise
  let stand = Number(einst.letzterSync) || 0, dbId = einst.syncDb, mehr = true, runden = 0;
  // Von vorn (neues Gerät, „neu laden“, neue Server-Datenbank): alles holen, auch was dieses Gerät selbst angelegt hat
  let voll = stand === 0;
  while (mehr && runden++ < 500) {
    const d = await anfrage(einst, '/api/sync?seit=' + stand + (voll ? '&voll=1' : ''));
    if (dbId && d.db && d.db !== dbId && stand) { stand = 0; dbId = d.db; voll = true; continue; } // Server-Datenbank neu: alles holen
    dbId = d.db;
    await uebernehmen(d.aenderungen);
    stand = d.stand; mehr = d.mehr;
  }
  return { stand, db: dbId, empfangen, hochgeladen: schlange.length };
}

// Nur ein Gerät ordnet eine neue WhatsApp-Nachricht ein (spart doppelte Claude-Aufrufe)
export async function nehmen(einst, id) {
  const d = await anfrage(einst, '/api/nehmen', { method: 'POST', body: JSON.stringify({ id }) });
  return !!d.ok;
}

export function lokalBehalten(alt, neu) {
  const behalten = Object.fromEntries(NUR_LOKAL.filter(k => alt[k] !== undefined).map(k => [k, alt[k]]));
  const rest = Object.fromEntries(Object.entries(neu).filter(([k]) => !NUR_LOKAL.includes(k)));
  return { ...rest, ...behalten, id: 'profil' };
}
