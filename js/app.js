import { db, einstellungen, einstellungenSpeichern, neueId, exportieren, importieren } from './db.js';
import { ordnen, ueberarbeiten, schluesselTesten, fehlerText, STANDARD_MODELL, STANDARD_STIL } from './ki.js';
import { esc, KANAELE, ROLLEN, kuerzel, zeitKurz, isoTag, langDatum, wt, terminStart, sendeLink, bildVerkleinern, ics, dateiTeilenOderLaden, spracheStarten } from './hilfen.js';
import { demoDaten } from './demo.js';
import { vormerken, allesVormerken, anmelden, abgleichen, nehmen, lokalBehalten } from './sync.js';
import { SERVER } from './config.js';

const APP_VERSION = '1.2.0';
const $ = s => document.querySelector(s);
const inhalt = $('#inhalt');

// ---------- Zustand ----------
const S = {
  einst: {}, projekte: [], kontakte: [], eingang: [], termine: [], aufgaben: [],
  tab: 'projekte', ansicht: null, // {typ:'projekt'|'kontakt', id}
  tagAuswahl: isoTag(new Date()), suche: '', laeuft: new Set()
};

async function laden() {
  S.einst = await einstellungen();
  [S.projekte, S.kontakte, S.eingang, S.termine, S.aufgaben] = await Promise.all(
    ['projekte', 'kontakte', 'eingang', 'termine', 'aufgaben'].map(s => db.alle(s)));
}
const projekt = id => S.projekte.find(p => p.id === id);
const kontakt = id => S.kontakte.find(k => k.id === id);
const offen = () => S.eingang.filter(e => e.richtung !== 'aus' && e.status !== 'erledigt').sort((a, b) => b.zeit.localeCompare(a.zeit));
const daten = () => ({ projekte: S.projekte, kontakte: S.kontakte, termine: S.termine });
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
  const t = $('#toast'); t.textContent = text; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.hidden = true, ms);
}
const ic = (id, cls = '') => `<svg class="${cls}"><use href="#${id}"/></svg>`;
function avatar(name, kanal, cls = '') {
  const k = KANAELE[kanal];
  return `<span class="av ${cls}">${esc(kuerzel(name))}${k ? `<span class="badge" style="background:${k.farbe}">${ic(k.icon)}</span>` : ''}</span>`;
}

let blattSchliessenCb = null;
function blatt(html, { beiSchliessen } = {}) {
  $('#blatt-inhalt').innerHTML = html;
  $('#blatt').hidden = false;
  blattSchliessenCb = beiSchliessen || null;
  $('#blatt .blatt-huelle').scrollTop = 0;
}
function blattZu() {
  $('#blatt').hidden = true; $('#blatt-inhalt').innerHTML = '';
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
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('an', b.dataset.tab === S.tab && !S.ansicht));
  zeichneZahl();
  if (S.ansicht?.typ === 'projekt') return renderProjekt(S.ansicht.id);
  if (S.ansicht?.typ === 'kontakt') return renderKontakt(S.ansicht.id);
  if (S.tab === 'projekte') return renderStart();
  if (S.tab === 'kontakte') return renderKontakte();
  if (S.tab === 'kalender') return renderKalender();
}

function eingangZeile(e, { chip = true } = {}) {
  const name = kontakt(e.kontaktId)?.name || e.von || (e.kanal === 'memo' ? 'Deine Sprachnotiz' : 'Unbekannt');
  const k = KANAELE[e.kanal];
  const v = e.vorlage;
  const chipText = S.laeuft.has(e.id) ? 'denkt …' : v?.chip || (e.status === 'neu' ? 'Neu' : '');
  return `<button class="zeile" data-a="eingang" data-id="${e.id}">
    ${avatar(name, e.kanal)}
    <span class="txt"><b>${esc(name)}</b><small>${esc(k?.name || '')} · ${zeitKurz(e.zeit)} · ${esc(v?.zusammenfassung || e.text || (e.fotos?.length ? e.fotos.length + ' Foto(s)' : ''))}</small></span>
    ${chip && chipText ? `<span class="chip ${v?.dringend ? 'dringend' : ''}">${esc(chipText)}</span>` : ''}
  </button>`;
}

function vorlageKarte(e) {
  const v = e.vorlage; if (!v) return '';
  const p = projekt(e.projektId) || (v.projekt_id && projekt(v.projekt_id));
  const offeneEntwuerfe = (v.entwuerfe || []).filter(x => !x.gesendet);
  let mitte = '';
  if (offeneEntwuerfe.length === 1) {
    mitte = `<div class="entwurf">${esc(offeneEntwuerfe[0].text)}</div>`;
  } else if (offeneEntwuerfe.length > 1) {
    mitte = offeneEntwuerfe.map(x => `<div class="kz"><span>${esc(x.empfaenger)}</span><b>bereit</b></div>`).join('');
  } else {
    mitte = [...(v.vermerke || []).map(x => [x.art, x.text]), ...(v.termine || []).map(x => ['Termin', `${x.titel} · ${x.datum.split('-').reverse().slice(0, 2).join('.')}. ${x.uhrzeit || ''}`])]
      .slice(0, 3).map(([a, b]) => `<div class="kz"><span>${esc(a)}</span><b>${esc(b)}</b></div>`).join('');
  }
  const kk = offeneEntwuerfe.length > 1 ? `${offeneEntwuerfe.length} Beteiligte betroffen` : offeneEntwuerfe.length ? 'Antwort liegt bereit' : 'Verstanden';
  return `<div class="karte">
    <p class="kk">${esc(kk)}</p><b class="kt">${esc(v.titel || '')}${p ? ` <small style="color:var(--l);font-weight:600">· ${esc(p.name)}</small>` : ''}</b>
    ${mitte}
    <div class="knoepfe"><button class="knopf" data-a="eingang" data-id="${e.id}">${offeneEntwuerfe.length > 1 ? 'Einzeln ansehen' : 'Bearbeiten'}</button><button class="knopf ja" data-a="schnell" data-id="${e.id}">Bestätigen</button></div>
  </div>`;
}

