export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const KANAELE = {
  wa:    { name: 'WhatsApp',    icon: 'i-wa',    farbe: 'var(--wa)' },
  mail:  { name: 'E-Mail',      icon: 'i-mail',  farbe: 'var(--mail)' },
  tel:   { name: 'Mailbox',     icon: 'i-tel',   farbe: 'var(--tel)' },
  memo:  { name: 'Sprachnotiz', icon: 'i-mic',   farbe: 'var(--memo)' },
  foto:  { name: 'Foto',        icon: 'i-foto',  farbe: 'var(--foto)' },
  notiz: { name: 'Notiz',       icon: 'i-notiz', farbe: 'var(--notiz)' }
};

export const ROLLEN = ['Bauherr', 'Käufer', 'Gewerk', 'GU', 'Lieferant', 'Planer', 'Behörde', 'Kunde', 'Sonstige'];

export function kuerzel(name) {
  const t = String(name || '?').replace(/\b(GmbH|GbR|eGbR|KG|AG|UG|mbH|e\.K\.|Familie|Fam\.|Herr|Frau)\b/gi, '').trim().split(/\s+/).filter(Boolean);
  if (!t.length) return '?';
  return (t.length === 1 ? t[0].slice(0, 2) : t[0][0] + t[t.length - 1][0]).toUpperCase();
}

const WT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const WT_LANG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const MON = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
export const wt = d => WT[d.getDay()];
export const pad = n => String(n).padStart(2, '0');
export const isoTag = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const uhr = d => `${d.getHours()}:${pad(d.getMinutes())}`;
export const langDatum = d => `${WT_LANG[d.getDay()]} ${d.getDate()}. ${MON[d.getMonth()]}`;

export function zeitKurz(iso) {
  const d = new Date(iso); const jetzt = new Date();
  const tage = Math.round((new Date(isoTag(jetzt)) - new Date(isoTag(d))) / 864e5);
  if (tage === 0) return uhr(d);
  if (tage === 1) return 'gestern';
  if (tage < 7) return WT_LANG[d.getDay()];
  return `${d.getDate()}. ${MON[d.getMonth()].slice(0, 3)}`;
}

export function terminStart(t) { return new Date(`${t.datum}T${t.uhrzeit || '00:00'}:00`); }

// Telefonnummer für wa.me: nur Ziffern, deutsche 0 → 49
export function waNummer(tel) {
  let n = String(tel || '').replace(/[^\d+]/g, '');
  if (!n) return '';
  if (n.startsWith('+')) n = n.slice(1);
  else if (n.startsWith('00')) n = n.slice(2);
  else if (n.startsWith('0')) n = '49' + n.slice(1);
  return n;
}

export function sendeLink(kanal, kontakt, text, betreff) {
  if (kanal === 'wa') {
    const n = waNummer(kontakt?.tel);
    return `https://wa.me/${n}?text=${encodeURIComponent(text)}`;
  }
  if (kanal === 'mail') {
    const p = new URLSearchParams();
    if (betreff) p.set('subject', betreff);
    p.set('body', text);
    return `mailto:${encodeURIComponent(kontakt?.email || '')}?${p.toString().replace(/\+/g, '%20')}`;
  }
  if (kanal === 'tel') return `tel:${String(kontakt?.tel || '').replace(/[^\d+]/g, '')}`;
  return '';
}

// Bild verkleinern (lange Kante max. 1600 px), Rückgabe als data-URL JPEG
export function bildVerkleinern(datei, max = 1600, qualitaet = 0.82) {
  return new Promise((ok, fehler) => {
    const url = URL.createObjectURL(datei);
    const img = new Image();
    img.onload = () => {
      const f = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * f); c.height = Math.round(img.height * f);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      ok(c.toDataURL('image/jpeg', qualitaet));
    };
    img.onerror = () => { URL.revokeObjectURL(url); fehler(new Error('Bild konnte nicht gelesen werden.')); };
    img.src = url;
  });
}

