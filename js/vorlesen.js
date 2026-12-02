// Vorlesen von überall: Texte zum Vorlesen (Nachricht, Stand, Aufgaben, Termine, Vermerke) und der Sprachbefehl „Lies … vor“.
// Reine Funktionen ohne Browser-Abhängigkeit, damit sie auch in Node getestet werden.
import { norm, projekteImText } from './rechnen.js';
import { KANAELE, langDatum, isoTag } from './hilfen.js';
import { nachrichtTeilen } from './nachricht.js';

const LANG = 1200; // längere Nachrichten (Mails mit Signatur) werden als Zusammenfassung gelesen
const datumGesprochen = iso => langDatum(new Date(iso + 'T12:00:00'));
const punktEnde = s => { const t = String(s || '').trim(); return !t ? '' : /[.!?…]$/.test(t) ? t : t + '.'; };

// „heute, 9:14 Uhr“, „gestern, 17:02 Uhr“, „Montag 30. November“
export function wannGesprochen(iso, heute = new Date()) {
  const d = new Date(iso); if (isNaN(d)) return '';
  const tage = Math.round((new Date(isoTag(heute) + 'T12:00:00') - new Date(isoTag(d) + 'T12:00:00')) / 864e5);
  const uhr = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')} Uhr`;
  if (tage === 0) return 'heute, ' + uhr;
  if (tage === 1) return 'gestern, ' + uhr;
  return langDatum(d);
}

const nameVon = (e, d) => d.kontakte.find(k => k.id === e.kontaktId)?.name || e.von || '';

// Eine Nachricht so, wie man sie hören will: wer, wann, was; auf Wunsch mit dem offenen Antwortvorschlag
export function nachrichtText(e, d, { entwurf = true, heute = new Date(), wann = true } = {}) {
  const v = e.vorlage, name = nameVon(e, d), kanal = KANAELE[e.kanal]?.name || 'Nachricht';
  const roh = String(e.kanal === 'mail' ? nachrichtTeilen(e).kern : e.text || '').replace(/^\[(Sprachnachricht|Mailbox)\]\s*/, '').trim();
  const inhalt = roh.length > LANG && v?.zusammenfassung ? 'Zusammengefasst: ' + v.zusammenfassung : (roh || v?.zusammenfassung || (e.fotos?.length ? `${e.fotos.length} Foto${e.fotos.length > 1 ? 's' : ''} ohne Text` : 'ohne Text'));
  const kopf = e.richtung === 'aus' ? `Deine ${kanal} an ${name || 'Unbekannt'}` : e.kanal === 'memo' ? 'Deine Sprachnotiz' : e.kanal === 'notiz' ? 'Deine Notiz' : `${kanal} von ${name || 'Unbekannt'}`;
  const offen = entwurf && e.richtung !== 'aus' ? (v?.entwuerfe || []).find(x => !x.gesendet) : null;
  return `${kopf}${wann ? ', ' + wannGesprochen(e.zeit, heute) : ''}. ${punktEnde(inhalt)}${offen ? ` Vorschlag für die Antwort an ${offen.empfaenger}: ${punktEnde(offen.text)}` : ''}`;
}

export function standText(p, heute = new Date()) {
  const st = p?.stand;
  if (!st?.punkte?.length) return `Für ${p?.name || 'dieses Projekt'} gibt es noch keinen Stand.`;
  const themen = [...new Set(st.punkte.map(x => x.thema))];
  return `Stand ${p.name}${st.zeit ? ', ' + wannGesprochen(st.zeit, heute) : ''}. ` + themen.map(t => `${t}: ${st.punkte.filter(x => x.thema === t).map(x => punktEnde(x.text)).join(' ')}`).join(' ');
}

