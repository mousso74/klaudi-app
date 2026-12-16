// Rechnen statt deuten: alles, was sich ausrechnen lässt, rechnet klaudi selbst (aisisto-Regel, Abschnitt 10).
// Reine Funktionen ohne Browser-Abhängigkeit, damit sie auch in Node getestet werden.

const p2 = n => String(n).padStart(2, '0');
export const iso = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const tag = (j, m, t) => new Date(j, m - 1, t, 12);
const plus = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
export const WOCHENTAGE = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];

// Ostersonntag (Gauß/Anonymous-Gregorian)
export function ostern(j) {
  const a = j % 19, b = Math.floor(j / 100), c = j % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const monat = Math.floor((h + l - 7 * m + 114) / 31), t = ((h + l - 7 * m + 114) % 31) + 1;
  return tag(j, monat, t);
}

// Gesetzliche Feiertage in Bayern (Mariä Himmelfahrt gilt in den meisten Gemeinden, auch in München)
export function feiertageBayern(j) {
  const o = ostern(j);
  const liste = [
    [tag(j, 1, 1), 'Neujahr'], [tag(j, 1, 6), 'Heilige Drei Könige'], [plus(o, -2), 'Karfreitag'], [plus(o, 1), 'Ostermontag'],
    [tag(j, 5, 1), 'Tag der Arbeit'], [plus(o, 39), 'Christi Himmelfahrt'], [plus(o, 50), 'Pfingstmontag'], [plus(o, 60), 'Fronleichnam'],
    [tag(j, 8, 15), 'Mariä Himmelfahrt'], [tag(j, 10, 3), 'Tag der Deutschen Einheit'], [tag(j, 11, 1), 'Allerheiligen'],
    [tag(j, 12, 25), '1. Weihnachtstag'], [tag(j, 12, 26), '2. Weihnachtstag']
  ];
  return Object.fromEntries(liste.map(([d, n]) => [iso(d), n]));
}
export function feiertag(datum) {
  const d = typeof datum === 'string' ? new Date(datum + 'T12:00:00') : datum;
  return feiertageBayern(d.getFullYear())[iso(d)] || '';
}
export const werktag = d => d.getDay() !== 0 && d.getDay() !== 6 && !feiertag(d);

// ISO-Kalenderwoche
export function kw(datum) {
  const d = new Date(Date.UTC(datum.getFullYear(), datum.getMonth(), datum.getDate()));
  const t = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - t);
  const j = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return { kw: Math.ceil(((d - j) / 864e5 + 1) / 7), jahr: d.getUTCFullYear() };
}

// R23: Nennt eine Nachricht nur eine KW, gilt der Freitag (bei Feiertag der letzte Werktag davor)
export function kwFaelligkeit(nr, jahr) {
  const j4 = tag(jahr, 1, 4);
  const mo = plus(j4, -((j4.getDay() + 6) % 7) + (nr - 1) * 7);
  let fr = plus(mo, 4);
  while (!werktag(fr)) fr = plus(fr, -1);
  return iso(fr);
}

// Tabelle für den Prompt: Wochentage, KW und Feiertage, damit Claude nicht rechnen muss
export function kalenderHilfe(heute = new Date(), tage = 56) {
  const zeilen = [];
  for (let i = 0; i < tage; i++) {
    const d = plus(heute, i);
    const f = feiertag(d);
    zeilen.push(`${iso(d)} ${WOCHENTAGE[d.getDay()].slice(0, 2)} KW${kw(d).kw}${f ? ' Feiertag: ' + f : ''}`);
  }
  return zeilen.join('\n');
}

// Datumsangaben wie „Freitag, den 10.10.“ oder „Do. 9.10.2026“ im Text finden
const WT_RE = '(Montag|Dienstag|Mittwoch|Donnerstag|Freitag|Samstag|Sonntag|Mo|Di|Mi|Do|Fr|Sa|So)\\.?';
const DATUM_RE = new RegExp(`\\b${WT_RE},?\\s*(?:den\\s+)?(\\d{1,2})\\.\\s?(\\d{1,2})\\.(\\d{2,4})?`, 'g');
const KURZ = { Mo: 1, Di: 2, Mi: 3, Do: 4, Fr: 5, Sa: 6, So: 0 };
function wtNummer(w) { const i = WOCHENTAGE.indexOf(w); return i >= 0 ? i : KURZ[w]; }