// iCalendar-Datei für einen oder mehrere Termine
export function ics(termine, projekteNachId = {}) {
  const f = d => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
  const e = s => String(s || '').replace(/[\\;,]/g, m => '\\' + m).replace(/\n/g, '\\n');
  const zeilen = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//klaudi//DE', 'CALSCALE:GREGORIAN'];
  for (const t of termine) {
    const start = terminStart(t);
    const ende = new Date(start.getTime() + (t.dauerMin || 60) * 60000);
    const proj = projekteNachId[t.projektId];
    zeilen.push('BEGIN:VEVENT', `UID:${t.id}@klaudi`, `DTSTAMP:${f(new Date())}`);
    if (t.uhrzeit) zeilen.push(`DTSTART:${f(start)}`, `DTEND:${f(ende)}`);
    else zeilen.push(`DTSTART;VALUE=DATE:${t.datum.replace(/-/g, '')}`);
    zeilen.push(`SUMMARY:${e((proj ? proj.name + ' · ' : '') + t.titel)}`);
    if (t.notiz) zeilen.push(`DESCRIPTION:${e(t.notiz)}`);
    if (proj?.adresse) zeilen.push(`LOCATION:${e(proj.adresse)}`);
    zeilen.push('END:VEVENT');
  }
  zeilen.push('END:VCALENDAR');
  return zeilen.join('\r\n');
}

