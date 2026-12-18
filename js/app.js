import { db, einstellungen, einstellungenSpeichern, neueId, exportieren, importieren } from './db.js';
import { ordnen, ueberarbeiten, sprechen, schluesselTesten, vergleichen, fehlerText, standFortschreiben, STANDARD_MODELL, STANDARD_STIL } from './ki.js';
import { MODELLE, ANBIETER, AUFGABEN, anbieterVon, modellName } from './anbieter.js';
import { regelZuordnung, ausgehendZuordnung, eigeneAntwort, zone, treffer, e164, kollisionen, kontaktVorschlaege, gleicheNummer, nummernVon, adressenVon, hatNummer, hatAdresse, antwortAdresse, doppelteFinden, zielVonPaar, kontakteVereinen, kurznamen, kurznamenVorschlag, beteiligteEinmalig, kontaktDatenImText, istGesperrt } from './rechnen.js';
import { standVeraltet, zaehltFuerStand, STAND_THEMEN } from './stand.js';
import { esc, KANAELE, ROLLEN, kuerzel, zeitKurz, isoTag, langDatum, wt, terminStart, sendeLink, bildVerkleinern, ics, dateiTeilenOderLaden, spracheStarten, vorlesen as vorlesenRoh, vorlesenServer, vorlesenStopp, vorlesenPause, vorlesenWeiter, vorleseZustand, audioEntsperren, liestVor, vorleseStatus, deutscheStimmen, stimmenLaden, stimmQualitaet, stimmName } from './hilfen.js';
import { demoDaten } from './demo.js';
import { nachrichtTeilen, beiwerkTitel } from './nachricht.js';
import { kommunikation, projekteHeute, aufgabenHeute, ueberfaellig, terminVorbei, kuerzen, kommKurz, projektKurz, rueckrufe, termineHeute, gleichDran } from './uebersicht.js';
import { nachrichtText, standText, aufgabeText, aufgabenText, terminText, termineText, lesenBefehl, lesenAusAuswahl } from './vorlesen.js';
import { vormerken, allesVormerken, anmelden, abgleichen, nehmen, lokalBehalten } from './sync.js';
import { SERVER } from './config.js';
import { kostenRechnen, kostenCsv, kostenEinstellungen, euro, STANDARD as KOSTEN_STANDARD, PREISE_STAND } from './kosten.js';

const APP_VERSION = '1.18.0';
const $ = s => document.querySelector(s);
// Vorlesen mit der in den Einstellungen gewählten Stimme und dem Tempo dieses Geräts
// Vorlesen: Server-Stimme (KugelAudio „Tanja“), wenn eingerichtet und gewählt; sonst oder bei Fehler die Stimme des Geräts
const SERVER_STIMME = '__server';
const STIMM_TIPP = 'Am natürlichsten klingen die kostenlosen Premium-Stimmen: iPhone-Einstellungen → Bedienungshilfen → Gesprochene Inhalte → Stimmen → Deutsch, dort z.B. „Anna (Premium)“ oder „Helena (Erweitert)“ laden. Danach hier auswählen.';
const serverStimmeAn = st => st === SERVER_STIMME && verbunden() && !!S.einst.stimmeServer;
let stimmeFehlerGemeldet = '';
async function stimmeHolen(text, tempo) {
  const r = await fetch(S.einst.server + '/api/stimme', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (S.einst.token || '') }, body: JSON.stringify({ text, tempo }) });
  if (!r.ok) { const d = await r.json().catch(() => ({})); throw new Error(d.fehler || 'Server-Stimme nicht erreichbar'); }
  return r.blob();
}
let leseTitel = 'Vorlesen'; // was gerade gelesen wird (Abspielbalken)
function vorlesen(text, opt = {}) {
  leseTitel = opt.titel || 'Vorlesen';
  const st = opt.stimme ?? S.einst.stimme ?? '', tempo = Number(opt.tempo ?? S.einst.tempo) || 1, beiEnde = opt.beiEnde;
  const geraet = () => vorlesenRoh(text, { stimme: st === SERVER_STIMME ? '' : st, tempo, beiEnde });
  if (!serverStimmeAn(st)) return geraet();
  return vorlesenServer(text, { holen: t => stimmeHolen(t, tempo), beiEnde, schluessel: String(tempo),
    rueckfall: grund => { if (stimmeFehlerGemeldet !== grund) { stimmeFehlerGemeldet = grund; toast(grund + ' Die iPhone-Stimme liest vor.', 4000); } if (!geraet()) beiEnde?.(); } });
}
// Die Taste, die das Vorlesen gestartet hat, zeigt den Zustand: lädt (pulsiert), spricht (orange, „Stopp“), sonst normal
let vorleseKnopf = null;
function knopfZustand(b, z) {
  if (!b) return;
  b.classList.toggle('laedt', z === 'laedt');
  b.classList.toggle(b.classList.contains('laut') ? 'an' : 'spricht', z !== 'aus');
  if (b.classList.contains('knopf')) {
    if (b.dataset.text == null) b.dataset.text = b.innerHTML;
    b.innerHTML = z === 'aus' ? b.dataset.text : `${ic(z === 'laedt' ? 'i-laut' : 'i-stopp')}${z === 'laedt' ? 'Lädt …' : 'Stopp'}`;
  } else b.innerHTML = ic(z === 'spielt' ? 'i-stopp' : 'i-laut');
  b.setAttribute('aria-pressed', z === 'aus' ? 'false' : 'true');
}
vorleseStatus(z => { const b = vorleseKnopf; if (z === 'aus') vorleseKnopf = null; knopfZustand(b, z); });
// Vorlesen über eine Taste: zweites Tippen auf dieselbe Taste stoppt, eine andere Taste übernimmt
function vorlesenTaste(b, text, opt = {}) {
  if (liestVor() && vorleseKnopf === b) { vorlesenStopp(); return; }
  vorlesenStopp();
  if (vorleseKnopf && vorleseKnopf !== b) knopfZustand(vorleseKnopf, 'aus');
  vorleseKnopf = b;
  if (!vorlesen(text, opt)) { vorleseKnopf = null; knopfZustand(b, 'aus'); toast('Vorlesen geht auf diesem Gerät nicht.'); }
}
const laut = (id, titel = 'Vorlesen') => `<button class="laut" data-a="vorlesen" data-id="${id}" aria-label="${titel}" title="${titel}">${ic('i-laut')}</button>`;
const nachrichtTitel = e => e.richtung === 'aus' ? 'Du an ' + (kontakt(e.kontaktId)?.name || e.von || '') : e.kanal === 'memo' ? 'Deine Sprachnotiz' : `${KANAELE[e.kanal]?.name || 'Nachricht'} von ${kontakt(e.kontaktId)?.name || e.von || 'Unbekannt'}`;

// ---------- Vorlesen von überall: Abspielbalken, langes Drücken, Sprachbefehl „Lies … vor“ ----------
function vorlesenAlles({ titel, text }) {
  vorlesenStopp();
  if (vorleseKnopf) { knopfZustand(vorleseKnopf, 'aus'); vorleseKnopf = null; }
  if (!vorlesen(text, { titel })) toast('Vorlesen geht auf diesem Gerät nicht.');
}
// Abspielbalken unten: zeigt, was gelesen wird, mit Pause/Weiter und Stopp; beim Gedrückthalten „Loslassen zum Vorlesen“
let langArm = null;
function balkenZeichnen() {
  const z = vorleseZustand(), an = z !== 'aus' || !!langArm, b = $('#vbalken');
  b.hidden = !an; document.body.classList.toggle('liest', an);
  if (!an) return;
  $('#vb-titel').textContent = langArm ? langArm.titel : leseTitel;
  $('#vb-zustand').textContent = langArm ? 'Loslassen zum Vorlesen' : { laedt: 'Lädt …', spielt: 'Liest vor', pause: 'Pausiert' }[z] || '';
  b.classList.toggle('laedt', z === 'laedt' && !langArm);
  b.classList.toggle('scharf', !!langArm);
  const pb = $('#vb-pause');
  pb.hidden = $('#vb-stopp').hidden = !!langArm;
  pb.disabled = z === 'laedt';
  pb.innerHTML = ic(z === 'pause' ? 'i-play' : 'i-pause');
  pb.setAttribute('aria-label', z === 'pause' ? 'Weiter' : 'Pause');
}
vorleseStatus(balkenZeichnen);
$('#vb-pause').onclick = () => { if (vorleseZustand() === 'pause') vorlesenWeiter(); else vorlesenPause(); };
$('#vb-stopp').onclick = () => vorlesenStopp();

// Langes Drücken auf Nachricht, Stand, Aufgabe, Termin, Projekt, Kontakt oder Text liest den Inhalt vor.
// Gelesen wird beim Loslassen: iOS spielt Ton nur nach einer Berührung ab, nicht aus einem Zeitgeber heraus.
const LANG_MS = 550;
const LANG_ZIELE = '[data-a="eingang"],[data-a="aufgabe"],[data-a="termin"],[data-a="stand-punkt"],[data-a="projekt"],[data-a="projekt-aufgaben"],[data-a="kontakt"],[data-a="tag"],.projektkopf,.karte,.v,.kz,.entwurf,.antwort,.gesagt';
const LANG_NIE = 'input,textarea,select,label.feld,.leiste,.kopf,#vbalken,.suche';
function langDruckInhalt(el) {
  const d = daten(), a = el.dataset.a, id = el.dataset.id;
  const heute = isoTag(new Date());
  const projektLesen = p => {
    if (!p) return null;
    if (p.stand?.punkte?.length) return { titel: 'Stand ' + p.name, text: standText(p) };
    const letzte = S.eingang.filter(e => e.projektId === p.id).sort((x, y) => y.zeit.localeCompare(x.zeit))[0];
    return { titel: p.name, text: letzte ? `${p.name}. Noch kein Stand. Zuletzt: ${nachrichtText(letzte, d, { entwurf: false })}` : `${p.name}. Noch kein Stand und noch keine Nachrichten.` };
  };
  if (a === 'eingang') { const e = S.eingang.find(x => x.id === id); return e && { titel: nachrichtTitel(e), text: nachrichtText(e, d) }; }
  if (a === 'aufgabe') { const x = S.aufgaben.find(y => y.id === id); return x && { titel: 'Aufgabe', text: aufgabeText(x, d) }; }
  if (a === 'termin') { const t = S.termine.find(y => y.id === id); return t && { titel: 'Termin ' + t.titel, text: terminText(t, d) }; }
  if (a === 'stand-punkt' || el.matches('.karte.stand')) { const p = projekt(id || S.ansicht?.id); return p && { titel: 'Stand ' + p.name, text: standText(p) }; }
  if (a === 'projekt') return projektLesen(projekt(id));
  if (el.matches('.projektkopf')) return projektLesen(projekt(S.ansicht?.id));
  if (a === 'projekt-aufgaben') {
    const p = projekt(id); if (!p) return null;
    const auf = S.aufgaben.filter(x => x.projektId === id && !x.erledigt).sort((x, y) => (x.faellig || '9').localeCompare(y.faellig || '9'));
    const tm = S.termine.filter(t => t.projektId === id && t.datum >= heute).sort((x, y) => (x.datum + x.uhrzeit).localeCompare(y.datum + y.uhrzeit)).slice(0, 5);
    return { titel: 'Aufgaben und Termine ' + p.name, text: aufgabenText(auf, { projekt: p, d }) + ' ' + termineText(tm, d, { wo: ' in ' + p.name, projektId: id }) };
  }
  if (a === 'kontakt') {
    const k = kontakt(id); if (!k) return null;
    const letzte = S.eingang.filter(e => e.kontaktId === id).sort((x, y) => y.zeit.localeCompare(x.zeit))[0];
    return { titel: k.name, text: letzte ? nachrichtText(letzte, d) : `Von ${k.name} gibt es noch keine Nachricht.` };
  }
  if (a === 'tag') {
    const tag = el.dataset.d, liste = S.termine.filter(t => t.datum === tag).sort((x, y) => (x.uhrzeit || '').localeCompare(y.uhrzeit || ''));
    return { titel: 'Termine', text: termineText(liste, d, { wo: liste.length ? '' : ' am ' + langDatum(new Date(tag + 'T12:00:00')) }) };
  }
  // sonst: der sichtbare Text (Antwort, Entwurf, Vermerk, Karte)
  const t = (el.innerText || '').replace(/\s+/g, ' ').trim();
  return t ? { titel: 'Vorlesen', text: t } : null;
}
let lang = null, klickSperreBis = 0;
function langAbbrechen() {
  if (!lang) return;
  clearTimeout(lang.timer); lang.el.classList.remove('lang-an');
  lang = null;
  if (langArm) { langArm = null; balkenZeichnen(); }
}
document.addEventListener('pointerdown', ev => {
  langAbbrechen();
  if (ev.button > 0 || ev.isPrimary === false || ev.target.closest?.(LANG_NIE)) return;
  const el = ev.target.closest?.(LANG_ZIELE);
  if (!el || !el.closest('#inhalt, #blatt')) return;
  const l = lang = { el, x: ev.clientX, y: ev.clientY };
  l.timer = setTimeout(() => {
    if (lang !== l) return;
    const inh = langDruckInhalt(el);
    if (!inh?.text) { lang = null; return; }
    l.inhalt = inh; l.scharf = true;
    el.classList.remove('gedrueckt'); el.classList.add('lang-an');
    langArm = { titel: inh.titel }; balkenZeichnen();
    try { navigator.vibrate?.(15); } catch {}
  }, LANG_MS);
}, { passive: true });
document.addEventListener('pointermove', ev => { if (lang && !lang.scharf && Math.hypot(ev.clientX - lang.x, ev.clientY - lang.y) > 10) langAbbrechen(); }, { passive: true });
document.addEventListener('scroll', () => { if (lang && !lang.scharf) langAbbrechen(); }, { passive: true, capture: true });
const langLos = ev => {
  if (!lang) return;
  if (!lang.scharf) return langAbbrechen();
  const { inhalt: inh } = lang;
  langAbbrechen();
  klickSperreBis = Date.now() + 800; // das Loslassen ist kein Antippen: Klick danach nicht ausführen
  if (ev.type === 'touchend' && ev.cancelable) ev.preventDefault();
  vorlesenAlles(inh);
};
document.addEventListener('pointerup', langLos);
document.addEventListener('pointercancel', langLos);
document.addEventListener('touchend', langLos, { passive: false });
document.addEventListener('click', ev => { if (Date.now() < klickSperreBis) { ev.preventDefault(); ev.stopImmediatePropagation(); klickSperreBis = 0; } }, true);
document.addEventListener('contextmenu', ev => { if (lang || Date.now() < klickSperreBis) ev.preventDefault(); });

// Datenbank blockiert (klaudi in einem anderen Tab/Fenster noch offen): deutlicher Hinweis statt stillem Hängen
addEventListener('klaudi-db', ev => {
  let h = document.getElementById('db-hinweis');
  if (ev.detail === 'blockiert') {
    if (!h) { h = document.createElement('div'); h.id = 'db-hinweis'; h.setAttribute('role', 'alert'); document.body.appendChild(h); }
    h.innerHTML = '<b>klaudi ist noch in einem anderen Tab oder Fenster offen.</b><br>Bitte alle anderen klaudi-Tabs schließen (auch die App auf dem Home-Bildschirm). Danach geht es hier von selbst weiter.';
  } else if (ev.detail === 'fehler') {
    if (!h) { h = document.createElement('div'); h.id = 'db-hinweis'; h.setAttribute('role', 'alert'); document.body.appendChild(h); }
    h.innerHTML = '<b>Der Speicher von klaudi lässt sich nicht öffnen.</b><br>Bitte die Seite neu laden. Im privaten Modus funktioniert klaudi nicht.';
  } else h?.remove();
});
const inhalt = $('#inhalt');

// ---------- Zustand ----------
const S = {
  einst: {}, projekte: [], kontakte: [], eingang: [], termine: [], aufgaben: [],
  tab: 'home', ansicht: null, // {typ:'projekt'|'kontakt', id}
  tagAuswahl: isoTag(new Date()), suche: '', laeuft: new Set(), archivAuf: false, standLaeuft: new Set(), listeAuf: {}, heuteAlle: {}
};

async function laden() {
  S.einst = await einstellungen();
  [S.projekte, S.kontakte, S.eingang, S.termine, S.aufgaben] = await Promise.all(
    ['projekte', 'kontakte', 'eingang', 'termine', 'aufgaben'].map(s => db.alle(s)));
}
// Aufräumen: jeder Kontakt nur einmal pro Projekt; sicher doppelte Kontakte (gleiche Handynummer/persönliche Adresse) zusammenführen
async function aufraeumen() {
  // WhatsApp-Status und Gruppen, die vor 1.9.3 hereinkamen, wieder entfernen
  for (const e of S.eingang.filter(x => /@(broadcast|g\.us)$/.test(x.unipileChat || ''))) await entfernen('eingang', e.id);
  for (const p of S.projekte) {
    const b = beteiligteEinmalig(p.beteiligte || []);
    if (b.length !== (p.beteiligte || []).length) await speichern('projekte', { ...p, beteiligte: b });
  }
  for (let runde = 0; runde < 50; runde++) {
    const paar = doppelteFinden(S.kontakte, S.einst.nichtDoppelt || []).find(x => x.art === 'sicher');
    if (!paar) break;
    const [ziel, quelle] = zielVonPaar(paar.a, paar.b);
    await zusammenfuehren(ziel, quelle);
  }
}
// Zwei Kontakte zu einem: Nummern, Adressen, Nachrichten, Termine und Projektbeteiligungen wandern auf ziel
async function zusammenfuehren(ziel, quelle) {
  const k = await speichern('kontakte', kontakteVereinen(ziel, quelle));
  for (const e of S.eingang.filter(e => e.kontaktId === quelle.id)) await speichern('eingang', { ...e, kontaktId: k.id });
  for (const e of S.eingang.filter(e => (e.vorlage?.entwuerfe || []).some(x => x.kontakt_id === quelle.id) || e.vorlage?.kontakt_id === quelle.id)) {
    const v = { ...e.vorlage, kontakt_id: e.vorlage.kontakt_id === quelle.id ? k.id : e.vorlage.kontakt_id, entwuerfe: (e.vorlage.entwuerfe || []).map(x => x.kontakt_id === quelle.id ? { ...x, kontakt_id: k.id } : x) };
    await speichern('eingang', { ...S.eingang.find(x => x.id === e.id), vorlage: v });
  }
  for (const t of S.termine.filter(t => t.kontaktId === quelle.id)) await speichern('termine', { ...t, kontaktId: k.id });
  for (const p of S.projekte.filter(p => (p.beteiligte || []).some(b => b.kontaktId === quelle.id))) {
    await speichern('projekte', { ...p, beteiligte: beteiligteEinmalig(p.beteiligte.map(b => b.kontaktId === quelle.id ? { ...b, kontaktId: k.id } : b)) });
  }
  await entfernen('kontakte', quelle.id);
  return k;
}
const projekt = id => S.projekte.find(p => p.id === id);
const kontakt = id => S.kontakte.find(k => k.id === id);
// Zustände eines Eingangs: neu (noch nicht eingeordnet), vorgelegt (Bestätigen nötig), frage (eine Rückfrage),
// nichtzugeordnet (eigener Ordner), abgelegt (von selbst in der Akte, bis gelesen „Neu“), erledigt
const OFFEN = ['neu', 'vorgelegt', 'frage'];
const offen = () => S.eingang.filter(e => e.richtung !== 'aus' && OFFEN.includes(e.status || 'neu')).sort((a, b) => rangEingang(a) - rangEingang(b) || b.zeit.localeCompare(a.zeit));
const rangEingang = e => (e.vorlage?.dringend ? 0 : 1) * 10 + (e.status === 'frage' ? 0 : e.status === 'vorgelegt' ? 1 : 2);
const nichtZugeordnet = () => S.eingang.filter(e => e.richtung !== 'aus' && e.status === 'nichtzugeordnet').sort((a, b) => b.zeit.localeCompare(a.zeit));
const ungelesen = e => e.richtung !== 'aus' && (OFFEN.includes(e.status || 'neu') || (e.status === 'abgelegt' && !e.gelesen));
const daten = () => ({ projekte: S.projekte, kontakte: S.kontakte, termine: S.termine, eingang: S.eingang, aufgaben: S.aufgaben });
const gesperrt = e => istGesperrt(e, S.einst.gesperrt);
// Ausgeblendet (1.17): Nachrichten kommen still ins Projekt bzw. Archiv, nie unter „Prüfen“ und ohne KI
const ausgeblendet = e => istGesperrt(e, S.einst.ausgeblendet);
const absenderEintrag = e => ({ name: e.von || kontakt(e.kontaktId)?.name || '', tel: e.tel || (e.email ? '' : kontakt(e.kontaktId)?.tel || ''), email: e.email || (e.tel ? '' : kontakt(e.kontaktId)?.email || ''), seit: new Date().toISOString() });
const verbunden = () => !!(S.einst.server && S.einst.token);
const kiBereit = () => !!(S.einst.apiKey || (verbunden() && S.einst.claudeServer !== false));
const waDirekt = () => verbunden() && !!S.einst.whatsapp;
// Einstellungen speichern und (ohne gerätebezogene Felder) mit anderen Geräten abgleichen
async function einstSpeichern(neu) {
  S.einst = await einstellungenSpeichern(neu);
  if (verbunden()) { await vormerken('einstellungen', 'profil', S.einst); planeSync(); }
  return S.einst;
}

async function speichern(sammlung, obj) {
  await db.speichere(sammlung, obj);
  if (verbunden()) { await vormerken(sammlung, obj.id, obj); planeSync(); }
  const liste = S[sammlung];
  const i = liste.findIndex(x => x.id === obj.id);
  if (i >= 0) liste[i] = obj; else liste.push(obj);
  return obj;
}
async function entfernen(sammlung, id) {
  await db.loesche(sammlung, id);
  if (verbunden()) { await vormerken(sammlung, id, null, true); planeSync(); }
  S[sammlung] = S[sammlung].filter(x => x.id !== id);
}

// ---------- kleine UI-Helfer ----------
let toastTimer;
function toast(text, ms = 2600) {
  const t = $('#toast'); t.classList.remove('aktion'); t.textContent = text; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.hidden = true, ms);
}
function toastAktion(text, knopf, fn, ms = 6000) {
  const t = $('#toast'); t.innerHTML = `<span>${esc(text)}</span><button class="toast-knopf">${esc(knopf)}</button>`; t.hidden = false; t.classList.add('aktion');
  t.querySelector('button').onclick = ev => { ev.stopPropagation(); t.hidden = true; t.classList.remove('aktion'); clearTimeout(toastTimer); fn(); };
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; t.classList.remove('aktion'); }, ms);
}
const ic = (id, cls = '') => `<svg class="${cls}"><use href="#${id}"/></svg>`;
function avatar(name, kanal, cls = '') {
  const k = KANAELE[kanal];
  // Nur eine Nummer als Name: Personen-Symbol statt „+4“
  const nummer = /^[+\d\s()\/-]+$/.test(String(name || '').trim()) && /\d/.test(name || '');
  return `<span class="av ${cls}">${nummer ? ic('i-person', 'av-ic') : esc(kuerzel(name))}${k ? `<span class="badge" style="background:${k.farbe}">${ic(k.icon)}</span>` : ''}</span>`;
}

let blattSchliessenCb = null;
function blatt(html, { beiSchliessen } = {}) {
  $('#blatt-inhalt').innerHTML = html;
  delete $('#blatt').dataset.projektAufgaben; delete $('#blatt').dataset.eingang;
  $('#blatt').classList.remove('dunkel');
  $('#blatt').hidden = false;
  blattSchliessenCb = beiSchliessen || null;
  $('#blatt .blatt-huelle').scrollTop = 0;
}
function blattZu() {
  $('#blatt').hidden = true; $('#blatt').classList.remove('dunkel'); $('#blatt-inhalt').innerHTML = '';
  const cb = blattSchliessenCb; blattSchliessenCb = null; cb?.();
}
$('#blatt').addEventListener('click', e => { if (e.target.id === 'blatt') blattZu(); });
const kopfBlatt = titel => `<h2>${esc(titel)}<button data-a="zu" aria-label="Schließen">${ic('i-x')}</button></h2>`;

function zeichneZahl() {
  const n = offen().length;
  const z = $('#k-zahl'); z.hidden = !n; z.textContent = n;
  if ('setAppBadge' in navigator) (n ? navigator.setAppBadge(n) : navigator.clearAppBadge?.()).catch?.(() => {});
}

// ---------- Hauptansichten ----------
function render() {
  // Neu zeichnen (z.B. nach einem Abgleich im Hintergrund) darf das Tippen in der Suche nicht unterbrechen
  const f = document.activeElement?.id === 'suche' ? document.activeElement.selectionStart : null;
  zeichne();
  const n = f !== null && $('#suche');
  if (n && document.activeElement !== n) { n.focus(); n.setSelectionRange(f, f); }
}
function zeichne() {
  if (S.auswahl && S.ansicht?.typ !== 'pruefen') S.auswahl = null;
  document.body.classList.toggle('waehlt', !!S.auswahl);
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('an', b.dataset.tab === S.tab && !S.ansicht));
  zeichneZahl();
  if (S.ansicht?.typ === 'projekt') return renderProjekt(S.ansicht.id);
  if (S.ansicht?.typ === 'kontakt') return renderKontakt(S.ansicht.id);
  if (S.ansicht?.typ === 'nz') return renderNichtZugeordnet();
  if (S.ansicht?.typ === 'pruefen') return renderPruefen();
  if (S.tab === 'home') return renderHome();
  if (S.tab === 'projekte') return renderStart();
  if (S.tab === 'kontakte') return renderKontakte();
  if (S.tab === 'kalender') return renderKalender();
}

function eingangZeile(e, { chip = true } = {}) {
  const name = kontakt(e.kontaktId)?.name || e.von || (e.kanal === 'memo' ? 'Deine Sprachnotiz' : 'Unbekannt');
  const k = KANAELE[e.kanal];
  const v = e.vorlage;
  const chipText = S.laeuft.has(e.id) ? 'denkt …' : e.status === 'frage' ? 'Frage' : e.status === 'vorgelegt' && (v?.entwuerfe || []).some(x => !x.gesendet) ? 'Bestätigen' : (e.status === 'neu' || (e.status === 'abgelegt' && !e.gelesen)) ? 'Neu' : e.status === 'vorgelegt' && (v?.aufgaben_erledigt || []).length ? 'Erledigt?' : v?.chip || '';
  return `<button class="zeile" data-a="eingang" data-id="${e.id}">
    ${avatar(name, e.kanal)}
    <span class="txt"><b>${esc(name)}</b><small>${esc(k?.name || '')} · ${zeitKurz(e.zeit)} · ${esc(v?.zusammenfassung || e.text || (e.fotos?.length ? e.fotos.length + ' Foto(s)' : ''))}</small></span>
    ${chip && chipText ? `<span class="chip ${v?.dringend ? 'dringend' : ''}">${esc(chipText)}</span>` : ''}
  </button>`;
}

// ---------- Prüfen gebündelt (1.17): je Projekt ein Block, „Nur zur Info“ mit einem Tipp weg, Auswahl mehrerer ----------
const offeneEntwuerfe = e => (e.vorlage?.entwuerfe || []).filter(x => !x.gesendet);
// Nur zur Info: ausgewertet, keine Antwort, kein Termin, keine Aufgabe, nichts Dringendes, keine Rückfrage
const nurInfo = e => e.status === 'vorgelegt' && !!e.vorlage && !e.vorlage.dringend && !offeneEntwuerfe(e).length
  && !(e.vorlage.termine || []).length && !(e.vorlage.aufgaben || []).length && !(e.vorlage.aufgaben_erledigt || []).length;
const pruefProjekt = e => projekt(e.projektId) ? e.projektId : projekt(e.vorlage?.projekt_id) ? e.vorlage.projekt_id : '';
// Mit „N ablegen“ im Block: alles ohne offene Antwort und ohne Unklarheit beim Absender
const schnellAblegbar = e => e.status === 'vorgelegt' && !!e.vorlage && !offeneEntwuerfe(e).length && !!pruefProjekt(e)
  && !(e.vorlage.neuer_kontakt?.name && aehnlicherKontakt(e));
