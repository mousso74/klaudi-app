// Kleine Datenschicht über IndexedDB. Jede Sammlung ist ein Object Store mit `id`.
const DB_NAME = 'klaudi';
const DB_VERSION = 2;
export const SAMMLUNGEN = ['projekte', 'kontakte', 'eingang', 'termine', 'aufgaben', 'einstellungen'];

// Meldet der App, wenn die Datenbank nicht geöffnet werden kann, weil klaudi (alte Version) in einem anderen Tab offen ist
const melden = zustand => { try { globalThis.dispatchEvent?.(new CustomEvent('klaudi-db', { detail: zustand })); } catch {} };
export const BLOCKIERT_NACH_MS = 4000;

let dbPromise;
function oeffnen() {
  if (!dbPromise) {
    dbPromise = new Promise((ok, fehler) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      // Hängt das Öffnen (z.B. weil onblocked nicht kommt), trotzdem Bescheid geben statt endlos zu warten
      const uhr = setTimeout(() => melden('blockiert'), BLOCKIERT_NACH_MS);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const s of [...SAMMLUNGEN, 'warteschlange']) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
      };
      // Ein anderer Tab hält noch eine ältere Verbindung offen: weiter warten, die App zeigt einen Hinweis.
      // Sobald der andere Tab schließt, geht es hier von selbst weiter (onsuccess).
      req.onblocked = () => melden('blockiert');
      req.onsuccess = () => {
        clearTimeout(uhr);
        const db = req.result;
        // Eine neuere klaudi-Version will die Datenbank umbauen: Platz machen und neu laden, statt sie zu blockieren
        db.onversionchange = () => { db.close(); dbPromise = null; melden('neu-laden'); try { location.reload(); } catch {} };
        melden('frei');
        ok(db);
      };
      req.onerror = () => { clearTimeout(uhr); dbPromise = null; melden('fehler'); fehler(req.error); };
    });
  }
  return dbPromise;
}

async function tx(sammlung, modus, fn) {
  const db = await oeffnen();
  return new Promise((ok, fehler) => {
    const t = db.transaction(sammlung, modus);
    const store = t.objectStore(sammlung);
    const ergebnis = fn(store);
    t.oncomplete = () => ok(ergebnis && 'result' in ergebnis ? ergebnis.result : ergebnis);
    t.onerror = () => fehler(t.error);
    t.onabort = () => fehler(t.error);
  });
}

export const db = {
  alle: s => tx(s, 'readonly', st => st.getAll()),
  hole: (s, id) => tx(s, 'readonly', st => st.get(id)),
  speichere: (s, obj) => tx(s, 'readwrite', st => { st.put(obj); return obj; }),
  loesche: (s, id) => tx(s, 'readwrite', st => st.delete(id)),
  leere: s => tx(s, 'readwrite', st => st.clear()),
  async vieleSpeichern(s, liste) {
    const d = await oeffnen();
    return new Promise((ok, fehler) => {
      const t = d.transaction(s, 'readwrite');
      const st = t.objectStore(s);
      for (const o of liste) st.put(o);
      t.oncomplete = () => ok();
      t.onerror = () => fehler(t.error);
    });
  }
};

// Einstellungen als einzelnes Dokument
export async function einstellungen() {
  return (await db.hole('einstellungen', 'profil')) || { id: 'profil' };
}
export async function einstellungenSpeichern(e) {
  return db.speichere('einstellungen', { ...e, id: 'profil' });
}

export const neueId = (praefix = '') => praefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// Komplettes Backup (ohne API-Schlüssel, außer ausdrücklich gewünscht)
export async function exportieren({ mitSchluessel = false } = {}) {
  const daten = {};
  for (const s of SAMMLUNGEN) daten[s] = await db.alle(s);
  if (!mitSchluessel) daten.einstellungen = daten.einstellungen.map(e => ({ ...e, apiKey: undefined, workerToken: undefined, token: undefined }));
  return { app: 'klaudi', version: 1, exportiert: new Date().toISOString(), daten };
}

export async function importieren(paket, { ersetzen = false } = {}) {
  if (!paket || paket.app !== 'klaudi' || !paket.daten) throw new Error('Das ist keine klaudi-Datei.');
  const alteEinst = await einstellungen();
  for (const s of SAMMLUNGEN) {
    const liste = paket.daten[s];
    if (!Array.isArray(liste)) continue;
    if (ersetzen) await db.leere(s);
    if (s === 'einstellungen') {
      // Schlüssel auf dem Gerät nie durch leere Werte aus dem Import überschreiben
      for (const e of liste) await db.speichere(s, { ...alteEinst, ...Object.fromEntries(Object.entries(e).filter(([, v]) => v !== undefined && v !== null && v !== '')) });
    } else {
      await db.vieleSpeichern(s, liste);
    }
  }
}