export function aufgabeText(a, d) {
  const p = d.projekte.find(x => x.id === a.projektId);
  return `Aufgabe${p ? ' ' + p.name : ''}${a.erledigt ? ', erledigt' : ''}: ${punktEnde(a.text)}${a.faellig ? ` Fällig ${datumGesprochen(a.faellig)}.` : ''}`;
}
export function aufgabenText(liste, { projekt = null, d } = {}) {
  const wo = projekt ? ' in ' + projekt.name : '';
  if (!liste.length) return `Keine offenen Aufgaben${wo}.`;
  return `${liste.length === 1 ? 'Eine offene Aufgabe' : liste.length + ' offene Aufgaben'}${wo}. ` + liste.map(a => {
    const p = !projekt && d?.projekte.find(x => x.id === a.projektId);
    return `${p ? p.name + ': ' : ''}${punktEnde(a.text)}${a.faellig ? ` Fällig ${datumGesprochen(a.faellig)}.` : ''}`;
  }).join(' ');
}

export function terminText(t, d, { datum = true, projekt = true } = {}) {
  const p = projekt && d.projekte.find(x => x.id === t.projektId), k = d.kontakte.find(x => x.id === t.kontaktId);
  return `${datum ? datumGesprochen(t.datum) + ', ' : ''}${t.uhrzeit ? t.uhrzeit + ' Uhr' : datum ? 'ganztägig' : 'Ganztägig'}: ${t.titel}${p && !t.titel.includes(p.name) ? ', ' + p.name : ''}${k ? ', mit ' + k.name : ''}.${t.notiz ? ' ' + punktEnde(t.notiz) : ''}`;
}
// projektId: alle Termine aus diesem Projekt, dann wird der Projektname nicht bei jedem Termin wiederholt
export function termineText(liste, d, { wo = '', projektId = '' } = {}) {
  if (!liste.length) return `Keine Termine${wo}.`;
  const einTag = liste.every(t => t.datum === liste[0].datum);
  return `${liste.length === 1 ? 'Ein Termin' : liste.length + ' Termine'}${wo}${einTag ? ', ' + datumGesprochen(liste[0].datum) : ''}. ` + liste.map(t => terminText(t, d, { datum: !einTag, projekt: !projektId })).join(' ');
}

export function vermerkeText(p, n = 5) {
  const v = (p?.vermerke || []).slice(-n).reverse();
  if (!v.length) return `Keine Vermerke in ${p?.name || 'diesem Projekt'}.`;
  return `Vermerke ${p.name}. ` + v.map(x => `${x.art}: ${punktEnde(x.text)}`).join(' ');
}

// ---------- Sprachbefehl „Lies … vor“ ----------
const ZAHLWORT = { ein: 1, eine: 1, einen: 1, zwei: 2, drei: 3, vier: 4, fuenf: 5, funf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10 };
const NAME_FUELL = new Set(['herr', 'frau', 'dr', 'dipl', 'ing', 'gmbh', 'co', 'kg', 'mbh', 'ag', 'ug', 'gbr', 'firma', 'und', 'von', 'der', 'die', 'das']);
export const istLesebefehl = gesagt => /\b(lies|lese|les|vorlesen|vorgelesen|vorles\w*)\b/.test(norm(gesagt));

// Kontakt, der im Gesagten genannt ist (Vor- oder Nachname). Mehrere gleich gute → keiner (dann entscheidet Claude)
export function kontaktImText(text, kontakte) {
  const t = ' ' + norm(text) + ' ';
  const wertung = kontakte.map(k => {
    const teile = norm(k.name).split(' ').filter(w => w.length >= 3 && !NAME_FUELL.has(w));
    return { k, n: teile.filter(w => t.includes(' ' + w + ' ') || t.includes(' ' + w + 's ')).length, voll: teile.length > 1 && t.includes(' ' + norm(k.name) + ' ') };
  }).filter(x => x.n > 0).sort((a, b) => b.voll - a.voll || b.n - a.n);
  if (!wertung.length) return null;
  if (wertung[1] && wertung[1].n === wertung[0].n && wertung[1].voll === wertung[0].voll) return { mehrdeutig: true };
  return wertung[0].k;
}

