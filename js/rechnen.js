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

const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss').replace(/str\.?(?=[\s\d]|$)/g, 'strasse').replace(/[^a-z0-9+@]+/g, ' ').trim();

// Hybrid-Zuordnung, Teil Regeln: Absender über Nummer oder E-Mail, Projekt über Beteiligung, Adresse oder frühere Entscheidung
export function regelZuordnung(e, { projekte, kontakte, eingang = [] }) {
  const r = { kontaktId: e.kontaktId || '', projektId: e.projektId || '', grund: [] };
  if (!r.kontaktId) {
    const k = kontakte.find(k => (e.tel && gleicheNummer(k.tel, e.tel)) || (e.email && k.email && k.email.toLowerCase() === String(e.email).toLowerCase()));
    if (k) { r.kontaktId = k.id; r.grund.push('Nummer/Adresse bekannt'); }
  }
  if (!r.projektId) {
    const aktiv = projekte.filter(p => p.status !== 'abgeschlossen');
    const text = norm(e.text);
    const perAdresse = aktiv.filter(p => p.adresse && text.includes(norm(p.adresse.split(',')[0])));
    if (perAdresse.length === 1) { r.projektId = perAdresse[0].id; r.grund.push('Adresse im Text'); }
    else if (r.kontaktId) {
      // Was der Chef bei diesem Absender zuletzt selbst entschieden hat, gilt ab der nächsten Nachricht
      const frueher = eingang.filter(x => x.kontaktId === r.kontaktId && x.zuordnungBestaetigt && x.projektId).sort((a, b) => b.zeit.localeCompare(a.zeit));
      const beteiligt = aktiv.filter(p => (p.beteiligte || []).some(b => b.kontaktId === r.kontaktId));
      if (beteiligt.length === 1) { r.projektId = beteiligt[0].id; r.grund.push('einziges Projekt des Absenders'); }
      else if (frueher.length && frueher.slice(0, 3).every(x => x.projektId === frueher[0].projektId) && beteiligt.length <= 1) { r.projektId = frueher[0].projektId; r.grund.push('frühere Entscheidung'); }
    }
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
  const ohneTitel = s => norm(s).split(' ').filter(w => w.length > 1 && !['herr', 'frau', 'dr', 'dipl', 'ing', 'gmbh', 'co', 'kg'].includes(w));
  const namen = [e.waName, e.von].filter(x => x && !/^\+?\d[\d\s]+$/.test(x)).map(ohneTitel);
  const liste = kontakte.map(k => {
    let p = 0, grund = '';
    if (e.tel && gleicheNummer(k.tel, e.tel)) { p = 100; grund = 'gleiche Nummer'; }
    else if (e.email && k.email && k.email.toLowerCase() === String(e.email).toLowerCase()) { p = 100; grund = 'gleiche Adresse'; }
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