// Jahr zu „TT.MM.“ ohne Jahr: der nächste solche Tag ab heute (bis 60 Tage zurück gilt als vergangen im selben Jahr)
function jahrFuer(t, m, heute) {
  const j = heute.getFullYear();
  const d = tag(j, m, t);
  return d < plus(heute, -60) ? j + 1 : j;
}

export function wochentagFehler(text, heute = new Date()) {
  const fehler = [];
  for (const m of String(text || '').matchAll(DATUM_RE)) {
    const t = +m[2], mo = +m[3];
    if (mo < 1 || mo > 12 || t < 1 || t > 31) continue;
    let j = m[4] ? +m[4] : jahrFuer(t, mo, heute);
    if (j < 100) j += 2000;
    const d = tag(j, mo, t);
    if (d.getMonth() !== mo - 1) { fehler.push(`„${m[0].trim()}“: Datum gibt es nicht`); continue; }
    if (d.getDay() !== wtNummer(m[1])) fehler.push(`„${m[0].trim()}“: Der ${p2(t)}.${p2(mo)}.${j} ist ein ${WOCHENTAGE[d.getDay()]}`);
  }
  return fehler;
}

const minuten = u => { const [h, m] = String(u || '').split(':').map(Number); return h * 60 + (m || 0); };
export function kollisionen(neu, termine) {
  if (!neu.datum || !neu.uhrzeit) return [];
  const a = minuten(neu.uhrzeit), b = a + (neu.dauer_min || neu.dauerMin || 60);
  return termine.filter(t => t.id !== neu.ersetzt_termin_id && t.datum === neu.datum && t.uhrzeit && minuten(t.uhrzeit) < b && minuten(t.uhrzeit) + (t.dauerMin || 60) > a);
}

// Prüft eine Vorlage nach und hängt Warnungen an (ändert nichts am Inhalt)
export function vorlagePruefen(v, termine = [], heute = new Date()) {
  const warn = [];
  for (const e of v.entwuerfe || []) for (const f of wochentagFehler(e.text, heute)) warn.push(`Entwurf an ${e.empfaenger}: ${f}`);
  for (const t of v.termine || []) {
    if (!t.dauer_min) t.dauer_min = 60; // S6
    const d = new Date(t.datum + 'T12:00:00');
    if (isNaN(d)) { warn.push(`Termin „${t.titel}“: Datum fehlt`); continue; }
    if (t.datum < iso(heute)) warn.push(`Termin „${t.titel}“ liegt in der Vergangenheit`);
    const f = feiertag(d);
    if (f) warn.push(`Termin „${t.titel}“ fällt auf ${f}`);
    else if (d.getDay() === 0) warn.push(`Termin „${t.titel}“ ist an einem Sonntag`);
    for (const k of kollisionen(t, termine)) warn.push(`Termin „${t.titel}“ überschneidet sich mit „${k.titel}“ (${k.uhrzeit})`);
    for (const f2 of wochentagFehler(`${t.titel} ${t.notiz}`, heute)) warn.push(`Termin „${t.titel}“: ${f2}`);
  }
  v.warnungen = warn;
  return v;
}

// R19: Rufnummern einheitlich international (E.164), ohne Ländervorwahl gilt +49
export function e164(tel) {
  let n = String(tel || '').replace(/[^\d+]/g, '');
  if (!n) return '';
  if (n.startsWith('+')) return '+' + n.slice(1).replace(/\D/g, '');
  if (n.startsWith('00')) return '+' + n.slice(2);
  if (n.startsWith('0')) return '+49' + n.slice(1);
  return '+' + n;
}
export const gleicheNummer = (a, b) => !!a && !!b && e164(a) === e164(b);