const neuesteZuerst = (a, b) => String(b.zeit).localeCompare(String(a.zeit));
const ungelesen = e => e.richtung !== 'aus' && (['neu', 'vorgelegt', 'frage'].includes(e.status || 'neu') || (e.status === 'abgelegt' && !e.gelesen));

// Ergebnis: null (kein Lesebefehl), { unklar: true } (Claude soll entscheiden) oder { titel, text }
export function lesenBefehl(gesagt, d, { gesetzt = '', heute = new Date() } = {}) {
  if (!istLesebefehl(gesagt)) return null;
  const t = ' ' + norm(gesagt) + ' ';
  const genannt = projekteImText(gesagt, d.projekte);
  if (genannt.length > 1) return { unklar: true };
  const k = kontaktImText(gesagt, d.kontakte);
  if (k?.mehrdeutig) return { unklar: true };
  // Auf einer Projektseite gilt das Projekt, außer es ist ein anderes oder eine Person genannt („die letzte Nachricht von Kian“)
  const pGenannt = genannt[0] || null, pGesetzt = d.projekte.find(x => x.id === gesetzt) || null;
  const p = pGenannt || pGesetzt, pFilter = k ? pGenannt : p;
  const hat = re => re.test(t);
  const typ = hat(/ (bauten|bau|projekt|sach)?stand(es|s)? /) ? 'stand' : hat(/ aufgabe(n)? |todo/) ? 'aufgaben' : hat(/ termin(e)? | kalender /) ? 'termine' : hat(/ vermerk(e)? /) ? 'vermerke'
    : hat(/ (nachricht|nachrichten|whatsapp|mail|e mail|email|mails|sprachnachricht|mailbox|neues|neu|eingang|eingange|eingaenge) /) || k ? 'nachrichten' : p ? 'stand' : '';
  if (!typ) return { unklar: true };

  if (typ === 'stand') return p ? { titel: 'Stand ' + p.name, text: standText(p, heute) } : { unklar: true };
  if (typ === 'vermerke') return p ? { titel: 'Vermerke ' + p.name, text: vermerkeText(p) } : { unklar: true };
  if (typ === 'aufgaben') {
    const liste = d.aufgaben.filter(a => !a.erledigt && (!p || a.projektId === p.id)).sort((a, b) => (a.faellig || '9').localeCompare(b.faellig || '9')).slice(0, 10);
    return { titel: 'Aufgaben' + (p ? ' ' + p.name : ''), text: aufgabenText(liste, { projekt: p, d }) };
  }
  if (typ === 'termine') {
    const h = isoTag(heute), plus = n => { const x = new Date(heute); x.setDate(x.getDate() + n); return isoTag(x); };
    let von = h, bis = '9999', wo = '', max = 6;
    if (hat(/ heute /)) { bis = h; wo = ' heute'; max = 20; }
    else if (hat(/ ubermorgen | uebermorgen /)) { von = bis = plus(2); wo = ' übermorgen'; max = 20; }
    else if (hat(/ morgen /)) { von = bis = plus(1); wo = ' morgen'; max = 20; }
    else if (hat(/ woche /)) { bis = plus(6); wo = ' in den nächsten sieben Tagen'; max = 20; }
    const liste = d.termine.filter(x => x.datum >= von && x.datum <= bis && (!pFilter || x.projektId === pFilter.id) && (!k || x.kontaktId === k.id))
      .sort((a, b) => (a.datum + (a.uhrzeit || '')).localeCompare(b.datum + (b.uhrzeit || ''))).slice(0, max);
    return { titel: 'Termine' + (pFilter ? ' ' + pFilter.name : wo), text: termineText(liste, d, { wo: (pFilter ? ' in ' + pFilter.name : '') + (k ? ' mit ' + k.name : '') + wo, projektId: pFilter?.id }) };
  }
  // Nachrichten: „die letzte Nachricht von Kian“, „die letzten drei Nachrichten“, „was ist neu“
  const zahl = t.match(/ letzten? (\d+|ein|eine|einen|zwei|drei|vier|funf|fuenf|sechs|sieben|acht|neun|zehn) /)?.[1];
  const mehrzahl = hat(/ (nachrichten|mails|eingange|eingaenge|whatsapps) /);
  const n = Math.min(5, zahl ? (Number(zahl) || ZAHLWORT[zahl] || 1) : mehrzahl ? 3 : 1);
  const kanal = hat(/ whatsapp/) ? 'wa' : hat(/ (mail|e mail|email|mails) /) ? 'mail' : hat(/ (mailbox|anruf) /) ? 'tel' : '';
  const nurNeu = hat(/ (neu|neues|neuen|neue|ungelesen\w*) /);
  let liste = d.eingang.filter(e => e.richtung !== 'aus' && e.status !== 'nichtzugeordnet' && (!k || e.kontaktId === k.id) && (!pFilter || e.projektId === pFilter.id) && (!kanal || e.kanal === kanal)).sort(neuesteZuerst);
  if (nurNeu) liste = liste.filter(ungelesen);
  liste = liste.slice(0, nurNeu ? Math.max(n, 5) : n);
  const wer = k ? ' von ' + k.name : '', wo = pFilter ? ' in ' + pFilter.name : '';
  if (!liste.length) {
    if (!k && !pFilter && !nurNeu && !kanal) return { unklar: true };
    return { titel: 'Nachrichten' + wer, text: `Keine ${nurNeu ? 'neuen ' : ''}Nachrichten${wer}${wo}.` };
  }
  const titel = (liste.length === 1 ? 'Nachricht' : liste.length + ' Nachrichten') + (wer || wo);
  const vorspann = nurNeu ? `${liste.length === 1 ? 'Eine neue Nachricht' : liste.length + ' neue Nachrichten'}${wer}${wo}. ` : liste.length > 1 ? `${liste.length} Nachrichten${wer}${wo}. ` : '';
  return { titel, text: vorspann + liste.map(e => nachrichtText(e, d, { heute, entwurf: liste.length === 1 })).join(' ') };
}