function pruefGruppen(o) {
  const info = o.filter(nurInfo), rest = o.filter(e => !nurInfo(e));
  const je = new Map();
  for (const e of rest) { const pid = pruefProjekt(e); if (!je.has(pid)) je.set(pid, []); je.get(pid).push(e); }
  const gruppen = [...je].filter(([pid]) => pid).map(([pid, liste]) => ({ pid, name: projekt(pid).name, liste }))
    .sort((a, b) => (b.liste.some(e => e.vorlage?.dringend) - a.liste.some(e => e.vorlage?.dringend)) || b.liste.length - a.liste.length || a.name.localeCompare(b.name, 'de'));
  return { gruppen, info, ohne: je.get('') || [] };
}
function pruefenHtml(o) {
  const { gruppen, info, ohne } = pruefGruppen(o);
  const zeile = e => eingangZeile(e) + (e.status === 'frage' && e.vorlage ? rueckfrageKarte(e) : '');
  let h = `<p class="label" id="pruefen">Bitte kurz prüfen · ${o.length} <button data-a="auswahl-start">Auswählen</button></p>`;
  for (const g of gruppen) {
    const ab = g.liste.filter(schnellAblegbar);
    h += `<div class="gruppe"><div class="gkopf"><b>${esc(g.name)}</b><span class="anz">${g.liste.length}</span></div>${g.liste.map(zeile).join('')}
      <div class="gfuss"><button class="knopf" data-a="eingang" data-id="${g.liste[0].id}">Einzeln</button>${ab.length ? `<button class="knopf dunkel" data-a="g-ablegen" data-ids="${ab.map(e => e.id).join(',')}">${ab.length} ablegen</button>` : ''}</div></div>`;
  }
  if (info.length) {
    h += `<div class="gruppe info"><div class="gkopf"><b>Nur zur Info</b><span class="anz">${info.length}</span></div>
      <small class="ghinweis">Keine Antwort, kein Termin, keine Aufgabe nötig.</small>${info.slice(0, 3).map(e => eingangZeile(e, { chip: false })).join('')}
      ${info.length > 3 ? `<small class="ghinweis">und ${info.length - 3} weitere</small>` : ''}
      <div class="gfuss"><button class="knopf" data-a="info-durchsehen">Durchsehen</button><button class="knopf dunkel" data-a="g-ablegen" data-ids="${info.map(e => e.id).join(',')}">${info.length === 1 ? 'Ablegen' : `Alle ${info.length} ablegen`}</button></div></div>`;
  }
  if (ohne.length) h += `<div class="gruppe"><div class="gkopf"><b>Ohne Projekt</b><span class="anz">${ohne.length}</span></div>${ohne.map(zeile).join('')}</div>`;
  return h;
}
// Auswahl: Abbrechen · N ausgewählt · Alle, Haken je Zeile, unten Ablegen · Löschen · Absender ausblenden
function auswahlHtml() {
  const liste = S.auswahl.nur ? S.auswahl.nur.map(id => S.eingang.find(e => e.id === id)).filter(Boolean) : offen();
  const n = S.auswahl.ids.size;
  let h = `<div class="selkopf"><button data-a="auswahl-ende">Abbrechen</button><b>${n ? n + ' ausgewählt' : 'Auswählen'}</b><button data-a="auswahl-alle">${liste.length && liste.every(e => S.auswahl.ids.has(e.id)) ? 'Keine' : 'Alle'}</button></div>`;
  h += liste.length ? liste.map(e => {
    const an = S.auswahl.ids.has(e.id), name = kontakt(e.kontaktId)?.name || e.von || 'Unbekannt';
    return `<button class="zeile wahl ${an ? 'gew' : ''}" data-a="auswahl-tog" data-id="${e.id}" aria-pressed="${an}"><span class="ck">${an ? ic('i-haken') : ''}</span>${avatar(name, e.kanal)}
      <span class="txt"><b>${esc(name)}</b><small>${esc(KANAELE[e.kanal]?.name || '')} · ${zeitKurz(e.zeit)} · ${esc(e.vorlage?.zusammenfassung || e.text || '')}</small></span></button>`;
  }).join('') : `<div class="leer">Nichts offen.</div>`;
  h += `<div class="auswahl-leiste"><button data-a="ausw-ablegen" ${n ? '' : 'disabled'}>${ic('i-haken')}${n ? n + ' ablegen' : 'Ablegen'}</button><button data-a="ausw-loeschen" ${n ? '' : 'disabled'}>${ic('i-x')}Löschen</button><button data-a="ausw-ausblenden" ${n ? '' : 'disabled'}>${ic('i-person')}Absender ausblenden</button></div>`;
  return h;
}
// Alles, was wegräumt, lässt sich 6 Sekunden lang rückgängig machen
async function mitRueckgaengig(ids, fn, text) {
  const vorher = {};
  for (const c of ['aufgaben', 'termine', 'projekte']) vorher[c] = new Map(S[c].map(x => [x.id, JSON.stringify(x)]));
  const ein = ids.map(id => S.eingang.find(x => x.id === id)).filter(Boolean).map(x => JSON.stringify(x));
  const einst = JSON.stringify(S.einst);
  await fn();
  render();
  toastAktion(text, 'Rückgängig', async () => {
    for (const c of ['aufgaben', 'termine', 'projekte']) {
      for (const x of [...S[c]]) { const alt = vorher[c].get(x.id); if (!alt) await entfernen(c, x.id); else if (alt !== JSON.stringify(x)) await speichern(c, JSON.parse(alt)); }
      for (const [id, j] of vorher[c]) if (!S[c].some(x => x.id === id)) await speichern(c, JSON.parse(j));
    }
    for (const j of ein) await speichern('eingang', JSON.parse(j));
    if (JSON.stringify(S.einst) !== einst) await einstSpeichern(JSON.parse(einst));
    render(); toast('Rückgängig gemacht.');
  }, 6000);
}
async function mehrereAblegen(ids) {
  const liste = ids.map(id => S.eingang.find(x => x.id === id)).filter(e => e && OFFEN.concat('nichtzugeordnet').includes(e.status));
  await mitRueckgaengig(liste.map(e => e.id), async () => { for (const e of liste) await allesUebernehmen(e, { ausBlatt: false }); },
    liste.length === 1 ? 'Abgelegt.' : `${liste.length} Nachrichten abgelegt.`);
}
async function stillAblegen(e) {
  const r = regelZuordnung(e, daten());
  if (!e.projektId && r.projektId) e.projektId = r.projektId;
  if (!e.kontaktId && r.kontaktId) e.kontaktId = r.kontaktId;
  e.roh = false; e.status = 'abgelegt'; e.gelesen = true; e.ausgeblendet = true;
  await speichern('eingang', e);
}
// Absender ausblenden: in die Liste, und was von ihnen gerade offen ist, still ablegen
async function absenderAusblenden(liste) {
  const neu = [...(S.einst.ausgeblendet || [])];
  for (const e of liste) { const g = absenderEintrag(e); if ((g.tel || g.email || g.name) && !neu.some(x => sperrSchluessel(x) === sperrSchluessel(g))) neu.push(g); }
  await einstSpeichern({ ...S.einst, ausgeblendet: neu });
  for (const x of S.eingang.filter(x => x.richtung !== 'aus' && [...OFFEN, 'nichtzugeordnet'].includes(x.status) && ausgeblendet(x))) await stillAblegen(x);
}

function warnHinweis(v) {
  return (v?.warnungen || []).length ? `<div class="hinweis warn">${v.warnungen.map(esc).join('<br>')}</div>` : '';
}
function rueckfrageKarte(e) {
  const v = e.vorlage, opts = (v?.rueckfrage?.optionen || []).filter(o => projekt(o.projekt_id)).slice(0, 3);
  return `<div class="karte frage">
    <p class="kk">Frage</p><b class="kt">${esc(v?.rueckfrage?.frage || 'Zu welchem Projekt gehört das?')}</b>
    <div class="entwurf">${esc((v?.zusammenfassung || e.text || '').slice(0, 240))}</div>
    <div class="antworten">${opts.map(o => `<button class="knopf gross" data-a="rf-wahl" data-id="${e.id}" data-p="${o.projekt_id}">${esc(o.text || projekt(o.projekt_id).name)}</button>`).join('')}
      <button class="knopf gross" data-a="eingang" data-id="${e.id}">Anderes Projekt</button>
      <button class="knopf gross" data-a="rf-keine" data-id="${e.id}">Keins davon</button></div>
    <button class="knopf klein" data-a="rf-sprechen" data-id="${e.id}">${ic('i-mic')}Antwort sprechen</button>
  </div>`;
}

function vorlageKarte(e) {
  const v = e.vorlage; if (!v) return '';
  if (e.status === 'frage') return rueckfrageKarte(e);
  const p = projekt(e.projektId) || (v.projekt_id && projekt(v.projekt_id));
  const offeneEntwuerfe = (v.entwuerfe || []).filter(x => !x.gesendet);
  let mitte = '';
  if (offeneEntwuerfe.length === 1) {
    mitte = `<div class="entwurf">${esc(offeneEntwuerfe[0].text)}</div>`;
  } else if (offeneEntwuerfe.length > 1) {
    mitte = offeneEntwuerfe.map(x => `<div class="kz"><span>${esc(x.empfaenger)}</span><b>bereit</b></div>`).join('');
  } else {
    mitte = [...(v.aufgaben_erledigt || []).map(x => ['Erledigt?', S.aufgaben.find(a => a.id === x.aufgabe_id)?.text || x.grund]), ...(v.vermerke || []).map(x => [x.art, x.text]), ...(v.termine || []).map(x => ['Termin', `${x.titel} · ${x.datum.split('-').reverse().slice(0, 2).join('.')}. ${x.uhrzeit || ''}`])]
      .slice(0, 3).map(([a, b]) => `<div class="kz"><span>${esc(a)}</span><b>${esc(b)}</b></div>`).join('');
  }
  const kk = offeneEntwuerfe.length > 1 ? `${offeneEntwuerfe.length} Beteiligte betroffen` : offeneEntwuerfe.length ? 'Antwort liegt bereit' : 'Verstanden';
  return `<div class="karte">
    <p class="kk kk-laut"><span>${esc(kk)}</span>${laut(e.id)}</p><b class="kt">${esc(v.titel || '')}${p ? ` <small style="color:var(--l);font-weight:600">· ${esc(p.name)}</small>` : ''}</b>
    ${mitte}${warnHinweis(v)}
    <div class="knoepfe"><button class="knopf" data-a="eingang" data-id="${e.id}">${offeneEntwuerfe.length > 1 ? 'Einzeln ansehen' : 'Bearbeiten'}</button><button class="knopf ja" data-a="schnell" data-id="${e.id}">${offeneEntwuerfe.length ? 'Ja, senden' : 'Ja, ablegen'}</button></div>
  </div>`;
}

// Startbildschirm nach aisisto: erst was zu tun ist, dann „Nicht zugeordnet“, dann Neues, dann wie WhatsApp, Archiv am Ende
function projektFelder(p) {
  const bet = (p.beteiligte || []).map(b => kontakt(b.kontaktId)).filter(Boolean);
  return [p.name, p.adresse, p.notiz, p.status, ...bet.flatMap(k => [k.name, k.firma, k.tel, k.email, k.gewerk]),
    ...S.eingang.filter(e => e.projektId === p.id).slice(-30).map(e => e.vorlage?.titel)];
}
function abendKarte() {
  const a = S.einst.abendfrage;
  if (!a?.an) return '';
  const jetzt = new Date(), [h, m] = String(a.uhrzeit || '18:30').split(':').map(Number);
  if (jetzt.getHours() * 60 + jetzt.getMinutes() < h * 60 + (m || 0) || S.einst.abendfrageTag === isoTag(jetzt)) return '';
  return `<div class="karte"><p class="kk">Abendfrage</p><b class="kt">Noch etwas vom Tag festhalten?</b>
    <div class="entwurf">Gesprächsinhalte, Notizen oder ein Zettel: einfach sagen oder fotografieren.</div>
    <div class="knoepfe"><button class="knopf" data-a="abend-nein">Heute nicht</button><button class="knopf ja" data-a="abend-ja">${ic('i-mic')}Sprechen</button></div></div>`;
}
// Einheitlich auf allen drei Reitern: oben, was heute los ist; darunter die ganze Liste, eingeklappt, mit Suche.
// Die Liste ist offen, wenn oben nichts steht oder gesucht wird; sonst merkt sich klaudi, was du zuletzt gewählt hast.
const listeOffen = (tab, obenLeer) => S.suche.trim() ? true : (S.listeAuf[tab] ?? obenLeer);
const klappZeile = (tab, icon, titel, unter, auf) => `<button class="plist klappzeile" data-a="liste-klapp" data-tab="${tab}" data-auf="${auf ? 1 : 0}" aria-expanded="${auf}">
    <span class="ordner">${ic(icon)}</span><span class="txt"><b>${esc(titel)}</b><small>${esc(unter)}</small></span><span class="anz">${auf ? '−' : '+'}</span></button>`;
const sucheFeld = platzhalter => `<label class="suche">${ic('i-such')}<input id="suche" placeholder="${esc(platzhalter)}" value="${esc(S.suche)}"></label>`;
function sucheVerbinden(neuZeichnen) {
  const s = $('#suche'); if (!s) return;
  s.oninput = () => { S.suche = s.value; const pos = s.selectionStart; neuZeichnen(); const n = $('#suche'); n.focus(); n.setSelectionRange(pos, pos); };
}
// „N weitere“ (graues Rechteck) unter Heute; einmal angetippt bleibt alles offen, bis du wieder „Weniger“ wählst
const mehrZeile = (tab, weitere) => weitere ? `<button class="heute-mehr" data-a="heute-alle" data-tab="${tab}">${weitere} weitere</button>`
  : S.heuteAlle[tab] ? `<button class="heute-mehr" data-a="heute-alle" data-tab="${tab}">Weniger zeigen</button>` : '';
const uhrzeit = z => new Date(z).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

// ---------- Home (1.18): was heute dran ist – Prüfen · Zurückrufen · Heute · Projekte heute ----------
function renderHome() {
  const o = offen(), nz = nichtZugeordnet(), jetzt = new Date(), heute = isoTag(jetzt);
  let h = `<p class="hm-datum">${langDatum(jetzt)}</p>`;
  // Termin in weniger als 60 Minuten: eine Zeile ganz oben
  const dran = gleichDran(S.termine, jetzt);
  if (dran) { const p = projekt(dran.t.projektId);
    h += `<button class="hm-dran" data-a="termin" data-id="${dran.t.id}">${ic('i-kal')}<span><b>${dran.min <= 0 ? 'Jetzt' : 'In ' + dran.min + ' Min'}: ${esc(dran.t.titel)}</b>${p ? `<small>${esc(p.name)} · ${dran.t.uhrzeit} Uhr</small>` : `<small>${dran.t.uhrzeit} Uhr</small>`}</span></button>`; }
  h += abendKarte();
  // 1. Prüfen
  if (o.length || nz.length) {
    const g = pruefGruppen(o), teile = [...g.gruppen.map(x => `${x.liste.length} ${x.name}`), g.info.length ? `${g.info.length} nur zur Info` : '', g.ohne.length ? `${g.ohne.length} ohne Projekt` : '', nz.length ? `${nz.length} nicht zugeordnet` : ''].filter(Boolean);
    h += `<button class="hm-k hm-pr" data-a="pruefen-auf" id="pruefen"><span class="z">${o.length + nz.length}</span><span class="txt"><b>Bitte kurz prüfen</b>${esc(teile.slice(0, 3).join(' · '))}${teile.length > 3 ? ' …' : ''}</span><span class="hm-los">${ic('i-pfeil')}</span></button>`;
  }
  // 2. Zurückrufen
  const rr = rueckrufe(S.eingang, { heute });
  if (rr.length) {
    h += `<div class="hm-k"><h3>Zurückrufen · ${rr.length}</h3>` + rr.slice(0, S.heuteAlle.rueckruf ? 99 : 4).map(e => {
      const k = kontakt(e.kontaktId), name = k?.name || e.von || e.tel || 'Unbekannt', tel = e.tel || k?.tel || (/^\+?[\d\s/-]{6,}$/.test(e.von || '') ? e.von.replace(/[\s/-]/g, '') : '');
      return `<div class="hm-r"><button class="hm-r-txt" data-a="eingang" data-id="${e.id}">${avatar(name, 'tel')}<span class="txt"><b>${esc(name)}</b><small>${zeitKurz(e.zeit)} · ${esc(e.vorlage?.zusammenfassung || e.text || 'Mailbox')}</small></span></button>
        ${tel ? `<a class="hm-ruf" href="tel:${esc(tel)}" data-ruf="${e.id}" aria-label="${esc(name)} anrufen">${ic('i-tel')}</a>` : ''}<button class="hm-ok" data-a="rueckruf-ok" data-id="${e.id}" aria-label="Erledigt">${ic('i-haken')}</button></div>`; }).join('')
      + (rr.length > 4 && !S.heuteAlle.rueckruf ? `<button class="mehr" data-a="heute-alle" data-tab="rueckruf">${rr.length - 4} weitere</button>` : '') + `</div>`;
  }
  // 3. Heute: Termine + heute fällige/überfällige Aufgaben
  const th = termineHeute(S.termine, heute), { faellig, ueberfaellig: nU } = aufgabenHeute(S.aufgaben, { heute });
  h += `<div class="hm-k"><h3>Heute<button data-a="tab" data-tab="kalender">Kalender ›</button></h3>`;
  h += th.length ? th.map(terminZeile).join('') : `<div class="leer klein">Heute keine Termine.</div>`;
  if (faellig.length) h += `<p class="hm-unter">Fällig${nU ? ` <small class="rot">${nU} überfällig</small>` : ''}</p>` + kuerzen(faellig, S.heuteAlle.kalender).zeigen.map(aufgabeZeile).join('');
  h += `</div>`;
  // 4. Projekte heute, aufklappbar
  const laut = projekteHeute(S.projekte, daten(), { istNeu: ungelesen });
  h += `<div class="hm-k"><h3>Projekte heute<button data-a="tab" data-tab="projekte">Alle Projekte ›</button></h3>`;
  h += laut.length ? laut.map(x => {
    const eintr = S.eingang.filter(e => e.projektId === x.p.id && e.richtung !== 'aus' && (isoTag(new Date(e.zeit)) === heute || ungelesen(e))).sort((a, b) => b.zeit.localeCompare(a.zeit)).slice(0, 4);
    const ts = th.filter(t => t.projektId === x.p.id);
    return `<details class="hm-p" ${S.homeAuf?.[x.p.id] ? 'open' : ''} data-pid="${x.p.id}"><summary>${ic('i-ordner')}<b>${esc(x.p.name)}</b>${x.neu ? `<span class="chip">${x.neu} neu</span>` : ts.length ? `<span class="chip">${ts.length === 1 ? '1 Termin' : ts.length + ' Termine'}</span>` : ''}<span class="pf">${ic('i-zurueck')}</span></summary>
      <div class="hm-p-in">${ts.map(t => `<button data-a="termin" data-id="${t.id}"><b>${t.uhrzeit || 'ganzt.'}</b> ${esc(t.titel)}</button>`).join('')}
      ${eintr.map(e => `<button data-a="eingang" data-id="${e.id}"><b>${esc(kontakt(e.kontaktId)?.name || e.von || KANAELE[e.kanal]?.name || '')}:</b> ${esc(e.vorlage?.titel || e.vorlage?.zusammenfassung || (e.text || '').slice(0, 60))}</button>`).join('')}
      <button class="hm-p-los" data-a="projekt" data-id="${x.p.id}">Projekt öffnen ›</button></div></details>`; }).join('')
    : `<div class="leer klein">Heute noch nichts los.</div>`;
  h += `</div>`;
  if (!S.projekte.length && !o.length) h += `<div class="leer">Noch keine Projekte. Lege eins unter „Projekte“ an oder füge dein Startpaket unter ••• → Einstellungen ein.</div>`;
  inhalt.innerHTML = h;
  inhalt.querySelectorAll('details.hm-p').forEach(d => d.ontoggle = () => { S.homeAuf = { ...(S.homeAuf || {}), [d.dataset.pid]: d.open }; });
}
// Prüfliste (vom Home aus): gebündelt je Projekt, Auswahl mehrerer
function renderPruefen() {
  if (S.auswahl) { inhalt.innerHTML = auswahlHtml(); return; }
  const o = offen(), nz = nichtZugeordnet();
  let h = `<button class="zurueck" data-a="zurueck">${ic('i-zurueck')}Home</button>`;
  if (o.length) h += pruefenHtml(o);
  if (nz.length) h += `<button class="plist nz" data-a="nz-liste"><span class="ordner">${ic('i-ordner')}</span><span class="txt"><b>Nicht zugeordnet</b><small>Zuordnen, neues Projekt oder nicht speichern</small></span><span class="anz neu">${nz.length}</span></button>`;
  if (!o.length && !nz.length) h += `<div class="leer"><b>Alles geprüft.</b></div>`;
  inhalt.innerHTML = h;
}

function renderStart() {
  const q = S.suche.trim();
  const alle = S.projekte.filter(p => !q || treffer(q, projektFelder(p))).map(p => {
    const eintr = S.eingang.filter(e => e.projektId === p.id).sort((a, b) => b.zeit.localeCompare(a.zeit));
    return { p, eintr, letzt: eintr[0], neu: eintr.filter(ungelesen).length };
  });
  const abc = (a, b) => a.p.name.localeCompare(b.p.name, 'de');
  const aktiv = alle.filter(x => x.p.status !== 'abgeschlossen').sort(abc);
  const archiv = alle.filter(x => x.p.status === 'abgeschlossen').sort(abc);
  let h = '';
  h += `<p class="label">${q ? aktiv.length + archiv.length + ' Treffer' : 'Alle Projekte'} <button data-a="neues-projekt">+ Neu</button></p>`;
  h += sucheFeld('Name, Straße, Nummer, Firma oder Thema');
  const auf = true;
  if (!alle.length) h += q ? `<div class="leer">Nichts gefunden. Frag klaudi per Sprache, dort zählen auch Nachrichten.</div>` : `<div class="leer">Noch keine Projekte. Lege eins an oder füge dein Startpaket unter ••• → Einstellungen ein.</div>`;
  const zeile = ({ p, eintr, letzt, neu }) => `<button class="plist ${p.status === 'abgeschlossen' ? 'ohne' : ''}" data-a="projekt" data-id="${p.id}">
      <span class="ordner">${ic('i-ordner')}</span>
      <span class="txt"><b>${esc(p.name)}</b><small>${letzt ? esc(KANAELE[letzt.kanal]?.name || '') + ' · ' + zeitKurz(letzt.zeit) + ' · ' + esc((letzt.vorlage?.titel || '').slice(0, 40)) : esc(p.adresse || p.status || 'läuft')}</small></span>
      ${neu ? `<span class="chip">Neu</span>` : `<span class="anz">${eintr.length}</span>`}</button>`;
  if (auf) {
    h += aktiv.map(zeile).join('');
    if (archiv.length) {
      const archivAuf = S.archivAuf || q;
      h += `<button class="plist ohne" data-a="archiv"><span class="ordner">${ic('i-ordner')}</span><span class="txt"><b>Archiv</b><small>${archiv.length} abgeschlossen</small></span><span class="anz">${archivAuf ? '−' : '+'}</span></button>`;
      if (archivAuf) h += archiv.map(zeile).join('');
    }
  }
  if (q) {
    const ks = S.kontakte.filter(k => treffer(q, [k.name, k.firma, k.tel, k.email, k.gewerk, k.rolle, k.notiz])).slice(0, 8);
    if (ks.length) h += `<p class="label">Kontakte</p>` + ks.map(k => `<button class="zeile" data-a="kontakt" data-id="${k.id}">${avatar(k.name)}<span class="txt"><b>${esc(k.name)}</b><small>${esc([k.rolle, k.gewerk, k.firma].filter(Boolean).join(' · '))}</small></span></button>`).join('');
  }
  inhalt.innerHTML = h;
  sucheVerbinden(renderStart);
}

function renderNichtZugeordnet() {
  const nz = nichtZugeordnet();
  let h = `<button class="zurueck" data-a="zurueck">${ic('i-zurueck')}${S.ansicht?.zurueckZu ? 'Prüfen' : S.tab === 'home' ? 'Home' : 'Projekte'}</button>
    <div class="projektkopf"><span class="ordner gross">${ic('i-ordner')}</span><span class="txt"><b>Nicht zugeordnet</b><small>klaudi hat keinen Bezug zu einem Projekt gefunden</small></span></div>`;
  if (!nz.length) h += `<div class="leer">Nichts offen.</div>`;
  for (const e of nz) {
    h += eingangZeile(e, { chip: false });
    h += `<div class="karte"><div class="entwurf">${esc((e.vorlage?.zusammenfassung || e.text || '').slice(0, 300))}</div>
      <div class="antworten"><button class="knopf gross" data-a="eingang" data-id="${e.id}">Zu einem Projekt</button>
      ${e.vorlage?.neues_projekt?.name ? `<button class="knopf gross" data-a="nz-neu" data-id="${e.id}">Neues Projekt „${esc(e.vorlage.neues_projekt.name)}“</button>` : `<button class="knopf gross" data-a="nz-neu" data-id="${e.id}">Neues Projekt</button>`}
      <button class="knopf gross" data-a="nz-weg" data-id="${e.id}">Nicht speichern</button></div></div>`;
  }
  inhalt.innerHTML = h;
}

function renderProjekt(id) {
  const p = projekt(id); if (!p) { S.ansicht = null; return render(); }
  const eintr = S.eingang.filter(e => e.projektId === id).sort((a, b) => b.zeit.localeCompare(a.zeit));
  const neu = eintr.filter(ungelesen);
  setTimeout(() => gelesenMarkieren(neu.filter(e => e.status === 'abgelegt')), 1500);
  const heute = isoTag(new Date());
  const termine = S.termine.filter(t => t.projektId === id && t.datum >= heute).sort((a, b) => (a.datum + a.uhrzeit).localeCompare(b.datum + b.uhrzeit));
  const offeneA = S.aufgaben.filter(a => a.projektId === id && !a.erledigt);
  const bet = (p.beteiligte || []).map(b => ({ b, k: kontakt(b.kontaktId) })).filter(x => x.k);
  // 1. Projektdefinition
  let h = `<button class="zurueck" data-a="zurueck">${ic('i-zurueck')}${S.tab === 'home' ? 'Home' : 'Projekte'}</button>
    <div class="projektkopf"><span class="ordner gross">${ic('i-ordner')}</span><span class="txt"><b>${esc(p.name)}</b><small>${esc([p.status || 'läuft', p.adresse].filter(Boolean).join(' · '))}</small></span>
    <button class="knopf klein" data-a="projekt-bearbeiten" data-id="${id}">Bearbeiten</button></div>`;
  const def = [['Auftraggeber', p.auftraggeber], ['Art', p.art], ['Eckdaten', p.notiz], ['Kurznamen', kurznamen(p).join(', ')], ['Regeln', p.regeln]].filter(([, v]) => v);
  if (def.length) h += `<div class="karte definition">${def.map(([k, v]) => `<div class="kz"><span>${k}</span><b>${esc(v)}</b></div>`).join('')}</div>`;
  // 2. Aktueller Stand
  const st = p.stand, laeuft = S.standLaeuft.has(id), veraltet = standVeraltet(p, S.eingang);
  h += `<p class="label">Aktueller Stand${st?.zeit ? ` <small class="stand-zeit">vom ${esc(zeitKurz(st.zeit))}</small>` : ''}<button data-a="stand-neu" data-id="${id}">+ Eigene Aussage</button></p>`;
  if (st?.punkte?.length) {
    const themen = [...new Set([...STAND_THEMEN, ...st.punkte.map(x => x.thema)])].filter(t => st.punkte.some(x => x.thema === t));
    h += `<div class="karte stand">${themen.map(t => `<p class="stand-thema">${esc(t)}</p>` + st.punkte.filter(x => x.thema === t).map(x =>
      `<button class="stand-punkt${x.widerspruch ? ' widerspruch' : ''}" data-a="stand-punkt" data-id="${id}" data-p="${x.id}">${esc(x.text)}${x.vonHand ? ' <small class="hand">von dir</small>' : ''}${x.quellen?.length ? ` <small>${x.quellen.length} Quelle${x.quellen.length > 1 ? 'n' : ''}</small>` : ''}${x.widerspruch ? `<span class="hinweis warn">Neuere Nachricht: ${esc(x.hinweis || 'widerspricht')}</span>` : ''}</button>`).join('')).join('')}</div>`;
  } else if (!laeuft) h += `<div class="leer">${eintr.some(e => zaehltFuerStand(e, id)) ? 'Noch kein Stand.' : 'Noch kein Stand. Sobald Nachrichten zu diesem Projekt abgelegt sind, fasst klaudi hier zusammen.'}</div>`;
  if (laeuft) h += `<div class="denkt"><i></i>klaudi führt den Stand nach …</div>`;
  else if (veraltet && !kiBereit()) h += `<p class="hinweis">Es gibt neue Nachrichten. Für den Stand bitte am Server anmelden.</p>`;
  // 3. Kompakte Zeile
  const naechster = termine.find(t => !terminVorbei(t));
  h += `<button class="kompakt" data-a="projekt-aufgaben" data-id="${id}">${ic('i-haken')}<span>${offeneA.length ? offeneA.length + (offeneA.length === 1 ? ' offene Aufgabe' : ' offene Aufgaben') : 'Keine offenen Aufgaben'} · ${naechster ? 'nächster Termin ' + esc(terminKurz(naechster)) : 'kein Termin'}</span>${ic('i-pfeil')}</button>`;
  // Neues zum Bestätigen
  if (neu.length) { h += `<p class="label">Neu</p>`; for (const e of neu) { h += eingangZeile(e); if (e.vorlage && e.status !== 'abgelegt') h += vorlageKarte(e); } }
  // 4. Eingeklappt: Verlauf und Beteiligte
  const fotos = eintr.flatMap(e => e.fotos || []).slice(0, 9);
  h += `<details class="klapp" data-klapp="verlauf"><summary>Verlauf (${eintr.length})</summary>
    ${fotos.length ? `<div class="fotos">${fotos.map(f => `<img src="${f}" alt="">`).join('')}</div>` : ''}
    ${(p.vermerke || []).length ? `<p class="label">Vermerke</p><div class="verlauf">${p.vermerke.slice().reverse().map(v => `<div class="v"><b>${esc(v.art)}:</b> ${esc(v.text)}<small>${zeitKurz(v.zeit)}</small></div>`).join('')}</div>` : ''}
    ${eintr.length ? `<div class="verlauf">${eintr.map(e => {
      const name = e.richtung === 'aus' ? 'Du an ' + (kontakt(e.kontaktId)?.name || e.von || '') : (kontakt(e.kontaktId)?.name || e.von || 'Notiz');
      return `<button class="v" style="text-align:left" data-a="eingang" data-id="${e.id}"><b>${esc(name)}</b> · ${esc(KANAELE[e.kanal]?.name || '')}<small>${zeitKurz(e.zeit)} · ${esc((e.vorlage?.zusammenfassung || e.text || '').slice(0, 140))}</small></button>`;
    }).join('')}</div>` : `<div class="leer">Noch nichts im Verlauf.</div>`}</details>
    <details class="klapp" data-klapp="beteiligte"><summary>Beteiligte (${bet.length})</summary>
    <div class="knoepfe"><button class="knopf klein" data-a="beteiligt-neu" data-id="${id}">+ Hinzufügen</button></div>
    ${bet.map(({ b, k }) => `<button class="beteiligt" data-a="kontakt" data-id="${k.id}"><span class="av klein">${esc(kuerzel(k.name))}</span><span><b>${esc(k.name)}</b><small>${esc(b.rolle || k.rolle || '')}</small></span></button>`).join('') || '<div class="leer">Noch keine Beteiligten.</div>'}</details>`;
  inhalt.innerHTML = h;
  for (const d of inhalt.querySelectorAll('details.klapp')) {
    const k = 'klapp:' + id + ':' + d.dataset.klapp;
    if (S[k]) d.open = true;
    d.ontoggle = () => { S[k] = d.open; };
  }
  if (veraltet && kiBereit() && !laeuft) standNachfuehren(id);
}
const terminKurz = t => `${t.datum === isoTag(new Date()) ? 'heute' : wt(new Date(t.datum + 'T12:00:00')) + ' ' + t.datum.split('-').reverse().slice(0, 2).join('.') + '.'}${t.uhrzeit ? ' ' + t.uhrzeit : ''}`;