function renderStart() {
  const o = offen();
  const q = S.suche.trim().toLowerCase();
  const projekte = S.projekte
    .filter(p => !q || (p.name + ' ' + (p.adresse || '')).toLowerCase().includes(q))
    .map(p => {
      const eintr = S.eingang.filter(e => e.projektId === p.id).sort((a, b) => b.zeit.localeCompare(a.zeit));
      return { p, eintr, letzt: eintr[0], neu: eintr.filter(e => e.status !== 'erledigt' && e.richtung !== 'aus').length };
    })
    .sort((a, b) => (a.p.status === 'abgeschlossen') - (b.p.status === 'abgeschlossen') || (b.letzt?.zeit || b.p.erstellt || '').localeCompare(a.letzt?.zeit || a.p.erstellt || ''));
  let h = '';
  if (o.length) {
    h += `<p class="label">Bitte kurz prüfen</p>`;
    for (const e of o) { h += eingangZeile(e); if (e.vorlage) h += vorlageKarte(e); }
  } else {
    h += `<div class="leer"><b>Alles erledigt.</b><br>Neues kommt über das Mikrofon unten, über ••• → Neuer Eingang${waDirekt() ? ' oder direkt über WhatsApp' : ''}.</div>`;
  }
  h += `<p class="label">Alle Projekte <button data-a="neues-projekt">+ Neu</button></p>`;
  if (S.projekte.length > 5) h += `<label class="suche">${ic('i-such')}<input id="suche" placeholder="Projekt suchen" value="${esc(S.suche)}"></label>`;
  if (!projekte.length) h += `<div class="leer">Noch keine Projekte. Lege eins an oder füge dein Startpaket unter ••• → Einstellungen ein.</div>`;
  for (const { p, eintr, letzt, neu } of projekte) {
    h += `<button class="plist ${p.status === 'abgeschlossen' ? 'ohne' : ''}" data-a="projekt" data-id="${p.id}">
      <span class="ordner">${ic('i-ordner')}</span>
      <span class="txt"><b>${esc(p.name)}</b><small>${letzt ? esc(KANAELE[letzt.kanal]?.name || '') + ' · ' + zeitKurz(letzt.zeit) : esc(p.status || 'läuft')}</small></span>
      <span class="anz ${neu ? 'neu' : ''}">${neu || eintr.length}</span></button>`;
  }
  inhalt.innerHTML = h;
  const s = $('#suche');
  if (s) s.oninput = () => { S.suche = s.value; const pos = s.selectionStart; renderStart(); const n = $('#suche'); n.focus(); n.setSelectionRange(pos, pos); };
}

function renderProjekt(id) {
  const p = projekt(id); if (!p) { S.ansicht = null; return render(); }
  const eintr = S.eingang.filter(e => e.projektId === id).sort((a, b) => b.zeit.localeCompare(a.zeit));
  const neu = eintr.filter(e => e.status !== 'erledigt' && e.richtung !== 'aus');
  const heute = isoTag(new Date());
  const termine = S.termine.filter(t => t.projektId === id && t.datum >= heute).sort((a, b) => (a.datum + a.uhrzeit).localeCompare(b.datum + b.uhrzeit));
  const aufg = S.aufgaben.filter(a => a.projektId === id).sort((a, b) => a.erledigt - b.erledigt);
  const fotos = eintr.flatMap(e => e.fotos || []).slice(0, 9);
  let h = `<button class="zurueck" data-a="zurueck">${ic('i-zurueck')}Projekte</button>
    <div class="projektkopf"><span class="ordner gross">${ic('i-ordner')}</span><span class="txt"><b>${esc(p.name)}</b><small>${esc([p.status || 'läuft', p.adresse, p.notiz].filter(Boolean).join(' · '))}</small></span>
    <button class="knopf klein" data-a="projekt-bearbeiten" data-id="${id}">Bearbeiten</button></div>`;
  if (p.regeln) h += `<div class="hinweis">${esc(p.regeln)}</div>`;
  if (neu.length) { h += `<p class="label">Neu</p>`; for (const e of neu) { h += eingangZeile(e); if (e.vorlage) h += vorlageKarte(e); } }
  if (fotos.length) h += `<p class="label">Fotos</p><div class="fotos">${fotos.map(f => `<img src="${f}" alt="">`).join('')}</div>`;
  h += `<p class="label">Beteiligte <button data-a="beteiligt-neu" data-id="${id}">+ Hinzufügen</button></p>`;
  if (!(p.beteiligte || []).length) h += `<div class="leer">Noch keine Beteiligten.</div>`;
  for (const b of p.beteiligte || []) {
    const k = kontakt(b.kontaktId); if (!k) continue;
    h += `<button class="beteiligt" data-a="kontakt" data-id="${k.id}"><span class="av klein">${esc(kuerzel(k.name))}</span><span><b>${esc(k.name)}</b><small>${esc(b.rolle || k.rolle || '')}</small></span></button>`;
  }
  h += `<p class="label">Termine <button data-a="termin-neu" data-projekt="${id}">+ Termin</button></p>`;
  h += termine.length ? termine.slice(0, 6).map(terminZeile).join('') : `<div class="leer">Keine anstehenden Termine.</div>`;
  h += `<p class="label">Aufgaben <button data-a="aufgabe-neu" data-projekt="${id}">+ Aufgabe</button></p>`;
  h += aufg.length ? aufg.map(a => `<button class="projekt" data-a="aufgabe-toggle" data-id="${a.id}"><span class="punkt ${a.erledigt ? '' : 'an'}"></span><span><b style="${a.erledigt ? 'text-decoration:line-through;color:var(--l)' : ''}">${esc(a.text)}</b>${a.faellig ? `<small>bis ${a.faellig.split('-').reverse().join('.')}</small>` : ''}</span></button>`).join('') : `<div class="leer">Keine offenen Aufgaben.</div>`;
  if ((p.vermerke || []).length) {
    h += `<p class="label">Vermerke</p><div class="verlauf">${p.vermerke.slice().reverse().map(v => `<div class="v"><b>${esc(v.art)}:</b> ${esc(v.text)}<small>${zeitKurz(v.zeit)}</small></div>`).join('')}</div>`;
  }
  h += `<p class="label">Verlauf</p>`;
  h += eintr.length ? `<div class="verlauf">${eintr.map(e => {
    const name = e.richtung === 'aus' ? 'Du an ' + (kontakt(e.kontaktId)?.name || e.von || '') : (kontakt(e.kontaktId)?.name || e.von || 'Notiz');
    return `<button class="v" style="text-align:left" data-a="eingang" data-id="${e.id}"><b>${esc(name)}</b> · ${esc(KANAELE[e.kanal]?.name || '')}<small>${zeitKurz(e.zeit)} · ${esc((e.vorlage?.zusammenfassung || e.text || '').slice(0, 140))}</small></button>`;
  }).join('')}</div>` : `<div class="leer">Noch nichts im Verlauf. Alles, was zu diesem Projekt reinkommt, landet hier von selbst.</div>`;
  inhalt.innerHTML = h;
}

