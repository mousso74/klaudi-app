// Lange Mails kürzer zeigen: den eigentlichen Inhalt (Kern) vom Beiwerk trennen.
// Beiwerk = Signatur, älterer Verlauf (Zitate, weitergeleitete Teile), technische Fehlerdetails bei Unzustellbar-Meldungen.
// Nichts wird gelöscht: die App zeigt das Beiwerk eingeklappt darunter.

const GRUSS = /^[ \t]*(mit (den |dem )?(besten|freundlichen|herzlichen|vielen|lieben|kollegialen|sonnigen)? ?grü(ß|ss)e?n?|(viele|beste|liebe|herzliche|freundliche|schöne|sonnige|kollegiale) grü(ß|ss)e|gru(ß|ss)|grü(ß|ss)e|mfg|lg|vg|best regards|kind regards|regards|many thanks and best regards)\b[^\n]{0,40}$/gim;
const IPHONE = /^[ \t]*(Von meinem iPhone gesendet|Gesendet von meinem \S+|Sent from my \S+)[^\n]*$/gim;
const SIG = /^-- ?$/gm;
const VERLAUF = [
  /^[ \t]*(Am|On) [^\n]{4,200}(\n[^\n]{0,160})?(schrieb|wrote)[^\n]{0,160}:[ \t]*$/gm,
  /^[ \t]*-{2,}[ \t]*(Ursprüngliche Nachricht|Original-?Nachricht|Original Message|Weitergeleitete Nachricht|Forwarded message|Nachricht weitergeleitet)/gim,
  /^[ \t]*\*?(Von|From):\*?[ \t].+\n[ \t]*\*?(Gesendet|Datum|Sent|Date|An|To):/gm,
  /^[ \t]*_{10,}[ \t]*$/gm,
  /^>/gm
];
const FEHLER = /^[ \t]*(-{8,}|={8,}|Possible reasons|Mögliche Ursachen|Technical details|Technische Details|What you can do|Was Sie tun können|Reporting-MTA|Final-Recipient|Diagnostic-Code|-+ ?(Original message|Ursprüngliche Nachricht|This is a copy))/gim;

export function istUnzustellbar(e) {
  const t = String(e?.text || '').replace(/^Betreff:\s*/, '').slice(0, 300);
  return /^(mailer-daemon|postmaster|mail-daemon)@/i.test(String(e?.email || ''))
    || /mail delivery (system|subsystem)|mailer-daemon|postmaster/i.test(String(e?.von || ''))
    || /^(mail delivery failed|undeliverable|undelivered mail|unzustellbar|delivery status notification|returned mail|nicht zustellbar|zustellung fehlgeschlagen)/i.test(t);
}

// Ab wo beginnt der Nachrichtentext (hinter „Betreff: …“)? Davor zu schneiden ergäbe einen leeren Kern.
function textAnfang(t) {
  const m = t.match(/^Betreff:[^\n]*\n+/);
  return m ? m[0].length : 0;
}
// Steht vor der Marke eigener Text? Trennlinien wie „---------- Forwarded message ---------“ zählen nicht
const eigenerText = s => s.replace(/^[ \t]*[-_=*]{2,}.*$/gm, '').replace(/\s/g, '').length >= 2;
function erster(re, t, ab) {
  re.lastIndex = 0;
  let m;
  while ((m = re.exec(t))) {
    if (m.index >= ab && eigenerText(t.slice(ab, m.index))) return m;
    if (m[0] === '') re.lastIndex++;
  }
  return null;
}

/**
 * Teilt eine Nachricht in Kern und Beiwerk.
 * @returns {{ kern: string, rest: string, was: string[] }} was = enthaltene Arten im Beiwerk ('Fehlerdetails', 'Signatur', 'Verlauf')
 */
export function nachrichtTeilen(e) {
  const roh = String(e?.text || '').replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
  const leer = { kern: roh, rest: '', was: [] };
  if (e?.kanal !== 'mail' || roh.length < 80) return leer;
  const ab = textAnfang(roh);
  const kandidaten = [];
  if (istUnzustellbar(e)) {
    const m = erster(FEHLER, roh, ab);
    if (m) kandidaten.push({ pos: m.index, art: 'Fehlerdetails' });
  }
  for (const re of VERLAUF) { const m = erster(re, roh, ab); if (m) kandidaten.push({ pos: m.index, art: 'Verlauf' }); }
  { const m = erster(SIG, roh, ab); if (m) kandidaten.push({ pos: m.index, art: 'Signatur' }); }
  { const m = erster(IPHONE, roh, ab); if (m) kandidaten.push({ pos: m.index, art: 'Signatur' }); }
  {
    // Gruß bleibt stehen, dazu eine Zeile mit dem Namen; was danach kommt (Firma, Adresse, Pflichtangaben), ist Signatur
    const m = erster(GRUSS, roh, ab);
    if (m) {
      let pos = m.index + m[0].length;
      const danach = roh.slice(pos).match(/^\n+[^\n]{1,60}(?=\n|$)/);
      if (danach && !/^\n+\s*(-{2,}|_{5,}|>|Am |On |Von:|From:)/.test(danach[0])) pos += danach[0].length;
      kandidaten.push({ pos, art: 'Signatur' });
    }
  }
  if (!kandidaten.length) return leer;
  const schnitt = kandidaten.sort((a, b) => a.pos - b.pos)[0];
  const kern = roh.slice(0, schnitt.pos).trim(), rest = roh.slice(schnitt.pos).trim();
  // Lohnt nicht: Beiwerk ist nur eine kurze Zeile
  if (rest.length < 40 || rest.split('\n').filter(z => z.trim()).length < 2) return leer;
  const was = [schnitt.art];
  if (schnitt.art !== 'Verlauf' && VERLAUF.some(re => { re.lastIndex = 0; return re.test(rest); })) was.push('Verlauf');
  return { kern, rest, was };
}

export function beiwerkTitel(was) {
  const n = { Fehlerdetails: 'Technische Details', Signatur: 'Signatur', Verlauf: 'älterer Verlauf' };
  const teile = was.map(x => n[x] || x);
  return (teile.length > 1 ? teile.slice(0, -1).join(', ') + ' und ' + teile.at(-1) : teile[0]).replace(/^./, c => c.toUpperCase());
}