export const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss').replace(/str\.?(?=[\s\d]|$)/g, 'strasse').replace(/[^a-z0-9+@]+/g, ' ').trim();

// ---------- Kontakte: mehrere Nummern und Adressen, Sammeladressen, Doppelte ----------
const einmalig = l => [...new Set(l.filter(Boolean))];
export const nummernVon = k => einmalig([k?.tel, ...(k?.tels || [])].map(e164));
export const adressenVon = k => einmalig([k?.email, ...(k?.emails || [])].map(x => String(x || '').trim().toLowerCase()));
export const hatNummer = (k, tel) => !!tel && nummernVon(k).includes(e164(tel));
export const hatAdresse = (k, mail) => !!mail && adressenVon(k).includes(String(mail).trim().toLowerCase());
// Antwort auf eine eingegangene Mail: an die Adresse, von der sie kam (Reply-To, sonst From),
// nicht an die Hauptadresse des Kontakts. Entwürfe an andere Beteiligte gehen an deren Kontaktadresse.
export function antwortAdresse(e, x, k, i = 0) {
  if (x?.kanal !== 'mail') return '';
  const ausMail = e?.kanal === 'mail' && e?.richtung !== 'aus' ? String(e.antwortAn || e.email || '').trim().toLowerCase() : '';
  const anAbsender = x.kontakt_id ? [e?.kontaktId, e?.vorlage?.kontakt_id].includes(x.kontakt_id) || hatAdresse(k, e?.email) : i === 0;
  return (anAbsender && ausMail) || adressenVon(k)[0] || '';
}
// Sammeladressen und Zentralnummern gehören zur Firma, nicht zu einer Person: nie automatisch zusammenführen
export const istSammeladresse = m => /^(info|office|buero|büro|kontakt|mail|post|service|verwaltung|zentrale|team|hallo|hello|rechnung|rechnungen|buchhaltung|einkauf|vertrieb|auftrag|anfrage|empfang|support|noreply|no-reply|bauleitung|projekt|projekte)[.\-_\d]*@/i.test(String(m || '').trim());
// Neue Kontaktdaten aus einer Nachricht (z.B. „meine Mail ist …“): nur was beim Kontakt noch fehlt
export function kontaktDatenImText(texte, k) {
  const t = [].concat(texte || []).map(x => String(x || '')).join('\n');
  const mails = einmalig((t.match(/[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/gi) || []).map(m => m.toLowerCase().replace(/\.$/, '')))
    .filter(m => !hatAdresse(k, m));
  const tels = einmalig((t.match(/(?:\+|\b00)49[\d \/()-]{8,18}\d|\b0[1-9][\d \/-]{7,16}\d/g) || []).map(e164))
    .filter(n => /^\+49\d{9,12}$/.test(n) && !hatNummer(k, n));
  return { emails: mails, tels };
}
export const istMobil = t => /^\+491[5-7]\d{7,}$/.test(e164(t));
const ohneTitel = s => norm(s).split(' ').filter(w => w.length > 1 && !['herr', 'frau', 'dr', 'dipl', 'ing', 'gmbh', 'co', 'kg', 'mbh', 'ag', 'ug', 'gbr'].includes(w));

// Paare, die wahrscheinlich derselbe Mensch sind. sicher: gleiche Handynummer oder gleiche persönliche Mail-Adresse; name: gleicher voller Name
export function doppelteFinden(kontakte, verschieden = []) {
  const nein = new Set(verschieden);
  const paare = [];
  for (let i = 0; i < kontakte.length; i++) for (let j = i + 1; j < kontakte.length; j++) {
    const a = kontakte[i], b = kontakte[j];
    if (nein.has([a.id, b.id].sort().join('|'))) continue;
    const nr = nummernVon(a).find(n => istMobil(n) && nummernVon(b).includes(n));
    const mail = adressenVon(a).find(m => !istSammeladresse(m) && adressenVon(b).includes(m));
    if (nr || mail) { paare.push({ a, b, art: 'sicher', grund: nr ? 'gleiche Handynummer ' + nr : 'gleiche Adresse ' + mail }); continue; }
    const wa = ohneTitel(a.name), wb = ohneTitel(b.name);
    if (wa.length >= 2 && wb.length >= 2 && wa.length === wb.length && wa.every(w => wb.includes(w))) paare.push({ a, b, art: 'name', grund: 'gleicher Name' });
    else if (wa.length >= 1 && wb.length >= 1 && (wa.length === 1 || wb.length === 1) && wa.concat(wb).length <= 3 && wa.some(w => wb.includes(w)) && (a.firma && b.firma && norm(a.firma) === norm(b.firma))) paare.push({ a, b, art: 'name', grund: 'ähnlicher Name, gleiche Firma' });
  }
  return paare;
}
// Wer bleibt: der ältere Kontakt (auf allen Geräten gleich entschieden)
export const zielVonPaar = (a, b) => ((a.erstellt || '') + a.id) <= ((b.erstellt || '') + b.id) ? [a, b] : [b, a];
export function kontakteVereinen(ziel, quelle) {
  const k = { ...ziel };
  for (const f of ['firma', 'rolle', 'gewerk']) if (!k[f] && quelle[f]) k[f] = quelle[f];
  if (quelle.notiz && quelle.notiz !== k.notiz) k.notiz = [k.notiz, quelle.notiz].filter(Boolean).join('\n');
  const nr = einmalig([...nummernVon(ziel), ...nummernVon(quelle)]), ad = einmalig([...adressenVon(ziel), ...adressenVon(quelle)]);
  k.tel = ziel.tel || quelle.tel || ''; k.tels = nr.filter(n => n !== e164(k.tel));
  k.email = ziel.email || quelle.email || ''; k.emails = ad.filter(m => m !== String(k.email).toLowerCase());
  if (ohneTitel(quelle.name).length > ohneTitel(ziel.name).length) k.name = quelle.name; // vollständigerer Name gewinnt
  k.vereint = einmalig([...(ziel.vereint || []), quelle.id, ...(quelle.vereint || [])]);
  return k;
}

// ---------- Projekte: Kurznamen, aktive Beteiligungen ----------
const FUELL = new Set(['strasse', 'weg', 'platz', 'allee', 'gasse', 'ring', 'neubau', 'umbau', 'sanierung', 'haus', 'projekt', 'bv', 'und', 'der', 'die', 'das', 'mit', 'am', 'im', 'an']);
export function kurznamenVorschlag(p) {
  const out = [];
  for (const t of String(p.name || '').split(/[\s,·/()-]+/)) {
    if (/^[a-zäöü]{1,3}\d{1,4}$/i.test(t)) { out.push(t.toUpperCase()); continue; }
    if (/^\d+[a-z]?$/i.test(t) || t.length < 3) continue;
    const stamm = t.replace(/(straße|strasse|str\.?|weg|platz|allee|gasse|ring)$/i, '');
    if (stamm.length >= 3 && !FUELL.has(norm(stamm))) out.push(stamm);
  }
  return einmalig(out);
}
export const kurznamen = p => Array.isArray(p.kurznamen) ? p.kurznamen : kurznamenVorschlag(p);
// Projekte, die im Text ausdrücklich genannt sind (Kurzname, Name oder Straße der Adresse)
export function projekteImText(text, projekte) {
  const t = ' ' + norm(text) + ' ';
  const merk = projekte.map(p => einmalig([...kurznamen(p), p.name, (p.adresse || '').split(',')[0]].map(norm).filter(x => x.length >= 3)));
  const zahl = new Map(); for (const m of merk.flat()) zahl.set(m, (zahl.get(m) || 0) + 1);
  // Merkmale, die mehrere Projekte teilen (z.B. „Testhaus“), entscheiden nichts
  return projekte.filter((p, i) => merk[i].some(m => zahl.get(m) === 1 && (t.includes(' ' + m + ' ') || (m.includes(' ') && t.includes(m)))));
}
export const istAktiv = p => p.status !== 'abgeschlossen';
// Projekte eines Kontakts, die für die Zuordnung zählen (Gewährleistung nur bei klarem Bezug, also hier nicht)
export const kontaktProjekte = (kid, projekte, { gewaehrleistung = false } = {}) => projekte.filter(p => istAktiv(p) && (gewaehrleistung || p.status !== 'Gewährleistung') && (p.beteiligte || []).some(b => b.kontaktId === kid));
export function beteiligteEinmalig(liste = []) {
  const ges = new Map();
  for (const b of liste) if (b?.kontaktId && !ges.has(b.kontaktId)) ges.set(b.kontaktId, b); else if (b?.kontaktId && !ges.get(b.kontaktId).rolle && b.rolle) ges.set(b.kontaktId, b);
  return [...ges.values()];
}

// Hybrid-Zuordnung, Teil Regeln. Reihenfolge: Projekt ausdrücklich genannt → einziges aktives Projekt des Kontakts → frühere Entscheidung;
// laufendes Gespräch (letzte Nachricht mit dem Kontakt binnen 24 h) geht als Hinweis an Claude
export function regelZuordnung(e, { projekte, kontakte, eingang = [] }, { gesetzt = '' } = {}) {
  const r = { kontaktId: e.kontaktId || '', projektId: e.projektId || '', grund: [], gespraech: null, kandidaten: [] };
  if (!r.kontaktId) {
    const k = kontakte.find(k => hatNummer(k, e.tel)) || (e.email && !istSammeladresse(e.email) && kontakte.find(k => hatAdresse(k, e.email)));
    if (k) { r.kontaktId = k.id; r.grund.push('Nummer/Adresse bekannt'); }
  }
  const aktiv = projekte.filter(istAktiv);
  if (r.kontaktId) r.kandidaten = kontaktProjekte(r.kontaktId, projekte, { gewaehrleistung: true }).map(p => p.id);
  if (!r.projektId) {
    const genannt = projekteImText(e.text, aktiv);
    if (genannt.length === 1) { r.projektId = genannt[0].id; r.grund.push('Projekt genannt'); }
    else if (gesetzt && projekte.some(p => p.id === gesetzt) && !genannt.length) { r.projektId = gesetzt; r.grund.push('auf der Projektseite gesprochen'); }
    else if (!genannt.length && r.kontaktId) {
      const eigene = kontaktProjekte(r.kontaktId, projekte);
      const frueher = eingang.filter(x => x.kontaktId === r.kontaktId && x.zuordnungBestaetigt && x.projektId).sort((a, b) => b.zeit.localeCompare(a.zeit));
      if (eigene.length === 1) { r.projektId = eigene[0].id; r.grund.push('einziges aktives Projekt des Absenders'); }
      else if (frueher.length && frueher.slice(0, 3).every(x => x.projektId === frueher[0].projektId) && eigene.length <= 1) { r.projektId = frueher[0].projektId; r.grund.push('frühere Entscheidung'); }
    }
  }
  if (r.kontaktId) {
    const zeit = new Date(e.zeit || Date.now()).getTime();
    const letzte = eingang.filter(x => x.id !== e.id && x.kontaktId === r.kontaktId && x.projektId && (x.zuordnungBestaetigt || x.richtung === 'aus' || ['abgelegt', 'erledigt'].includes(x.status)))
      .filter(x => { const d = zeit - new Date(x.zeit).getTime(); return d >= 0 && d < 24 * 3600e3; }).sort((a, b) => b.zeit.localeCompare(a.zeit))[0];
    if (letzte) r.gespraech = { projektId: letzte.projektId, minuten: Math.round((zeit - new Date(letzte.zeit).getTime()) / 60000) };
  }
  return r;
}

// Zonen nach Sicherheitswert (aisisto 13.2: 0,85 / 0,5)
export function zone(sicherheit) {
  if (sicherheit >= 0.85) return 'sicher';
  if (sicherheit >= 0.5) return 'rueckfrage';
  return 'unklar';
}

// Suche über alle Merkmale (Name, Nummer, Straße, Firma, Thema)
export function treffer(q, felder) {
  const w = norm(q).split(' ').filter(Boolean);
  if (!w.length) return true;
  const text = norm(felder.filter(Boolean).join(' ')), ziffern = felder.map(f => String(f || '').replace(/\D/g, '')).join(' ');
  // Kurze Zahlen (Hausnummer) nur als ganzes Wort, lange Zahlen (Telefon) auch ohne Vorwahl-Präfix
  const wort = x => (' ' + text + ' ').includes(' ' + x + ' ');
  return w.every(x => /^\d{1,3}$/.test(x) ? wort(x) : (text.includes(x) || ziffern.includes(x) || (/^\+?\d{4,}$/.test(x) && ziffern.includes(x.replace(/^\+?(49|0)/, '')))));
}

// Absender-Vorschläge für die Zuordnung: Nummer/Adresse sicher, dann Namensähnlichkeit (WhatsApp-Name ↔ Kontakt aus Mails), dann Suche
export function kontaktVorschlaege(e, kontakte, q = '', max = 6) {
  const namen = [e.waName, e.von].filter(x => x && !/^\+?\d[\d\s]+$/.test(x)).map(ohneTitel);
  const liste = kontakte.map(k => {
    let p = 0, grund = '';
    if (hatNummer(k, e.tel)) { p = 100; grund = 'gleiche Nummer'; }
    else if (hatAdresse(k, e.email)) { p = istSammeladresse(e.email) ? 50 : 100; grund = istSammeladresse(e.email) ? 'gleiche Firmenadresse' : 'gleiche Adresse'; }
    else {
      const kw = ohneTitel(k.name);
      for (const w of namen) {
        const gemeinsam = w.filter(x => kw.includes(x)).length;
        if (!gemeinsam) continue;
        const s = gemeinsam === w.length && gemeinsam === kw.length ? 80 : gemeinsam >= 2 ? 70 : (w.length === 1 || kw.length === 1) ? 40 : 30;
        if (s > p) { p = s; grund = 'ähnlicher Name'; }
      }
    }
    return { k, p, grund };
  });
  const such = q.trim();
  const passt = such ? liste.filter(x => treffer(such, [x.k.name, x.k.firma, x.k.tel, x.k.email, x.k.gewerk, x.k.rolle])) : liste.filter(x => x.p > 0);
  return passt.sort((a, b) => b.p - a.p || a.k.name.localeCompare(b.k.name, 'de')).slice(0, max).map(({ k, p, grund }) => ({ kontakt: k, punkte: p, grund }));
}

// Selbst gesendete Nachricht (WhatsApp vom Handy, Gmail „Gesendet“): feste Regeln, kein Modell, keine Rückfrage.
// Kontakt: Nummer oder Adresse, sonst wie frühere Nachrichten im selben WhatsApp-Chat. Projekt: ausdrücklich genannt →
// laufendes Gespräch (letzte Nachricht mit dem Kontakt binnen 24 h davor) → einziges aktives Projekt des Kontakts → keins.
// doppelt: Eintrag, den klaudi beim Senden selbst angelegt hat (gleicher Kanal und Text, binnen 6 h) und der jetzt ersetzt wird.
const textNorm = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
export function ausgehendZuordnung(e, { projekte, kontakte, eingang = [] }) {
  const zeit = new Date(e.zeit || Date.now()).getTime();
  const nah = (x, h) => Math.abs(new Date(x.zeit).getTime() - zeit) < h * 3600e3;
  const r = { kontaktId: e.kontaktId || '', projektId: e.projektId || '', doppelt: '', bezug: '' };
  if (!r.kontaktId) {
    const k = (e.tel && kontakte.find(k => hatNummer(k, e.tel))) || (e.email && kontakte.find(k => hatAdresse(k, e.email)));
    if (k) r.kontaktId = k.id;
    else if (e.unipileChat) r.kontaktId = eingang.filter(x => x.id !== e.id && x.unipileChat === e.unipileChat && x.kontaktId).sort((a, b) => b.zeit.localeCompare(a.zeit))[0]?.kontaktId || '';
  }
  const t = textNorm(e.text);
  const eigen = eingang.find(x => x.id !== e.id && x.ausKlaudi && x.richtung === 'aus' && x.kanal === e.kanal && nah(x, 6) && textNorm(x.text).length >= 2
    && (!r.kontaktId || !x.kontaktId || x.kontaktId === r.kontaktId) && t.includes(textNorm(x.text).slice(0, 120)));
  if (eigen) { r.doppelt = eigen.id; r.kontaktId ||= eigen.kontaktId || ''; r.projektId ||= eigen.projektId || ''; r.bezug = eigen.bezug || ''; }
  if (!r.projektId) {
    const aktiv = projekte.filter(istAktiv);
    const genannt = projekteImText(e.text, aktiv);
    const gespraech = eingang.filter(x => x.id !== e.id && x.projektId && projekte.some(p => p.id === x.projektId)
      && ((r.kontaktId && x.kontaktId === r.kontaktId) || (e.unipileChat && x.unipileChat === e.unipileChat))
      && new Date(x.zeit).getTime() <= zeit && nah(x, 24)).sort((a, b) => b.zeit.localeCompare(a.zeit))[0];
    const eigene = r.kontaktId ? kontaktProjekte(r.kontaktId, projekte) : [];
    if (genannt.length === 1) r.projektId = genannt[0].id;
    else if (gespraech) r.projektId = gespraech.projektId;
    else if (eigene.length === 1) r.projektId = eigene[0].id;
  }
  return r;
}

// Gesperrte Absender (Einstellungen → „Absender ausgeschlossen“): gleiche Nummer, Adresse oder – ohne beides – gleicher Name
export function istGesperrt(e, gesperrt = []) {
  return (gesperrt || []).some(g => (g.tel && e.tel && e164(g.tel) === e164(e.tel)) || (g.email && e.email && g.email.toLowerCase() === e.email.toLowerCase()) || (g.name && !e.tel && !e.email && g.name === e.von));
}

// Hat der Chef auf diesen Eingang schon selbst geantwortet (Gmail „Gesendet“, WhatsApp vom Handy)?
// Gilt: eigene Nachricht an denselben Kontakt (bzw. dieselbe Nummer/Adresse), nach dem Eingang, höchstens 7 Tage später,
// nicht aus klaudi heraus gesendet und nicht ausdrücklich zu einem anderen Projekt. Ergebnis: die Antwort oder null.
// Bei Mails muss zusätzlich der Betreff passen (ohne „Re:“, „AW:“ …), sonst beantwortet eine Mail an Fritz nicht jede offene Mail von Fritz.
const betreffVon = x => String(x.betreff || (/^Betreff: (.*)$/m.exec(x.text || '') || [])[1] || '').replace(/^\s*((re|aw|wg|fw|fwd|antw)\s*(\[\d+\])?\s*:\s*)+/i, '').trim().toLowerCase();
export function eigeneAntwort(e, eingang = []) {
  if (!e || e.richtung === 'aus') return null;
  const ab = new Date(e.zeit).getTime();
  const b = e.kanal === 'mail' ? betreffVon(e) : '';
  const gleicherBetreff = x => !b || x.kanal !== 'mail' || !betreffVon(x) || betreffVon(x) === b;
  const gleicherWeg = x => (e.kontaktId && x.kontaktId === e.kontaktId)
    || (e.email && x.email && e.email.toLowerCase() === x.email.toLowerCase())
    || (e.tel && x.tel && e164(e.tel) === e164(x.tel))
    || (e.unipileChat && x.unipileChat === e.unipileChat);
  return eingang.filter(x => x !== e && x.richtung === 'aus' && !x.ausKlaudi && x.bezug !== e.id && gleicherWeg(x) && gleicherBetreff(x)
    && !(e.projektId && x.projektId && x.projektId !== e.projektId))
    .filter(x => { const d = new Date(x.zeit).getTime() - ab; return d > 0 && d < 7 * 24 * 3600e3; })
    .sort((a, b) => a.zeit.localeCompare(b.zeit))[0] || null;
}
