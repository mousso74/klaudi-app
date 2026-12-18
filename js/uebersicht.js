// Einheitliche Übersicht auf allen drei Reitern: oben, was heute los ist, darunter die ganze Liste.
// Reine Funktionen ohne Browser-Abhängigkeit, damit sie auch in Node getestet werden.
import { iso, e164 } from './rechnen.js';

const tagVon = z => { const d = new Date(z); return isNaN(d) ? '' : iso(d); };
const minusTage = (tag, n) => { const d = new Date(tag + 'T12:00:00'); d.setDate(d.getDate() - n); return iso(d); };
// Nur echte Kommunikation mit anderen: WhatsApp, Mail, Mailbox (eigene Sprachnotizen, Fotos, Notizen nicht)
export const KOMM_KANAELE = ['wa', 'mail', 'tel'];

// Wer ist der Gesprächspartner: der Kontakt, sonst Nummer, Adresse, WhatsApp-Chat oder Name
export const partnerSchluessel = e => e.kontaktId ? 'k:' + e.kontaktId : e.tel ? 't:' + e164(e.tel) : e.email ? 'm:' + String(e.email).toLowerCase()
  : e.unipileChat ? 'c:' + e.unipileChat : e.von ? 'n:' + e.von : '';

// Mit wem heute, gestern und in den Tagen davor (bis 7 Tage) kommuniziert wurde, je Person eine Zeile, neueste zuerst.
// Ein- und ausgehend zählen gleich: auch was du selbst geschickt hast, steht hier.
export function kommunikation(eingang, { heute = iso(new Date()), istKontakt = () => true } = {}) {
  const gestern = minusTage(heute, 1), grenze = minusTage(heute, 7);
  const toepfe = { heute: new Map(), gestern: new Map(), woche: new Map() };
  for (const e of eingang) {
    if (!KOMM_KANAELE.includes(e.kanal)) continue;
    const tag = tagVon(e.zeit); if (!tag) continue;
    const topf = tag === heute ? 'heute' : tag === gestern ? 'gestern' : tag >= grenze && tag < gestern ? 'woche' : '';
    if (!topf) continue;
    const ohne = !e.kontaktId || !istKontakt(e.kontaktId);
    const s = ohne ? partnerSchluessel({ ...e, kontaktId: '' }) : 'k:' + e.kontaktId;
    if (!s) continue;
    const g = toepfe[topf].get(s) || { schluessel: s, kontaktId: ohne ? '' : e.kontaktId, letzte: null, anzahl: 0, ein: 0, aus: 0, kanaele: [], proKanal: {}, projektIds: [] };
    g.anzahl++; g[e.richtung === 'aus' ? 'aus' : 'ein']++;
    if (!g.kanaele.includes(e.kanal)) g.kanaele.push(e.kanal);
    g.proKanal[e.kanal] = (g.proKanal[e.kanal] || 0) + 1;
    if (e.projektId && !g.projektIds.includes(e.projektId)) g.projektIds.push(e.projektId);
    if (!g.letzte || e.zeit > g.letzte.zeit) g.letzte = e;
    toepfe[topf].set(s, g);
  }
  const sortiert = m => [...m.values()].sort((a, b) => b.letzte.zeit.localeCompare(a.letzte.zeit));
  return { heute: sortiert(toepfe.heute), gestern: sortiert(toepfe.gestern), woche: sortiert(toepfe.woche) };
}

// Projekte, in denen heute etwas los ist, das lauteste zuerst: Anzahl der heutigen Nachrichten, Notizen und Termine (heute angelegt zählt mit).
// Ungelesenes von früher holt ein Projekt ebenfalls nach oben, damit nichts in der eingeklappten Liste verschwindet.
export function projekteHeute(projekte, { eingang = [], termine = [] }, { heute = iso(new Date()), istNeu = () => false } = {}) {
  const liste = [];
  for (const p of projekte) {
    const eintr = eingang.filter(e => e.projektId === p.id);
    const heuteE = eintr.filter(e => tagVon(e.zeit) === heute);
    const heuteT = termine.filter(t => t.projektId === p.id && t.datum === heute);
    const neu = eintr.filter(istNeu).length;
    const angelegt = p.erstellt && tagVon(p.erstellt) === heute ? 1 : 0; // heute angelegt zählt als Ereignis
    if (!heuteE.length && !heuteT.length && !neu && !angelegt) continue;
    if (p.status === 'abgeschlossen' && !neu) continue; // Archiv bleibt im Archiv, außer es kommt Ungelesenes
    const letzt = (heuteE.length ? heuteE : eintr).slice().sort((a, b) => b.zeit.localeCompare(a.zeit))[0] || null;
    liste.push({ p, anzahl: heuteE.length + heuteT.length + angelegt, nachrichten: heuteE.length, termine: heuteT.length, neu, letzt });
  }
  return liste.sort((a, b) => b.anzahl - a.anzahl || b.neu - a.neu || (b.letzt?.zeit || '').localeCompare(a.letzt?.zeit || ''));
}