// Claude hat entschieden, was vorgelesen werden soll (art „vorlesen“): daraus den Text bauen, aus den echten Daten
export function lesenAusAuswahl(x, d, { heute = new Date() } = {}) {
  if (!x) return null;
  const p = d.projekte.find(y => y.id === x.projekt_id) || null;
  if (x.was === 'stand' && p) return { titel: 'Stand ' + p.name, text: standText(p, heute) };
  if (x.was === 'vermerke' && p) return { titel: 'Vermerke ' + p.name, text: vermerkeText(p) };
  if (x.was === 'aufgaben') return { titel: 'Aufgaben' + (p ? ' ' + p.name : ''), text: aufgabenText(d.aufgaben.filter(a => !a.erledigt && (!p || a.projektId === p.id)).slice(0, 10), { projekt: p, d }) };
  if (x.was === 'termine') {
    const h = isoTag(heute);
    return { titel: 'Termine' + (p ? ' ' + p.name : ''), text: termineText(d.termine.filter(t => t.datum >= h && (!p || t.projektId === p.id)).sort((a, b) => (a.datum + (a.uhrzeit || '')).localeCompare(b.datum + (b.uhrzeit || ''))).slice(0, 6), d, { wo: p ? ' in ' + p.name : '', projektId: p?.id }) };
  }
  if (x.was === 'nachrichten') {
    const liste = (x.eingang_ids || []).map(id => d.eingang.find(e => e.id === id)).filter(Boolean).slice(0, 5);
    if (!liste.length) return null;
    return { titel: liste.length === 1 ? 'Nachricht' : liste.length + ' Nachrichten', text: liste.map(e => nachrichtText(e, d, { heute, entwurf: liste.length === 1 })).join(' ') };
  }
  return null;
}