function terminZeile(t) {
  const p = projekt(t.projektId);
  const heute = t.datum === isoTag(new Date());
  return `<button class="termin" data-a="termin" data-id="${t.id}"><time>${t.uhrzeit || 'ganzt.'}${heute || S.tab === 'kalender' ? '' : `<br><small>${t.datum.split('-').reverse().slice(0, 2).join('.')}.</small>`}</time><span><b>${esc(p?.name || t.titel)}</b><small>${esc(p ? t.titel : '')}${t.kontaktId && kontakt(t.kontaktId) ? ' · ' + esc(kontakt(t.kontaktId).name) : ''}</small></span></button>`;
}

function renderKontakte() {
  const q = S.suche.trim().toLowerCase();
  const liste = S.kontakte.filter(k => !q || [k.name, k.firma, k.rolle, k.gewerk].join(' ').toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  let h = `<label class="suche">${ic('i-such')}<input id="suche" placeholder="Name, Firma oder Gewerk" value="${esc(S.suche)}"></label>
    <p class="label">${liste.length} Kontakte <button data-a="kontakt-neu">+ Neu</button></p>`;
  if (!liste.length) h += `<div class="leer">Keine Kontakte. Kontakte entstehen von selbst, wenn klaudi einen neuen Absender erkennt.</div>`;
  for (const k of liste) {
    const n = S.projekte.filter(p => (p.beteiligte || []).some(b => b.kontaktId === k.id)).length;
    h += `<button class="zeile" data-a="kontakt" data-id="${k.id}">${avatar(k.name)}<span class="txt"><b>${esc(k.name)}</b><small>${esc([k.rolle, k.gewerk, n ? n + (n === 1 ? ' Projekt' : ' Projekte') : ''].filter(Boolean).join(' · '))}</small></span></button>`;
  }
  inhalt.innerHTML = h;
  const s = $('#suche');
  s.oninput = () => { S.suche = s.value; const pos = s.selectionStart; renderKontakte(); const n = $('#suche'); n.focus(); n.setSelectionRange(pos, pos); };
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
  let h = `<p class="tag">${langDatum(auswahl)}${S.tagAuswahl !== heute ? ' <button class="knopf klein" data-a="heute">Heute</button>' : ''}</p>
    <div class="woche"><button class="nav" data-a="woche" data-d="-7" aria-label="Vorige Woche">${ic('i-zurueck')}</button>
    ${tage.map(d => { const iso = isoTag(d); return `<button class="t ${iso === S.tagAuswahl ? 'an' : ''} ${iso === heute ? 'heute' : ''} ${S.termine.some(t => t.datum === iso) ? 'hat' : ''}" data-a="tag" data-d="${iso}"><small>${wt(d)}</small>${d.getDate()}</button>`; }).join('')}
    <button class="nav" data-a="woche" data-d="7" aria-label="Nächste Woche" style="transform:scaleX(-1)">${ic('i-zurueck')}</button></div>`;
  h += amTag.length ? amTag.map(terminZeile).join('') : `<div class="leer">Keine Termine an diesem Tag.</div>`;
  h += `<div class="knoepfe"><button class="knopf" data-a="termin-neu">${ic('i-plus')}Termin</button>${amTag.length ? `<button class="knopf" data-a="tag-ics">${ic('i-kal')}In iPhone-Kalender</button>` : ''}</div>`;
  const offeneA = S.aufgaben.filter(a => !a.erledigt).sort((a, b) => (a.faellig || '9').localeCompare(b.faellig || '9'));
  if (offeneA.length) {
    h += `<p class="label">Offene Aufgaben</p>` + offeneA.slice(0, 12).map(a => `<button class="projekt" data-a="aufgabe-toggle" data-id="${a.id}"><span class="punkt an"></span><span><b>${esc(a.text)}</b><small>${esc([projekt(a.projektId)?.name, a.faellig ? 'bis ' + a.faellig.split('-').reverse().join('.') : ''].filter(Boolean).join(' · '))}</small></span></button>`).join('');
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

function zeigeEingang(id) {
  const e = S.eingang.find(x => x.id === id); if (!e) return;
  const v = e.vorlage;
  const name = kontakt(e.kontaktId)?.name || e.von || (e.kanal === 'memo' ? 'Deine Sprachnotiz' : 'Unbekannt');
  let h = kopfBlatt(v?.titel || KANAELE[e.kanal]?.name || 'Eingang');
  h += `<div class="zeile">${avatar(name, e.kanal)}<span class="txt"><b>${esc(e.richtung === 'aus' ? 'Du an ' + name : name)}</b><small>${esc(KANAELE[e.kanal]?.name)} · ${new Date(e.zeit).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}</small></span></div>`;
  if (e.text) h += `<div class="entwurf">${esc(e.text)}</div>`;
  if (e.fotos?.length) h += `<div class="fotos" style="margin-top:8px">${e.fotos.map(f => `<img src="${f}" alt="">`).join('')}</div>`;

  if (e.richtung === 'aus') { blatt(h); return; }

  if (S.laeuft.has(e.id)) {
    h += `<div class="denkt"><i></i>klaudi ordnet zu …</div>`;
  } else if (!v) {
    h += `<div class="hinweis ${kiBereit() ? '' : 'warn'}">${kiBereit() ? 'Noch nicht eingeordnet.' : 'Ohne Anmeldung am Server kann klaudi nicht vorlegen. Du kannst trotzdem selbst zuordnen.'}</div>`;
    if (e.fehler) h += `<div class="hinweis warn">${esc(e.fehler)}</div>`;
    h += `<div class="knoepfe"><button class="knopf ja" data-a="neu-ordnen" data-id="${e.id}" ${kiBereit() ? '' : 'disabled'}>klaudi ordnen lassen</button></div>`;
  } else {
    h += `<h3>Was klaudi verstanden hat</h3><div class="karte"><b>${esc(v.zusammenfassung)}</b>`;
    for (const x of v.vermerke || []) h += `<div class="kz"><span>${esc(x.art)}</span><b>${esc(x.text)}</b></div>`;
    h += `</div>`;
  }

  h += `<h3>Zuordnung</h3>
    <label class="feld"><span>Projekt</span><select id="z-projekt">${optionenProjekte(e.projektId || v?.projekt_id)}${v?.neues_projekt?.name && !e.projektId && !v.projekt_id ? `<option value="__neu" selected>Neu: ${esc(v.neues_projekt.name)}</option>` : ''}</select></label>
    <label class="feld"><span>Absender</span><select id="z-kontakt">${optionenKontakte(e.kontaktId || v?.kontakt_id)}${v?.neuer_kontakt?.name && !e.kontaktId && !v.kontakt_id ? `<option value="__neu" selected>Neu: ${esc(v.neuer_kontakt.name)}</option>` : ''}</select></label>`;

  if (v) {
    if ((v.entwuerfe || []).length) {
      h += `<h3>${v.entwuerfe.length > 1 ? v.entwuerfe.length + ' Entwürfe' : 'Antwort'}</h3>`;
      v.entwuerfe.forEach((x, i) => {
        const k = kontakt(x.kontakt_id);
        const ziel = x.kanal === 'wa' ? (k?.tel ? 'WhatsApp' : 'WhatsApp (Nummer fehlt, du wählst den Chat)') : x.kanal === 'mail' ? (k?.email ? 'E-Mail' : 'E-Mail (Adresse fehlt)') : 'Rückruf';
        h += `<div class="karte" style="margin-bottom:8px"><p class="kk">${esc(ziel)}</p><b class="kt">${esc(x.empfaenger || k?.name || '')}</b>
          ${x.kanal === 'mail' && x.betreff ? `<div class="kz"><span>Betreff</span><b>${esc(x.betreff)}</b></div>` : ''}
          <div class="entwurf" id="ew-${i}">${esc(x.text)}</div>
          ${x.gesendet ? `<p class="erledigt">${ic('i-haken')}${x.kanal === 'tel' ? 'Angerufen' : 'Freigegeben'} ${zeitKurz(x.gesendet)}</p>` : `
          <div class="knoepfe"><button class="knopf" data-a="ew-bearbeiten" data-i="${i}">Bearbeiten</button><button class="knopf" data-a="ew-sprechen" data-i="${i}">${ic('i-mic')}Ändern</button></div>
          <div class="knoepfe"><button class="knopf ja" data-a="ew-senden" data-i="${i}">${x.kanal === 'tel' ? ic('i-tel') + 'Anrufen' : (x.kanal === 'wa' && waDirekt() && k?.tel ? 'Senden' : 'Bestätigen & öffnen')}</button></div>`}
        </div>`;
      });
    }
    if ((v.termine || []).length) {
      h += `<h3>Termine</h3>`;
      v.termine.forEach((t, i) => {
        const alt = t.ersetzt_termin_id && S.termine.find(x => x.id === t.ersetzt_termin_id);
        h += `<div class="karte" style="margin-bottom:8px"><b>${esc(t.titel)}</b><div class="kz"><span>${alt ? 'Neu' : 'Wann'}</span><b>${t.datum.split('-').reverse().join('.')} ${t.uhrzeit || 'ganztägig'}</b></div>
          ${alt ? `<div class="kz"><span>Bisher</span><b style="text-decoration:line-through">${alt.datum.split('-').reverse().join('.')} ${alt.uhrzeit}</b></div>` : ''}
          ${t.notiz ? `<div class="kz"><span>Notiz</span><b>${esc(t.notiz)}</b></div>` : ''}
          ${t.uebernommen ? `<p class="erledigt">${ic('i-haken')}Im Kalender</p>` : `<div class="knoepfe"><button class="knopf" data-a="vt-ics" data-i="${i}">${ic('i-kal')}iPhone-Kalender</button><button class="knopf ja" data-a="vt-ok" data-i="${i}">Übernehmen</button></div>`}</div>`;
      });
    }
    if ((v.aufgaben || []).length) {
      h += `<h3>Aufgaben</h3><div class="karte">${v.aufgaben.map(a => `<div class="kz"><span>${a.faellig ? 'bis ' + a.faellig.split('-').reverse().join('.') : 'offen'}</span><b>${esc(a.text)}</b></div>`).join('')}</div>`;
    }
  }
  h += `<div class="knoepfe" style="margin-top:16px">
    ${v ? `<button class="knopf" data-a="neu-ordnen" data-id="${e.id}" ${kiBereit() ? '' : 'disabled'}>Neu ordnen</button>` : ''}
    <button class="knopf dunkel" data-a="erledigen" data-id="${e.id}">${e.status === 'erledigt' ? 'Zuordnung speichern' : 'Übernehmen & erledigt'}</button></div>
    <div class="knoepfe"><button class="knopf klein" data-a="eingang-loeschen" data-id="${e.id}" style="color:var(--o-tief)">Löschen</button></div>`;
  blatt(h);
  $('#blatt').dataset.eingang = e.id;
}

// Zuordnung (inkl. neu vorgeschlagenem Projekt/Kontakt) aus dem Blatt oder der Vorlage übernehmen
async function zuordnungAnwenden(e, { ausBlatt = true } = {}) {
  const v = e.vorlage || {};
  let pid = ausBlatt && $('#z-projekt') ? $('#z-projekt').value : (e.projektId || v.projekt_id || (v.neues_projekt?.name ? '__neu' : ''));
  let kid = ausBlatt && $('#z-kontakt') ? $('#z-kontakt').value : (e.kontaktId || v.kontakt_id || (v.neuer_kontakt?.name ? '__neu' : ''));
  if (pid && !projekt(pid) && pid !== '__neu') pid = '';
  if (kid && !kontakt(kid) && kid !== '__neu') kid = '';
  if (kid === '__neu') {
    const n = v.neuer_kontakt;
    const k = await speichern('kontakte', { id: neueId('k'), name: n.name, firma: n.firma, rolle: n.rolle, tel: n.tel || e.tel || '', email: n.email || e.email || '', erstellt: new Date().toISOString() });
    kid = k.id;
  }
  if (pid === '__neu') {
    const n = v.neues_projekt;
    const p = await speichern('projekte', { id: neueId('p'), name: n.name, adresse: n.adresse, status: 'läuft', beteiligte: [], vermerke: [], erstellt: new Date().toISOString() });
    pid = p.id;
  }
  e.projektId = pid; e.kontaktId = kid;
  // Absender automatisch als Beteiligten ins Projekt
  const p = projekt(pid);
  if (p && kid && !(p.beteiligte || []).some(b => b.kontaktId === kid)) {
    p.beteiligte = [...(p.beteiligte || []), { kontaktId: kid, rolle: kontakt(kid)?.gewerk || kontakt(kid)?.rolle || '' }];
    await speichern('projekte', p);
  }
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

async function allesUebernehmen(e) {
  await zuordnungAnwenden(e);
  const v = e.vorlage;
  if (v) {
    for (let i = 0; i < (v.termine || []).length; i++) await terminUebernehmen(e, i);
    if (!v.aufgabenUebernommen) {
      for (const a of v.aufgaben || []) await speichern('aufgaben', { id: neueId('a'), projektId: e.projektId, text: a.text, faellig: a.faellig, erledigt: false, quelle: e.id });
      v.aufgabenUebernommen = true;
    }
    const p = projekt(e.projektId);
    if (p && !v.vermerkeUebernommen && (v.vermerke || []).length) {
      p.vermerke = [...(p.vermerke || []), ...v.vermerke.map(x => ({ ...x, zeit: e.zeit, quelle: e.id }))];
      await speichern('projekte', p);
      v.vermerkeUebernommen = true;
    }
  }
  e.status = 'erledigt';
  await speichern('eingang', e);
}

async function entwurfSenden(e, i) {
  const x = e.vorlage.entwuerfe[i];
  const nk = e.vorlage.neuer_kontakt;
  const neuerK = nk?.name && (nk.tel || nk.email) && (i === 0 || nk.name === x.empfaenger) ? { name: nk.name, tel: nk.tel, email: nk.email } : null;
  let k = kontakt(x.kontakt_id) || (i === 0 && (kontakt(e.kontaktId) || (e.tel ? { name: e.von, tel: e.tel } : null))) || neuerK;
  const direkt = x.kanal === 'wa' && waDirekt() && k?.tel;
  // Link SOFORT öffnen (noch innerhalb des Tipps), sonst blockiert iOS das Öffnen
  if (!direkt) {
    const link = sendeLink(x.kanal, k, x.text, x.betreff);
    if (x.kanal === 'wa') window.open(link, '_blank'); else location.href = link;
  }
  await zuordnungAnwenden(e);
  if (!k?.id && i === 0 && kontakt(e.kontaktId)) k = kontakt(e.kontaktId); // eben angelegt
  // Stufe 2: direkt über die WhatsApp Business API senden
  if (direkt) {
    try {
      await worker('/api/senden', { method: 'POST', body: JSON.stringify({ an: k.tel, text: x.text }) });
      toast('Gesendet.');
    } catch (err) {
      toast('Direktversand fehlgeschlagen: ' + err.message, 5000);
      return;
    }
  }
  x.gesendet = new Date().toISOString();
  await speichern('eingang', e);
  if (x.kanal !== 'tel') {
    await speichern('eingang', { id: neueId('e'), richtung: 'aus', kanal: x.kanal, kontaktId: k?.id || '', von: x.empfaenger, projektId: e.projektId, text: x.text, zeit: new Date().toISOString(), status: 'erledigt', bezug: e.id });
  }
  // Wenn alle Entwürfe raus sind: Vorgang komplett übernehmen
  if (e.vorlage.entwuerfe.every(y => y.gesendet)) await allesUebernehmen(e);
}

async function schnellBestaetigen(id) {
  const e = S.eingang.find(x => x.id === id); if (!e?.vorlage) return;
  const offeneE = e.vorlage.entwuerfe.map((x, i) => [x, i]).filter(([x]) => !x.gesendet);
  if (offeneE.length > 1) return zeigeEingang(id);
  if (offeneE.length === 1) await entwurfSenden(e, offeneE[0][1]);
  else { await zuordnungAnwenden(e, { ausBlatt: false }); await allesUebernehmen(e); toast('Im Projekt abgelegt.'); }
  render();
}

async function einordnen(e) {
  if (!kiBereit()) return;
  S.laeuft.add(e.id); render();
  try {
    e.vorlage = await ordnen(S.einst, daten(), e);
    e.fehler = '';
    e.status = 'vorgelegt';
    if (!e.projektId && e.vorlage.projekt_id && projekt(e.vorlage.projekt_id)) e.projektId = e.vorlage.projekt_id;
    if (!e.kontaktId && e.vorlage.kontakt_id && kontakt(e.vorlage.kontakt_id)) e.kontaktId = e.vorlage.kontakt_id;
  } catch (err) {
    e.fehler = fehlerText(err);
    toast(e.fehler, 5000);
  }
  S.laeuft.delete(e.id);
  await speichern('eingang', e);
  render();
  if ($('#blatt').dataset.eingang === e.id && !$('#blatt').hidden) zeigeEingang(e.id);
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
    <div class="knoepfe"><button class="knopf ja" data-a="f-speichern">${kiBereit() ? 'klaudi ordnen lassen' : 'Speichern'}</button></div>`;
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
    <label class="feld"><span>Name</span><input id="p-name" value="${esc(p.name || '')}" placeholder="z.B. M93 Marschnerstraße"></label>
    <label class="feld"><span>Adresse</span><input id="p-adresse" value="${esc(p.adresse || '')}"></label>
    <label class="feld"><span>Stand</span><input id="p-notiz" value="${esc(p.notiz || '')}" placeholder="z.B. Rohbau fertig · Ausbau läuft"></label>
    <label class="feld"><span>Status</span><select id="p-status">${['läuft', 'Planung', 'pausiert', 'Gewährleistung', 'abgeschlossen'].map(s => `<option ${s === (p.status || 'läuft') ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
    <label class="feld"><span>Regeln für klaudi</span><textarea id="p-regeln" placeholder="z.B. Absender ist immer der Bauherr, nie „Bauleitung“ schreiben">${esc(p.regeln || '')}</textarea><small>Gilt für alle Entwürfe in diesem Projekt.</small></label>
    <div class="knoepfe"><button class="knopf ja" id="p-ok">Speichern</button></div>
    ${p.id ? `<div class="knoepfe"><button class="knopf klein" id="p-weg" style="color:var(--o-tief)">Projekt löschen</button></div>` : ''}`);
  $('#p-ok').onclick = async () => {
    const name = $('#p-name').value.trim(); if (!name) return toast('Bitte einen Namen eingeben.');
    const neu = await speichern('projekte', { beteiligte: [], vermerke: [], erstellt: new Date().toISOString(), ...p, id: p.id || neueId('p'), name, adresse: $('#p-adresse').value.trim(), notiz: $('#p-notiz').value.trim(), status: $('#p-status').value, regeln: $('#p-regeln').value.trim() });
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
    <label class="feld"><span>E-Mail</span><input id="c-email" type="email" value="${esc(k.email || '')}"></label>
    <label class="feld"><span>Notiz</span><textarea id="c-notiz" style="min-height:70px">${esc(k.notiz || '')}</textarea></label>
    <div class="knoepfe"><button class="knopf ja" id="c-ok">Speichern</button></div>
    ${k.id ? `<div class="knoepfe"><button class="knopf klein" id="c-weg" style="color:var(--o-tief)">Kontakt löschen</button></div>` : ''}`);
  $('#c-ok').onclick = async () => {
    const name = $('#c-name').value.trim(); if (!name) return toast('Bitte einen Namen eingeben.');
    const neu = await speichern('kontakte', { erstellt: new Date().toISOString(), ...k, id: k.id || neueId('k'), name, rolle: $('#c-rolle').value, gewerk: $('#c-gewerk').value.trim(), firma: $('#c-firma').value.trim(), tel: $('#c-tel').value.trim(), email: $('#c-email').value.trim(), notiz: $('#c-notiz').value.trim() });
    if (projektId) {
      const p = projekt(projektId);
      if (p && !(p.beteiligte || []).some(b => b.kontaktId === neu.id)) { p.beteiligte = [...(p.beteiligte || []), { kontaktId: neu.id, rolle: neu.gewerk || neu.rolle }]; await speichern('projekte', p); }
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
    p.beteiligte = [...(p.beteiligte || []), { kontaktId: k.id, rolle: k.gewerk || k.rolle }];
    await speichern('projekte', p); render(); beteiligteWaehlen(projektId);
  });
  document.querySelectorAll('#blatt [data-weg]').forEach(b => b.onclick = async () => {
    p.beteiligte = p.beteiligte.filter(x => x.kontaktId !== b.dataset.weg);
    await speichern('projekte', p); render(); beteiligteWaehlen(projektId);
  });
}

function terminFormular(t = {}) {
  blatt(kopfBlatt(t.id ? 'Termin' : 'Neuer Termin') + `
    <label class="feld"><span>Was</span><input id="t-titel" value="${esc(t.titel || '')}" placeholder="z.B. Abnahme Estrich"></label>
    <div class="reihe"><label class="feld"><span>Datum</span><input id="t-datum" type="date" value="${t.datum || S.tagAuswahl}"></label>
    <label class="feld"><span>Uhrzeit</span><input id="t-uhr" type="time" value="${t.uhrzeit || ''}"></label></div>
    <label class="feld"><span>Dauer (Minuten)</span><input id="t-dauer" type="number" inputmode="numeric" value="${t.dauerMin || 60}"></label>
    <label class="feld"><span>Projekt</span><select id="t-projekt">${optionenProjekte(t.projektId)}</select></label>
    <label class="feld"><span>Mit</span><select id="t-kontakt">${optionenKontakte(t.kontaktId)}</select></label>
    <label class="feld"><span>Notiz</span><textarea id="t-notiz" style="min-height:70px">${esc(t.notiz || '')}</textarea></label>
    <div class="knoepfe"><button class="knopf" id="t-ics">${ic('i-kal')}iPhone-Kalender</button><button class="knopf ja" id="t-ok">Speichern</button></div>
    ${t.id ? `<div class="knoepfe"><button class="knopf klein" id="t-weg" style="color:var(--o-tief)">Termin löschen</button></div>` : ''}`);
  const lies = () => ({ ...t, id: t.id || neueId('t'), titel: $('#t-titel').value.trim(), datum: $('#t-datum').value, uhrzeit: $('#t-uhr').value, dauerMin: +$('#t-dauer').value || 60, projektId: $('#t-projekt').value, kontaktId: $('#t-kontakt').value, notiz: $('#t-notiz').value.trim() });
  $('#t-ok').onclick = async () => {
    const n = lies(); if (!n.titel || !n.datum) return toast('Bitte Titel und Datum angeben.');
    await speichern('termine', n); S.tagAuswahl = n.datum; blattZu(); render();
  };
  $('#t-ics').onclick = () => { const n = lies(); if (!n.titel || !n.datum) return toast('Bitte Titel und Datum angeben.'); kalenderExport([n]); };
  if (t.id) $('#t-weg').onclick = async () => { await entfernen('termine', t.id); blattZu(); render(); };
}

function aufgabeFormular(projektId) {
  blatt(kopfBlatt('Neue Aufgabe') + `
    <label class="feld"><span>Was ist zu tun?</span><input id="a-text"></label>
    <label class="feld"><span>Fällig bis</span><input id="a-faellig" type="date"></label>
    <div class="knoepfe"><button class="knopf ja" id="a-ok">Speichern</button></div>`);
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

function einstellungenBlatt() {
  const e = S.einst;
  blatt(kopfBlatt('Einstellungen') + `
    <h3>Du</h3>
    <label class="feld"><span>Name</span><input id="e-name" value="${esc(e.name || '')}"></label>
    <label class="feld"><span>Firma</span><input id="e-firma" value="${esc(e.firma || '')}"></label>
    <label class="feld"><span>Ich bin</span><select id="e-rolle"><option value="planer" ${e.rolle !== 'handwerk' ? 'selected' : ''}>Bauträger / Planer / Bauleiter</option><option value="handwerk" ${e.rolle === 'handwerk' ? 'selected' : ''}>Handwerker</option></select></label>
    <label class="feld"><span>Gruß / Signatur</span><input id="e-sig" value="${esc(e.signatur || '')}" placeholder="z.B. Viele Grüße Armin Moussavi"></label>
    <label class="feld"><span>Schreibstil für Entwürfe</span><textarea id="e-stil" style="min-height:160px">${esc(e.stil || STANDARD_STIL)}</textarea></label>
    <h3>Konto</h3>
    ${verbunden() ? `<div class="hinweis">Angemeldet am Server ${esc(S.einst.server.replace(/^https:\/\//, ''))}. Alle Geräte mit diesem Passwort sehen dieselben Daten.${S.einst.syncZeit ? ' Zuletzt abgeglichen ' + zeitKurz(new Date(S.einst.syncZeit).toISOString()) + '.' : ''}</div>
    <div class="knoepfe"><button class="knopf" id="e-sync">Jetzt abgleichen</button><button class="knopf" id="e-abmelden">Abmelden</button></div>`
    : `<div class="hinweis warn">Nicht angemeldet. Daten liegen nur auf diesem Gerät.</div><div class="knoepfe"><button class="knopf ja" id="e-anmelden">Anmelden</button></div>`}
    <h3>Claude</h3>
    ${verbunden() ? '' : `<label class="feld"><span>Anthropic API-Schlüssel (nur ohne Server nötig)</span><input id="e-key" type="password" value="${esc(e.apiKey || '')}" placeholder="sk-ant-…" autocomplete="off"></label>`}
    <label class="feld"><span>Modell</span><input id="e-modell" value="${esc(e.modell || STANDARD_MODELL)}"></label>
    <label class="feld"><span>Gründlichkeit</span><select id="e-effort">${[['low', 'schnell'], ['medium', 'mittel'], ['high', 'gründlich']].map(([v, n]) => `<option value="${v}" ${(e.effort || 'low') === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <div class="knoepfe"><button class="knopf" id="e-test">Claude testen</button></div>
    <div class="knoepfe"><button class="knopf ja" id="e-ok">Speichern</button></div>
    <h3>Daten</h3>
    <label class="feld"><span>Startpaket einfügen</span><textarea id="e-paket" style="min-height:70px" placeholder="Code aus dem Chat hier einfügen"></textarea></label>
    <div class="knoepfe"><button class="knopf" id="e-paket-ok">Startpaket laden</button></div>
    <div class="knoepfe"><button class="knopf" id="e-export">Backup sichern</button><label class="knopf">Backup laden<input id="e-import" type="file" accept="application/json,.json" hidden></label></div>
    <div class="knoepfe">${verbunden() ? '<button class="knopf" id="e-neuladen">Dieses Gerät neu laden</button>' : '<button class="knopf" id="e-demo">Beispieldaten</button><button class="knopf" id="e-loeschen" style="color:var(--o-tief)">Alles löschen</button>'}</div>
    <p class="hinweis" style="margin-top:12px">klaudi ${APP_VERSION}</p>`);
  const lies = () => ({ ...S.einst, name: $('#e-name').value.trim(), firma: $('#e-firma').value.trim(), rolle: $('#e-rolle').value, signatur: $('#e-sig').value.trim(), stil: $('#e-stil').value.trim() === STANDARD_STIL ? '' : $('#e-stil').value.trim(), apiKey: $('#e-key') ? $('#e-key').value.trim() : S.einst.apiKey, modell: $('#e-modell').value.trim() || STANDARD_MODELL, effort: $('#e-effort').value });
  $('#e-ok').onclick = async () => { await einstSpeichern(lies()); toast('Gespeichert.'); blattZu(); render(); };
  $('#e-sync') && ($('#e-sync').onclick = () => { blattZu(); synchronisieren(true); });
  $('#e-abmelden') && ($('#e-abmelden').onclick = async () => { if (!confirm('Auf diesem Gerät abmelden? Die Daten bleiben auf dem Server.')) return; await synchronisieren(); fetch(S.einst.server + '/api/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + S.einst.token } }).catch(() => {}); S.einst = await einstellungenSpeichern({ ...S.einst, token: '' }); blattZu(); render(); anmeldeBlatt(); });
  $('#e-anmelden') && ($('#e-anmelden').onclick = () => anmeldeBlatt());
  $('#e-test').onclick = async () => {
    const b = $('#e-test'); b.disabled = true; b.textContent = 'Teste …';
    try { await schluesselTesten(lies()); toast('Schlüssel funktioniert.'); } catch (err) { toast(fehlerText(err), 5000); }
    b.disabled = false; b.textContent = 'Schlüssel testen';
  };
  $('#e-paket-ok').onclick = async () => { await startpaketLaden($('#e-paket').value); };
  $('#e-export').onclick = async () => dateiTeilenOderLaden(`klaudi-backup-${isoTag(new Date())}.json`, JSON.stringify(await exportieren()), 'application/json');
  $('#e-import').onchange = async ev => {
    try { await importieren(JSON.parse(await ev.target.files[0].text())); await laden(); if (verbunden()) { await allesVormerken(Date.now()); synchronisieren(); } toast('Backup geladen.'); blattZu(); render(); } catch (err) { toast(err.message, 4000); }
  };
  $('#e-demo') && ($('#e-demo').onclick = async () => {
    const d = demoDaten();
    for (const s of Object.keys(d)) for (const o of d[s]) await speichern(s, o);
    toast('Beispieldaten geladen.'); blattZu(); S.ansicht = null; S.tab = 'projekte'; render();
    if (kiBereit()) for (const e of d.eingang) einordnen(S.eingang.find(x => x.id === e.id));
  });
  $('#e-neuladen') && ($('#e-neuladen').onclick = async () => {
    if (!confirm('Alle Daten auf diesem Gerät verwerfen und vom Server neu laden? Noch nicht abgeglichene Änderungen gehen verloren.')) return;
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
    blattZu(); S.ansicht = null; S.tab = 'projekte'; render();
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
let syncTimer, syncLaeuft = false, syncNochmal = false;
function planeSync() { clearTimeout(syncTimer); syncTimer = setTimeout(() => synchronisieren(), 1500); }
async function anwenden(a) {
  if (a.s === 'einstellungen') {
    if (a.geloescht || !a.obj) return;
    S.einst = await einstellungenSpeichern(lokalBehalten(S.einst, a.obj));
    return;
  }
  if (a.geloescht) { await db.loesche(a.s, a.id); S[a.s] = S[a.s].filter(x => x.id !== a.id); return; }
  await db.speichere(a.s, a.obj);
  const i = S[a.s].findIndex(x => x.id === a.id);
  if (i >= 0) S[a.s][i] = a.obj; else S[a.s].push(a.obj);
}
async function synchronisieren(laut = false) {
  if (!verbunden()) return;
  if (syncLaeuft) { syncNochmal = true; return; }
  syncLaeuft = true;
  try {
    const r = await abgleichen(S.einst, anwenden);
    S.einst = await einstellungenSpeichern({ ...S.einst, letzterSync: r.stand, syncDb: r.db, syncZeit: Date.now() });
    if (r.empfangen && $('#blatt').hidden) render(); else if (r.empfangen) { zeichneZahl(); }
    if (laut) toast(r.empfangen || r.hochgeladen ? `Abgeglichen (${r.hochgeladen} hoch, ${r.empfangen} runter).` : 'Alles aktuell.');
    if (kiBereit()) neueNachrichtenEinordnen().catch(() => {});
  } catch (err) {
    if (err.abgemeldet) { S.einst = await einstellungenSpeichern({ ...S.einst, token: '' }); anmeldeBlatt(); }
    else if (laut) toast(err.message, 4000);
  }
  syncLaeuft = false;
  if (syncNochmal) { syncNochmal = false; planeSync(); }
}
setInterval(() => { if (document.visibilityState === 'visible') synchronisieren(); }, 30000);

// ---------- WhatsApp direkt: der Server legt Nachrichten als Eingang ab, ein Gerät ordnet sie ein ----------
async function worker(pfad, opt = {}) {
  const r = await fetch(S.einst.server + pfad, { ...opt, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (S.einst.token || ''), ...(opt.headers || {}) } });
  if (!r.ok) throw new Error(`Server ${r.status}: ${await r.text()}`);
  return r.json();
}
const fremdGenommen = new Set();
async function neueNachrichtenEinordnen() {
  const neu = S.eingang.filter(e => e.roh && e.status === 'neu' && !S.laeuft.has(e.id) && !fremdGenommen.has(e.id));
  if (!neu.length) return;
  let meine = 0;
  for (const e of neu) {
    if (!(await nehmen(S.einst, e.id).catch(() => false))) { fremdGenommen.add(e.id); continue; }
    const tel = String(e.tel || '').replace(/\D/g, '');
    const k = tel.length >= 6 && S.kontakte.find(x => x.tel && String(x.tel).replace(/\D/g, '').replace(/^0+/, '').endsWith(tel.slice(-9)));
    if (k) { e.kontaktId = k.id; e.von = k.name; }
    e.roh = false;
    await speichern('eingang', e);
    meine++;
    einordnen(e);
  }
  if (meine) toast(`${meine} neue Nachricht${meine > 1 ? 'en' : ''}.`);
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') synchronisieren(); });

// ---------- Ereignisse ----------
document.querySelectorAll('.tab').forEach(b => b.onclick = () => { S.tab = b.dataset.tab; S.ansicht = null; S.suche = ''; render(); inhalt.scrollTop = 0; });
$('#k-home').onclick = () => { S.tab = 'projekte'; S.ansicht = null; render(); inhalt.scrollTop = 0; };
$('#k-glocke').onclick = () => { const o = offen(); if (o.length) zeigeEingang(o[0].id); else toast('Nichts offen.'); };
$('#f-sprechen').onclick = () => erfassen({ kanal: 'memo', sofortSprechen: true, projektId: S.ansicht?.typ === 'projekt' ? S.ansicht.id : '' });
$('#f-mehr').onclick = mehrMenue;

document.addEventListener('click', async ev => {
  const b = ev.target.closest('[data-a]'); if (!b) return;
  const a = b.dataset.a, id = b.dataset.id;
  const blattE = () => S.eingang.find(x => x.id === $('#blatt').dataset.eingang);
  switch (a) {
    case 'zu': blattZu(); break;
    case 'eingang': zeigeEingang(id); break;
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
    case 'aufgabe-toggle': { const x = S.aufgaben.find(t => t.id === id); x.erledigt = !x.erledigt; await speichern('aufgaben', x); render(); break; }
    case 'tag': S.tagAuswahl = b.dataset.d; render(); break;
    case 'heute': S.tagAuswahl = isoTag(new Date()); render(); break;
    case 'woche': { const d = new Date(S.tagAuswahl + 'T12:00:00'); d.setDate(d.getDate() + +b.dataset.d); S.tagAuswahl = isoTag(d); render(); break; }
    case 'tag-ics': kalenderExport(S.termine.filter(t => t.datum === S.tagAuswahl)); break;
    case 'neu-ordnen': { const e = S.eingang.find(x => x.id === id); await zuordnungAnwenden(e); e.vorlage = null; einordnen(e); zeigeEingang(id); break; }
    case 'erledigen': { const e = S.eingang.find(x => x.id === id); await allesUebernehmen(e); blattZu(); toast('Im Projekt abgelegt.'); render(); break; }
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
      await entwurfSenden(e, i); render(); if (!$('#blatt').hidden) zeigeEingang(e.id); break;
    }
    case 'vt-ok': { const e = blattE(); await zuordnungAnwenden(e); await terminUebernehmen(e, +b.dataset.i); toast('Termin übernommen.'); render(); zeigeEingang(e.id); break; }
    case 'vt-ics': {
      const e = blattE(), t = e.vorlage.termine[+b.dataset.i];
      kalenderExport([{ id: e.id + '_' + b.dataset.i, projektId: e.projektId, titel: t.titel, datum: t.datum, uhrzeit: t.uhrzeit, dauerMin: t.dauer_min, notiz: t.notiz }]);
      break;
    }
  }
});

// Entwurf per Sprache/Text korrigieren („Donnerstag lieber um 9“)
function korrigieren(e, i) {
  const x = e.vorlage.entwuerfe[i];
  const zurueck = () => zeigeEingang(e.id);
  blatt(kopfBlatt('Korrektur') + `<div class="entwurf">${esc(x.text)}</div>
    <button class="mikgross" id="k-mik">${ic('i-mic')}</button>
    <p id="k-hinweis" class="hinweis" hidden></p>
    <label class="feld"><span>Was soll anders sein?</span><textarea id="k-text" style="min-height:70px" placeholder="z.B. Donnerstag lieber um 9"></textarea></label>
    <div class="knoepfe"><button class="knopf" id="k-ab">Abbrechen</button><button class="knopf ja" id="k-ok">Übernehmen</button></div>`, { beiSchliessen: () => { erkennung?.stop(); erkennung = null; } });
  const mik = $('#k-mik');
  const los = () => {
    if (erkennung) { erkennung.stop(); return; }
    erkennung = spracheStarten({ beiText: t => $('#k-text').value = t, beiEnde: () => { erkennung = null; mik.classList.remove('laeuft'); }, beiFehler: () => { erkennung = null; mik.classList.remove('laeuft'); $('#k-hinweis').hidden = false; $('#k-hinweis').textContent = 'Nutze das Mikrofon der iPhone-Tastatur.'; $('#k-text').focus(); } });
    if (erkennung) mik.classList.add('laeuft'); else { $('#k-hinweis').hidden = false; $('#k-hinweis').textContent = 'Nutze das Mikrofon der iPhone-Tastatur.'; $('#k-text').focus(); }
  };
  mik.onclick = los; los();
  $('#k-ab').onclick = () => { erkennung?.stop(); zurueck(); };
  $('#k-ok').onclick = async () => {
    erkennung?.stop();
    const anw = $('#k-text').value.trim(); if (!anw) return zurueck();
    if (!kiBereit()) { toast('Für Korrekturen bitte am Server anmelden.'); return; }
    $('#k-ok').disabled = true; $('#k-ok').innerHTML = '<span class="denkt" style="padding:0"><i></i></span>';
    try { x.text = await ueberarbeiten(S.einst, daten(), x, anw, e); x.korrekturen = [...(x.korrekturen || []), anw]; await speichern('eingang', e); }
    catch (err) { toast(fehlerText(err), 5000); }
    zurueck();
  };
}

// ---------- Start ----------
async function start() {
  await laden();
  render();
  const q = new URLSearchParams(location.search);
  if (q.get('paket')) { await startpaketLaden(q.get('paket')); history.replaceState(null, '', location.pathname); }
  else if (!S.einst.eingerichtet || (!verbunden() && (S.einst.server || SERVER) && !S.einst.nurLokal)) anmeldeBlatt();
  await synchronisieren();
  if (q.get('text')) { erfassen({ kanal: q.get('kanal') || 'wa', text: q.get('text'), von: q.get('von') || '' }); history.replaceState(null, '', location.pathname); }
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}
start();