export async function dateiTeilenOderLaden(name, inhalt, typ) {
  const blob = new Blob([inhalt], { type: typ });
  const datei = new File([blob], name, { type: typ });
  if (navigator.canShare && navigator.canShare({ files: [datei] })) {
    try { await navigator.share({ files: [datei], title: name }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// Spracherkennung (Safari: webkitSpeechRecognition). Gibt null zurück, wenn nicht verfügbar.
export function spracheStarten({ beiText, beiEnde, beiFehler }) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return null;
  const r = new SR();
  r.lang = 'de-DE'; r.interimResults = true; r.continuous = true;
  let fertig = '';
  r.onresult = ev => {
    let zwischen = '';
    for (let i = ev.resultIndex; i < ev.results.length; i++) {
      const t = ev.results[i][0].transcript;
      if (ev.results[i].isFinal) fertig += (fertig ? ' ' : '') + t.trim(); else zwischen += t;
    }
    beiText((fertig + ' ' + zwischen).trim());
  };
  r.onerror = ev => beiFehler?.(ev.error);
  r.onend = () => beiEnde?.(fertig);
  try { r.start(); } catch (e) { beiFehler?.(e.message); return null; }
  return r;
}

// Vorlesen (Sprachausgabe des Geräts, deutsch). Gibt false zurück, wenn nicht verfügbar.
let sprecher = null;
// Vorlese-Zustand für die Anzeige: 'laedt' (Server-Stimme wird geholt), 'spielt', 'pause', 'aus'. Mehrere Melder (Taste, Abspielbalken)
const statusMelder = new Set();
let zustand = 'aus';
export const vorleseStatus = cb => { statusMelder.add(cb); };
export const vorleseZustand = () => zustand;
const melde = z => { zustand = z; for (const cb of statusMelder) { try { cb(z); } catch {} } };
// Deutsche Stimmen des Geräts, beste zuerst (Premium/Erweitert klingen deutlich natürlicher als die Standardstimme)
const BEKANNT = /anna|helena|petra|markus|yannick|viktor|marlene|katja|conrad|vicki/i;
// Qualität aus Name UND Kennung: auf dem iPhone heißen alle Varianten nur „Anna“, die Stufe steht in voiceURI
// (com.apple.voice.premium.de-DE.Anna, ….enhanced…, ….compact…)
export function stimmQualitaet(v) {
  const t = `${v?.name || ''} ${v?.voiceURI || ''}`;
  if (/premium/i.test(t)) return 'Premium';
  if (/enhanced|erweitert/i.test(t)) return 'Erweitert';
  if (/neural|natural/i.test(t)) return 'Natürlich';
  return '';
}
export const stimmName = v => /premium|erweitert|enhanced|neural|natural/i.test(v.name) ? v.name : `${v.name} (${stimmQualitaet(v) || 'Standard'})`;
export function deutscheStimmen() {
  if (!('speechSynthesis' in window)) return [];
  const stufe = { Premium: 0, Natürlich: 0.3, Erweitert: 0.5, '': 2 };
  const rang = v => stufe[stimmQualitaet(v)] + (BEKANNT.test(v.name) ? 0 : 1) + (v.lang === 'de-DE' ? 0 : 0.5) + (v.localService === false ? 0.2 : 0);
  return speechSynthesis.getVoices().filter(v => /^de(-|_|$)/i.test(v.lang || '')).sort((a, b) => rang(a) - rang(b) || a.name.localeCompare(b.name));
}
// iOS lädt die Stimmenliste verzögert: einmal anstoßen, dann ist sie beim nächsten Aufruf da
export function stimmenLaden() {
  return new Promise(ok => {
    if (!('speechSynthesis' in window)) return ok([]);
    if (speechSynthesis.getVoices().length) return ok(deutscheStimmen());
    const fertig = () => ok(deutscheStimmen());
    speechSynthesis.addEventListener?.('voiceschanged', fertig, { once: true });
    setTimeout(fertig, 1500);
  });
}
export function vorlesen(text, { beiEnde, stimme = '', tempo = 1 } = {}) {
  if (!('speechSynthesis' in window)) return false;
  speechSynthesis.cancel();
  if (audioEl && !audioEl.paused) { try { audioEl.pause(); } catch {} }
  const u = new SpeechSynthesisUtterance(String(text || ''));
  u.lang = 'de-DE'; u.rate = Math.min(1.5, Math.max(0.6, Number(tempo) || 1));
  const alle = deutscheStimmen();
  const v = (stimme && alle.find(x => x.voiceURI === stimme || x.name === stimme)) || alle[0];
  if (v) { u.voice = v; u.lang = v.lang; }
  u.onend = u.onerror = () => { if (sprecher === u) { sprecher = null; melde('aus'); } beiEnde?.(); };
  sprecher = u;
  speechSynthesis.speak(u);
  melde('spielt');
  return true;
}
export function vorlesenStopp() {
  if ('speechSynthesis' in window) speechSynthesis.cancel();
  if (audioEl) { try { audioEl.pause(); } catch {} audioEl.onended = audioEl.onerror = null; }
  const war = !!sprecher;
  sprecher = null;
  if (war) melde('aus');
}

// Server-Stimme: der Server liefert eine WAV-Datei, gespielt über EIN Audio-Element. iOS spielt Ton nur nach einem Tippen ab:
// deshalb wird das Element beim Tippen sofort (mit Stille) gestartet und danach mit der fertigen Aufnahme weiterverwendet.
let audioEl = null;
const STILLE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';
const aufnahmen = new Map(); // Text → Blob-URL, damit dasselbe nicht zweimal bezahlt wird
export function audioEntsperren() {
  try {
    if (!audioEl) { audioEl = new Audio(); audioEl.preload = 'auto'; }
    if (!audioEl.src || audioEl.src === STILLE || audioEl.ended || audioEl.paused) { audioEl.src = STILLE; audioEl.play()?.catch?.(() => {}); }
  } catch {}
}
// holen(text) → Promise<Blob>; scheitert es (kein Netz, kein Guthaben, Abspielen blockiert), liest rueckfall(grund) mit der Gerätestimme
export function vorlesenServer(text, { holen, beiEnde, rueckfall, schluessel = '' } = {}) {
  vorlesenStopp();
  audioEntsperren();
  const ich = { server: true };
  sprecher = ich;
  melde('laedt');
  const k = schluessel + '|' + text;
  (async () => {
    let url = aufnahmen.get(k);
    if (!url) {
      const blob = await holen(text);
      url = URL.createObjectURL(blob);
      aufnahmen.set(k, url);
      if (aufnahmen.size > 30) { const [alt, u] = aufnahmen.entries().next().value; URL.revokeObjectURL(u); aufnahmen.delete(alt); }
    }
    if (sprecher !== ich) return; // inzwischen gestoppt
    audioEl.onended = () => { if (sprecher === ich) { sprecher = null; melde('aus'); } beiEnde?.(); };
    audioEl.onerror = () => { if (sprecher === ich) { sprecher = null; rueckfall?.('Abspielen fehlgeschlagen'); if (!sprecher) melde('aus'); } };
    audioEl.src = url;
    await audioEl.play();
    if (sprecher === ich) melde('spielt');
  })().catch(err => { if (sprecher === ich) { sprecher = null; rueckfall?.(err?.message || String(err)); if (!sprecher) melde('aus'); } });
  return true;
}
export const liestVor = () => !!sprecher;
// Pause und Weiter (Abspielbalken): Server-Stimme über das Audio-Element, sonst die Sprachausgabe des Geräts
export function vorlesenPause() {
  if (!sprecher || zustand !== 'spielt') return false;
  if (sprecher.server) { try { audioEl?.pause(); } catch {} } else if ('speechSynthesis' in window) speechSynthesis.pause();
  melde('pause');
  return true;
}
export function vorlesenWeiter() {
  if (!sprecher || zustand !== 'pause') return false;
  if (sprecher.server) audioEl?.play()?.catch?.(() => {}); else if ('speechSynthesis' in window) speechSynthesis.resume();
  melde('spielt');
  return true;
}