// Aufgaben: heute fällig (Überfälliges zuerst), der Rest nach Fälligkeit, ohne Datum am Ende
export const ueberfaellig = (a, heute = iso(new Date())) => !a.erledigt && !!a.faellig && a.faellig < heute;
export function aufgabenHeute(aufgaben, { heute = iso(new Date()) } = {}) {
  const offen = aufgaben.filter(a => !a.erledigt).sort((a, b) => (a.faellig || '9').localeCompare(b.faellig || '9') || String(a.text).localeCompare(String(b.text), 'de'));
  const faellig = offen.filter(a => a.faellig && a.faellig <= heute);
  return { faellig, ueberfaellig: faellig.filter(a => a.faellig < heute).length, rest: offen.filter(a => !faellig.includes(a)) };
}

// „Heute“ kurz halten: höchstens so viele Einträge, der Rest steht hinter „N weitere“
export const HEUTE_MAX = 4;
export const kuerzen = (liste, alle = false, max = HEUTE_MAX) => alle || liste.length <= max ? { zeigen: liste, weitere: 0 } : { zeigen: liste.slice(0, max), weitere: liste.length - max };

// Eine Zeile statt Nachrichtentext: „2 WhatsApp · 1 Mail“, ganz von dir: „· von dir“
const KANAL_KURZ = { wa: 'WhatsApp', mail: 'Mail', tel: 'Mailbox' };
export function kommKurz(g) {
  const teile = Object.entries(g.proKanal || {}).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n} ${KANAL_KURZ[k] || k}`);
  return teile.join(' · ') + (g.aus && !g.ein ? ' · von dir' : '');
}
export function projektKurz({ anzahl, nachrichten = 0, termine = 0, neu = 0 }, offeneAufgaben = 0) {
  return [nachrichten ? nachrichten + (nachrichten === 1 ? ' Nachricht' : ' Nachrichten') : '', termine ? termine + (termine === 1 ? ' Termin' : ' Termine') : '',
    neu ? neu + ' neu' : '', offeneAufgaben ? offeneAufgaben + (offeneAufgaben === 1 ? ' Aufgabe' : ' Aufgaben') : ''].filter(Boolean).join(' · ') || (anzahl ? 'heute angelegt' : '');
}

// Termin vorbei: mit Uhrzeit nach dem Ende (Beginn + Dauer, sonst 60 Min.), ganztägig ab 18 Uhr des Tages
export const GANZTAG_ENDE = '18:00';
export function terminVorbei(t, jetzt = new Date()) {
  if (!t?.datum) return false;
  const ende = t.uhrzeit ? new Date(new Date(`${t.datum}T${t.uhrzeit}:00`).getTime() + (Number(t.dauerMin) || 60) * 60e3) : new Date(`${t.datum}T${GANZTAG_ENDE}:00`);
  return !isNaN(ende) && jetzt >= ende;
}

// ---------- Home (1.18): was heute dran ist ----------
// Zurückrufen: eingegangene Anrufe auf die Mailbox der letzten 7 Tage, solange nicht erledigt.
// Erledigt ist ein Anruf, wenn er abgehakt wurde, der Rückruf-Entwurf als „Angerufen“ markiert ist
// oder du dem Anrufer danach selbst geschrieben hast (WhatsApp, Mail).
export function rueckrufe(eingang, { heute = iso(new Date()) } = {}) {
  const grenze = minusTage(heute, 7);
  const aus = eingang.filter(e => e.richtung === 'aus');
  return eingang.filter(e => e.richtung !== 'aus' && e.kanal === 'tel' && !e.zurueckgerufen && e.status !== 'nichtzugeordnet'
      && tagVon(e.zeit) >= grenze
      && !(e.vorlage?.entwuerfe || []).some(x => x.kanal === 'tel' && x.gesendet)
      && !aus.some(a => a.zeit > e.zeit && partnerSchluessel(a) && partnerSchluessel(a) === partnerSchluessel(e)))
    .sort((a, b) => b.zeit.localeCompare(a.zeit));
}
// Termine von heute, nach Uhrzeit, ganztägige zuerst
export const termineHeute = (termine, heute = iso(new Date())) => termine.filter(t => t.datum === heute)
  .sort((a, b) => (a.uhrzeit || '').localeCompare(b.uhrzeit || ''));
// Beginnt ein Termin in weniger als 60 Minuten (oder läuft gerade an), rückt er ganz nach oben
export function gleichDran(termine, jetzt = new Date(), minuten = 60) {
  const heute = iso(jetzt);
  return termine.filter(t => t.datum === heute && t.uhrzeit)
    .map(t => ({ t, min: Math.round((new Date(`${t.datum}T${t.uhrzeit}:00`) - jetzt) / 60e3) }))
    .filter(x => x.min >= -5 && x.min < minuten)
    .sort((a, b) => a.min - b.min)[0] || null;
}