// Projektstand fortschreiben (gesammelt: beim Öffnen, wenn es seit dem letzten Stand Neues gibt)
async function standNachfuehren(id) {
  const p = projekt(id); if (!p || S.standLaeuft.has(id)) return;
  S.standLaeuft.add(id);
  if (S.ansicht?.typ === 'projekt' && S.ansicht.id === id) renderProjekt(id);
  try {
    const neu = await standFortschreiben(S.einst, p, daten());
    await speichern('projekte', { ...projekt(id), stand: neu.stand });
  } catch (err) { toast('Stand: ' + fehlerText(err), 5000); }
  S.standLaeuft.delete(id);
  if (S.ansicht?.typ === 'projekt' && S.ansicht.id === id && $('#blatt').hidden) renderProjekt(id);
}
function standPunktBlatt(pid, punktId) {
  const p = projekt(pid), x = p?.stand?.punkte?.find(y => y.id === punktId);
  const neu = !x;
  const quellen = (x?.quellen || []).map(q => S.eingang.find(e => e.id === q)).filter(Boolean);
  blatt(kopfBlatt(neu ? 'Eigene Aussage' : x.thema) + `
    ${x?.widerspruch ? `<div class="hinweis warn">Eine neuere Nachricht widerspricht: ${esc(x.hinweis || '')}</div>` : ''}
    <label class="feld"><span>Thema</span><select id="sp-thema">${[...new Set([...STAND_THEMEN, x?.thema].filter(Boolean))].map(t => `<option ${t === (x?.thema || STAND_THEMEN[0]) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
    <label class="feld"><span>Aussage</span><textarea id="sp-text" style="min-height:90px">${esc(x?.text || '')}</textarea><small>Was du hier schreibst, behält klaudi, bis eine neuere Nachricht klar widerspricht.</small></label>
    <div class="knoepfe fest">${x?.widerspruch ? '<button class="knopf" id="sp-stimmt">Stimmt so</button>' : ''}<button class="knopf ja" id="sp-ok">Speichern</button></div>
    ${quellen.length ? `<h3>Quelle${quellen.length > 1 ? 'n' : ''}</h3>` + quellen.map(e => eingangZeile(e, { chip: false })).join('') : neu ? '' : '<p class="hinweis">Ohne Quelle.</p>'}
    ${neu ? '' : '<div class="knoepfe"><button class="knopf klein" id="sp-weg" style="color:var(--o-tief)">Aussage entfernen</button></div>'}`);
  const sichern = async aend => {
    const akt = projekt(pid), punkte = (akt.stand?.punkte || []).slice();
    const i = punkte.findIndex(y => y.id === punktId);
    if (aend === null) punkte.splice(i, 1);
    else if (i >= 0) punkte[i] = { ...punkte[i], ...aend }; else punkte.push({ id: neueId('s'), quellen: [], ...aend });
    await speichern('projekte', { ...akt, stand: { ...(akt.stand || { bis: '' }), punkte, zeit: akt.stand?.zeit || new Date().toISOString() } });
    blattZu(); render();
  };
  $('#sp-ok').onclick = () => { const t = $('#sp-text').value.trim(); if (!t) return toast('Bitte eine Aussage eingeben.'); sichern({ text: t, thema: $('#sp-thema').value, vonHand: true, widerspruch: false, hinweis: '' }); };
  if ($('#sp-stimmt')) $('#sp-stimmt').onclick = () => sichern({ widerspruch: false, hinweis: '', vonHand: true });
  if ($('#sp-weg')) $('#sp-weg').onclick = () => sichern(null);
}

// Aufgaben und Termine eines Projekts (hinter der kompakten Zeile)
function projektAufgabenBlatt(pid) {
  const p = projekt(pid); if (!p) return;
  const heute = isoTag(new Date());
  const offenA = S.aufgaben.filter(a => a.projektId === pid && !a.erledigt).sort((a, b) => (a.faellig || '9').localeCompare(b.faellig || '9'));
  const erledigtA = S.aufgaben.filter(a => a.projektId === pid && a.erledigt);
  const termine = S.termine.filter(t => t.projektId === pid && t.datum >= heute).sort((a, b) => (a.datum + a.uhrzeit).localeCompare(b.datum + b.uhrzeit));
  blatt(kopfBlatt(p.name) + `
    <p class="label">Offene Aufgaben <button data-a="aufgabe-neu" data-projekt="${pid}">+ Aufgabe</button></p>
    ${offenA.map(aufgabeZeile).join('') || '<div class="leer">Keine offenen Aufgaben.</div>'}
    ${erledigtA.length ? `<details class="klapp"><summary>Erledigt (${erledigtA.length})</summary>${erledigtA.map(aufgabeZeile).join('')}</details>` : ''}
    <p class="label">Termine <button data-a="termin-neu" data-projekt="${pid}">+ Termin</button></p>
    ${termine.map(terminZeile).join('') || '<div class="leer">Keine anstehenden Termine.</div>'}`);
  $('#blatt').dataset.projektAufgaben = pid;
}
const aufgabeZeile = a => {
  const ueber = ueberfaellig(a, isoTag(new Date())), heute = !a.erledigt && a.faellig === isoTag(new Date());
  const datum = a.faellig ? a.faellig.split('-').reverse().slice(0, 2).join('.') + '.' + (a.faellig.slice(0, 4) === isoTag(new Date()).slice(0, 4) ? '' : a.faellig.slice(0, 4)) : '';
  const wann = a.faellig ? (ueber ? 'überfällig seit ' + datum : heute ? 'heute fällig' : 'bis ' + datum) : '';
  return `<button class="projekt aufgabe${ueber ? ' ueber' : ''}" data-a="aufgabe" data-id="${a.id}"><span class="punkt ${a.erledigt ? '' : 'an'}"></span><span><b style="${a.erledigt ? 'text-decoration:line-through;color:var(--l)' : ''}">${esc(a.text)}</b><small>${esc([S.ansicht?.typ === 'projekt' ? '' : projekt(a.projektId)?.name, wann].filter(Boolean).join(' · '))}</small></span></button>`;
};
function aufgabeBlatt(id) {
  const a = S.aufgaben.find(x => x.id === id); if (!a) return;
  const quelle = a.quelle && S.eingang.find(e => e.id === a.quelle);
  const zurueck = $('#blatt').dataset.projektAufgaben;
  const zurNachricht = !$('#blatt').hidden && $('#blatt').dataset.eingang;
  blatt(kopfBlatt('Aufgabe') + `<div class="karte"><b class="kt">${esc(a.text)}</b>
      ${a.faellig ? `<div class="kz"><span>Fällig</span><b>${a.faellig.split('-').reverse().join('.')}</b></div>` : ''}
      ${projekt(a.projektId) ? `<div class="kz"><span>Projekt</span><b>${esc(projekt(a.projektId).name)}</b></div>` : ''}
      ${a.erledigt ? `<p class="erledigt">${ic('i-haken')}Erledigt${a.erledigtAm ? ' ' + zeitKurz(a.erledigtAm) : ''}</p>` : ''}</div>
    ${quelle && !zurNachricht ? '<h3>Aus der Nachricht</h3>' + eingangZeile(quelle, { chip: false }) : ''}
    <div class="knoepfe">${a.erledigt ? '<button class="knopf" id="au-auf">Wieder öffnen</button>' : '<button class="knopf ja dunkel" id="au-ok">Erledigt</button>'}</div>
    <div class="knoepfe"><button class="knopf klein" id="au-weg" style="color:var(--o-tief)">Aufgabe löschen</button></div>`);
  const nachher = () => { blattZu(); render(); if (zurueck) projektAufgabenBlatt(zurueck); else if (zurNachricht) zeigeEingang(zurNachricht); };
  if ($('#au-ok')) $('#au-ok').onclick = async () => {
    await speichern('aufgaben', { ...a, erledigt: true, erledigtAm: new Date().toISOString() });
    nachher();
    toastAktion('Erledigt: ' + a.text.slice(0, 40), 'Rückgängig', async () => { await speichern('aufgaben', { ...S.aufgaben.find(x => x.id === id), erledigt: false, erledigtAm: '' }); render(); if ($('#blatt').dataset.projektAufgaben === zurueck && zurueck) projektAufgabenBlatt(zurueck); });
  };
  if ($('#au-auf')) $('#au-auf').onclick = async () => { await speichern('aufgaben', { ...a, erledigt: false, erledigtAm: '' }); nachher(); };
  $('#au-weg').onclick = async () => { if (!confirm('Diese Aufgabe löschen?')) return; await entfernen('aufgaben', id); nachher(); };
}

function terminZeile(t) {
  const p = projekt(t.projektId);
  const heute = t.datum === isoTag(new Date());
  // Vorbei: bleibt sichtbar, aber durchgestrichen (ganztägig ab 18 Uhr)
  const vorbei = terminVorbei(t);
  return `<button class="termin${vorbei ? ' vorbei' : ''}" data-a="termin" data-id="${t.id}"${vorbei ? ' aria-label="vorbei"' : ''}><time>${t.uhrzeit || 'ganzt.'}${heute || S.tab === 'kalender' ? '' : `<br><small>${t.datum.split('-').reverse().slice(0, 2).join('.')}.</small>`}</time><span><b>${esc(p?.name || t.titel)}</b><small>${esc(p ? t.titel : '')}${t.kontaktId && kontakt(t.kontaktId) ? ' · ' + esc(kontakt(t.kontaktId).name) : ''}</small></span></button>`;
}

// Kontakte: oben, mit wem du heute geschrieben hast (ein- und ausgehend), Gestern und die Tage davor aufklappbar; darunter alle Kontakte A bis Z
function kommZeile(g) {
  const k = kontakt(g.kontaktId), e = g.letzte;
  const name = k?.name || e.waName || e.von || e.tel || e.email || 'Unbekannt';
  return `<button class="zeile komm kurz" ${k ? `data-a="kontakt" data-id="${k.id}"` : `data-a="eingang" data-id="${e.id}"`}>${avatar(name, e.kanal, 'klein')}
    <span class="txt"><b>${esc(name)}</b><small>${esc(kommKurz(g))}</small></span>
    ${k ? '' : `<span class="chip">Zuordnen</span>`}</button>`;
}
function renderKontakte() {
  const q = S.suche.trim().toLowerCase();
  const liste = S.kontakte.filter(k => !q || treffer(q, [k.name, k.firma, k.rolle, k.gewerk, ...nummernVon(k), ...adressenVon(k)])).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const doppelt = doppelteFinden(S.kontakte, S.einst.nichtDoppelt || []);
  const komm = kommunikation(S.eingang, { istKontakt: id => !!kontakt(id) });
  let h = '';
  if (!q) {
    h += `<p class="label">Heute</p>`;
    const { zeigen, weitere } = kuerzen(komm.heute, S.heuteAlle.kontakte);
    h += komm.heute.length ? zeigen.map(kommZeile).join('') + mehrZeile('kontakte', weitere) : `<div class="leer klein">Heute noch mit niemandem geschrieben.</div>`;
    for (const [teil, titel] of [['gestern', 'Gestern'], ['woche', 'Davor (bis 7 Tage)']]) {
      if (komm[teil].length) h += `<details class="klapp" data-klapp="${teil}"><summary>${titel} (${komm[teil].length})</summary>${komm[teil].map(kommZeile).join('')}</details>`;
    }
    if (doppelt.length) h += `<button class="plist nz" data-a="doppelte"><span class="ordner">${ic('i-person')}</span><span class="txt"><b>Mögliche Doppelte</b><small>Prüfen und zusammenführen</small></span><span class="anz neu">${doppelt.length}</span></button>`;
  }
  h += `<p class="label">${q ? liste.length + ' Treffer' : 'Alle Kontakte'} <button data-a="kontakt-neu">+ Neu</button></p>`;
  h += sucheFeld('Name, Firma, Gewerk oder Nummer');
  const auf = listeOffen('kontakte', !komm.heute.length);
  if (!q && S.kontakte.length) h += klappZeile('kontakte', 'i-person', `${liste.length} Kontakte`, 'A bis Z', auf);
  if (!liste.length) h += q ? `<div class="leer">Kein Kontakt gefunden.</div>` : `<div class="leer">Keine Kontakte. Kontakte entstehen von selbst, wenn klaudi einen neuen Absender erkennt.</div>`;
  if (auf) for (const k of liste) {
    const n = S.projekte.filter(p => (p.beteiligte || []).some(b => b.kontaktId === k.id)).length;
    h += `<button class="zeile" data-a="kontakt" data-id="${k.id}">${avatar(k.name)}<span class="txt"><b>${esc(k.name)}</b><small>${esc([k.rolle, k.gewerk, n ? n + (n === 1 ? ' Projekt' : ' Projekte') : ''].filter(Boolean).join(' · '))}</small></span></button>`;
  }
  inhalt.innerHTML = h;
  for (const d of inhalt.querySelectorAll('details.klapp')) {
    const k = 'klapp:kontakte:' + d.dataset.klapp;
    if (S[k]) d.open = true;
    d.ontoggle = () => { S[k] = d.open; };
  }
  sucheVerbinden(renderKontakte);
}

function renderKontakt(id) {
  const k = kontakt(id); if (!k) { S.ansicht = null; return render(); }
  const projekte = S.projekte.filter(p => (p.beteiligte || []).some(b => b.kontaktId === id));
  const eintr = S.eingang.filter(e => e.kontaktId === id).sort((a, b) => b.zeit.localeCompare(a.zeit));
  const tel = (k.tel || '').replace(/[^\d+]/g, '');
  let h = `<button class="zurueck" data-a="zurueck">${ic('i-zurueck')}${S.ansicht.von === 'projekt' ? 'Projekt' : 'Kontakte'}</button>
    <div class="kontaktkopf"><span class="av gross">${esc(kuerzel(k.name))}</span><span class="txt"><b>${esc(k.name)}</b><small>${esc([k.rolle, k.gewerk, k.firma && k.firma !== k.name ? k.firma : ''].filter(Boolean).join(' · '))}</small></span>
    <button class="knopf klein" data-a="kontakt-bearbeiten" data-id="${id}">Bearbeiten</button></div>
    <div class="aktionen">
      <a class="${tel ? '' : 'aus'}" href="tel:${esc(tel)}">${ic('i-tel')}Anrufen</a>
      <a class="${tel ? '' : 'aus'}" href="${tel ? sendeLink('wa', k, '') : '#'}" target="_blank" rel="noopener">${ic('i-wa')}WhatsApp</a>
      <a class="${k.email ? '' : 'aus'}" href="mailto:${esc(k.email || '')}">${ic('i-mail')}E-Mail</a>
    </div>`;
  const weitere = [...nummernVon(k).slice(k.tel ? 1 : 0), ...adressenVon(k).slice(k.email ? 1 : 0)];
  if (weitere.length) h += `<p class="hinweis">Auch: ${weitere.map(esc).join(' · ')}</p>`;
  if (k.notiz) h += `<div class="hinweis">${esc(k.notiz)}</div>`;
  h += `<p class="label">Projekte</p>`;
  h += projekte.length ? projekte.map(p => {
    const letzt = S.eingang.filter(e => e.projektId === p.id && e.kontaktId === id).sort((a, b) => b.zeit.localeCompare(a.zeit))[0];
    return `<button class="projekt" data-a="projekt" data-id="${p.id}"><span class="punkt ${p.status !== 'abgeschlossen' ? 'an' : ''}"></span><span><b>${esc(p.name)}</b><small>${esc(letzt?.vorlage?.zusammenfassung?.slice(0, 80) || p.status || 'läuft')}</small></span></button>`;
  }).join('') : `<div class="leer">Noch keinem Projekt zugeordnet.</div>`;
  h += `<p class="label">Zuletzt</p>`;
  h += eintr.length ? eintr.slice(0, 15).map(e => eingangZeile(e)).join('') : `<div class="leer">Noch keine Nachrichten.</div>`;
  inhalt.innerHTML = h;
}

function renderKalender() {
  const auswahl = new Date(S.tagAuswahl + 'T12:00:00');
  const mo = new Date(auswahl); mo.setDate(mo.getDate() - ((mo.getDay() + 6) % 7));
  const tage = [...Array(7)].map((_, i) => { const d = new Date(mo); d.setDate(mo.getDate() + i); return d; });
  const heute = isoTag(new Date());
  const amTag = S.termine.filter(t => t.datum === S.tagAuswahl).sort((a, b) => (a.uhrzeit || '').localeCompare(b.uhrzeit || ''));
  // Wochentage mit voller Breite (≥ 46 px), Wochenpfeile oben neben dem Datum
  let h = `<div class="tag"><span>${langDatum(auswahl)}</span>${S.tagAuswahl !== heute ? '<button class="knopf klein" data-a="heute">Heute</button>' : ''}<button class="nav" data-a="woche" data-d="-7" aria-label="Vorige Woche">${ic('i-zurueck')}</button><button class="nav" data-a="woche" data-d="7" aria-label="Nächste Woche" style="transform:scaleX(-1)">${ic('i-zurueck')}</button></div>
    <div class="woche">
    ${tage.map(d => { const iso = isoTag(d); return `<button class="t ${iso === S.tagAuswahl ? 'an' : ''} ${iso === heute ? 'heute' : ''} ${S.termine.some(t => t.datum === iso) ? 'hat' : ''}" data-a="tag" data-d="${iso}"><small>${wt(d)}</small>${d.getDate()}</button>`; }).join('')}
</div>`;
  h += amTag.length ? amTag.map(terminZeile).join('') : `<div class="leer">Keine Termine an diesem Tag.</div>`;
  h += `<div class="knoepfe"><button class="knopf" data-a="termin-neu">${ic('i-plus')}Termin</button>${verbunden() ? `<button class="knopf" data-a="kal-abo">${ic('i-kal')}${S.einst.kalenderAbo ? 'Kalender-Abo' : 'iPhone-Kalender abonnieren'}</button>` : amTag.length ? `<button class="knopf" data-a="tag-ics">${ic('i-kal')}In iPhone-Kalender</button>` : ''}</div>`;
  // Darunter: was heute fällig ist (Überfälliges rot und zuerst), der Rest eingeklappt
  const { faellig, ueberfaellig: n, rest } = aufgabenHeute(S.aufgaben, { heute });
  h += `<p class="label">Heute fällig${n ? ` <small class="rot">${n} überfällig</small>` : ''}</p>`;
  const kurz = kuerzen(faellig, S.heuteAlle.kalender);
  h += faellig.length ? kurz.zeigen.map(aufgabeZeile).join('') + mehrZeile('kalender', kurz.weitere) : `<div class="leer klein">Heute ist keine Aufgabe fällig.</div>`;
  if (rest.length) {
    const auf = listeOffen('kalender', !faellig.length);
    h += klappZeile('kalender', 'i-haken', `${rest.length} ${rest.length === 1 ? 'weitere offene Aufgabe' : 'weitere offene Aufgaben'}`, 'nach Fälligkeit, ohne Datum am Ende', auf);
    if (auf) h += rest.map(aufgabeZeile).join('');
  }
  inhalt.innerHTML = h;
}

// ---------- Eingang: Detail & Freigabe ----------
function optionenProjekte(sel) {
  return `<option value="">– kein Projekt –</option>` + S.projekte.filter(p => p.status !== 'abgeschlossen' || p.id === sel).map(p => `<option value="${p.id}" ${p.id === sel ? 'selected' : ''}>${esc(p.name)}</option>`).join('');
}
function optionenKontakte(sel) {
  return `<option value="">– unbekannt –</option>` + S.kontakte.slice().sort((a, b) => a.name.localeCompare(b.name, 'de')).map(k => `<option value="${k.id}" ${k.id === sel ? 'selected' : ''}>${esc(k.name)}</option>`).join('');
}

// Steht in der Nachricht eine Mail-Adresse oder Nummer, die beim Absender fehlt: mit einem Tipp hinterlegen statt als Aufgabe
function kontaktErgaenzenKarte(e) {
  const k = kontakt(e.kontaktId); if (!k || e.richtung === 'aus') return '';
  const { emails, tels } = kontaktDatenImText([e.text, ...(e.vorlage?.vermerke || []).map(x => x.text)], k);
  const neu = [...emails.map(w => ({ art: 'email', w })), ...tels.map(w => ({ art: 'tel', w }))];
  if (!neu.length) return '';
  return `<h3>Kontakt ergänzen</h3><div class="karte">${neu.map(x => `<div class="kz"><span>${x.art === 'email' ? 'E-Mail' : 'Nummer'}</span><b>${esc(x.w)}</b></div>
    <div class="knoepfe"><button class="knopf ja" data-a="kd-ok" data-art="${x.art}" data-wert="${esc(x.w)}">Bei ${esc(k.name)} speichern</button></div>`).join('')}</div>`;
}
async function kontaktDatumSpeichern(e, art, wert) {
  const k = kontakt(e.kontaktId); if (!k) return;
  const n = { ...k };
  if (art === 'email') { if (!n.email) n.email = wert; else n.emails = [...new Set([...(n.emails || []), wert])]; }
  else { if (!n.tel) n.tel = wert; else n.tels = [...new Set([...(n.tels || []), wert])]; }
  await speichern('kontakte', n);
  // Aufgaben aus dieser Nachricht, die genau das verlangen, sind damit erledigt
  const passt = t => art === 'email' ? String(t).toLowerCase().includes(wert) : String(t).replace(/\D/g, '').includes(wert.slice(3));
  const erledigt = S.aufgaben.filter(a => a.quelle === e.id && !a.erledigt && passt(a.text));
  for (const a of erledigt) await speichern('aufgaben', { ...a, erledigt: true, erledigtAm: new Date().toISOString(), erledigtDurch: e.id });
  // Noch nicht übernommene Vorschläge dieser Art fallen weg, sonst entstünde eine Aufgabe für etwas Erledigtes
  let weg = 0;
  const v = e.vorlage;
  if (v && !v.aufgabenUebernommen && (v.aufgaben || []).length) {
    const vorher = v.aufgaben.length;
    v.aufgaben = v.aufgaben.filter(a => !passt(a.text));
    weg = vorher - v.aufgaben.length;
    if (weg) await speichern('eingang', e);
  }
  return { name: n.name, erledigt: erledigt.length + weg };
}

// Nachrichtentext: höchstens etwa eine halbe Bildschirmhöhe, Rest per Tipp. Signatur, Verlauf und Fehlerdetails eingeklappt darunter.
function nachrichtBlock(e) {
  const { kern, rest, was } = nachrichtTeilen(e);
  return `<div class="nachricht"><div class="entwurf n-kern gekappt">${esc(kern)}</div><button class="n-mehr" data-a="n-mehr" hidden>Ganze Nachricht zeigen</button>
    ${rest ? `<details class="n-rest"><summary>${esc(beiwerkTitel(was))} ausgeblendet · zeigen</summary><div class="entwurf">${esc(rest)}</div></details>` : ''}</div>`;
}
// Nach dem Zeichnen: Knopf nur, wenn der Text wirklich abgeschnitten ist
function nachrichtKappen() {
  const k = $('#blatt .n-kern.gekappt'); if (!k) return;
  if (k.scrollHeight <= k.clientHeight + 4) { k.classList.remove('gekappt'); return; }
  k.nextElementSibling.hidden = false;
}

function zeigeEingang(id) {
  const e = S.eingang.find(x => x.id === id); if (!e) return;
  const v = e.vorlage;
  const name = kontakt(e.kontaktId)?.name || e.von || (e.kanal === 'memo' ? 'Deine Sprachnotiz' : 'Unbekannt');
  if (e.richtung !== 'aus') return pruefKarte(e);
  let h = kopfBlatt(v?.titel || KANAELE[e.kanal]?.name || 'Eingang');
  const nr = !kontakt(e.kontaktId) && e.tel && e164(e.tel) !== e164(name) ? ' · ' + e.tel : '';
  h += `<div class="zeile">${avatar(name, e.kanal)}<span class="txt"><b>${esc(e.richtung === 'aus' ? 'Du an ' + name : name)}</b><small>${esc(KANAELE[e.kanal]?.name + nr)} · ${new Date(e.zeit).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}</small></span></div>`;
  if (e.status === 'erledigt' && e.richtung !== 'aus') h += `<p class="erledigt">${ic('i-haken')}Schon erledigt${e.erledigt ? ' ' + zeitKurz(e.erledigt) : ''}</p>`;
  if (e.text) h += nachrichtBlock(e) + `<div class="knoepfe"><button class="knopf klein" data-a="vorlesen" data-id="${e.id}">${ic('i-laut')}Vorlesen</button></div>`;
  if (e.fotos?.length) h += `<div class="fotos" style="margin-top:8px">${e.fotos.map(f => `<img src="${f}" alt="">`).join('')}</div>`;
  if (e.status === 'abgelegt' && !e.gelesen) setTimeout(() => gelesenMarkieren([e]), 800);

  // Selbst gesendet: nichts zu bestätigen. Fehlt Kontakt oder Projekt, hier zuordnen.
  if (e.richtung === 'aus') {
    h += `<h3>Zuordnung</h3>
      <div class="feld"><span>Empfänger</span><input type="hidden" id="z-kontakt" value="${esc(kontakt(e.kontaktId) ? e.kontaktId : '')}"><div id="z-k-box"></div></div>
      <label class="feld"><span>Projekt</span><select id="z-projekt">${optionenProjekte(e.projektId)}<option value="__frei">+ Neues Projekt anlegen …</option></select></label>
      <label class="feld" id="z-np" hidden><span>Name des neuen Projekts</span><input id="z-np-name" placeholder="z.B. Musterweg 3, Umbau"></label>
      <div class="knoepfe" style="margin-top:16px"><button class="knopf dunkel" data-a="erledigen" data-id="${e.id}">Fertig</button></div>
      <div class="knoepfe"><button class="knopf klein" data-a="eingang-loeschen" data-id="${e.id}" style="color:var(--o-tief)">Löschen</button></div>`;
    blatt(h);
    nachrichtKappen();
    $('#blatt').dataset.eingang = e.id;
    absenderZeichnen(e);
    $('#z-projekt').onchange = () => { $('#z-np').hidden = $('#z-projekt').value !== '__frei'; if (!$('#z-np').hidden) $('#z-np-name').focus(); };
    return;
  }
}

// Prüfkarte (1.17): passt auf einen Bildschirm. Oben was klaudi verstanden hat, Zuordnung als eine Zeile mit „Ändern“,
// Original zugeklappt, ein Hauptknopf fest unten (daneben das Mikrofon für den Entwurf), Seltenes klein darunter.
function pruefKarte(e) {
  const v = e.vorlage;
  const name = kontakt(e.kontaktId)?.name || e.von || (e.kanal === 'memo' ? 'Deine Sprachnotiz' : 'Unbekannt');
  const p = projekt(e.projektId) || projekt(v?.projekt_id);
  const nr = !kontakt(e.kontaktId) && e.tel && e164(e.tel) !== e164(name) ? ' · ' + e.tel : '';
  if (e.status === 'abgelegt' && !e.gelesen) setTimeout(() => gelesenMarkieren([e]), 800);
  // Zuordnung aufgeklappt, solange etwas offen ist (Absender oder Projekt unklar, Rückfrage, neu vorgeschlagen)
  const unklar = !v || !kontakt(absenderStart(e, v)) || !p || e.status === 'frage' || e.status === 'nichtzugeordnet';
  let h = `<h2 class="pk-titel"><span>${esc(v?.titel || KANAELE[e.kanal]?.name || 'Eingang')}</span>${e.text ? laut(e.id) : ''}<button data-a="zu" aria-label="Schließen">${ic('i-x')}</button></h2>`;
  h += `<div class="pk-wer">${avatar(name, e.kanal)}<span class="txt"><b>${esc(name)}</b><small>${p ? esc(p.name) + ' · ' : ''}${esc(KANAELE[e.kanal]?.name + nr)} · ${new Date(e.zeit).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}</small></span>
    <button class="pk-aendern" data-a="zuord-auf" aria-expanded="${unklar}">Ändern</button></div>`;
  if (e.status === 'erledigt') h += `<p class="erledigt">${ic('i-haken')}Schon erledigt${e.erledigt ? ' ' + zeitKurz(e.erledigt) : ''}</p>`;
  if (e.ausgeblendet) h += `<p class="hinweis">Absender ist ausgeblendet. Diese Nachricht wurde still abgelegt.</p>`;
  if (S.laeuft.has(e.id)) h += `<div class="denkt"><i></i>klaudi wertet aus …</div>`;
  else if (v) {
    h += `<p class="pk-sum">${esc(v.zusammenfassung || '')}</p>`;
    for (const x of v.vermerke || []) h += `<div class="kz"><span>${esc(x.art)}</span><b>${esc(x.text)}</b></div>`;
    h += warnHinweis(v);
    if (e.status === 'frage') h += rueckfrageKarte(e);
  }
  // Original: mit Auswertung zugeklappt, ohne offen
  if (e.text) h += v ? `<details class="pk-original" ${['erledigt', 'abgelegt'].includes(e.status) ? 'open' : ''}><summary>Original-Nachricht</summary>${nachrichtBlock(e)}</details>` : nachrichtBlock(e);
  if (e.fotos?.length) h += `<div class="fotos" style="margin-top:8px">${e.fotos.map(f => `<img src="${f}" alt="">`).join('')}</div>`;
  if (!v && !S.laeuft.has(e.id)) {
    h += `<div class="hinweis ${kiBereit() ? '' : 'warn'}">${kiBereit() ? 'Noch nicht ausgewertet. Dabei liest klaudi die Nachricht und legt dir Absender, Projekt, Antwort, Termine und Aufgaben vor.' : 'Ohne Anmeldung am Server kann klaudi nicht vorlegen. Du kannst trotzdem selbst zuordnen.'}</div>`;
    if (e.fehler) h += `<div class="hinweis warn">${esc(e.fehler)}</div>`;
    h += `<div class="knoepfe"><button class="knopf ja" data-a="neu-ordnen" data-id="${e.id}" ${kiBereit() ? '' : 'disabled'}>Von klaudi auswerten lassen</button></div>`;
  }
  // Zuordnung: die bisherigen Felder, hinter „Ändern“; dazu Absender ausblenden / nie speichern
  h += `<div id="z-bereich" class="pk-zuord" ${unklar ? '' : 'hidden'}>
    <div class="feld"><span>Absender</span><input type="hidden" id="z-kontakt" value="${esc(absenderStart(e, v))}"><div id="z-k-box"></div></div>
    <label class="feld"><span>Projekt</span><select id="z-projekt">${optionenProjekte(e.projektId || v?.projekt_id)}${v?.neues_projekt?.name && !e.projektId && !v.projekt_id ? `<option value="__neu" selected>Neu: ${esc(v.neues_projekt.name)}</option>` : ''}<option value="__frei">+ Neues Projekt anlegen …</option></select></label>
    <label class="feld" id="z-np" hidden><span>Name des neuen Projekts</span><input id="z-np-name" placeholder="z.B. Musterweg 3, Umbau"></label>
    <div class="pk-absender"><button class="knopf" data-a="absender-ausblenden" data-id="${e.id}">Absender ausblenden</button><button class="knopf" data-a="nz-weg" data-id="${e.id}">Nie speichern</button></div>
    <p class="zk-info">Ausblenden: Nachrichten landen still im Projekt, ohne „Prüfen“. Nie speichern: klaudi nimmt von diesem Absender nichts mehr an.</p></div>`;
  h += kontaktErgaenzenKarte(e);
  const offenE = v ? offeneEntwuerfe(e) : [];
  if (v) {
    (v.entwuerfe || []).forEach((x, i) => {
      const k = kontakt(x.kontakt_id) || (i === 0 ? kontakt(e.kontaktId) : null);
      const adr = antwortAdresse(e, x, k, i);
      const ziel = x.kanal === 'wa' ? (k?.tel ? 'Antwort per WhatsApp' : 'WhatsApp (Nummer fehlt, du wählst den Chat)') : x.kanal === 'mail' ? (adr ? 'E-Mail an ' + adr : 'E-Mail (Adresse fehlt)') : 'Rückruf';
      const mehrere = (v.entwuerfe || []).length > 1;
      h += `<h3 class="pk-abschn"><span><span class="pk-ziel">${esc(ziel)}</span>${mehrere || (x.empfaenger && x.empfaenger !== name) ? ' · ' + esc(x.empfaenger || k?.name || '') : ''}</span>${x.gesendet ? '' : `<button data-a="ew-bearbeiten" data-i="${i}">Bearbeiten</button>`}</h3>
        ${x.kanal === 'mail' && x.betreff ? `<div class="kz"><span>Betreff</span><b>${esc(x.betreff)}</b></div>` : ''}
        <div class="entwurf pk-entwurf" id="ew-${i}">${esc(x.text)}</div>
        ${x.gesendet ? `<p class="erledigt">${ic('i-haken')}${x.extern ? 'Schon selbst beantwortet' : x.kanal === 'tel' ? 'Angerufen' : 'Freigegeben'} ${zeitKurz(x.gesendet)}</p>`
          : offenE.length > 1 ? `<div class="knoepfe"><button class="knopf" data-a="ew-sprechen" data-i="${i}">${ic('i-mic')}Ändern</button><button class="knopf ja" data-a="ew-senden" data-i="${i}">${sendeText(x, k)}</button></div>` : ''}`;
    });
    const anlegen = [];
    (v.termine || []).forEach((t, i) => {
      const alt = t.ersetzt_termin_id && S.termine.find(x => x.id === t.ersetzt_termin_id);
      anlegen.push(`<div class="karte" style="margin-bottom:8px"><b>${ic('i-kal', 'pk-ic')}${esc(t.titel)}</b><div class="kz"><span>${alt ? 'Neu' : 'Wann'}</span><b>${t.datum.split('-').reverse().join('.')} ${t.uhrzeit || 'ganztägig'}</b></div>
        ${alt ? `<div class="kz"><span>Bisher</span><b style="text-decoration:line-through">${alt.datum.split('-').reverse().join('.')} ${alt.uhrzeit}</b></div>` : ''}
        ${t.notiz ? `<div class="kz"><span>Notiz</span><b>${esc(t.notiz)}</b></div>` : ''}
        ${t.uebernommen ? `<p class="erledigt">${ic('i-haken')}Im Kalender</p>` : `<div class="knoepfe"><button class="knopf" data-a="vt-ics" data-i="${i}">${ic('i-kal')}iPhone-Kalender</button><button class="knopf" data-a="vt-ok" data-i="${i}">Jetzt übernehmen</button></div>`}</div>`);
    });
    (v.aufgaben_erledigt || []).forEach((x, i) => {
      const a = S.aufgaben.find(y => y.id === x.aufgabe_id); if (!a) return;
      anlegen.push(`<div class="karte" style="margin-bottom:8px"><b class="kt">Erledigt? ${esc(a.text)}</b><div class="kz"><span>Laut Nachricht</span><b>${esc(x.grund)}</b></div>
        ${x.uebernommen || a.erledigt ? `<p class="erledigt">${ic('i-haken')}Abgehakt</p>` : `<div class="knoepfe"><button class="knopf" data-a="ve-ok" data-i="${i}">Abhaken</button></div>`}</div>`);
    });
    if ((v.aufgaben || []).length) {
      const echte = v.aufgabenUebernommen ? S.aufgaben.filter(a => a.quelle === e.id) : [];
      anlegen.push(v.aufgabenUebernommen ? (echte.map(aufgabeZeile).join('') || '<div class="leer">Die Aufgaben aus dieser Nachricht wurden gelöscht.</div>')
        : `<div class="karte">${v.aufgaben.map(a => `<div class="kz"><span>${a.faellig ? 'bis ' + a.faellig.split('-').reverse().join('.') : 'offen'}</span><b>${esc(a.text)}</b></div>`).join('')}</div>`);
    }
    if (anlegen.length) h += `<h3>${['erledigt', 'abgelegt'].includes(e.status) ? 'Daraus' : 'Wird auch angelegt'}</h3>` + anlegen.join('');
  }
  // Fest unten: ein Hauptknopf. Mit genau einer offenen Antwort: senden (und ablegen), links das Mikrofon zum Ändern.
  const fertig = ['erledigt', 'abgelegt'].includes(e.status);
  const eine = offenE.length === 1 ? v.entwuerfe.indexOf(offenE[0]) : -1;
  const ek = eine >= 0 ? (kontakt(offenE[0].kontakt_id) || (eine === 0 ? kontakt(e.kontaktId) : null)) : null;
  h += `<div class="pk-fuss">${eine >= 0
      ? `<div class="pk-haupt"><button class="pk-mik" data-a="ew-sprechen" data-i="${eine}" aria-label="Antwort per Sprache ändern">${ic('i-mic')}</button><button class="knopf ja" data-a="ew-senden" data-i="${eine}">${sendeText(offenE[0], ek, true)}</button></div>`
      : `<div class="pk-haupt"><button class="knopf ja" data-a="erledigen" data-id="${e.id}">${fertig ? 'Fertig' : 'Ablegen'}</button></div>`}
    <div class="pk-neben">${eine >= 0 ? `<button data-a="erledigen" data-id="${e.id}">${fertig ? 'Fertig' : 'Nur ablegen'}</button>` : ''}${v ? `<button data-a="neu-ordnen" data-id="${e.id}" ${kiBereit() ? '' : 'disabled'}>Neu auswerten</button>` : ''}<button class="rot" data-a="eingang-loeschen" data-id="${e.id}">Löschen</button></div></div>`;
  blatt(h);
  nachrichtKappen();
  $('#blatt').dataset.eingang = e.id;
  absenderZeichnen(e);
  $('#z-projekt').onchange = () => { $('#z-np').hidden = $('#z-projekt').value !== '__frei'; if (!$('#z-np').hidden) $('#z-np-name').focus(); };
}
// Beschriftung des Sendeknopfs: direkt per WhatsApp „Senden“, sonst öffnet klaudi WhatsApp/Mail mit dem Text
function sendeText(x, k, ablegen = false) {
  if (x.kanal === 'tel') return ic('i-tel') + 'Anrufen';
  const direkt = x.kanal === 'wa' && waDirekt() && k?.tel;
  return ablegen ? (direkt ? 'Senden & ablegen' : 'Öffnen & ablegen') : direkt ? 'Senden' : x.kanal === 'mail' ? 'Mail öffnen' : 'WhatsApp öffnen';
}

// ---------- Absender wählen: Vorschläge (Nummer, WhatsApp-Name ↔ Mail-Kontakt), Suche, neu anlegen ----------
function absenderStart(e, v) {
  if (kontakt(e.kontaktId)) return e.kontaktId;
  if (v?.kontakt_id && kontakt(v.kontakt_id)) return v.kontakt_id;
  // Ähnlicher Kontakt vorhanden: nicht still neu anlegen, sondern Vorschläge zeigen
  return v?.neuer_kontakt?.name && !aehnlicherKontakt(e) ? '__neu' : '';
}
const aehnlicherKontakt = e => !e.kontaktId && kontaktVorschlaege({ ...e, waName: e.waName || e.vorlage?.neuer_kontakt?.name || '' }, S.kontakte).length > 0;
const nameAusWa = e => [e.waName, e.von].find(x => x && !/^[+\d\s()-]+$/.test(x)) || '';
function absenderZeichnen(e, q = '') {
  const box = $('#z-k-box'); if (!box) return;
  const wert = $('#z-kontakt').value, k = kontakt(wert), v = e.vorlage;
  if (k) {
    const ergaenzt = (e.tel && !k.tel) ? `Nummer ${e.tel} wird beim Kontakt ergänzt, nächste Nachrichten erkennt klaudi dann selbst.` : (e.email && !k.email) ? `Adresse ${e.email} wird beim Kontakt ergänzt.` : '';
    box.innerHTML = `<div class="zk-wahl">${avatar(k.name, e.kanal)}<span class="txt"><b>${esc(k.name)}</b><small>${esc([k.firma, k.tel || k.email].filter(Boolean).join(' · '))}</small></span><button class="knopf klein" data-a="zk-aendern">Ändern</button></div>${ergaenzt ? `<p class="zk-info">${esc(ergaenzt)}</p>` : ''}`;
    return;
  }
  if (wert === '__neu') {
    const nk = v?.neuer_kontakt || {};
    box.innerHTML = `<div class="zk-neu">
      <label class="feld"><span>Name</span><input id="z-nk-name" value="${esc(nk.name || nameAusWa(e))}"></label>
      <label class="feld"><span>Firma</span><input id="z-nk-firma" value="${esc(nk.firma || '')}"></label>
      <label class="feld"><span>Rolle</span><select id="z-nk-rolle">${ROLLEN.map(r => `<option ${r === (nk.rolle || 'Sonstige') ? 'selected' : ''}>${r}</option>`).join('')}</select></label>
      <label class="feld"><span>Telefon</span><input id="z-nk-tel" type="tel" value="${esc(nk.tel || e.tel || '')}"></label>
      <label class="feld"><span>E-Mail</span><input id="z-nk-email" type="email" value="${esc(nk.email || e.email || '')}"></label>
      <button class="knopf klein" data-a="zk-aendern">Doch bestehenden Kontakt wählen</button></div>`;
    return;
  }
  const vor = kontaktVorschlaege(e, S.kontakte, q);
  box.innerHTML = `<input id="z-k-suche" type="search" placeholder="Kontakt suchen: Name, Firma, Nummer" value="${esc(q)}" autocomplete="off">
    <div class="zk-liste">${vor.map(x => `<button class="zeile zk-treffer" data-a="zk-wahl" data-id="${x.kontakt.id}">${avatar(x.kontakt.name, '')}<span class="txt"><b>${esc(x.kontakt.name)}</b><small>${esc([x.grund ? 'Vorschlag: ' + x.grund : '', x.kontakt.firma, x.kontakt.tel || x.kontakt.email].filter(Boolean).join(' · '))}</small></span></button>`).join('')
      || `<p class="zk-info">${q ? 'Kein Kontakt gefunden.' : 'Kein passender Kontakt. Suchen oder neu anlegen.'}</p>`}</div>
    <button class="knopf klein${vor.length ? '' : ' ja'}" data-a="zk-neu">+ Neuer Kontakt${nameAusWa(e) ? ': ' + esc(nameAusWa(e)) : ''}</button>`;
  const f = $('#z-k-suche');
  f.oninput = () => { const pos = f.selectionStart; absenderZeichnen(e, f.value); const g = $('#z-k-suche'); g.focus(); try { g.setSelectionRange(pos, pos); } catch {} };
}

// Zuordnung (inkl. neu vorgeschlagenem Projekt/Kontakt) aus dem Blatt oder der Vorlage übernehmen
async function zuordnungAnwenden(e, { ausBlatt = true, bestaetigt = true } = {}) {
  const v = e.vorlage || {};
  ausBlatt = ausBlatt && !$('#blatt').hidden && $('#blatt').dataset.eingang === e.id;
  let pid = ausBlatt && $('#z-projekt') ? $('#z-projekt').value : (e.projektId || v.projekt_id || (v.neues_projekt?.name ? '__neu' : ''));
  let kid = ausBlatt && $('#z-kontakt') ? $('#z-kontakt').value : (e.kontaktId || v.kontakt_id || (v.neuer_kontakt?.name ? '__neu' : ''));
  const freiName = ausBlatt && $('#z-np-name') ? $('#z-np-name').value.trim() : '';
  if (pid === '__frei' && !freiName) pid = '';
  if (pid && !projekt(pid) && pid !== '__neu' && pid !== '__frei') pid = '';
  if (kid && !kontakt(kid) && kid !== '__neu') kid = '';
  if (kid === '__neu') {
    const feld = id => ausBlatt && $(id) ? $(id).value.trim() : null;
    const n = v.neuer_kontakt || {};
    const name = feld('#z-nk-name') ?? n.name ?? '';
    const tel = feld('#z-nk-tel') ?? (n.tel || e.tel || ''), mail = feld('#z-nk-email') ?? (n.email || e.email || '');
    // Gibt es den Kontakt mit dieser Nummer/Adresse schon, keinen zweiten anlegen
    const schon = S.kontakte.find(k => hatNummer(k, tel)) || S.kontakte.find(k => hatAdresse(k, mail));
    const k = schon ? schon : name || nameAusWa(e) || e.tel ? await speichern('kontakte', { id: neueId('k'), name: name || nameAusWa(e) || e.tel, firma: feld('#z-nk-firma') ?? n.firma ?? '', rolle: feld('#z-nk-rolle') ?? n.rolle ?? '',
      tel: feld('#z-nk-tel') ?? (n.tel || e.tel || ''), email: feld('#z-nk-email') ?? (n.email || e.email || ''), erstellt: new Date().toISOString() }) : null;
    kid = k?.id || '';
  }
  const kk = kontakt(kid);
  // Neue Nummer/Adresse beim Kontakt ergänzen (weitere Nummern statt überschreiben)
  if (kk && ((e.tel && !hatNummer(kk, e.tel)) || (e.email && !hatAdresse(kk, e.email)))) {
    const neu = { ...kk };
    if (e.tel && !hatNummer(kk, e.tel)) { if (!neu.tel) neu.tel = e.tel; else neu.tels = [...(neu.tels || []), e.tel]; }
    if (e.email && !hatAdresse(kk, e.email)) { if (!neu.email) neu.email = e.email; else neu.emails = [...(neu.emails || []), e.email]; }
    await speichern('kontakte', neu);
  }
  if (kk && e.tel) for (const x of S.eingang) if (x !== e && !x.kontaktId && gleicheNummer(x.tel, e.tel)) { x.kontaktId = kk.id; await speichern('eingang', x); }
  if (kk && e.email) for (const x of S.eingang) if (x !== e && !x.kontaktId && x.richtung === 'aus' && x.email && x.email.toLowerCase() === e.email.toLowerCase()) { x.kontaktId = kk.id; await speichern('eingang', x); }
  if (pid === '__frei') {
    const p = await speichern('projekte', { id: neueId('p'), name: freiName, adresse: '', status: 'läuft', beteiligte: [], vermerke: [], erstellt: new Date().toISOString() });
    pid = p.id;
  }
  if (pid === '__neu') {
    const n = v.neues_projekt;
    const p = await speichern('projekte', { id: neueId('p'), name: n.name, adresse: n.adresse, status: 'läuft', beteiligte: [], vermerke: [], erstellt: new Date().toISOString() });
    pid = p.id;
  }
  if (pid && pid !== e.projektId) e.zugeordnet = new Date().toISOString();
  e.projektId = pid; e.kontaktId = kid;
  // Eigene Antworten im selben Gespräch (bis 24 h danach), die noch ohne Projekt sind, gehören dazu
  if (pid && kid && e.richtung !== 'aus') {
    const t0 = new Date(e.zeit).getTime();
    for (const x of S.eingang) {
      const d = new Date(x.zeit).getTime() - t0;
      if (x !== e && x.richtung === 'aus' && x.kontaktId === kid && !x.projektId && d >= 0 && d < 24 * 3600e3) { x.projektId = pid; x.zugeordnet = new Date().toISOString(); await speichern('eingang', x); }
    }
  }
  if (bestaetigt && pid) e.zuordnungBestaetigt = true; // gilt ab der nächsten Nachricht (aisisto: Entscheidungen merken)
  // Absender automatisch als Beteiligten ins Projekt
  const p = projekt(pid);
  if (p && kid && !(p.beteiligte || []).some(b => b.kontaktId === kid)) {
    await speichern('projekte', { ...p, beteiligte: beteiligteEinmalig([...(p.beteiligte || []), { kontaktId: kid, rolle: kontakt(kid)?.gewerk || kontakt(kid)?.rolle || '' }]) });
  }
  await speichern('eingang', e);
}

// Von klaudi vorgeschlagen: Aufgabe laut Nachricht erledigt (nur mit Freigabe)
async function aufgabeErledigtUebernehmen(e, i) {
  const x = e.vorlage.aufgaben_erledigt[i]; if (x.uebernommen) return;
  const a = S.aufgaben.find(y => y.id === x.aufgabe_id);
  if (a && !a.erledigt) await speichern('aufgaben', { ...a, erledigt: true, erledigtAm: new Date().toISOString(), erledigtDurch: e.id });
  x.uebernommen = true;
  await speichern('eingang', e);
}

async function terminUebernehmen(e, i) {
  const t = e.vorlage.termine[i]; if (t.uebernommen) return;
  const daten = { projektId: e.projektId, kontaktId: t.kontakt_id && kontakt(t.kontakt_id) ? t.kontakt_id : (e.kontaktId || ''), titel: t.titel, datum: t.datum, uhrzeit: t.uhrzeit, dauerMin: t.dauer_min || 60, notiz: t.notiz, quelle: e.id };
  const alt = t.ersetzt_termin_id && S.termine.find(x => x.id === t.ersetzt_termin_id);
  await speichern('termine', alt ? { ...alt, ...daten, projektId: alt.projektId || daten.projektId } : { id: neueId('t'), ...daten });
  t.uebernommen = true;
  await speichern('eingang', e);
}

async function allesUebernehmen(e, opt = {}) {
  await zuordnungAnwenden(e, opt);
  const v = e.vorlage;
  if (v) {
    for (let i = 0; i < (v.termine || []).length; i++) await terminUebernehmen(e, i);
    if (!v.aufgabenUebernommen) {
      for (const a of v.aufgaben || []) await speichern('aufgaben', { id: neueId('a'), projektId: e.projektId, text: a.text, faellig: a.faellig, erledigt: false, quelle: e.id });
      v.aufgabenUebernommen = true;
    }
    for (let i = 0; i < (v.aufgaben_erledigt || []).length; i++) await aufgabeErledigtUebernehmen(e, i);
    const p = projekt(e.projektId);
    if (p && !v.vermerkeUebernommen && (v.vermerke || []).length) {
      p.vermerke = [...(p.vermerke || []), ...v.vermerke.map(x => ({ ...x, zeit: e.zeit, quelle: e.id }))];
      await speichern('projekte', p);
      v.vermerkeUebernommen = true;
    }
  }
  e.status = 'erledigt';
  e.erledigt = new Date().toISOString();
  await speichern('eingang', e);
}

// aisisto: Ist klaudi sicher, legt es ohne Nachfrage in der Akte ab. Bis zum Lesen steht es als „Neu“ da.
async function ablegen(e, { gelesen = false, bestaetigt = false } = {}) {
  await allesUebernehmen(e, { ausBlatt: false, bestaetigt });
  e.status = 'abgelegt'; e.gelesen = gelesen;
  await speichern('eingang', e);
}
async function gelesenMarkieren(liste) {
  let neu = 0;
  for (const e of liste) if (!e.gelesen) { e.gelesen = true; await speichern('eingang', e); neu++; }
  if (neu && S.ansicht?.typ !== 'projekt') render(); else if (neu) zeichneZahl();
}

async function entwurfSenden(e, i) {
  const x = e.vorlage.entwuerfe[i];
  const nk = e.vorlage.neuer_kontakt;
  const neuerK = nk?.name && (nk.tel || nk.email) && (i === 0 || nk.name === x.empfaenger) ? { name: nk.name, tel: nk.tel, email: nk.email } : null;
  let k = kontakt(x.kontakt_id) || (i === 0 && (kontakt(e.kontaktId) || (e.tel ? { name: e.von, tel: e.tel } : null))) || neuerK;
  const adr = antwortAdresse(e, x, k, i);
  const direkt = x.kanal === 'wa' && waDirekt() && k?.tel;
  // Link SOFORT öffnen (noch innerhalb des Tipps), sonst blockiert iOS das Öffnen
  if (!direkt) {
    const link = sendeLink(x.kanal, x.kanal === 'mail' ? { ...k, email: adr } : k, x.text, x.betreff);
    if (x.kanal === 'wa') window.open(link, '_blank'); else location.href = link;
  }
  await zuordnungAnwenden(e, { ausBlatt: true });
  if (!k?.id && i === 0 && kontakt(e.kontaktId)) k = kontakt(e.kontaktId); // eben angelegt
  // Stufe 2: direkt über die WhatsApp Business API senden
  let gesendet = null;
  if (direkt) {
    try {
      gesendet = await worker('/api/senden', { method: 'POST', body: JSON.stringify({ an: k.tel, text: x.text, chat: e.unipileChat && e.tel && e164(e.tel) === e164(k.tel) ? e.unipileChat : '' }) });
      toast('Gesendet.');
    } catch (err) {
      toast('Direktversand fehlgeschlagen: ' + err.message, 5000);
      return;
    }
  }
  x.gesendet = new Date().toISOString();
  await speichern('eingang', e);
  if (x.kanal !== 'tel') {
    // Kommt dieselbe Nachricht später über Unipile oder Gmail zurück, ersetzt sie diesen Eintrag (ausKlaudi), statt doppelt zu erscheinen
    const upId = gesendet?.id && gesendet.chat !== undefined ? 'up_' + String(gesendet.id).replace(/[^\w-]/g, '').slice(0, 80) : '';
    await speichern('eingang', { id: upId || neueId('e'), richtung: 'aus', kanal: x.kanal, kontaktId: k?.id || '', von: x.empfaenger, tel: k?.tel || '', email: x.kanal === 'mail' ? adr : '',
      projektId: e.projektId, text: x.text, zeit: new Date().toISOString(), status: 'erledigt', bezug: e.id, ausKlaudi: true, ...(gesendet?.chat ? { unipileChat: gesendet.chat } : {}) });
  }
  // Wenn alle Entwürfe raus sind: Vorgang komplett übernehmen
  if (e.vorlage.entwuerfe.every(y => y.gesendet)) await allesUebernehmen(e);
}

async function schnellBestaetigen(id) {
  const e = S.eingang.find(x => x.id === id); if (!e?.vorlage) return;
  const offeneE = e.vorlage.entwuerfe.map((x, i) => [x, i]).filter(([x]) => !x.gesendet);
  if (offeneE.length > 1) return zeigeEingang(id);
  if (e.vorlage.neuer_kontakt?.name && aehnlicherKontakt(e)) { zeigeEingang(id); return toast('Gibt es den Absender schon? Bitte unter Absender wählen.', 4000); }
  if (offeneE.length === 1) await entwurfSenden(e, offeneE[0][1]);
  else { await allesUebernehmen(e, { ausBlatt: false }); toast(projekt(e.projektId) ? 'Abgelegt in ' + projekt(e.projektId).name + '.' : 'Abgelegt.'); }
  render();
}

async function einordnen(e) {
  const vorab = !!(e.vorab && e.vorlage); // Der Server hat die Vorlage schon erstellt: keine eigene KI-Anfrage
  if (ausgeblendet(e) && !gesperrt(e)) { await stillAblegen(e); render(); return; }
  if (!kiBereit() && !vorab) return;
  if (gesperrt(e)) { await entfernen('eingang', e.id); render(); return; }
  // Hybrid nach aisisto: erst feste Regeln (Nummer, Adresse, frühere Entscheidung), dann Claude
  e.regel = regelZuordnung(e, daten());
  if (!e.kontaktId && e.regel.kontaktId) { e.kontaktId = e.regel.kontaktId; e.von = kontakt(e.kontaktId)?.name || e.von; }
  S.laeuft.add(e.id); render();
  try {
    const v = e.vorlage = vorab ? e.vorlage : await ordnen(S.einst, daten(), e);
    delete e.vorab;
    e.fehler = '';
    if (!e.kontaktId && v.kontakt_id && kontakt(v.kontakt_id)) e.kontaktId = v.kontakt_id;
    const pid = e.projektId || e.regel.projektId || (projekt(v.projekt_id) ? v.projekt_id : '');
    let sicher = Number(v.sicherheit) || 0;
    if (e.projektId || e.regel.projektId) sicher = Math.max(sicher, 0.9);
    const z = pid ? zone(sicher) : 'unklar';
    const eigen = ['memo', 'notiz', 'foto'].includes(e.kanal);
    const zuTun = (v.entwuerfe || []).length || (v.termine || []).length || (v.aufgaben || []).length || (v.aufgaben_erledigt || []).length;
    // Rückfrage nur mit den Projekten dieses Absenders, wenn er an mehreren beteiligt ist
    const kand = e.kontaktId ? e.regel.kandidaten || [] : [];
    const optionen = (v.rueckfrage?.optionen || []).filter(o => projekt(o.projekt_id) && (kand.length < 2 || kand.includes(o.projekt_id)));
    if (z === 'sicher' && (e.kontaktId || eigen)) {
      e.projektId = pid;
      if (zuTun) e.status = 'vorgelegt';
      else { S.laeuft.delete(e.id); await ablegen(e, { gelesen: eigen }); render(); if (eigen) toast('Festgehalten in ' + (projekt(pid)?.name || 'der Akte') + '.'); return; }
    } else if (z !== 'sicher' && optionen.length && (e.kontaktId || eigen)) {
      e.status = 'frage';
    } else if (z === 'sicher' || v.neues_projekt?.name || eigen || (e.kontaktId && pid)) {
      if (pid) e.projektId = pid;
      e.status = 'vorgelegt';
    } else if (!e.kontaktId && v.neuer_kontakt?.name && v.antwort_noetig) {
      e.status = 'vorgelegt'; // neuer Kontakt mit Anliegen: klaudi legt vor, was es verstanden hat
    } else {
      e.status = 'nichtzugeordnet';
    }
  } catch (err) {
    e.fehler = fehlerText(err);
    toast(e.fehler, 5000);
  }
  S.laeuft.delete(e.id);
  await speichern('eingang', e);
  if (!e.fehler) await schonBeantwortet(e).catch(() => {});
  render();
  if ($('#blatt').dataset.eingang === e.id && !$('#blatt').hidden) zeigeEingang(e.id);
}

// Hat der Chef schon selbst geantwortet (Gmail „Gesendet“, WhatsApp vom Handy), sind die Entwürfe überholt:
// als erledigt markieren; bleibt sonst nichts zu bestätigen (keine Termine/Aufgaben), wird der Vorgang abgelegt.
async function schonBeantwortet(e) {
  if (!e?.vorlage || !['vorgelegt', 'frage'].includes(e.status)) return false;
  const offeneE = (e.vorlage.entwuerfe || []).filter(x => !x.gesendet && x.kanal !== 'tel');
  if (!offeneE.length) return false;
  const a = eigeneAntwort(e, S.eingang);
  if (!a) return false;
  for (const x of offeneE) { x.gesendet = a.zeit; x.extern = a.id; }
  e.beantwortet = { id: a.id, zeit: a.zeit, kanal: a.kanal };
  const rest = (e.vorlage.entwuerfe || []).some(x => !x.gesendet) || (e.vorlage.termine || []).length || (e.vorlage.aufgaben || []).length || (e.vorlage.aufgaben_erledigt || []).length;
  if (!rest && e.status === 'vorgelegt' && e.projektId) await ablegen(e, { gelesen: true });
  else await speichern('eingang', e);
  return true;
}
async function beantworteteSchliessen() {
  let n = 0;
  for (const e of offen()) if (await schonBeantwortet(e).catch(() => false)) n++;
  if (n && $('#blatt').hidden) render();
  return n;
}

// Rückfrage beantworten: Projekt gewählt
async function rueckfrageAntwort(e, pid) {
  e.projektId = pid;
  await zuordnungAnwenden(e, { ausBlatt: false, bestaetigt: true });
  const v = e.vorlage || {};
  if ((v.entwuerfe || []).length || (v.termine || []).length || (v.aufgaben || []).length) { e.status = 'vorgelegt'; await speichern('eingang', e); }
  else await ablegen(e, { gelesen: true, bestaetigt: true });
  toast('Abgelegt in ' + (projekt(pid)?.name || '') + '. Das merkt sich klaudi.');
  render();
}

// ---------- Sprech-Knopf: fragen, festhalten, schreiben oder eintragen lassen ----------
function sprechModus({ start = '' } = {}) {
  vorlesenStopp();
  // Auf einer Projektseite gilt das Projekt als gesetzt, solange nichts anderes genannt wird; sichtbar, damit man es nicht vergisst
  let gesetzt = S.ansicht?.typ === 'projekt' && projekt(S.ansicht.id) ? S.ansicht.id : '';
  const gp = projekt(gesetzt);
  blatt(`<div class="zuhoeren">
    <p class="zh-kopf">${ic('i-mic')}Ich höre zu</p>
    ${gp ? `<p class="zh-gilt" id="zh-gilt">${ic('i-ordner')}<span>Gilt für: <b>${esc(gp.name)}</b></span><button id="zh-gilt-weg" aria-label="Projekt nicht setzen">${ic('i-x')}</button></p>` : ''}
    <p class="zh-hinweis">Frag etwas („Was hat Berger zur Tür gesagt?“), lass dir etwas vorlesen („Lies mir den Stand vor“), halte etwas fest oder sag, wem klaudi schreiben oder was es eintragen soll.</p>
    <textarea id="zh-text" placeholder="Sprechen oder tippen">${esc(start)}</textarea>
    <p id="zh-info" class="zh-hinweis" hidden></p>
    <div class="knoepfe"><button class="knopf" data-a="zu">Abbrechen</button><button class="knopf ja" id="zh-fertig">Fertig</button></div></div>`,
    { beiSchliessen: () => { erkennung?.stop(); erkennung = null; } });
  $('#blatt').classList.add('dunkel');
  const feld = $('#zh-text');
  erkennung = spracheStarten({ beiText: t => feld.value = t, beiEnde: () => { erkennung = null; }, beiFehler: () => { erkennung = null; const i = $('#zh-info'); if (i) { i.hidden = false; i.textContent = 'Nutze das Mikrofon der iPhone-Tastatur.'; } feld.focus(); } });
  if (!erkennung) { const i = $('#zh-info'); i.hidden = false; i.textContent = 'Tipp ins Feld und nutze das Mikrofon der iPhone-Tastatur.'; feld.focus(); }
  if ($('#zh-gilt-weg')) $('#zh-gilt-weg').onclick = () => { gesetzt = ''; $('#zh-gilt').remove(); };
  $('#zh-fertig').onclick = async () => {
    erkennung?.stop(); erkennung = null;
    const gesagt = feld.value.trim(); if (!gesagt) return blattZu();
    // „Lies mir den Bautenstand M93 vor“: sofort aus den eigenen Daten, ohne Claude; nur Unklares geht an Claude
    const befehl = lesenBefehl(gesagt, daten(), { gesetzt });
    if (befehl && !befehl.unklar) { blattZu(); return vorlesenAlles(befehl); }
    if (befehl && !kiBereit()) { blattZu(); return toast('Nicht gefunden. Sag z.B. „Lies mir den Stand von ' + (S.projekte[0]?.name || 'Projekt') + ' vor“.', 5000); }
    if (serverStimmeAn(S.einst.stimme ?? '')) audioEntsperren(); // die Antwort kommt später: Ton jetzt beim Tippen freischalten
    if (!kiBereit()) {
      blattZu();
      const e = { id: neueId('e'), richtung: 'ein', kanal: 'memo', von: '', kontaktId: '', projektId: gesetzt, text: gesagt, fotos: [], zeit: new Date().toISOString(), status: 'neu' };
      await speichern('eingang', e); render(); return toast('Gespeichert. Für Antworten bitte am Server anmelden.');
    }
    $('#zh-fertig').disabled = true; $('#zh-fertig').innerHTML = '<span class="denkt" style="padding:0"><i></i></span>';
    try { sprechErgebnis(gesagt, await sprechen(S.einst, daten(), gesagt, { projektId: gesetzt }), gesetzt); }
    catch (err) { toast(fehlerText(err), 5000); $('#zh-fertig').disabled = false; $('#zh-fertig').textContent = 'Fertig'; }
  };
}

function sprechErgebnis(gesagt, r, gesetzt = '') {
  const oben = `<p class="gesagt">„${esc(gesagt)}“</p>`;
  if (!projekt(r.projekt_id) && projekt(gesetzt)) r.projekt_id = gesetzt;
  if (r.art === 'vorlesen') {
    const x = lesenAusAuswahl({ ...r.vorlesen, projekt_id: r.vorlesen?.projekt_id || r.projekt_id }, daten());
    if (x) { blattZu(); return vorlesenAlles(x); }
    r.art = 'frage'; // nichts Passendes gefunden: Claudes Antwort zeigen und vorlesen
  }
  if (r.art === 'ablage') {
    blattZu();
    const e = { id: neueId('e'), richtung: 'ein', kanal: 'memo', von: '', kontaktId: kontakt(r.kontakt_id) ? r.kontakt_id : '', projektId: projekt(r.projekt_id) ? r.projekt_id : '', text: gesagt, fotos: [], zeit: new Date().toISOString(), status: 'neu' };
    speichern('eingang', e).then(() => { render(); einordnen(e); });
    return toast('Festgehalten. klaudi ordnet zu.');
  }
  $('#blatt').classList.remove('dunkel');
  if (r.art === 'frage') {
    const q = (r.quellen || []).filter(x => S.eingang.some(e => e.id === x.eingang_id));
    blatt(kopfBlatt('Antwort') + oben + `<div class="antwort">${esc(r.antwort)}</div>
      <div class="knoepfe"><button class="knopf" id="r-vorlesen">${ic('i-laut')}Vorlesen</button><button class="knopf ja" id="r-weiter">${ic('i-mic')}Weiter fragen</button></div>
      ${q.length ? `<h3>Quelle</h3>` + q.map(x => { const e = S.eingang.find(y => y.id === x.eingang_id); return `<button class="zeile" data-a="eingang" data-id="${e.id}">${avatar(kontakt(e.kontaktId)?.name || e.von || 'Notiz', e.kanal)}<span class="txt"><b>${esc(x.beschreibung)}</b><small>${esc([projekt(e.projektId)?.name, zeitKurz(e.zeit)].filter(Boolean).join(' · '))}</small></span></button>`; }).join('') : `<p class="hinweis">Ohne Quelle: Das steht so nicht in deinen Nachrichten.</p>`}`,
      { beiSchliessen: vorlesenStopp });
    $('#r-vorlesen').onclick = ev => vorlesenTaste(ev.currentTarget, r.antwort, { titel: 'Antwort' });
    $('#r-weiter').onclick = () => sprechModus();
    if (S.einst.vorlesenAuto !== false) vorlesen(r.antwort, { titel: 'Antwort' });
    return;
  }
  if (r.art === 'nachricht') {
    const n = r.nachricht, k = kontakt(n.kontakt_id);
    const kanal = n.kanal || (k?.tel ? 'wa' : 'mail');
    blatt(kopfBlatt('Nachricht senden') + oben + `
      <div class="karte"><p class="kk">${kanal === 'wa' ? 'WhatsApp' : 'E-Mail'}${k ? '' : ' · Empfänger nicht in Kontakten'}</p><b class="kt">${esc(k?.name || n.empfaenger)}</b>
      ${kanal === 'mail' ? `<label class="feld"><span>Betreff</span><input id="n-betreff" value="${esc(n.betreff)}"></label>` : ''}
      <textarea id="n-text" class="entwurf">${esc(n.text)}</textarea>${warnHinweis(r)}</div>
      <div class="knoepfe"><button class="knopf" data-a="zu">Nicht senden</button><button class="knopf ja dunkel" id="n-ok">Ja, senden</button></div>`);
    $('#n-ok').onclick = () => {
      const x = { kontakt_id: k?.id || '', empfaenger: k?.name || n.empfaenger, kanal, betreff: $('#n-betreff')?.value || '', text: $('#n-text').value };
      const e = { id: neueId('e'), richtung: 'ein', kanal: 'memo', von: '', kontaktId: k?.id || '', projektId: projekt(r.projekt_id) ? r.projekt_id : '', text: gesagt, fotos: [], zeit: new Date().toISOString(), status: 'vorgelegt', zuordnungBestaetigt: !!r.projekt_id,
        vorlage: { titel: 'Nachricht an ' + x.empfaenger, zusammenfassung: gesagt, entwuerfe: [x], termine: [], aufgaben: [], vermerke: [] } };
      S.eingang.push(e);
      entwurfSenden(e, 0).then(() => { blattZu(); render(); });
    };
    return;
  }
  if (r.art === 'termin') {
    const t = r.termin;
    blatt(kopfBlatt('Termin eintragen') + oben + `<div class="karte"><b class="kt">${esc(t.titel)}</b>
      <div class="kz"><span>Wann</span><b>${t.datum ? langDatum(new Date(t.datum + 'T12:00:00')) : '–'} ${t.uhrzeit || 'ganztägig'}${t.uhrzeit ? ' · ' + (t.dauer_min || 60) + ' Min.' : ''}</b></div>
      ${projekt(r.projekt_id) ? `<div class="kz"><span>Projekt</span><b>${esc(projekt(r.projekt_id).name)}</b></div>` : ''}
      ${t.notiz ? `<div class="kz"><span>Notiz</span><b>${esc(t.notiz)}</b></div>` : ''}
      ${t.erinnerung_min ? `<div class="kz"><span>Erinnerung</span><b>${t.erinnerung_min >= 1440 ? Math.round(t.erinnerung_min / 1440) + ' Tag(e)' : t.erinnerung_min + ' Min.'} vorher</b></div>` : ''}${warnHinweis(r)}</div>
      <div class="knoepfe fest"><button class="knopf" data-a="zu">Nicht eintragen</button><button class="knopf ja dunkel" id="t-ok" ${t.datum ? '' : 'disabled'}>Ja, eintragen</button></div>`);
    $('#t-ok').onclick = async () => {
      const neu = await speichern('termine', { id: neueId('t'), projektId: projekt(r.projekt_id) ? r.projekt_id : '', kontaktId: kontakt(t.kontakt_id) ? t.kontakt_id : '', titel: t.titel, datum: t.datum, uhrzeit: t.uhrzeit, dauerMin: t.dauer_min || 60, notiz: t.notiz, erinnerungMin: t.erinnerung_min || 0, quelle: 'sprache' });
      blattZu(); render();
      toast(verbunden() && S.einst.kalenderAbo ? 'Eingetragen. Erscheint gleich in deinem iPhone-Kalender.' : 'Eingetragen.');
      if (!(verbunden() && S.einst.kalenderAbo)) kalenderExport([neu]);
    };
    return;
  }
}

// ---------- Erfassen (Mikrofon, Einfügen, Foto) ----------
let erkennung = null;
function erfassen({ kanal = 'memo', text = '', von = '', sofortSprechen = false, projektId = '' } = {}) {
  let fotos = [];
  const h = kopfBlatt('Neuer Eingang') + `
    <div class="kanaele">${['wa', 'mail', 'tel', 'memo', 'foto', 'notiz'].map(k => `<button data-kanal="${k}" class="${k === kanal ? 'an' : ''}">${ic(KANAELE[k].icon)}${KANAELE[k].name}</button>`).join('')}</div>
    <label class="feld" id="f-von-feld"><span>Von</span><input id="f-von" list="f-kontakte" value="${esc(von)}" placeholder="Name oder leer lassen" autocomplete="off"><datalist id="f-kontakte">${S.kontakte.map(k => `<option value="${esc(k.name)}">`).join('')}</datalist></label>
    <label class="feld"><span>Projekt (optional, sonst ordnet klaudi zu)</span><select id="f-projekt">${optionenProjekte(projektId)}</select></label>
    <button class="mikgross" id="f-mik" aria-label="Sprechen">${ic('i-mic')}</button>
    <p id="f-mik-hinweis" class="hinweis" hidden></p>
    <label class="feld"><span id="f-text-label">Text</span><textarea id="f-text" placeholder="Nachricht einfügen oder diktieren">${esc(text)}</textarea></label>
    <label class="knopf" style="width:100%">${ic('i-foto')}Fotos hinzufügen<input id="f-fotos" type="file" accept="image/*" multiple hidden></label>
    <div class="vorschau" id="f-vorschau"></div>
    <div class="knoepfe"><button class="knopf ja" data-a="f-speichern">${kiBereit() ? 'Speichern & auswerten lassen' : 'Speichern'}</button></div>`;
  blatt(h, { beiSchliessen: () => { erkennung?.stop(); erkennung = null; } });
  const setKanal = k => {
    kanal = k;
    document.querySelectorAll('.kanaele button').forEach(b => b.classList.toggle('an', b.dataset.kanal === k));
    $('#f-von-feld').hidden = k === 'memo' || k === 'notiz';
    $('#f-text-label').textContent = { wa: 'Nachricht', mail: 'E-Mail-Text', tel: 'Mailbox-Text', memo: 'Was soll klaudi festhalten?', foto: 'Beschreibung (optional)', notiz: 'Notiz' }[k];
  };
  setKanal(kanal);
  document.querySelectorAll('.kanaele button').forEach(b => b.onclick = () => setKanal(b.dataset.kanal));
  $('#f-fotos').onchange = async ev => {
    for (const f of ev.target.files) { try { fotos.push(await bildVerkleinern(f)); } catch (e) { toast(e.message); } }
    $('#f-vorschau').innerHTML = fotos.map(f => `<img src="${f}" alt="">`).join('');
    if (fotos.length && !$('#f-text').value) setKanal('foto');
  };
  const mik = $('#f-mik');
  const sprechen = () => {
    if (erkennung) { erkennung.stop(); return; }
    const basis = $('#f-text').value ? $('#f-text').value + ' ' : '';
    erkennung = spracheStarten({
      beiText: t => { $('#f-text').value = basis + t; },
      beiEnde: () => { erkennung = null; mik.classList.remove('laeuft'); },
      beiFehler: f => {
        erkennung = null; mik.classList.remove('laeuft');
        const h2 = $('#f-mik-hinweis'); h2.hidden = false;
        h2.textContent = f === 'not-allowed' ? 'Mikrofon nicht erlaubt. Tipp ins Textfeld und nutze das Mikrofon der iPhone-Tastatur.' : 'Spracherkennung nicht verfügbar. Tipp ins Textfeld und nutze das Mikrofon der iPhone-Tastatur.';
        $('#f-text').focus();
      }
    });
    if (erkennung) mik.classList.add('laeuft');
    else { const h2 = $('#f-mik-hinweis'); h2.hidden = false; h2.textContent = 'Tipp ins Textfeld und nutze das Mikrofon der iPhone-Tastatur zum Diktieren.'; $('#f-text').focus(); }
  };
  mik.onclick = sprechen;
  if (sofortSprechen) sprechen();
  $('#blatt [data-a="f-speichern"]').onclick = async () => {
    erkennung?.stop();
    const txt = $('#f-text').value.trim();
    if (!txt && !fotos.length) return toast('Bitte Text oder Foto angeben.');
    const vonText = $('#f-von').value.trim();
    const k = S.kontakte.find(x => x.name.toLowerCase() === vonText.toLowerCase());
    const e = { id: neueId('e'), richtung: 'ein', kanal, von: kanal === 'memo' || kanal === 'notiz' ? '' : vonText, kontaktId: k?.id || '', projektId: $('#f-projekt').value, text: txt, fotos, zeit: new Date().toISOString(), status: 'neu' };
    await speichern('eingang', e);
    blattZu();
    S.ansicht = null; S.tab = 'projekte'; render();
    if (kiBereit()) einordnen(e); else toast('Gespeichert. Für Vorlagen bitte am Server anmelden.');
  };
}

// ---------- Formulare ----------
function projektFormular(p = {}) {
  blatt(kopfBlatt(p.id ? 'Projekt bearbeiten' : 'Neues Projekt') + `
    <label class="feld"><span>Name</span><input id="p-name" value="${esc(p.name || '')}" placeholder="z.B. B12 Birkenstraße"></label>
    <label class="feld"><span>Adresse</span><input id="p-adresse" value="${esc(p.adresse || '')}"></label>
    <label class="feld"><span>Auftraggeber</span><input id="p-auftraggeber" value="${esc(p.auftraggeber || '')}" placeholder="z.B. Familie Muster"></label>
    <label class="feld"><span>Art des Vorhabens</span><input id="p-art" value="${esc(p.art || '')}" placeholder="z.B. Neubau MFH, 8 WE mit TG"></label>
    <label class="feld"><span>Eckdaten</span><textarea id="p-notiz" style="min-height:70px" placeholder="z.B. Fertigstellung 07.12.2026, GU Berger GmbH">${esc(p.notiz || '')}</textarea></label>
    <label class="feld"><span>Kurznamen</span><input id="p-kurz" value="${esc((p.kurznamen ?? kurznamenVorschlag({ name: p.name || '' })).join(', '))}" placeholder="z.B. B12, Birken"><small>So erkennt klaudi das Projekt, wenn du es nennst. Mit Komma trennen.</small></label>
    <label class="feld"><span>Status</span><select id="p-status">${['läuft', 'Planung', 'pausiert', 'Gewährleistung', 'abgeschlossen'].map(s => `<option ${s === (p.status || 'läuft') ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
    <label class="feld"><span>Regeln für klaudi</span><textarea id="p-regeln" placeholder="z.B. Absender ist immer der Bauherr, nie „Bauleitung“ schreiben">${esc(p.regeln || '')}</textarea><small>Gilt für alle Entwürfe in diesem Projekt.</small></label>
    <div class="knoepfe fest"><button class="knopf ja" id="p-ok">Speichern</button></div>
    ${p.id ? `<div class="knoepfe"><button class="knopf klein" id="p-weg" style="color:var(--o-tief)">Projekt löschen</button></div>` : ''}`);
  $('#p-ok').onclick = async () => {
    const name = $('#p-name').value.trim(); if (!name) return toast('Bitte einen Namen eingeben.');
    const neu = await speichern('projekte', { beteiligte: [], vermerke: [], erstellt: new Date().toISOString(), ...p, id: p.id || neueId('p'), name, adresse: $('#p-adresse').value.trim(), notiz: $('#p-notiz').value.trim(), status: $('#p-status').value, regeln: $('#p-regeln').value.trim(),
      auftraggeber: $('#p-auftraggeber').value.trim(), art: $('#p-art').value.trim(), kurznamen: [...new Set($('#p-kurz').value.split(',').map(x => x.trim()).filter(Boolean))] });
    blattZu(); S.ansicht = { typ: 'projekt', id: neu.id }; render();
  };
  if (p.id) $('#p-weg').onclick = async () => {
    if (!confirm(`„${p.name}“ löschen? Nachrichten bleiben erhalten, verlieren aber die Zuordnung.`)) return;
    await entfernen('projekte', p.id);
    for (const e of S.eingang.filter(x => x.projektId === p.id)) { e.projektId = ''; await speichern('eingang', e); }
    blattZu(); S.ansicht = null; render();
  };
}

function kontaktFormular(k = {}, { projektId } = {}) {
  blatt(kopfBlatt(k.id ? 'Kontakt bearbeiten' : 'Neuer Kontakt') + `
    <label class="feld"><span>Name</span><input id="c-name" value="${esc(k.name || '')}" placeholder="z.B. Berger GmbH oder Thomas Krämer"></label>
    <div class="reihe"><label class="feld"><span>Rolle</span><select id="c-rolle">${ROLLEN.map(r => `<option ${r === (k.rolle || 'Gewerk') ? 'selected' : ''}>${r}</option>`).join('')}</select></label>
    <label class="feld"><span>Gewerk</span><input id="c-gewerk" value="${esc(k.gewerk || '')}" placeholder="z.B. Elektro"></label></div>
    <label class="feld"><span>Firma</span><input id="c-firma" value="${esc(k.firma || '')}"></label>
    <label class="feld"><span>Mobil / Telefon</span><input id="c-tel" type="tel" value="${esc(k.tel || '')}" placeholder="+49 170 …"></label>
    <label class="feld"><span>Weitere Nummern</span><input id="c-tels" value="${esc((k.tels || []).join(', '))}" placeholder="z.B. Büro, privat; mit Komma trennen"></label>
    <label class="feld"><span>E-Mail</span><input id="c-email" type="email" value="${esc(k.email || '')}"></label>
    <label class="feld"><span>Weitere Adressen</span><input id="c-emails" value="${esc((k.emails || []).join(', '))}" placeholder="mit Komma trennen"></label>
    <label class="feld"><span>Notiz</span><textarea id="c-notiz" style="min-height:70px">${esc(k.notiz || '')}</textarea></label>
    <div class="knoepfe fest"><button class="knopf ja" id="c-ok">Speichern</button></div>
    ${k.id ? `<div class="knoepfe"><button class="knopf klein" id="c-weg" style="color:var(--o-tief)">Kontakt löschen</button></div>` : ''}`);
  $('#c-ok').onclick = async () => {
    const name = $('#c-name').value.trim(); if (!name) return toast('Bitte einen Namen eingeben.');
    const neu = await speichern('kontakte', { erstellt: new Date().toISOString(), ...k, id: k.id || neueId('k'), name, rolle: $('#c-rolle').value, gewerk: $('#c-gewerk').value.trim(), firma: $('#c-firma').value.trim(), tel: $('#c-tel').value.trim(), email: $('#c-email').value.trim(), tels: $('#c-tels').value.split(',').map(x => x.trim()).filter(Boolean), emails: $('#c-emails').value.split(',').map(x => x.trim()).filter(Boolean), notiz: $('#c-notiz').value.trim() });
    if (projektId) {
      const p = projekt(projektId);
      if (p && !(p.beteiligte || []).some(b => b.kontaktId === neu.id)) await speichern('projekte', { ...p, beteiligte: beteiligteEinmalig([...(p.beteiligte || []), { kontaktId: neu.id, rolle: neu.gewerk || neu.rolle }]) });
    }
    blattZu(); render();
  };
  if (k.id) $('#c-weg').onclick = async () => {
    if (!confirm(`„${k.name}“ löschen?`)) return;
    await entfernen('kontakte', k.id);
    for (const p of S.projekte.filter(p => (p.beteiligte || []).some(b => b.kontaktId === k.id))) { p.beteiligte = p.beteiligte.filter(b => b.kontaktId !== k.id); await speichern('projekte', p); }
    blattZu(); S.ansicht = null; render();
  };
}

function doppelteBlatt(meldung = '') {
  const paare = doppelteFinden(S.kontakte, S.einst.nichtDoppelt || []);
  if (!paare.length) { blattZu(); render(); return toast(meldung || 'Keine möglichen Doppelten mehr.'); }
  if (meldung) toast(meldung);
  const info = k => esc([k.firma, ...nummernVon(k), ...adressenVon(k)].filter(Boolean).join(' · ') || 'keine Nummer, keine Adresse');
  const projN = k => S.projekte.filter(p => (p.beteiligte || []).some(b => b.kontaktId === k.id)).map(p => p.name).join(', ');
  blatt(kopfBlatt('Mögliche Doppelte') + `<p class="hinweis">Gleiche Handynummer oder Adresse führt klaudi selbst zusammen. Diese hier sind nur ähnlich, du entscheidest.</p>` +
    paare.map((x, i) => `<div class="karte doppelt"><p class="kk">${esc(x.grund)}</p>
      ${[x.a, x.b].map(k => `<div class="zeile">${avatar(k.name)}<span class="txt"><b>${esc(k.name)}</b><small>${info(k)}${projN(k) ? ' · ' + esc(projN(k)) : ''}</small></span></div>`).join('')}
      <div class="knoepfe"><button class="knopf" data-a="doppelt-nein" data-i="${i}">Verschiedene Personen</button><button class="knopf ja" data-a="doppelt-ja" data-i="${i}">Zusammenführen</button></div></div>`).join(''));
  $('#blatt').doppelte = paare;
}

function beteiligteWaehlen(projektId) {
  const p = projekt(projektId);
  const schon = new Set((p.beteiligte || []).map(b => b.kontaktId));
  const frei = S.kontakte.filter(k => !schon.has(k.id)).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  blatt(kopfBlatt('Beteiligte hinzufügen') + `
    <div class="knoepfe" style="margin-bottom:10px"><button class="knopf ja" id="b-neu">${ic('i-plus')}Neuer Kontakt</button></div>
    <div class="menue">${frei.map(k => `<button data-k="${k.id}">${ic('i-person')}<span>${esc(k.name)} <small style="color:var(--l)">${esc(k.gewerk || k.rolle || '')}</small></span></button>`).join('') || '<div class="leer">Alle Kontakte sind schon beteiligt.</div>'}</div>
    <h3>Ausgewählte entfernen</h3>
    <div class="menue">${(p.beteiligte || []).map(b => `<button data-weg="${b.kontaktId}">${ic('i-x')}<span>${esc(kontakt(b.kontaktId)?.name || '?')}</span></button>`).join('')}</div>`);
  $('#b-neu').onclick = () => kontaktFormular({}, { projektId });
  document.querySelectorAll('#blatt [data-k]').forEach(b => b.onclick = async () => {
    const k = kontakt(b.dataset.k);
    p.beteiligte = beteiligteEinmalig([...(p.beteiligte || []), { kontaktId: k.id, rolle: k.gewerk || k.rolle }]);
    await speichern('projekte', p); render(); beteiligteWaehlen(projektId);
  });
  document.querySelectorAll('#blatt [data-weg]').forEach(b => b.onclick = async () => {
    p.beteiligte = p.beteiligte.filter(x => x.kontaktId !== b.dataset.weg);
    await speichern('projekte', p); render(); beteiligteWaehlen(projektId);
  });
}

const DAUERN = [[30, '30 Min'], [60, '1 Std'], [120, '2 Std'], [240, 'Halber Tag']];
function terminFormular(t = {}) {
  blatt(kopfBlatt(t.id ? 'Termin' : 'Neuer Termin') + `
    <label class="feld"><span>Was</span><input id="t-titel" value="${esc(t.titel || '')}" placeholder="z.B. Abnahme Estrich"></label>
    <div class="reihe"><label class="feld"><span>Datum</span><input id="t-datum" type="date" value="${t.datum || S.tagAuswahl}"></label>
    <label class="feld"><span>Uhrzeit</span><input id="t-uhr" type="time" value="${t.uhrzeit || ''}"></label></div>
    <div class="feld"><span>Dauer</span><div class="dauer" id="t-dauer-wahl">${DAUERN.map(([m, n]) => `<button type="button" class="${(t.dauerMin || 60) === m ? 'an' : ''}" data-min="${m}">${n}</button>`).join('')}<button type="button" class="${DAUERN.some(([m]) => m === (t.dauerMin || 60)) ? '' : 'an'}" data-min="">Andere</button></div>
      <label class="feld" id="t-dauer-frei" ${DAUERN.some(([m]) => m === (t.dauerMin || 60)) ? 'hidden' : ''}><span>Minuten</span><input id="t-dauer" type="number" inputmode="numeric" value="${t.dauerMin || 60}"></label></div>
    <label class="feld"><span>Erinnerung</span><select id="t-erinn">${[[0, 'keine'], [15, '15 Min. vorher'], [60, '1 Std. vorher'], [120, '2 Std. vorher'], [1440, '1 Tag vorher']].map(([v, n]) => `<option value="${v}" ${(t.erinnerungMin || 0) === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <label class="feld"><span>Projekt</span><select id="t-projekt">${optionenProjekte(t.projektId)}</select></label>
    <label class="feld"><span>Mit</span><select id="t-kontakt">${optionenKontakte(t.kontaktId)}</select></label>
    <label class="feld"><span>Notiz</span><textarea id="t-notiz" style="min-height:70px">${esc(t.notiz || '')}</textarea></label>
    <div class="knoepfe"><button class="knopf" id="t-ics">${ic('i-kal')}iPhone-Kalender</button><button class="knopf ja" id="t-ok">Speichern</button></div>
    ${t.id ? `<div class="knoepfe"><button class="knopf klein" id="t-weg" style="color:var(--o-tief)">Termin löschen</button></div>` : ''}`);
  $('#t-dauer-wahl').onclick = ev => {
    const k = ev.target.closest('button[data-min]'); if (!k) return;
    $('#t-dauer-wahl').querySelectorAll('button').forEach(x => x.classList.toggle('an', x === k));
    $('#t-dauer-frei').hidden = !!k.dataset.min;
    if (k.dataset.min) $('#t-dauer').value = k.dataset.min; else $('#t-dauer').focus();
  };
  const lies = () => ({ ...t, id: t.id || neueId('t'), titel: $('#t-titel').value.trim(), datum: $('#t-datum').value, uhrzeit: $('#t-uhr').value, dauerMin: +$('#t-dauer').value || 60, erinnerungMin: +$('#t-erinn').value || 0, projektId: $('#t-projekt').value, kontaktId: $('#t-kontakt').value, notiz: $('#t-notiz').value.trim() });
  $('#t-ok').onclick = async () => {
    const n = lies(); if (!n.titel || !n.datum) return toast('Bitte Titel und Datum angeben.');
    const k = kollisionen({ ...n, ersetzt_termin_id: n.id }, S.termine);
    if (k.length && !confirm(`Überschneidet sich mit „${k[0].titel}“ (${k[0].uhrzeit}). Trotzdem speichern?`)) return;
    await speichern('termine', n); S.tagAuswahl = n.datum; blattZu(); render();
  };
  $('#t-ics').onclick = () => { const n = lies(); if (!n.titel || !n.datum) return toast('Bitte Titel und Datum angeben.'); kalenderExport([n]); };
  if (t.id) $('#t-weg').onclick = async () => { await entfernen('termine', t.id); blattZu(); render(); };
}

function aufgabeFormular(projektId) {
  blatt(kopfBlatt('Neue Aufgabe') + `
    <label class="feld"><span>Was ist zu tun?</span><input id="a-text"></label>
    <label class="feld"><span>Fällig bis</span><input id="a-faellig" type="date"></label>
    <div class="knoepfe fest"><button class="knopf ja" id="a-ok">Speichern</button></div>`);
  $('#a-ok').onclick = async () => {
    const text = $('#a-text').value.trim(); if (!text) return;
    await speichern('aufgaben', { id: neueId('a'), projektId, text, faellig: $('#a-faellig').value, erledigt: false });
    blattZu(); render();
  };
}

function kalenderExport(termine) {
  const pn = Object.fromEntries(S.projekte.map(p => [p.id, p]));
  dateiTeilenOderLaden(termine.length === 1 ? 'termin.ics' : 'termine.ics', ics(termine, pn), 'text/calendar');
}

// ---------- Einstellungen, Startpaket, Backup ----------
function mehrMenue() {
  blatt(kopfBlatt('klaudi') + `<div class="menue">
    <button data-m="neu">${ic('i-plus')}Neuer Eingang</button>
    <button data-m="foto">${ic('i-foto')}Foto ablegen</button>
    <button data-m="kontakt">${ic('i-person')}Neuer Kontakt</button>
    <button data-m="projekt">${ic('i-ordner')}Neues Projekt</button>
    ${verbunden() ? `<button data-m="sync">${ic('i-wa')}Jetzt abgleichen</button>` : ''}
    <button data-m="einst">${ic('i-notiz')}Einstellungen</button>
  </div><p class="hinweis" style="margin-top:14px">klaudi ${APP_VERSION} · ${verbunden() ? 'Abgeglichen mit allen angemeldeten Geräten.' : 'Daten liegen nur auf diesem Gerät.'}</p>`);
  document.querySelectorAll('#blatt [data-m]').forEach(b => b.onclick = () => {
    const m = b.dataset.m;
    if (m === 'neu') erfassen({ kanal: 'wa' });
    if (m === 'foto') { erfassen({ kanal: 'foto' }); setTimeout(() => $('#f-fotos')?.click(), 50); }
    if (m === 'kontakt') kontaktFormular();
    if (m === 'projekt') projektFormular();
    if (m === 'sync') { blattZu(); synchronisieren(true); }
    if (m === 'einst') einstellungenBlatt();
  });
}

// ---------- KI-Modelle: Auswahl und Vergleich ----------
const kiDa = a => a === 'claude' ? (!verbunden() || S.einst.ki?.claude !== false) : verbunden() && !!S.einst.ki?.[a];
const STUFE = { stark: 'stark', mittel: 'mittel', guenstig: 'günstig' };
let kiLive = null; // vom Server: welche ChatGPT-/Kimi-Modelle es wirklich gibt
function modellOptionen(gewaehlt, { wieOben = false } = {}) {
  let h = wieOben ? `<option value="" ${!gewaehlt ? 'selected' : ''}>wie oben</option>` : '';
  const bekannt = new Set(MODELLE.map(m => m.id));
  for (const [a, an] of Object.entries(ANBIETER)) {
    const da = kiDa(a), live = kiLive?.[a]?.modelle;
    const liste = MODELLE.filter(m => m.anbieter === a).map(m => ({ ...m, fehlt: live && !live.includes(m.id) }))
      .concat((live || []).filter(id => !bekannt.has(id)).map(id => ({ id, name: modellName(id), weitere: true })));
    if (gewaehlt && anbieterVon(gewaehlt) === a && !liste.some(m => m.id === gewaehlt)) liste.push({ id: gewaehlt, name: modellName(gewaehlt) });
    h += `<optgroup label="${esc(an.name + ' (' + an.firma + ')' + (da ? '' : ' – Schlüssel fehlt'))}">` + liste.map(m => {
      const aus = !da || m.fehlt;
      return `<option value="${esc(m.id)}" ${m.id === gewaehlt ? 'selected' : ''} ${aus && m.id !== gewaehlt ? 'disabled' : ''}>${esc(m.name)}${m.stufe ? ' · ' + STUFE[m.stufe] : ''}${m.fehlt ? ' (nicht verfügbar)' : ''}${!da ? ' (Schlüssel fehlt)' : ''}</option>`;
    }).join('') + '</optgroup>';
  }
  return h;
}
function kiHinweis() {
  if (!verbunden()) return 'Ohne Server geht nur Claude. ChatGPT und Kimi laufen über den klaudi-Server.';
  const fehlt = Object.entries(ANBIETER).filter(([a]) => !kiDa(a)).map(([, an]) => `${an.name} (${an.secret})`);
  return 'Günstig für Routine: Haiku 5.5 kostet etwa ein Vierzigstel von Opus 5.5, Sonnet 5.5 die Hälfte.' + (fehlt.length ? ` Ausgegraut, weil auf dem Server kein Schlüssel hinterlegt ist: ${fehlt.join(', ')}.` : '');
}
async function kiModelleLaden() {
  try { kiLive = await worker('/api/ki/modelle'); } catch { return; }
  if (kiLive?.da) { const ki = kiLive.da; if (JSON.stringify(ki) !== JSON.stringify(S.einst.ki)) S.einst = await einstellungenSpeichern({ ...S.einst, ki }); }
  for (const sel of document.querySelectorAll('#e-modell, [data-aufgabe]')) { const v = sel.value; sel.innerHTML = modellOptionen(v, { wieOben: !!sel.dataset.aufgabe }); sel.value = v; }
  const h = $('#e-ki-hinweis'); if (h) h.textContent = kiHinweis() + Object.keys(ANBIETER).filter(a => kiLive[a]?.fehler).map(a => ` ${kiLive[a].fehler}`).join('');
}
function vergleichBlatt() {
  const frei = MODELLE.filter(m => kiDa(m.anbieter));
  const vor = [S.einst.modell || STANDARD_MODELL, ...frei.filter(m => m.anbieter !== anbieterVon(S.einst.modell || STANDARD_MODELL) && m.stufe !== 'guenstig').map(m => m.id)].filter((x, i, a) => a.indexOf(x) === i && frei.some(m => m.id === x)).slice(0, 3);
  blatt(kopfBlatt('KI vergleichen') + `
    <p class="hinweis">Dieselbe Frage geht an mehrere Modelle, mit deinen echten Daten. Es wird nichts gespeichert und nichts verschickt. Jede Antwort kostet ein paar Cent.</p>
    <label class="feld"><span>Frage an klaudi</span><textarea id="v-frage" style="min-height:80px">Was ist auf meinen Baustellen diese Woche offen, und wem muss ich noch antworten?</textarea></label>
    <div class="v-modelle">${frei.map(m => `<label class="schalter"><input type="checkbox" value="${esc(m.id)}" ${vor.includes(m.id) ? 'checked' : ''}><span>${esc(m.name)} · ${STUFE[m.stufe]}</span></label>`).join('')}</div>
    ${frei.length < MODELLE.length ? `<p class="hinweis">${esc(kiHinweis())}</p>` : ''}
    <div class="knoepfe"><button class="knopf ja" id="v-los">Fragen</button></div>
    <div id="v-ergebnis"></div>`);
  $('#v-los').onclick = async () => {
    const frage = $('#v-frage').value.trim(), modelle = [...document.querySelectorAll('.v-modelle input:checked')].map(x => x.value);
    if (!frage) return toast('Bitte eine Frage eingeben.');
    if (!modelle.length || modelle.length > 4) return toast('Bitte ein bis vier Modelle wählen.');
    const b = $('#v-los'), box = $('#v-ergebnis'); b.disabled = true; b.textContent = 'Frage …';
    box.innerHTML = modelle.map(m => `<div class="v-antwort"><b>${esc(modellName(m))}</b><p class="hinweis">denkt nach …</p></div>`).join('');
    const erg = await vergleichen(S.einst, daten(), frage, modelle);
    if (!$('#v-ergebnis')) return;
    box.innerHTML = erg.map(r => `<div class="v-antwort"><div class="kosten-zeile"><b>${esc(modellName(r.modell))}</b><small>${String(r.sek.toFixed(1)).replace('.', ',')} s</small></div>
      ${r.ok ? `<p>${esc(r.antwort)}</p>${r.quellen.length ? `<small>${r.quellen.length} Quelle${r.quellen.length === 1 ? '' : 'n'}: ${esc(r.quellen.map(q => q.beschreibung).join(' · '))}</small>` : ''}` : `<p class="hinweis warn">${esc(r.fehler)}</p>`}</div>`).join('')
      + '<p class="hinweis">Was es gekostet hat, steht in den Einstellungen unter Kosten, je Modell.</p>';
    b.disabled = false; b.textContent = 'Nochmal fragen';
  };
}

// „Nicht speichern“: ausgeschlossene Absender als aufklappbare Liste mit Suchfeld, alphabetisch
const sperrName = g => g.name || g.tel || g.email || '';
const sperrSchluessel = g => [g.name || '', g.tel || '', g.email || ''].join('|');
function sperrListeHtml(liste) {
  if (!liste.length) return '<p class="hinweis">Von niemandem ausgeschlossen. Über „Nicht speichern“ an einer Nachricht lässt sich ein Absender ausschließen.</p>';
  const sortiert = [...liste].sort((a, b) => sperrName(a).localeCompare(sperrName(b), 'de', { sensitivity: 'base', numeric: true }));
  return `<details class="sperr-wahl" id="e-sperr"><summary><span id="e-sperr-anz">${liste.length} Absender ausgeschlossen</span></summary>
    <div class="sperr-inhalt"><label class="suche">${ic('i-such')}<input id="e-sperr-such" type="search" placeholder="Absender suchen" autocomplete="off" enterkeyhint="search"></label>
    <div class="sperr-liste">${sortiert.map(g => `<div class="sperre" data-such="${esc([g.name, g.tel, g.email].filter(Boolean).join(' ').toLowerCase())}"><span><b>${esc(sperrName(g))}</b>${g.name && (g.tel || g.email) ? `<small>${esc(g.tel || g.email)}</small>` : ''}</span><button class="knopf klein" data-a="sperre-weg" data-k="${esc(sperrSchluessel(g))}">Wieder speichern</button></div>`).join('')}</div>
    <p class="hinweis" id="e-sperr-leer" hidden>Kein Absender passt zur Suche.</p></div></details>`;
}
function ausblListeHtml(liste) {
  if (!liste.length) return '<p class="hinweis">Niemand ausgeblendet. Über „Ändern“ an einer Nachricht oder „Auswählen“ lässt sich ein Absender ausblenden: Seine Nachrichten landen dann still im Projekt.</p>';
  const sortiert = [...liste].sort((a, b) => sperrName(a).localeCompare(sperrName(b), 'de', { sensitivity: 'base', numeric: true }));
  return `<details class="sperr-wahl" id="e-ausbl"><summary><span id="e-ausbl-anz">${liste.length} Absender ausgeblendet</span></summary><div class="sperr-inhalt"><div class="sperr-liste">
    ${sortiert.map(g => `<div class="sperre"><span><b>${esc(sperrName(g))}</b>${g.name && (g.tel || g.email) ? `<small>${esc(g.tel || g.email)}</small>` : ''}</span><button class="knopf klein" data-a="ausbl-weg" data-k="${esc(sperrSchluessel(g))}">Wieder zeigen</button></div>`).join('')}</div></div></details>`;
}
function sperrFiltern() {
  const q = ($('#e-sperr-such')?.value || '').trim().toLowerCase(), ziffern = q.replace(/\D/g, '').replace(/^0+/, ''); // 0170 … findet auch +49 170 …
  let n = 0;
  document.querySelectorAll('#e-sperr .sperre').forEach(z => { const t = z.dataset.such, passt = !q || t.includes(q) || (ziffern.length >= 3 && t.replace(/\D/g, '').includes(ziffern)); z.hidden = !passt; if (passt) n++; });
  const leer = $('#e-sperr-leer'); if (leer) leer.hidden = n > 0;
}

function einstellungenBlatt() {
  const e = S.einst;
  blatt(kopfBlatt('Einstellungen') + `
    <h3>Du</h3>
    <label class="feld"><span>Name</span><input id="e-name" value="${esc(e.name || '')}"></label>
    <label class="feld"><span>Firma</span><input id="e-firma" value="${esc(e.firma || '')}"></label>
    <label class="feld"><span>Ich bin</span><select id="e-rolle"><option value="planer" ${e.rolle !== 'handwerk' ? 'selected' : ''}>Bauträger / Planer / Bauleiter</option><option value="handwerk" ${e.rolle === 'handwerk' ? 'selected' : ''}>Handwerker</option></select></label>
    <label class="feld"><span>Gruß / Signatur</span><input id="e-sig" value="${esc(e.signatur || '')}" placeholder="z.B. Viele Grüße Max Muster"></label>
    <label class="feld"><span>Schreibstil für Entwürfe</span><textarea id="e-stil" style="min-height:160px">${esc(e.stil || STANDARD_STIL)}</textarea></label>
    <h3>Abläufe</h3>
    <label class="schalter"><input type="checkbox" id="e-abend" ${e.abendfrage?.an ? 'checked' : ''}><span>Abendfrage: täglich fragen, ob vom Tag noch etwas festzuhalten ist</span></label>
    <label class="feld"><span>Uhrzeit der Abendfrage</span><input id="e-abend-zeit" type="time" value="${esc(e.abendfrage?.uhrzeit || '18:30')}"></label>
    <h3>Vorlesen</h3>
    <label class="schalter"><input type="checkbox" id="e-vorlesen" ${e.vorlesenAuto !== false ? 'checked' : ''}><span>Antworten auf Fragen per Sprache automatisch vorlesen</span></label>
    <label class="feld"><span>Stimme (auf diesem Gerät)</span><select id="e-stimme">${e.stimmeServer && verbunden() ? `<option value="__server" ${e.stimme === '__server' ? 'selected' : ''}>Tanja (klaudi-Stimme)</option>` : ''}<option value="">Automatisch: beste deutsche Stimme</option></select></label>
    <label class="feld"><span>Tempo</span><input id="e-tempo" type="range" min="0.8" max="1.3" step="0.05" value="${e.tempo || 1}"></label>
    <div class="knoepfe"><button class="knopf" id="e-probe">${ic('i-laut')}Probe hören</button></div>
    <p class="hinweis" id="e-stimme-hinweis">${STIMM_TIPP}</p>
    ${verbunden() ? `<h3>Verbindungen</h3><div id="verb"><p class="hinweis">Lade den Stand vom Server …</p></div>` : ''}
    ${verbunden() ? `<h3>Kosten</h3><div id="kosten-kurz"><p class="hinweis">Lade die Kosten vom Server …</p></div><div class="knoepfe"><button class="knopf" id="e-kosten">Kosten im Detail</button></div>` : ''}
    <h3>Ausgeblendet</h3>
    ${ausblListeHtml(e.ausgeblendet || [])}
    <h3>Nicht speichern</h3>
    ${sperrListeHtml(e.gesperrt || [])}
    <h3>Konto</h3>
    ${verbunden() ? `<div class="hinweis">Angemeldet am Server ${esc(S.einst.server.replace(/^https:\/\//, ''))}. Alle Geräte mit diesem Passwort sehen dieselben Daten.${S.einst.syncZeit ? ' Zuletzt abgeglichen ' + zeitKurz(new Date(S.einst.syncZeit).toISOString()) + '.' : ''}</div>
    <div class="knoepfe"><button class="knopf" id="e-sync">Jetzt abgleichen</button><button class="knopf" id="e-abmelden">Abmelden</button></div>`
    : `<div class="hinweis warn">Nicht angemeldet. Daten liegen nur auf diesem Gerät.</div><div class="knoepfe"><button class="knopf ja" id="e-anmelden">Anmelden</button></div>`}
    <h3>KI</h3>
    ${verbunden() ? '' : `<label class="feld"><span>Anthropic API-Schlüssel (nur ohne Server nötig)</span><input id="e-key" type="password" value="${esc(e.apiKey || '')}" placeholder="sk-ant-…" autocomplete="off"></label>`}
    <label class="feld"><span>Modell für alles</span><select id="e-modell">${modellOptionen(e.modell || STANDARD_MODELL)}</select></label>
    <p class="hinweis" id="e-ki-hinweis">${esc(kiHinweis())}</p>
    <details class="ki-aufgaben" ${Object.values(e.modelle || {}).some(Boolean) ? 'open' : ''}><summary>Je Aufgabe ein anderes Modell</summary>
      <p class="hinweis">Spart Geld: ein günstiges Modell für Routine (z.B. Projektstand), ein starkes für Einordnen und Entwürfe.</p>
      ${Object.entries(AUFGABEN).map(([k, a]) => `<label class="feld"><span>${esc(a.name)}</span><select data-aufgabe="${k}">${modellOptionen(e.modelle?.[k] || '', { wieOben: true })}</select><small>${esc(a.text)}</small></label>`).join('')}
    </details>
    <label class="feld"><span>Gründlichkeit</span><select id="e-effort">${[['low', 'schnell'], ['medium', 'mittel'], ['high', 'gründlich']].map(([v, n]) => `<option value="${v}" ${(e.effort || 'low') === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <div class="knoepfe"><button class="knopf" id="e-test">KI testen</button>${verbunden() ? '<button class="knopf" id="e-vergleich">KI vergleichen</button>' : ''}</div>
    <div class="knoepfe fest"><button class="knopf ja" id="e-ok">Speichern</button></div>
    <h3>Daten</h3>
    <label class="feld"><span>Startpaket einfügen</span><textarea id="e-paket" style="min-height:70px" placeholder="Code aus dem Chat hier einfügen"></textarea></label>
    <div class="knoepfe"><button class="knopf" id="e-paket-ok">Startpaket laden</button></div>
    <div class="knoepfe"><button class="knopf" id="e-export">Backup sichern</button><label class="knopf">Backup laden<input id="e-import" type="file" accept="application/json,.json" hidden></label></div>
    <div class="knoepfe">${verbunden() ? '<button class="knopf" id="e-neuladen">Dieses Gerät neu laden</button>' : '<button class="knopf" id="e-demo">Beispieldaten</button><button class="knopf" id="e-loeschen" style="color:var(--o-tief)">Alles löschen</button>'}</div>
    <p class="hinweis" style="margin-top:12px">klaudi ${APP_VERSION}</p>`);
  const lies = () => ({ ...S.einst, name: $('#e-name').value.trim(), firma: $('#e-firma').value.trim(), rolle: $('#e-rolle').value, signatur: $('#e-sig').value.trim(), stil: $('#e-stil').value.trim() === STANDARD_STIL ? '' : $('#e-stil').value.trim(), apiKey: $('#e-key') ? $('#e-key').value.trim() : S.einst.apiKey, modell: $('#e-modell').value || STANDARD_MODELL, modelle: Object.fromEntries([...document.querySelectorAll('[data-aufgabe]')].filter(x => x.value).map(x => [x.dataset.aufgabe, x.value])), effort: $('#e-effort').value, vorlesenAuto: $('#e-vorlesen').checked, stimme: $('#e-stimme').value, tempo: Number($('#e-tempo').value) || 1, abendfrage: abendLesen() });
  // Stimmenliste: Tanja (wenn der Server sie anbietet), Automatisch, dann die Stimmen des Geräts
  let geraeteStimmen = null;
  const stimmenFuellen = () => {
    const sel = $('#e-stimme'); if (!sel || !geraeteStimmen) return;
    const liste = geraeteStimmen, gewaehlt = sel.dataset.geaendert ? sel.value : S.einst.stimme;
    const server = S.einst.stimmeServer && verbunden();
    sel.innerHTML = (server ? `<option value="${SERVER_STIMME}">Tanja (klaudi-Stimme)</option>` : '')
      + '<option value="">Automatisch: beste deutsche Stimme</option>' + liste.map(v => { const n = stimmName(v), gleich = liste.filter(x => stimmName(x) === n), nr = gleich.length > 1 ? ' ' + (gleich.indexOf(v) + 1) : '';
      return `<option value="${esc(v.voiceURI)}">${esc(n + nr)}</option>`; }).join('');
    sel.value = [...sel.options].some(o => o.value === gewaehlt) ? gewaehlt : '';
    sel.dataset.gefuellt = '1';
    const h = $('#e-stimme-hinweis'); if (!h) return;
    h.classList.remove('warn');
    if (server) h.textContent = 'Tanja ist die klaudi-Stimme vom Server und klingt am natürlichsten. Antwortet der Server nicht, liest die Stimme des Geräts vor.';
    else {
      h.textContent = (verbunden() && S.einst.stimmeServerFehlt ? 'Die klaudi-Stimme (Tanja) ist auf dem Server noch nicht eingerichtet. ' : '') + (!liste.length ? 'Auf diesem Gerät gibt es keine deutsche Stimme. ' : '') + STIMM_TIPP;
      if (liste.length && !liste.some(v => stimmQualitaet(v))) h.classList.add('warn');
    }
  };
  $('#e-stimme').onchange = e => { e.target.dataset.geaendert = '1'; };
  stimmenLaden().then(liste => { geraeteStimmen = liste; stimmenFuellen(); });
  // Beim Öffnen frisch beim Server nachfragen, ob die klaudi-Stimme da ist (ohne App-Neustart)
  if (verbunden()) faehigkeitenHolen({ still: true }).then(() => stimmenFuellen());
  if (verbunden()) verbindungenLaden();
  if (verbunden()) kostenKurzLaden();
  $('#e-sperr-such') && ($('#e-sperr-such').oninput = sperrFiltern);
  $('#e-kosten') && ($('#e-kosten').onclick = () => kostenBlatt());
  $('#e-probe').onclick = ev => vorlesenTaste(ev.currentTarget, 'Guten Morgen. Erika Elektro schreibt: Das Kabel im Erdgeschoss liegt, die Abnahme kann am Freitag um acht Uhr kommen.', { stimme: $('#e-stimme').value, tempo: $('#e-tempo').value, titel: 'Stimmprobe' });
  const abendLesen = () => { const an = $('#e-abend').checked, uhrzeit = $('#e-abend-zeit').value || '18:30', a = S.einst.abendfrage || {}; return { an, uhrzeit, seit: an && a.an && a.seit ? a.seit : isoTag(new Date()) }; };
  $('#e-ok').onclick = async () => { await einstSpeichern(lies()); toast('Gespeichert.'); blattZu(); render(); };
  $('#e-sync') && ($('#e-sync').onclick = () => { blattZu(); synchronisieren(true); });
  $('#e-abmelden') && ($('#e-abmelden').onclick = async () => { if (!confirm('Auf diesem Gerät abmelden? Die Daten bleiben auf dem Server.')) return; await synchronisieren(); fetch(S.einst.server + '/api/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + S.einst.token } }).catch(() => {}); S.einst = await einstellungenSpeichern({ ...S.einst, token: '' }); blattZu(); render(); anmeldeBlatt(); });
  $('#e-anmelden') && ($('#e-anmelden').onclick = () => anmeldeBlatt());
  $('#e-test').onclick = async () => {
    const b = $('#e-test'), e2 = lies(); b.disabled = true; b.textContent = 'Teste …';
    const modelle = [...new Set([e2.modell, ...Object.values(e2.modelle)])];
    const fehler = [];
    for (const m of modelle) { try { await schluesselTesten(e2, m); } catch (err) { fehler.push(`${modellName(m)}: ${fehlerText(err)}`); } }
    toast(fehler.length ? fehler.join(' · ') : (modelle.length > 1 ? 'Alle gewählten Modelle antworten.' : `${modellName(modelle[0])} antwortet.`), fehler.length ? 8000 : 3000);
    b.disabled = false; b.textContent = 'KI testen';
  };
  $('#e-vergleich') && ($('#e-vergleich').onclick = () => vergleichBlatt());
  if (verbunden()) kiModelleLaden();
  $('#e-paket-ok').onclick = async () => { await startpaketLaden($('#e-paket').value); };
  $('#e-export').onclick = async () => dateiTeilenOderLaden(`klaudi-backup-${isoTag(new Date())}.json`, JSON.stringify(await exportieren()), 'application/json');
  $('#e-import').onchange = async ev => {
    try { await importieren(JSON.parse(await ev.target.files[0].text())); await laden(); if (verbunden()) { await allesVormerken(Date.now()); synchronisieren(); } toast('Backup geladen.'); blattZu(); render(); } catch (err) { toast(err.message, 4000); }
  };
  $('#e-demo') && ($('#e-demo').onclick = async () => {
    const d = demoDaten();
    for (const s of Object.keys(d)) for (const o of d[s]) await speichern(s, o);
    toast('Beispieldaten geladen.'); blattZu(); S.ansicht = null; S.tab = 'home'; render();
    if (kiBereit()) for (const e of d.eingang) einordnen(S.eingang.find(x => x.id === e.id));
  });
  $('#e-neuladen') && ($('#e-neuladen').onclick = async () => {
    if (!confirm('Alle Daten auf diesem Gerät verwerfen und vom Server neu laden? Noch nicht abgeglichene Änderungen gehen verloren.')) return;
    await syncLauf?.catch(() => {}); // ein laufender Abgleich darf den Neustart-Stand nicht überschreiben
    for (const s of ['projekte', 'kontakte', 'eingang', 'termine', 'aufgaben', 'warteschlange']) await db.leere(s);
    S.einst = await einstellungenSpeichern({ ...S.einst, letzterSync: 0 });
    await laden(); blattZu(); S.ansicht = null; render(); synchronisieren(true);
  });
  $('#e-loeschen') && ($('#e-loeschen').onclick = async () => {
    if (!confirm('Wirklich alle Projekte, Kontakte, Nachrichten und Termine löschen? Einstellungen bleiben.')) return;
    for (const s of ['projekte', 'kontakte', 'eingang', 'termine', 'aufgaben']) await db.leere(s);
    await laden(); blattZu(); S.ansicht = null; render();
  });
}

// Startpaket: base64-kodiertes JSON (UTF-8) mit Einstellungen, Projekten, Kontakten
async function startpaketLaden(code) {
  try {
    const roh = code.trim().replace(/^klaudi:/, '').replace(/\s+/g, '');
    const json = new TextDecoder().decode(Uint8Array.from(atob(roh), c => c.charCodeAt(0)));
    const p = JSON.parse(json);
    if (p.einstellungen) await einstSpeichern({ ...S.einst, ...Object.fromEntries(Object.entries(p.einstellungen).filter(([k]) => !['apiKey', 'workerToken', 'token', 'server'].includes(k) || !S.einst[k])) });
    for (const s of ['projekte', 'kontakte', 'termine', 'aufgaben']) for (const o of p[s] || []) {
      const alt = S[s].find(x => x.id === o.id);
      await speichern(s, alt ? { ...o, ...alt, beteiligte: alt.beteiligte?.length ? alt.beteiligte : o.beteiligte } : o);
    }
    toast(`Startpaket geladen: ${(p.projekte || []).length} Projekte, ${(p.kontakte || []).length} Kontakte.`, 4000);
    blattZu(); S.ansicht = null; S.tab = 'home'; render();
    return true;
  } catch (err) {
    toast('Der Code ist unvollständig oder beschädigt.', 4000);
    return false;
  }
}

function anmeldeBlatt() {
  const server = S.einst.server || SERVER;
  blatt(`<h2>Bei klaudi anmelden</h2>
    <p>Mit deinem Passwort siehst du auf jedem Gerät dieselben Projekte, Kontakte und Nachrichten.</p>
    <label class="feld" ${SERVER ? 'hidden' : ''}><span>Server-Adresse</span><input id="a-server" value="${esc(server)}" placeholder="https://klaudi.<name>.workers.dev" autocapitalize="off" autocorrect="off"></label>
    <label class="feld"><span>Passwort</span><input id="a-pw" type="password" autocomplete="current-password"></label>
    <p id="a-fehler" class="hinweis warn" hidden></p>
    <div class="knoepfe"><button class="knopf ja" id="a-ok">Anmelden</button></div>
    <div class="knoepfe"><button class="knopf klein" id="a-lokal">Ohne Server nur auf diesem Gerät nutzen</button></div>
    <p class="hinweis" style="margin-top:12px">Tipp: In Safari auf Teilen → „Zum Home-Bildschirm“, dann startet klaudi wie eine App. Melde dich dann in der App an, Safari und App haben getrennte Speicher.</p>`);
  $('#a-ok').onclick = async () => {
    const b = $('#a-ok'); b.disabled = true; b.textContent = 'Melde an …';
    const srv = ($('#a-server').value.trim() || SERVER).replace(/\/$/, '');
    try {
      const d = await anmelden(srv, $('#a-pw').value, geraetName());
      S.einst = await einstellungenSpeichern({ ...S.einst, server: srv, token: d.token, claudeServer: d.claude, whatsapp: d.whatsapp, letzterSync: 0, syncDb: '', eingerichtet: true, nurLokal: false });
      await allesVormerken(); // was schon auf diesem Gerät liegt, kommt mit auf den Server
      blattZu();
      await synchronisieren(true);
      faehigkeitenHolen();
      if (!S.projekte.length) startpaketBlatt();
    } catch (err) {
      const f = $('#a-fehler'); f.hidden = false; f.textContent = err.message;
      b.disabled = false; b.textContent = 'Anmelden';
    }
  };
  $('#a-lokal').onclick = async () => { await einstellungenSpeichern({ ...S.einst, eingerichtet: true, nurLokal: true }); S.einst = await einstellungen(); blattZu(); einstellungenBlatt(); };
}

function startpaketBlatt() {
  blatt(kopfBlatt('Startpaket') + `<p>Noch keine Projekte. Füge dein Startpaket aus dem Chat ein, dann stehen Projekte, Kontakte und Termine sofort auf allen Geräten.</p>
    <label class="feld"><span>Startpaket</span><textarea id="sp-code" style="min-height:90px" placeholder="Code einfügen"></textarea></label>
    <div class="knoepfe"><button class="knopf ja" id="sp-ok">Laden</button></div>`);
  $('#sp-ok').onclick = () => startpaketLaden($('#sp-code').value);
}

function geraetName() {
  const ua = navigator.userAgent;
  return /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Mac/.test(ua) ? 'Mac' : /Android/.test(ua) ? 'Android' : 'Browser';
}

// ---------- Abgleich mit dem Server ----------
let syncTimer, syncLauf = null, syncNochmal = false;
function planeSync() { clearTimeout(syncTimer); syncTimer = setTimeout(() => synchronisieren(), 1500); }
async function anwenden(a) {
  if (a.s === 'einstellungen') {
    if (a.geloescht || !a.obj) return;
    S.einst = await einstellungenSpeichern(lokalBehalten(S.einst, a.obj));
    return;
  }
  if (a.geloescht) { await db.loesche(a.s, a.id); S[a.s] = S[a.s].filter(x => x.id !== a.id); return; }
  if (a.s === 'eingang' && !$('#blatt').hidden && $('#blatt').dataset.eingang === a.id && a.obj?.status === 'erledigt' && S.eingang.find(x => x.id === a.id)?.status !== 'erledigt') {
    setTimeout(() => { toast('Auf einem anderen Gerät schon erledigt.'); zeigeEingang(a.id); }, 0);
  }
  await db.speichere(a.s, a.obj);
  const i = S[a.s].findIndex(x => x.id === a.id);
  if (i >= 0) S[a.s][i] = a.obj; else S[a.s].push(a.obj);
}
async function synchronisieren(laut = false) {
  if (!verbunden()) return;
  if (syncLauf) {
    // Läuft schon ein Abgleich: still → danach einmal nachholen; sichtbar (Knopf, Anmeldung) → abwarten und dann selbst abgleichen,
    // damit der Aufrufer wirklich mit dem neuen Stand weitermacht
    if (!laut) { syncNochmal = true; return syncLauf; }
    await syncLauf.catch(() => {});
    return synchronisieren(true);
  }
  syncLauf = (async () => {
    try {
      const r = await abgleichen(S.einst, anwenden);
      S.einst = await einstellungenSpeichern({ ...S.einst, letzterSync: r.stand, syncDb: r.db, syncZeit: Date.now() });
      if (r.empfangen) await aufraeumen().catch(() => {});
      if (r.empfangen && $('#blatt').hidden) render(); else if (r.empfangen) { zeichneZahl(); }
      if (laut) toast(r.empfangen || r.hochgeladen ? `Abgeglichen (${r.hochgeladen} hoch, ${r.empfangen} runter).` : 'Alles aktuell.');
      await ausgehendeEinordnen().catch(() => {});
      await beantworteteSchliessen().catch(() => {});
      if (kiBereit() || S.eingang.some(e => e.vorab || (e.roh && ausgeblendet(e)))) neueNachrichtenEinordnen().catch(() => {});
    } catch (err) {
      if (err.abgemeldet) { S.einst = await einstellungenSpeichern({ ...S.einst, token: '' }); anmeldeBlatt(); }
      else if (laut) toast(err.message, 4000);
    }
  })();
  try { await syncLauf; } finally { syncLauf = null; }
  if (syncNochmal) { syncNochmal = false; planeSync(); }
}
setInterval(() => { if (document.visibilityState === 'visible') synchronisieren(); }, 30000);

// ---------- WhatsApp direkt: der Server legt Nachrichten als Eingang ab, ein Gerät ordnet sie ein ----------
async function worker(pfad, opt = {}) {
  const r = await fetch(S.einst.server + pfad, { ...opt, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (S.einst.token || ''), ...(opt.headers || {}) } });
  if (!r.ok) { const t = await r.text(); let f = ''; try { f = JSON.parse(t).fehler; } catch {} throw new Error(f || `Server ${r.status}: ${t}`); }
  return r.json();
}
const fremdGenommen = new Set();
// Vom Server schon ausgewertete Nachrichten (vorab) gehen sofort ohne KI; der Rest höchstens 2 gleichzeitig,
// damit nach ein paar Tagen ohne App nicht 50 Anfragen auf einmal losgehen (und ab der dritten scheitern).
const KI_PARALLEL = 2;
async function neueNachrichtenEinordnen() {
  const neu = S.eingang.filter(e => e.roh && e.richtung !== 'aus' && e.status === 'neu' && !S.laeuft.has(e.id) && (!fremdGenommen.has(e.id) || e.vorab))
    .sort((a, b) => (b.vorab ? 1 : 0) - (a.vorab ? 1 : 0) || b.zeit.localeCompare(a.zeit));
  if (!neu.length) return;
  const meine = []; let still = 0;
  for (const e of neu) {
    if (!(await nehmen(S.einst, e.id).catch(() => false))) { fremdGenommen.add(e.id); continue; }
    fremdGenommen.delete(e.id);
    if (gesperrt(e)) { await entfernen('eingang', e.id); continue; }
    e.roh = false;
    if (ausgeblendet(e)) { await stillAblegen(e); still++; continue; }
    await speichern('eingang', e);
    meine.push(e);
  }
  if (still && $('#blatt').hidden) render(); else if (still) zeichneZahl();
  if (meine.length) toast(`${meine.length} neue Nachricht${meine.length > 1 ? 'en' : ''}.`);
  const sofort = meine.filter(e => e.vorab && e.vorlage), mitKi = meine.filter(e => !(e.vorab && e.vorlage));
  for (const e of sofort) await einordnen(e);
  for (let i = 0; i < mitKi.length; i += KI_PARALLEL) await Promise.all(mitKi.slice(i, i + KI_PARALLEL).map(einordnen));
}
// Das iPhone startet die App vom Home-Bildschirm oft nicht neu, sondern holt sie nur nach vorn: dann auch die Serverfähigkeiten auffrischen
// Antippen sichtbar machen: auf dem iPhone ist :active nur einen Augenblick zu sehen, deshalb kurz .gedrueckt halten
document.addEventListener('pointerdown', ev => {
  const b = ev.target.closest?.('button, label.knopf'); if (!b || b.disabled) return;
  b.classList.add('gedrueckt');
  const los = () => { removeEventListener('pointerup', los); removeEventListener('pointercancel', los); setTimeout(() => b.classList.remove('gedrueckt'), 180); };
  addEventListener('pointerup', los); addEventListener('pointercancel', los);
}, { passive: true });
document.addEventListener('touchstart', () => {}, { passive: true }); // iOS: sonst greift :active nicht
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { synchronisieren(); faehigkeitenHolen(); } });
// Bleibt klaudi offen, werden vorbeigegangene Termine jede Minute durchgestrichen (ohne ein offenes Blatt oder die Suche zu stören)
setInterval(() => {
  if (document.visibilityState !== 'visible' || !$('#blatt').hidden || document.activeElement?.id === 'suche') return;
  const da = [...inhalt.querySelectorAll('.termin[data-id]')];
  if (da.some(b => b.classList.contains('vorbei') !== terminVorbei(S.termine.find(t => t.id === b.dataset.id)))) render();
}, 60e3);

// Selbst gesendete Nachrichten (vom Handy über WhatsApp, aus Gmail „Gesendet“): ohne Claude und ohne Rückfrage in den Verlauf.
// Kontakt über Nummer/Adresse, Projekt über das laufende Gespräch; was aus klaudi gesendet wurde, wird nicht doppelt geführt.
async function ausgehendeEinordnen() {
  const liste = S.eingang.filter(e => e.roh && e.richtung === 'aus').sort((a, b) => a.zeit.localeCompare(b.zeit));
  for (const e of liste) {
    if (gesperrt(e)) { await entfernen('eingang', e.id); continue; }
    const r = ausgehendZuordnung(e, daten());
    if (r.doppelt) { const p = S.eingang.find(x => x.id === r.doppelt); if (p) await entfernen('eingang', p.id); }
    e.kontaktId = r.kontaktId; e.projektId = r.projektId;
    if (r.bezug) e.bezug = r.bezug;
    if (kontakt(e.kontaktId)) e.von = kontakt(e.kontaktId).name;
    if (e.projektId) e.zugeordnet = new Date().toISOString();
    e.roh = false; e.status = 'erledigt'; e.gelesen = true;
    await speichern('eingang', e);
  }
  if (liste.length && $('#blatt').hidden) render();
}

// Nicht speichern: einmal fragen, ob nur diese Nachricht oder alles von diesem Absender
function nichtSpeichern(e) {
  const wer = kontakt(e.kontaktId)?.name || e.von || e.tel || e.email || 'diesem Absender';
  blatt(kopfBlatt('Nicht speichern') + `<p>Gilt das nur für diese Nachricht oder für alles von ${esc(wer)}?</p>
    <div class="antworten"><button class="knopf gross" id="ns-eine">Nur diese Nachricht</button><button class="knopf gross" id="ns-alle">Alles von ${esc(wer)}</button><button class="knopf gross" data-a="zu">Abbrechen</button></div>`);
  $('#ns-eine').onclick = async () => { await entfernen('eingang', e.id); blattZu(); render(); toast('Nicht gespeichert.'); };
  $('#ns-alle').onclick = async () => {
    const g = { name: e.von || '', tel: e.tel || kontakt(e.kontaktId)?.tel || '', email: e.email || kontakt(e.kontaktId)?.email || '', seit: new Date().toISOString() };
    await einstSpeichern({ ...S.einst, gesperrt: [...(S.einst.gesperrt || []), g] });
    for (const x of S.eingang.filter(x => x.status === 'nichtzugeordnet' && gesperrt(x))) await entfernen('eingang', x.id);
    if (S.eingang.includes(e)) await entfernen('eingang', e.id);
    blattZu(); render(); toast('Von diesem Absender speichert klaudi nichts mehr.');
  };
}

// Rückfrage per Sprache beantworten („Heizung“)
function rueckfrageSprechen(e) {
  const opts = (e.vorlage?.rueckfrage?.optionen || []).filter(o => projekt(o.projekt_id));
  blatt(kopfBlatt('Antwort sprechen') + `<p>${esc(e.vorlage?.rueckfrage?.frage || 'Zu welchem Projekt?')}</p><textarea id="rs-text" placeholder="z.B. ${esc(opts[0]?.text || 'Projektname')}"></textarea>
    <div class="knoepfe"><button class="knopf ja" id="rs-ok">Fertig</button></div>`, { beiSchliessen: () => { erkennung?.stop(); erkennung = null; } });
  erkennung = spracheStarten({ beiText: t => $('#rs-text').value = t, beiEnde: () => { erkennung = null; }, beiFehler: () => { erkennung = null; $('#rs-text')?.focus(); } });
  if (!erkennung) $('#rs-text').focus();
  $('#rs-ok').onclick = async () => {
    erkennung?.stop();
    const t = $('#rs-text').value.trim();
    const kand = [...opts.map(o => ({ id: o.projekt_id, felder: [o.text, projekt(o.projekt_id).name] })), ...S.projekte.filter(p => p.status !== 'abgeschlossen').map(p => ({ id: p.id, felder: projektFelder(p) }))];
    const treff = kand.find(x => treffer(t, x.felder)) || kand.find(x => t.split(/\s+/).some(w => w.length > 3 && treffer(w, x.felder)));
    if (/^(keins?|keine davon|nichts davon)/i.test(t)) { e.status = 'nichtzugeordnet'; await speichern('eingang', e); blattZu(); return render(); }
    if (!treff) return toast('Nicht verstanden. Tippe die Antwort an.');
    blattZu(); await rueckfrageAntwort(e, treff.id);
  };
}

// Kalender-Abo: klaudi-Termine erscheinen im iPhone-Kalender, ohne Doppelpflege
async function kalenderAbo() {
  if (!verbunden()) return toast('Dafür bitte am Server anmelden.');
  try {
    const { url } = await worker('/api/kalender');
    S.einst = await einstellungenSpeichern({ ...S.einst, kalenderAbo: true });
    blatt(kopfBlatt('iPhone-Kalender') + `<p>Tippe auf „Abonnieren“. Danach stehen alle Termine aus klaudi automatisch in deinem iPhone-Kalender und aktualisieren sich von selbst.</p>
      <div class="knoepfe"><a class="knopf ja" href="${esc(url.replace(/^https?:/, 'webcal:'))}">${ic('i-kal')}Abonnieren</a></div>
      <p class="hinweis">Der Link ist geheim und gehört nur dir. Erinnerungen zeigt das iPhone bei Abos nur, wenn unter Einstellungen → Kalender → Accounts → Abonnierte Kalender „Hinweise entfernen“ aus ist.</p>`);
  } catch (err) { toast(err.message, 5000); }
}

// ---------- Kosten: Verbrauch zählt der Server, bewertet wird mit den Preisen aus js/kosten.js ----------
const monatName = m => { const [j, mm] = String(m).split('-').map(Number); return new Date(j, mm - 1, 1).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' }); };
const kostenFehler = err => /Unbekannter Pfad/.test(err.message) ? 'Der Server ist noch nicht auf dem neuesten Stand. Nach dem nächsten Server-Update zählt er die Kosten mit.' : 'Kosten nicht abrufbar: ' + err.message;
const kostenBetrag = (eur, annahme) => eur === null || eur === undefined ? '' : (annahme ? 'ca. ' : '') + euro(eur);
function kostenListe(r, { genau = false } = {}) {
  let h = '';
  for (const d of r.dienste) {
    const annahme = d.quelle === 'geschätzt' || d.posten.some(p => p.annahme);
    h += `<div class="kosten-dienst"><div class="kosten-zeile"><b>${esc(d.name)}</b><b>${d.quelle === 'Pauschale' ? 'siehe Fixkosten' : kostenBetrag(d.eur, annahme)}</b></div>`;
    if (genau) h += `<p class="kosten-quelle">${esc(d.quelle === 'laut Twilio' ? 'Echte Abrechnung aus dem Twilio-Konto' : d.quelle === 'Pauschale' ? 'Kosten stecken in der Monatspauschale (unten bei Fixkosten)' : d.quelle === 'geschätzt' ? 'Geschätzt aus den gezählten Anrufen' : 'Von klaudi gezählt, mit Listenpreis bewertet')}</p>`
      + d.posten.map(p => `<div class="kosten-zeile klein"><span>${esc(p.text)}${p.menge ? `<small>${esc(p.menge)}</small>` : ''}</span><span>${kostenBetrag(p.eur, p.annahme)}</span></div>`).join('');
    h += '</div>';
  }
  if (r.fix.length) h += `<div class="kosten-dienst"><div class="kosten-zeile"><b>Fixkosten je Monat</b><b>${kostenBetrag(r.fixSumme, r.fix.some(f => f.annahme))}</b></div>`
    + (genau ? r.fix.map(f => `<div class="kosten-zeile klein"><span>${esc(f.name)}${f.annahme ? '<small>Annahme, bitte unten anpassen</small>' : ''}</span><span>${kostenBetrag(f.eur, f.annahme)}</span></div>`).join('') : '') + '</div>';
  h += `<div class="kosten-zeile summe"><b>Summe</b><b>${euro(r.summe)}</b></div>`;
  return h;
}
async function kostenKurzLaden() {
  let d; try { d = await worker('/api/kosten'); } catch (err) { const b = $('#kosten-kurz'); if (b) b.innerHTML = `<p class="hinweis warn">${esc(kostenFehler(err))}</p>`; return; }
  const box = $('#kosten-kurz'); if (!box) return;
  const r = kostenRechnen(d, S.einst.kosten);
  box.innerHTML = `<p class="hinweis">${esc(monatName(d.monat))}, bisher. „ca.“ heißt: geschätzt oder Preis angenommen.</p>` + kostenListe(r);
}
async function kostenBlatt(monat = '') {
  let d;
  try { d = await worker('/api/kosten' + (monat ? '?monat=' + encodeURIComponent(monat) : '')); } catch (err) { return toast(kostenFehler(err), 8000); }
  const r = kostenRechnen(d, S.einst.kosten), k = kostenEinstellungen(S.einst.kosten);
  const zahl = n => String(n).replace('.', ',');
  blatt(kopfBlatt('Kosten') + `
    <label class="feld"><span>Monat</span><select id="k-monat">${d.monate.map(m => `<option value="${m}" ${m === d.monat ? 'selected' : ''}>${esc(monatName(m))}</option>`).join('')}</select></label>
    ${kostenListe(r, { genau: true })}
    ${r.hinweise.map(h => `<p class="hinweis warn">${esc(h)}</p>`).join('')}
    <p class="hinweis">So entsteht die Übersicht: Der klaudi-Server schreibt bei jeder Nutzung mit, was verbraucht wurde (Claude-Tokens, Vorlese-Sekunden, Anrufe, abgeschriebene Aufnahmen) und rechnet es mit den Listenpreisen um. Twilio liefert die echte Abrechnung direkt. „ca.“ heißt: geschätzt oder Preis angenommen. Dollarpreise mit Kurs ${zahl(r.usdEur)}. Preise Stand ${PREISE_STAND}.${d.seit ? ` Gezählt wird seit ${esc(zeitKurz(new Date(d.seit).toISOString()))}.` : ' Bisher wurde noch nichts gezählt.'} Claude-Anfragen, die ein Gerät ohne Server direkt stellt, sind nicht dabei.</p>
    <div class="knoepfe"><button class="knopf" id="k-datei">Als Datei sichern</button></div>
    <h3>Preise anpassen</h3>
    <label class="feld"><span>Dollarkurs (1 US-Dollar in Euro)</span><input id="k-kurs" inputmode="decimal" value="${zahl(k.usdEur)}"></label>
    <label class="feld"><span>KugelAudio: Euro je Audiominute</span><input id="k-kugel" inputmode="decimal" value="${zahl(k.kugelEurMin)}"></label>
    <p class="hinweis">Fixkosten je Monat in Euro (Abos, Grundgebühren). Die Twilio-Nummer steht schon in der Twilio-Abrechnung.</p>
    <div id="k-fix">${k.fix.map(f => `<label class="feld"><span>${esc(f.name)}</span><input data-fix="${esc(f.id)}" data-name="${esc(f.name)}" inputmode="decimal" value="${zahl(f.eur)}"></label>`).join('')}</div>
    <div class="kosten-neu"><input id="k-neu-name" placeholder="Weitere Fixkosten, z.B. Domain"><input id="k-neu-eur" inputmode="decimal" placeholder="€/Monat"></div>
    <div class="knoepfe"><button class="knopf ja" id="k-ok">Preise speichern</button><button class="knopf" id="k-standard">Standardpreise</button></div>`);
  $('#k-monat').onchange = e => kostenBlatt(e.target.value);
  $('#k-datei').onclick = () => dateiTeilenOderLaden(`klaudi-kosten-${d.monat}.csv`, kostenCsv(d.monat, r), 'text/csv');
  const lies = v => { const n = Number(String(v).trim().replace(/\s/g, '').replace(',', '.')); return String(v).trim() !== '' && Number.isFinite(n) && n >= 0 ? n : null; };
  $('#k-ok').onclick = async () => {
    const kurs = lies($('#k-kurs').value), kugel = lies($('#k-kugel').value);
    if (kurs === null || kurs === 0 || kugel === null) return toast('Bitte Zahlen eintragen, z.B. 0,86.');
    const fix = [...document.querySelectorAll('#k-fix [data-fix]')].map(i => ({ id: i.dataset.fix, name: i.dataset.name, eur: lies(i.value) ?? 0 }))
      .filter(f => { const s = KOSTEN_STANDARD.fix.find(x => x.id === f.id); return !s || s.eur !== f.eur || (S.einst.kosten?.fix || []).some(x => x.id === f.id); });
    const neuName = $('#k-neu-name').value.trim(), neuEur = lies($('#k-neu-eur').value);
    if (neuName && neuEur !== null) fix.push({ id: 'f' + neueId().slice(-6), name: neuName.slice(0, 60), eur: neuEur });
    const alt = S.einst.kosten || {};
    await einstSpeichern({ ...S.einst, kosten: { usdEur: kurs === KOSTEN_STANDARD.usdEur && alt.usdEur === undefined ? undefined : kurs, kugelEurMin: kugel === KOSTEN_STANDARD.kugelEurMin && alt.kugelEurMin === undefined ? undefined : kugel, fix } });
    toast('Preise gespeichert.');
    kostenBlatt(d.monat);
  };
  $('#k-standard').onclick = async () => { if (!confirm('Alle eigenen Preise und Fixkosten zurücksetzen?')) return; await einstSpeichern({ ...S.einst, kosten: {} }); toast('Standardpreise gelten wieder.'); kostenBlatt(d.monat); };
}

// ---------- Verbindungen: Stand je Anbindung, Verbinden und Trennen ----------
const VERB = {
  kalender: { name: 'iPhone-Kalender', icon: 'i-kal', zweck: 'Termine aus klaudi im iPhone-Kalender, mit Erinnerung und Abendfrage.', verbinden: 'kal-abo',
    trennen: 'Der Abo-Link wird ungültig. Das Abo bitte auch auf dem iPhone löschen: Einstellungen → Apps → Kalender → Kalender-Accounts → Abonnierte Kalender.' },
  gmail: { name: 'Gmail', icon: 'i-mail', zweck: 'Neue Mails kommen von selbst in klaudi, Mailbox-Aufnahmen per Mail werden abgeschrieben.', verbinden: 'gmail',
    trennen: 'klaudi nimmt keine Mails mehr an, das Skript schaltet sich beim nächsten Lauf selbst ab.' },
  unipile: { name: 'WhatsApp über Unipile', icon: 'i-wa', zweck: 'WhatsApp-Nachrichten kommen von selbst in klaudi, Antworten gehen im selben Chat raus.', verbinden: 'unipile',
    trennen: 'klaudi empfängt und sendet nicht mehr über Unipile. Das WhatsApp-Konto bleibt bei Unipile verknüpft, das Abo kündigst du im Unipile-Dashboard.' },
  twilio: { name: 'Mailbox über Twilio', icon: 'i-tel', zweck: 'Anrufer sprechen auf die klaudi-Mailbox, die Aufnahme wird abgeschrieben.', verbinden: 'twilio-verbinden',
    trennen: 'Anrufer hören dann „Diese Mailbox ist derzeit nicht aktiv“. Die Rufumleitung am iPhone bitte auch ausschalten.' },
};
let verbStand = null;
async function verbindungenLaden() {
  try { verbStand = await worker('/api/verbindungen'); } catch (err) { const v = $('#verb'); if (v) v.innerHTML = `<p class="hinweis warn">Stand nicht abrufbar: ${esc(err.message)}</p>`; return; }
  verbZeichnen();
}
function verbZeichnen() {
  const box = $('#verb'); if (!box || !verbStand) return;
  const wann = z => z ? zeitKurz(new Date(z).toISOString()) : '';
  const zeile = (art, an, text, knoepfe, warn = '') => `<div class="verb" data-art="${art}">
    <div class="verb-kopf">${ic(VERB[art].icon)}<b>${VERB[art].name}</b><span class="verb-stand ${an ? 'an' : ''}">${an ? 'Verbunden' : 'Nicht verbunden'}</span></div>
    <p class="verb-text">${esc(text)}</p>${warn ? `<p class="hinweis warn">${esc(warn)}</p>` : ''}
    ${knoepfe ? `<div class="knoepfe">${knoepfe}</div>` : ''}</div>`;
  const kn = (a, t, art) => `<button class="knopf klein" data-a="${a}"${art ? ` data-art="${art}"` : ''}>${t}</button>`;
  const { kalender: k, gmail: g, unipile: u, twilio: tw } = verbStand;
  let h = '';
  h += zeile('kalender', k.an, k.an ? (k.zuletzt ? `Zuletzt vom iPhone abgerufen: ${wann(k.zuletzt)}.` : 'Noch nicht vom iPhone abgerufen. Abo-Link öffnen und „Abonnieren“ tippen.') : VERB.kalender.zweck,
    k.an ? kn('kal-abo', 'Abo-Link') + kn('verb-trennen', 'Trennen', 'kalender') : kn('kal-abo', 'Verbinden'));
  h += zeile('gmail', g.an, g.an ? (g.zuletzt ? `Skript hat sich zuletzt gemeldet: ${wann(g.zuletzt)}.` : 'Das Skript hat sich noch nicht gemeldet.') : VERB.gmail.zweck,
    g.an ? kn('gmail', 'Skript') + kn('verb-trennen', 'Trennen', 'gmail') : kn('gmail', 'Verbinden'),
    g.skriptAlt ? 'Es gibt eine neue Fassung des Skripts: Sie lässt Versand- und Buchungsbenachrichtigungen weg und holt Verteiler-Mails (Gmail „Foren“) von bekannten Absendern. Bitte über „Skript“ einmal neu einfügen und „einrichten“ ausführen.' : '');
  h += zeile('unipile', u.an && !u.fehler, !u.eingerichtet ? 'Auf dem Server nicht eingerichtet (UNIPILE_KEY, UNIPILE_ACCOUNT_ID).' : u.an ? (u.zuletzt ? `Letzte Nachricht über Unipile: ${wann(u.zuletzt)}.` : 'Noch keine Nachricht über Unipile.') : VERB.unipile.zweck,
    !u.eingerichtet ? '' : u.an ? kn('verb-trennen', 'Trennen', 'unipile') : kn('unipile', 'Verbinden'),
    u.an && u.fehler ? `Unipile nimmt gerade nichts an („${u.fehler}“). Meist ist das Abo abgelaufen: im Unipile-Dashboard prüfen. Danach holt klaudi Verpasstes von selbst nach.`
      : u.an && u.nachholen ? 'Verpasste WhatsApp-Nachrichten werden gerade nachgeholt (alle 5 Minuten ein Teil).' : '');
  const nr = tw.nummern, unsere = (nr || []).filter(n => n.klaudi).map(n => n.nummer);
  const twText = !tw.eingerichtet ? 'Auf dem Server nicht eingerichtet (TWILIO_SID, TWILIO_TOKEN).' : !tw.an ? VERB.twilio.zweck
    : nr && !nr.length ? 'Bei Twilio ist noch keine Nummer gekauft.' : nr && !unsere.length ? `Nummer ${nr.map(n => n.nummer).join(', ')} leitet noch nicht an klaudi.`
    : (unsere.length ? `Nummer ${unsere.join(', ')}. ` : '') + (tw.zuletzt ? `Letzter Anruf: ${wann(tw.zuletzt)}.` : 'Noch kein Anruf.');
  h += zeile('twilio', tw.an && (!nr || unsere.length > 0), twText,
    !tw.eingerichtet ? '' : tw.an ? (nr && nr.length && !unsere.length ? kn('twilio-verbinden', 'Nummer verbinden') : '') + kn('verb-trennen', 'Trennen', 'twilio') : kn('twilio-verbinden', 'Verbinden'));
  box.innerHTML = h;
}
async function verbTrennen(art) {
  const v = VERB[art]; if (!v) return;
  if (!confirm(`${v.name} trennen?\n\n${v.trennen}`)) return;
  try {
    const d = await worker('/api/trennen', { method: 'POST', body: JSON.stringify({ art }) });
    verbStand = d.verbindungen; verbZeichnen();
    if (art === 'kalender') S.einst = await einstellungenSpeichern({ ...S.einst, kalenderAbo: false });
    toast(`${v.name} getrennt.${d.warnung ? ' ' + d.warnung : ''}`, d.warnung ? 10000 : 4000);
  } catch (err) { toast(err.message, 8000); }
}
async function twilioVerbinden() {
  try {
    const d = await worker('/api/twilio', { method: 'POST', body: '{}' });
    verbStand = d.verbindungen; verbZeichnen();
    toast(d.hinweis || 'Mailbox ist verbunden.', d.hinweis ? 12000 : 4000);
  } catch (err) { toast(err.message, 8000); }
}

// Gmail verbinden: fertiges Apps-Script, läuft im eigenen Google-Konto
async function gmailVerbinden() {
  if (!verbunden()) return toast('Dafür bitte am Server anmelden.');
  try {
    const { skript } = await worker('/api/mailskript');
    blatt(kopfBlatt('Gmail verbinden') + `<p>So kommen neue Mails von selbst in klaudi. Am besten am Computer, dauert etwa zwei Minuten:</p>
      <p>1. Unten „Skript kopieren“ tippen.<br>2. <a href="https://script.google.com/home/projects/create" target="_blank" rel="noopener">script.google.com</a> öffnen (mit deinem Gmail-Konto), neues Projekt, alles im Editor ersetzen durch das Skript, speichern.<br>3. Oben die Funktion „einrichten“ wählen und „Ausführen“ tippen. Google fragt nach Zugriff auf Gmail: „Erweitert“ und „Zu klaudi wechseln (unsicher)“ wählen, dann „Zulassen“. Das Skript gehört dir, Google hat es nur nicht geprüft.</p>
      <p>Danach schaut es alle 5 Minuten nach neuen und gesendeten Mails. Werbung und soziale Netzwerke bleiben draußen.</p>
      <textarea id="gm-skript" class="entwurf" readonly style="min-height:140px;font-size:.75em">${esc(skript)}</textarea>
      <div class="knoepfe"><button class="knopf ja" id="gm-kopieren">Skript kopieren</button></div>
      <p class="hinweis">Der Link im Skript ist geheim. Wer ihn kennt, kann dir Nachrichten in klaudi legen, aber nichts lesen.</p>`);
    $('#gm-kopieren').onclick = async () => {
      try { await navigator.clipboard.writeText(skript); toast('Kopiert.'); }
      catch { const t = $('#gm-skript'); t.select(); document.execCommand('copy'); toast('Kopiert.'); }
    };
  } catch (err) { toast(err.message, 5000); }
}

// ---------- Ereignisse ----------
document.querySelectorAll('.tab').forEach(b => b.onclick = () => { S.tab = b.dataset.tab; S.ansicht = null; S.suche = ''; render(); inhalt.scrollTop = 0; });
$('#f-sprechen').onclick = () => sprechModus();
$('#f-mehr').onclick = mehrMenue;

document.addEventListener('click', async ev => {
  const b = ev.target.closest('[data-a]'); if (!b) return;
  const a = b.dataset.a, id = b.dataset.id;
  const blattE = () => S.eingang.find(x => x.id === $('#blatt').dataset.eingang);
  switch (a) {
    case 'zu': blattZu(); break;
    case 'eingang': zeigeEingang(id); break;
    case 'n-mehr': { const k = b.previousElementSibling, auf = k.classList.toggle('gekappt'); b.textContent = auf ? 'Ganze Nachricht zeigen' : 'Weniger zeigen'; if (auf) k.scrollIntoView({ block: 'nearest' }); break; }
    case 'schnell': schnellBestaetigen(id); break;
    case 'projekt': S.ansicht = { typ: 'projekt', id }; blattZu(); render(); inhalt.scrollTop = 0; break;
    case 'kontakt': S.ansicht = { typ: 'kontakt', id, von: S.ansicht?.typ === 'projekt' ? 'projekt' : '', zurueckZu: S.ansicht }; blattZu(); render(); inhalt.scrollTop = 0; break;
    case 'zurueck': S.ansicht = S.ansicht?.zurueckZu || null; render(); break;

    case 'neues-projekt': projektFormular(); break;
    case 'projekt-bearbeiten': projektFormular(projekt(id)); break;
    case 'kontakt-neu': kontaktFormular(); break;
    case 'kontakt-bearbeiten': kontaktFormular(kontakt(id)); break;
    case 'beteiligt-neu': beteiligteWaehlen(id); break;
    case 'termin-neu': terminFormular({ projektId: b.dataset.projekt || '' }); break;
    case 'termin': terminFormular(S.termine.find(t => t.id === id)); break;
    case 'aufgabe-neu': aufgabeFormular(b.dataset.projekt); break;
    case 'aufgabe': aufgabeBlatt(id); break;
    case 'projekt-aufgaben': projektAufgabenBlatt(id); break;
    case 'stand-punkt': standPunktBlatt(id, b.dataset.p); break;
    case 'stand-neu': standPunktBlatt(id, ''); break;
    case 'tag': S.tagAuswahl = b.dataset.d; render(); break;
    case 'heute': S.tagAuswahl = isoTag(new Date()); render(); break;
    case 'woche': { const d = new Date(S.tagAuswahl + 'T12:00:00'); d.setDate(d.getDate() + +b.dataset.d); S.tagAuswahl = isoTag(d); render(); break; }
    case 'tag-ics': kalenderExport(S.termine.filter(t => t.datum === S.tagAuswahl)); break;
    case 'neu-ordnen': { const e = S.eingang.find(x => x.id === id); await zuordnungAnwenden(e); e.vorlage = null; einordnen(e); zeigeEingang(id); break; }
    case 'vorlesen': {
      ev.stopPropagation();
      const e = S.eingang.find(x => x.id === id); if (!e) break;
      vorlesenTaste(b, nachrichtText(e, daten()), { titel: nachrichtTitel(e) }); break;
    }
    case 'rf-wahl': { const e = S.eingang.find(x => x.id === id); blattZu(); await rueckfrageAntwort(e, b.dataset.p); break; }
    case 'rf-keine': { const e = S.eingang.find(x => x.id === id); e.status = 'nichtzugeordnet'; await speichern('eingang', e); blattZu(); render(); break; }
    case 'rf-sprechen': rueckfrageSprechen(S.eingang.find(x => x.id === id)); break;
    case 'nz-liste': S.ansicht = { typ: 'nz', zurueckZu: S.ansicht?.typ === 'pruefen' ? S.ansicht : null }; render(); inhalt.scrollTop = 0; break;
    case 'pruefen-auf': S.ansicht = { typ: 'pruefen' }; render(); inhalt.scrollTop = 0; break;
    case 'tab': S.tab = b.dataset.tab; S.ansicht = null; S.suche = ''; render(); inhalt.scrollTop = 0; break;
    case 'rueckruf-ok': { const e = S.eingang.find(x => x.id === id); if (!e) break;
      await mitRueckgaengig([id], async () => { await speichern('eingang', { ...e, zurueckgerufen: new Date().toISOString() }); }, 'Erledigt: ' + (kontakt(e.kontaktId)?.name || e.von || e.tel || 'Anruf')); break; }
    case 'nz-neu': {
      const e = S.eingang.find(x => x.id === id);
      const name = e.vorlage?.neues_projekt?.name || prompt('Name des neuen Projekts', '');
      if (!name) break;
      const p = await speichern('projekte', { id: neueId('p'), name, adresse: e.vorlage?.neues_projekt?.adresse || '', status: 'läuft', beteiligte: [], vermerke: [], erstellt: new Date().toISOString() });
      await rueckfrageAntwort(e, p.id); break;
    }
    case 'nz-weg': nichtSpeichern(S.eingang.find(x => x.id === id)); break;
    case 'archiv': S.archivAuf = !S.archivAuf; render(); break;
    case 'heute-alle': S.heuteAlle[b.dataset.tab] = !S.heuteAlle[b.dataset.tab]; render(); break;
    case 'liste-klapp': S.listeAuf[b.dataset.tab] = b.dataset.auf !== '1'; render(); break;
    case 'sperre-weg': {
      // Nur die eine Zeile entfernen: Liste bleibt offen, Suche und ungespeicherte Eingaben im Blatt bleiben erhalten
      const g = (S.einst.gesperrt || []).filter(x => sperrSchluessel(x) !== b.dataset.k);
      await einstSpeichern({ ...S.einst, gesperrt: g });
      const box = $('#e-sperr');
      if (box && g.length) { b.closest('.sperre').remove(); $('#e-sperr-anz').textContent = `${g.length} Absender ausgeschlossen`; sperrFiltern(); }
      else if (box) box.outerHTML = sperrListeHtml(g);
      toast('Wird wieder gespeichert.'); break;
    }
    case 'ausbl-weg': {
      const g = (S.einst.ausgeblendet || []).filter(x => sperrSchluessel(x) !== b.dataset.k);
      await einstSpeichern({ ...S.einst, ausgeblendet: g });
      const box = $('#e-ausbl');
      if (box && g.length) { b.closest('.sperre').remove(); $('#e-ausbl-anz').textContent = `${g.length} Absender ausgeblendet`; } else if (box) box.outerHTML = ausblListeHtml(g);
      toast('Kommt wieder unter „Prüfen“.'); break;
    }
    case 'gmail': gmailVerbinden(); break;
    case 'unipile': try { const d = await worker('/api/unipile', { method: 'POST', body: '{}' }); toast(d.neu ? 'Unipile ist verbunden. Neue WhatsApp-Nachrichten kommen jetzt von selbst.' : 'Unipile war schon verbunden.', 4000); if ($('#verb')) verbindungenLaden(); } catch (err) { toast(err.message, 12000); } break;
    case 'verb-trennen': verbTrennen(b.dataset.art); break;
    case 'twilio-verbinden': twilioVerbinden(); break;
    case 'abend-ja': await einstSpeichern({ ...S.einst, abendfrageTag: isoTag(new Date()) }); render(); sprechModus(); break;
    case 'abend-nein': await einstSpeichern({ ...S.einst, abendfrageTag: isoTag(new Date()) }); render(); break;
    case 'kal-abo': kalenderAbo(); break;
    case 'g-ablegen': await mehrereAblegen(b.dataset.ids.split(',')); break;
    case 'info-durchsehen': { const info = offen().filter(nurInfo).map(e => e.id); S.auswahl = { ids: new Set(info), nur: info }; render(); inhalt.scrollTop = 0; break; }
    case 'auswahl-start': S.auswahl = { ids: new Set(), nur: null }; render(); inhalt.scrollTop = 0; break;
    case 'auswahl-ende': S.auswahl = null; render(); break;
    case 'auswahl-tog': { const a = S.auswahl.ids; a.has(id) ? a.delete(id) : a.add(id); const st = inhalt.scrollTop; render(); inhalt.scrollTop = st; break; }
    case 'auswahl-alle': {
      const liste = S.auswahl.nur || offen().map(e => e.id), alle = liste.every(x => S.auswahl.ids.has(x));
      S.auswahl.ids = new Set(alle ? [] : liste); const st = inhalt.scrollTop; render(); inhalt.scrollTop = st; break;
    }
    case 'ausw-ablegen': { const ids = [...S.auswahl.ids]; S.auswahl = null; await mehrereAblegen(ids); break; }
    case 'ausw-loeschen': {
      const ids = [...S.auswahl.ids]; S.auswahl = null;
      await mitRueckgaengig(ids, async () => { for (const x of ids) await entfernen('eingang', x); }, ids.length === 1 ? 'Gelöscht.' : `${ids.length} Nachrichten gelöscht.`); break;
    }
    case 'ausw-ausblenden': {
      const liste = [...S.auswahl.ids].map(x => S.eingang.find(e => e.id === x)).filter(Boolean); S.auswahl = null;
      const betroffen = () => S.eingang.filter(x => x.richtung !== 'aus' && [...OFFEN, 'nichtzugeordnet'].includes(x.status) && liste.some(e => istGesperrt(x, [absenderEintrag(e)]))).map(x => x.id);
      await mitRueckgaengig(betroffen(), () => absenderAusblenden(liste), 'Ausgeblendet. Ihre Nachrichten landen still im Projekt.'); break;
    }
    case 'erledigen': {
      const e = S.eingang.find(x => x.id === id); const schon = ['erledigt', 'abgelegt'].includes(e.status);
      if (schon) { await allesUebernehmen(e); blattZu(); render(); break; }
      await mitRueckgaengig([e.id], () => allesUebernehmen(e), projekt($('#z-projekt')?.value) ? 'Abgelegt in ' + projekt($('#z-projekt').value).name + '.' : 'Abgelegt.');
      blattZu(); render(); break;
    }
    case 'zuord-auf': { const z = $('#z-bereich'); z.hidden = !z.hidden; b.setAttribute('aria-expanded', !z.hidden); if (!z.hidden) z.scrollIntoView({ block: 'nearest' }); break; }
    case 'absender-ausblenden': {
      const e = S.eingang.find(x => x.id === id); blattZu();
      const betroffen = S.eingang.filter(x => x.richtung !== 'aus' && [...OFFEN, 'nichtzugeordnet'].includes(x.status) && istGesperrt(x, [absenderEintrag(e)])).map(x => x.id);
      await mitRueckgaengig(betroffen, () => absenderAusblenden([e]), 'Ausgeblendet. Ihre Nachrichten landen still im Projekt.'); break;
    }
    case 'kd-ok': {
      const e = blattE(); const r = await kontaktDatumSpeichern(e, b.dataset.art, b.dataset.wert);
      render(); zeigeEingang(e.id);
      toast(`Bei ${r?.name || 'Kontakt'} gespeichert.` + (r?.erledigt ? ' Aufgabe abgehakt.' : ''));
      break;
    }
    case 've-ok': { const e = blattE(); await aufgabeErledigtUebernehmen(e, Number(b.dataset.i)); zeigeEingang(e.id); render(); toast('Abgehakt.'); break; }
    case 'doppelte': doppelteBlatt(); break;
    case 'doppelt-ja': { const x = $('#blatt').doppelte?.[Number(b.dataset.i)]; if (!x) break; const [ziel, quelle] = zielVonPaar(x.a, x.b); await zusammenfuehren(ziel, quelle); doppelteBlatt('Zusammengeführt.'); break; }
    case 'doppelt-nein': { const x = $('#blatt').doppelte?.[Number(b.dataset.i)]; if (!x) break; await einstSpeichern({ ...S.einst, nichtDoppelt: [...(S.einst.nichtDoppelt || []), [x.a.id, x.b.id].sort().join('|')] }); doppelteBlatt(); break; }
    case 'zk-wahl': $('#z-kontakt').value = id; absenderZeichnen(blattE()); break;
    case 'zk-neu': $('#z-kontakt').value = '__neu'; absenderZeichnen(blattE()); $('#z-nk-name')?.focus(); break;
    case 'zk-aendern': $('#z-kontakt').value = ''; absenderZeichnen(blattE()); break;
    case 'eingang-loeschen': if (confirm('Diesen Eingang löschen?')) { await entfernen('eingang', id); blattZu(); render(); } break;
    case 'ew-bearbeiten': {
      const e = blattE(), i = +b.dataset.i, el = $('#ew-' + i);
      if (el.tagName === 'TEXTAREA') { e.vorlage.entwuerfe[i].text = el.value; await speichern('eingang', e); zeigeEingang(e.id); break; }
      const ta = document.createElement('textarea'); ta.className = 'entwurf'; ta.id = 'ew-' + i; ta.value = e.vorlage.entwuerfe[i].text;
      el.replaceWith(ta); ta.focus(); b.textContent = 'Fertig';
      ta.oninput = () => { e.vorlage.entwuerfe[i].text = ta.value; speichern('eingang', e); };
      break;
    }
    case 'ew-sprechen': korrigieren(blattE(), +b.dataset.i); break;
    case 'ew-senden': {
      const e = blattE(), i = +b.dataset.i, el = $('#ew-' + i);
      if (el?.tagName === 'TEXTAREA') e.vorlage.entwuerfe[i].text = el.value;
      await entwurfSenden(e, i); render();
      // Alles raus und abgelegt: Blatt zu (bei Direktversand steht „Gesendet.“ schon im Hinweis)
      if (e.status === 'erledigt') { blattZu(); if (!/Gesendet/.test($('#toast').textContent) || $('#toast').hidden) toast(projekt(e.projektId) ? 'Abgelegt in ' + projekt(e.projektId).name + '.' : 'Abgelegt.'); }
      else if (!$('#blatt').hidden) zeigeEingang(e.id);
      break;
    }
    case 'vt-ok': { const e = blattE(); await zuordnungAnwenden(e); await terminUebernehmen(e, +b.dataset.i); toast('Termin übernommen.'); render(); zeigeEingang(e.id); break; }
    case 'vt-ics': {
      const e = blattE(), t = e.vorlage.termine[+b.dataset.i];
      kalenderExport([{ id: e.id + '_' + b.dataset.i, projektId: e.projektId, titel: t.titel, datum: t.datum, uhrzeit: t.uhrzeit, dauerMin: t.dauer_min, notiz: t.notiz }]);
      break;
    }
  }
});

// Entwurf per Sprache/Text korrigieren („Donnerstag lieber um 9“).
// Ein Knopf: Mikrofon zum Beenden antippen → Änderung wird sofort übernommen. Getippt → „Übernehmen“.
function korrigieren(e, i) {
  const x = e.vorlage.entwuerfe[i];
  const zurueck = () => zeigeEingang(e.id);
  blatt(kopfBlatt('Korrektur') + `<div class="entwurf">${esc(x.text)}</div>
    <button class="mikgross" id="k-mik" aria-label="Aufnahme">${ic('i-mic')}</button>
    <p id="k-hinweis" class="hinweis" hidden></p>
    <label class="feld"><span>Was soll anders sein?</span><textarea id="k-text" style="min-height:70px" placeholder="z.B. Donnerstag lieber um 9"></textarea></label>
    <div class="knoepfe"><button class="knopf" id="k-ab">Abbrechen</button><button class="knopf ja" id="k-ok">Übernehmen</button></div>`, { beiSchliessen: () => { erkennung?.stop(); erkennung = null; } });
  const mik = $('#k-mik'), feld = $('#k-text'), hinweis = $('#k-hinweis');
  const zeige = t => { hinweis.hidden = !t; hinweis.textContent = t || ''; };
  let laeuftUebernahme = false, nachStopp = false, notfall = null;
  // Aufnahme beenden, ohne dass danach noch Text oder ein Ende-Ereignis ankommt
  const anhalten = () => { if (!erkennung) return; const r = erkennung; erkennung = null; r.onresult = null; r.onend = null; r.onerror = null; try { r.stop(); } catch {} mik.classList.remove('laeuft'); };
  const uebernehmen = async () => {
    if (laeuftUebernahme) return;
    clearTimeout(notfall); nachStopp = false;
    const anw = feld.value.trim(); if (!anw) return zurueck();
    if (!kiBereit()) { toast('Für Korrekturen bitte am Server anmelden.'); return; }
    laeuftUebernahme = true;
    anhalten();
    mik.classList.remove('laeuft'); mik.disabled = true; feld.disabled = true; zeige('Entwurf wird geändert …');
    $('#k-ok').disabled = true; $('#k-ok').innerHTML = '<span class="denkt" style="padding:0"><i></i></span>';
    try { x.text = await ueberarbeiten(S.einst, daten(), x, anw, e); x.korrekturen = [...(x.korrekturen || []), anw]; await speichern('eingang', e); toast('Entwurf geändert.'); }
    catch (err) { toast(fehlerText(err), 5000); }
    zurueck();
  };
  const ohneSprache = t => { zeige(t); feld.focus(); };
  const los = () => {
    if (laeuftUebernahme) return;
    // Zweites Antippen: Aufnahme beenden und das Gesprochene direkt übernehmen
    if (erkennung) {
      nachStopp = true; zeige('Wird übernommen …');
      try { erkennung.stop(); } catch {}
      // Falls das Gerät das Ende nicht meldet: trotzdem übernehmen
      notfall = setTimeout(uebernehmen, 1500);
      return;
    }
    erkennung = spracheStarten({
      beiText: t => { feld.value = t; },
      beiEnde: () => {
        erkennung = null; mik.classList.remove('laeuft');
        if (nachStopp) uebernehmen();
        else if (!laeuftUebernahme) zeige(feld.value.trim() ? 'Aufnahme beendet. Mikrofon antippen zum Weitersprechen oder „Übernehmen“.' : '');
      },
      beiFehler: () => { erkennung = null; mik.classList.remove('laeuft'); if (nachStopp) return uebernehmen(); ohneSprache('Nutze das Mikrofon der iPhone-Tastatur.'); },
    });
    if (erkennung) { mik.classList.add('laeuft'); zeige('Sprich deine Änderung. Zum Beenden Mikrofon antippen, dann wird sie sofort übernommen.'); }
    else ohneSprache('Nutze das Mikrofon der iPhone-Tastatur.');
  };
  mik.onclick = los; los();
  // Wer ins Feld tippt, schreibt selbst: Aufnahme anhalten, ohne zu übernehmen
  feld.addEventListener('focus', () => { if (erkennung && !nachStopp) { anhalten(); zeige(''); } });
  $('#k-ab').onclick = () => { clearTimeout(notfall); anhalten(); zurueck(); };
  $('#k-ok').onclick = uebernehmen;
}

// Serverfähigkeiten auffrischen (WhatsApp, Unipile, Server-Stimme); still: ohne Neuzeichnen (z.B. aus den Einstellungen)
function faehigkeitenHolen({ still = false } = {}) {
  if (!verbunden()) return Promise.resolve();
  return worker('/api/status').then(st => {
    const neu = { whatsapp: !!st.whatsapp, unipile: !!st.unipile, stimmeServer: !!st.stimme, stimmeServerFehlt: !st.stimme };
    if (st.ki) neu.ki = st.ki;
    // Server-Stimme zum ersten Mal da: einmal als Vorlese-Stimme setzen (in den Einstellungen änderbar)
    if (neu.stimmeServer && !S.einst.stimmeServerGesehen) Object.assign(neu, { stimme: SERVER_STIMME, stimmeServerGesehen: true });
    if (Object.keys(neu).some(k => JSON.stringify(neu[k]) !== JSON.stringify(S.einst[k]))) return einstellungenSpeichern({ ...S.einst, ...neu }).then(e => { S.einst = e; if (!still) render(); });
  }).catch(() => {});
}

// ---------- Start ----------
async function start() {
  await laden();
  await aufraeumen().catch(() => {});
  render();
  const q = new URLSearchParams(location.search);
  if (q.get('paket')) { await startpaketLaden(q.get('paket')); history.replaceState(null, '', location.pathname); }
  else if (!S.einst.eingerichtet || (!verbunden() && (S.einst.server || SERVER) && !S.einst.nurLokal)) anmeldeBlatt();
  await synchronisieren();
  // Serverfähigkeiten auffrischen (z.B. WhatsApp/Unipile nachträglich eingerichtet)
  faehigkeitenHolen();
  if (q.get('abend')) { history.replaceState(null, '', location.pathname); if (S.einst.eingerichtet) { await einstSpeichern({ ...S.einst, abendfrageTag: isoTag(new Date()) }); render(); sprechModus(); } }
  if (q.get('text')) { erfassen({ kanal: q.get('kanal') || 'wa', text: q.get('text'), von: q.get('von') || '' }); history.replaceState(null, '', location.pathname); }
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}
start();
