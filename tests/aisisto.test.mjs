// End-to-End der aisisto-Abläufe (iPhone-Größe, ohne Server, Claude als Attrappe im Browser):
// Zuordnung mit Sicherheitswert, Rückfrage, Nicht zugeordnet, Nicht speichern/Sperre, Abfragen per Sprache,
// Nachricht und Termin per Sprache, Wochentag-Prüfung, Kollision, Suche, Archiv, Abendfrage.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { appServer, startpaket } from './umgebung.mjs';

const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = require(require.resolve('playwright', { paths: [process.env.NODE_PATH || '', '/usr/lib/node_modules', '/usr/local/lib/node_modules'] })); }
const { chromium, devices } = pw;

let browser, APP;
before(async () => { APP = await appServer(); browser = await chromium.launch(); });
after(async () => { await browser?.close(); await APP?.stop(); });

const LEER = { projekt_id: '', neues_projekt: { name: '', adresse: '' }, kontakt_id: '', neuer_kontakt: { name: '', firma: '', rolle: '', tel: '', email: '' },
  titel: '', zusammenfassung: '', chip: 'Info', dringend: false, entwuerfe: [], termine: [], aufgaben: [], vermerke: [], sicherheit: 0, rueckfrage: { frage: '', optionen: [] }, antwort_noetig: false };
const vorlage = x => ({ ...LEER, ...x });
const isoIn = tage => new Date(Date.now() + tage * 864e5).toISOString().slice(0, 10);

// Gerät mit lokalem Schlüssel und Startpaket; jede Claude-Anfrage geht an `antwort(body, art)`
async function geraet({ init } = {}) {
  const ctx = await browser.newContext({ ...devices['iPhone 14'], deviceScaleFactor: 1, acceptDownloads: true });
  const p = await ctx.newPage();
  if (init) await p.addInitScript(init);
  p.fehler = []; p.claude = []; p.antwort = () => LEER;
  p.on('pageerror', e => p.fehler.push(e.message));
  p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) p.fehler.push(m.text()); });
  p.on('dialog', d => d.accept());
  await ctx.route('https://wa.me/**', r => r.fulfill({ status: 200, contentType: 'text/html', body: 'wa' }));
  await p.route('https://api.anthropic.com/**', async r => {
    const req = r.request();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST' };
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    const body = JSON.parse(req.postData() || '{}');
    const art = JSON.stringify(body.output_config || {}).includes('"quellen"') ? 'sprechen' : 'ordnen';
    p.claude.push({ art, body });
    const inhalt = p.antwort(body, art);
    await r.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(inhalt) }], usage: { input_tokens: 1, output_tokens: 1 } }) });
  });
  await p.goto(APP.url);
  await p.click('#a-lokal');
  await p.fill('#e-key', 'sk-ant-test'); await p.fill('#e-name', 'Test Nutzer');
  await p.fill('#e-paket', startpaket()); await p.click('#e-paket-ok');
  await text(p, 'Testhaus Alpha');
  await p.evaluate(() => document.querySelector('#blatt').hidden || document.querySelector('#blatt [data-a="zu"]')?.click());
  await p.click('#f-mehr'); await p.click('#blatt [data-m="einst"]');
  if (!(await p.inputValue('#e-key'))) await p.fill('#e-key', 'sk-ant-test');
  await p.click('#e-ok');
  return { ctx, p };
}
const sichtbar = (p, sel, timeout = 8000) => p.locator(sel).first().waitFor({ state: 'visible', timeout });
const text = (p, t, timeout = 8000) => p.getByText(t, { exact: false }).first().waitFor({ state: 'visible', timeout });
const toast = (p, re, timeout = 6000) => p.waitForFunction(r => new RegExp(r).test(document.querySelector('#toast').textContent), re.source, { timeout });
const inhalt = p => p.evaluate(() => document.querySelector('#inhalt').innerText);
const eingang = p => p.evaluate(async () => (await import('/js/db.js')).db.alle('eingang'));
async function erfassen(p, { kanal = 'wa', von = '', text: t }) {
  await p.click('#f-mehr'); await p.click('#blatt [data-m="neu"]');
  await p.click(`.kanaele button[data-kanal="${kanal}"]`);
  if (von) await p.fill('#f-von', von);
  await p.fill('#f-text', t);
  await p.click('[data-a="f-speichern"]');
}
const warteBis = (fn, ms = 6000) => new Promise((ok, nein) => { const t0 = Date.now(); const lauf = async () => { try { if (await fn()) return ok(); } catch {} if (Date.now() - t0 > ms) return nein(new Error('Zeit abgelaufen')); setTimeout(lauf, 150); }; lauf(); });

test('Zuordnung: sicher und nichts zu tun → still abgelegt, ohne Antwortbedarf kein Entwurf', async () => {
  const { ctx, p } = await geraet();
  p.antwort = () => vorlage({ projekt_id: 'p_a', kontakt_id: 'k_1', titel: 'Kabel EG verlegt', zusammenfassung: 'Erika: Kabel im EG liegt.', sicherheit: 0.95, antwort_noetig: false,
    entwuerfe: [{ kontakt_id: 'k_1', empfaenger: 'Erika Elektro', kanal: 'wa', betreff: '', text: 'Danke für die Info!' }] });
  await erfassen(p, { von: 'Erika Elektro', text: 'Kabel im EG liegt.' });
  await warteBis(async () => (await eingang(p)).some(e => e.status === 'abgelegt'));
  const e = (await eingang(p)).find(e => e.text === 'Kabel im EG liegt.');
  assert.equal(e.status, 'abgelegt'); assert.equal(e.projektId, 'p_a');
  assert.equal((e.vorlage.entwuerfe || []).length, 0, 'kein Entwurf, wenn keine Antwort nötig');
  // Regel-Treffer geht an Claude mit
  assert.match(JSON.stringify(p.claude[0].body.messages), /einziges Projekt des Absenders/);
  // Kalenderhilfe steht im Kontext (Rechnen statt deuten)
  assert.match(JSON.stringify(p.claude[0].body), /KALENDERHILFE/);
  const h = await inhalt(p);
  assert.ok(!h.includes('Bitte kurz prüfen'));
  assert.match(h, /Testhaus Alpha[\s\S]*Neu/);
  // Projekt öffnen → gelesen, Chip weg
  await p.click('[data-a="projekt"]:has-text("Testhaus Alpha")');
  await text(p, 'Erika: Kabel im EG liegt.');
  await p.click('#k-home');
  // nach kurzer Zeit gilt die Nachricht als gelesen, der Chip verschwindet auch auf der Startseite
  await p.waitForFunction(() => ![...document.querySelectorAll('[data-a="projekt"]')].some(b => b.textContent.includes('Testhaus Alpha') && b.querySelector('.chip')), null, { timeout: 4000 });
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});

test('Rückfrage: unsicher → höchstens drei Projekte zur Wahl, Antwort wird gemerkt', async () => {
  const { ctx, p } = await geraet();
  p.antwort = () => vorlage({ projekt_id: '', titel: 'Estrich-Frage', zusammenfassung: 'Wann kommt der Estrich?', sicherheit: 0.6,
    rueckfrage: { frage: 'Zu welchem Projekt gehört das?', optionen: [{ text: 'Testhaus Alpha', projekt_id: 'p_a' }, { text: 'Testhaus Beta', projekt_id: 'p_b' }, { text: 'Erfunden', projekt_id: 'p_gibtsnicht' }] } });
  await erfassen(p, { kanal: 'memo', text: 'Estrich muss noch bestellt werden.' });
  await sichtbar(p, '.karte.frage');
  await text(p, 'Zu welchem Projekt gehört das?');
  assert.equal(await p.locator('.karte.frage [data-a="rf-wahl"]').count(), 2, 'nur echte Projekte');
  await sichtbar(p, '.karte.frage [data-a="rf-keine"]');
  // große Antwortknöpfe (≥ 52 px)
  const hoehe = await p.locator('.karte.frage [data-a="rf-wahl"]').first().evaluate(b => b.getBoundingClientRect().height);
  assert.ok(hoehe >= 52, 'Knopfhöhe ' + hoehe);
  await p.click('.karte.frage [data-a="rf-wahl"]:has-text("Testhaus Beta")');
  await toast(p, /Abgelegt in Testhaus Beta/);
  const e = (await eingang(p)).find(e => e.text === 'Estrich muss noch bestellt werden.');
  assert.equal(e.projektId, 'p_b'); assert.equal(e.status, 'abgelegt'); assert.equal(e.zuordnungBestaetigt, true);
  assert.ok(!(await inhalt(p)).includes('Bitte kurz prüfen'));
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});

test('Nicht zugeordnet und „Nicht speichern“: Sperre gilt ab der nächsten Nachricht, lässt sich aufheben', async () => {
  const { ctx, p } = await geraet();
  p.antwort = () => vorlage({ titel: 'Werbung Fenster', zusammenfassung: 'Werbung für Fenster', sicherheit: 0.2 });
  await erfassen(p, { von: 'Fenster Rabatt', text: 'Nur heute: Fenster 50 % günstiger!' });
  await sichtbar(p, '[data-a="nz-liste"]');
  await p.click('[data-a="nz-liste"]');
  await text(p, 'Werbung für Fenster');
  await p.click('[data-a="nz-weg"]');
  await sichtbar(p, '#ns-alle');
  await p.click('#ns-alle');
  await warteBis(async () => !(await eingang(p)).length);
  // nächste Nachricht vom selben Absender wird gar nicht erst eingeordnet
  const n = p.claude.length;
  await erfassen(p, { von: 'Fenster Rabatt', text: 'Letzte Chance!' });
  await p.waitForTimeout(800);
  assert.equal(p.claude.length, n, 'kein Claude-Aufruf für gesperrten Absender');
  assert.equal((await eingang(p)).length, 0);
  // Einstellungen: Sperre sichtbar und aufhebbar
  await p.click('#f-mehr'); await p.click('#blatt [data-m="einst"]');
  await text(p, 'Fenster Rabatt');
  await p.click('[data-a="sperre-weg"]');
  await toast(p, /wieder gespeichert/);
  assert.ok(!(await p.locator('#blatt [data-a="sperre-weg"]').count()), 'Liste leer');
  await p.click('#blatt [data-a="zu"]');
  await erfassen(p, { von: 'Fenster Rabatt', text: 'Neue Aktion' });
  await warteBis(async () => p.claude.length === n + 1);
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});

test('Wochentag und Kollision werden nachgerechnet und gewarnt', async () => {
  const { ctx, p } = await geraet();
  // 3.12.2026 ist ein Donnerstag
  p.antwort = () => vorlage({ projekt_id: 'p_a', kontakt_id: 'k_1', titel: 'Termin Estrich', zusammenfassung: 'Erika fragt nach Termin.', sicherheit: 0.95, antwort_noetig: true,
    entwuerfe: [{ kontakt_id: 'k_1', empfaenger: 'Erika Elektro', kanal: 'wa', betreff: '', text: 'Passt, Freitag, den 3.12.2026 um 8 Uhr.' }],
    termine: [{ titel: 'Elektro Nacharbeit', datum: isoIn(3), uhrzeit: '10:30', dauer_min: 0, notiz: '', kontakt_id: 'k_1', ersetzt_termin_id: '' }] });
  await erfassen(p, { von: 'Erika Elektro', text: 'Können wir Freitag machen?' });
  await text(p, 'Bitte kurz prüfen');
  await text(p, 'ist ein Donnerstag');
  const e = (await eingang(p)).find(e => e.status === 'vorgelegt');
  assert.ok(e.vorlage.warnungen.some(w => /überschneidet sich mit „Abnahme Elektro“/.test(w)), JSON.stringify(e.vorlage.warnungen));
  assert.equal(e.vorlage.termine[0].dauer_min, 60, 'Standarddauer 60 Minuten');
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});

test('Abfragen per Sprache: Antwort mit Quelle, Nachricht senden, Termin eintragen, festhalten', async () => {
  const { ctx, p } = await geraet();
  // zuerst etwas in der Akte
  p.antwort = () => vorlage({ projekt_id: 'p_a', kontakt_id: 'k_1', titel: 'Tür bestellt', zusammenfassung: 'Erika: Tür ist bestellt, kommt KW 50.', sicherheit: 0.95 });
  await erfassen(p, { von: 'Erika Elektro', text: 'Die Tür ist bestellt, kommt KW 50.' });
  await warteBis(async () => (await eingang(p)).some(e => e.status === 'abgelegt'));
  const quelle = (await eingang(p))[0];

  // 1. Frage → Antwort mit Quelle, dunkler Zuhör-Modus
  await p.click('#f-sprechen');
  await sichtbar(p, '#blatt.dunkel .zuhoeren');
  p.antwort = (b, art) => { assert.equal(art, 'sprechen'); return { art: 'frage', antwort: 'Erika sagt, die Tür kommt in KW 50.', quellen: [{ eingang_id: quelle.id, beschreibung: 'WhatsApp von Erika' }, { eingang_id: 'erfunden', beschreibung: 'gibt es nicht' }], projekt_id: 'p_a', kontakt_id: 'k_1', nachricht: null, termin: null }; };
  await p.fill('#zh-text', 'Was hat Erika zur Tür gesagt?');
  await p.click('#zh-fertig');
  await text(p, 'die Tür kommt in KW 50');
  assert.equal(await p.locator('#blatt.dunkel').count(), 0, 'Antwort im hellen Blatt');
  assert.match(JSON.stringify(p.claude.at(-1).body), /Die Tür ist bestellt/, 'Wissen geht mit');
  assert.equal(await p.locator('#blatt [data-a="eingang"]').count(), 1, 'nur echte Quellen');
  await p.click('#r-vorlesen');
  await p.click('#blatt [data-a="eingang"]');
  await text(p, 'Die Tür ist bestellt, kommt KW 50.');
  await p.click('#blatt [data-a="zu"]');

  // 2. Nachricht per Sprache → WhatsApp-Link
  await p.click('#f-sprechen');
  p.antwort = () => ({ art: 'nachricht', antwort: '', quellen: [], projekt_id: 'p_a', kontakt_id: 'k_1', nachricht: { kontakt_id: 'k_1', empfaenger: 'Erika Elektro', kanal: 'wa', betreff: '', text: 'Bitte rufen Sie mich morgen an.' }, termin: null });
  await p.fill('#zh-text', 'Schreib Erika, sie soll mich morgen anrufen.');
  await p.click('#zh-fertig');
  await sichtbar(p, '#n-ok');
  assert.equal(await p.inputValue('#n-text'), 'Bitte rufen Sie mich morgen an.');
  const neu = ctx.waitForEvent('page', { timeout: 5000 });
  await p.click('#n-ok');
  const wa = await neu; await wa.waitForLoadState();
  assert.match(wa.url(), /wa\.me\/491701234567\?text=Bitte/);
  await wa.close();

  // 3. Termin per Sprache → Kalender, Erinnerung, Kollision gewarnt
  await p.waitForTimeout(300);
  await p.click('#f-sprechen');
  p.antwort = () => ({ art: 'termin', antwort: '', quellen: [], projekt_id: 'p_a', kontakt_id: 'k_1', nachricht: null, termin: { titel: 'Baubesprechung', datum: isoIn(3), uhrzeit: '10:30', dauer_min: 60, notiz: 'mit Erika', kontakt_id: 'k_1', erinnerung_min: 60 } });
  await p.fill('#zh-text', 'Trag mir Baubesprechung ein.');
  await p.click('#zh-fertig');
  await sichtbar(p, '#t-ok');
  await text(p, 'überschneidet sich mit „Abnahme Elektro“');
  await text(p, '60 Min. vorher');
  const laden = p.waitForEvent('download', { timeout: 5000 }).catch(() => null);
  await p.click('#t-ok');
  await toast(p, /Eingetragen/);
  const dl = await laden;
  if (dl) assert.match(await dl.suggestedFilename(), /\.ics$/);
  const termine = await p.evaluate(async () => (await import('/js/db.js')).db.alle('termine'));
  const t = termine.find(t => t.titel === 'Baubesprechung');
  assert.equal(t.erinnerungMin, 60); assert.equal(t.projektId, 'p_a'); assert.equal(t.datum, isoIn(3));

  // 4. Festhalten per Sprache → wird als Notiz eingeordnet
  await p.click('#f-sprechen');
  p.antwort = (b, art) => art === 'sprechen' ? { art: 'ablage', antwort: '', quellen: [], projekt_id: 'p_b', kontakt_id: '', nachricht: null, termin: null }
    : vorlage({ projekt_id: 'p_b', titel: 'Bemusterung Fliesen', zusammenfassung: 'Fliesen bemustert', sicherheit: 0.95 });
  await p.fill('#zh-text', 'Für Beta: Fliesen sind bemustert.');
  await p.click('#zh-fertig');
  await toast(p, /Festgehalten/);
  await warteBis(async () => (await eingang(p)).some(e => e.text === 'Für Beta: Fliesen sind bemustert.' && e.status === 'abgelegt' && e.projektId === 'p_b'));
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});

test('Suche über Name, Straße, Nummer; Archiv; Abendfrage; Einstellungen', async () => {
  const { ctx, p } = await geraet();
  await p.fill('#suche', 'Musterweg 2');
  await p.waitForTimeout(200);
  let h = await inhalt(p);
  assert.match(h, /Testhaus Beta/); assert.ok(!h.includes('Testhaus Alpha'));
  assert.equal(await p.evaluate(() => document.activeElement?.id), 'suche', 'Fokus bleibt beim Tippen');
  await p.fill('#suche', '0170 1234567');
  await p.waitForTimeout(200);
  h = await inhalt(p);
  assert.match(h, /Erika Elektro/);
  await p.fill('#suche', '');
  // Beta abschließen → landet im Archiv
  await p.click('[data-a="projekt"]:has-text("Testhaus Beta")');
  await p.click('[data-a="projekt-bearbeiten"]');
  await p.selectOption('#p-status', 'abgeschlossen'); await p.click('#p-ok');
  await p.click('#k-home');
  await p.waitForTimeout(200);
  assert.equal(await p.locator('[data-a="projekt"]:has-text("Testhaus Beta")').count(), 0);
  await p.click('[data-a="archiv"]');
  await sichtbar(p, '[data-a="projekt"]:has-text("Testhaus Beta")');
  // Abendfrage in den Einstellungen einschalten (Zeit in der Vergangenheit) → Karte erscheint, „Heute nicht“ blendet sie aus
  await p.click('#f-mehr'); await p.click('#blatt [data-m="einst"]');
  await p.check('#e-abend'); await p.fill('#e-abend-zeit', '00:00'); await p.check('#e-vorlesen');
  await p.click('#e-ok');
  await text(p, 'Noch etwas vom Tag festhalten?');
  const ein = await p.evaluate(async () => (await import('/js/db.js')).einstellungen());
  assert.equal(ein.abendfrage.an, true); assert.equal(ein.abendfrage.uhrzeit, '00:00'); assert.equal(ein.vorlesenAuto, true);
  await p.click('[data-a="abend-nein"]');
  await p.waitForTimeout(200);
  assert.ok(!(await inhalt(p)).includes('Noch etwas vom Tag festhalten?'));
  // Link aus dem Kalender (?abend=1) öffnet direkt den Zuhör-Modus
  await p.goto(APP.url + '?abend=1');
  await sichtbar(p, '#blatt.dunkel .zuhoeren');
  const breit = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(breit <= 0, 'kein horizontales Scrollen');
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});

// Sprachausgabe des Geräts nachgebildet: Stimmen wie auf einem iPhone mit geladener Premium-Stimme
const SPRACHE = () => {
  window.__gesagt = []; window.__stopp = 0;
  const stimmen = [{ name: 'Samantha', lang: 'en-US', voiceURI: 'sam' }, { name: 'Anna', lang: 'de-DE', voiceURI: 'com.apple.voice.compact.de-DE.Anna' },
    { name: 'Anna (Premium)', lang: 'de-DE', voiceURI: 'com.apple.voice.premium.de-DE.Anna' }, { name: 'Markus', lang: 'de-DE', voiceURI: 'markus' }];
  window.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
  const ss = { getVoices: () => stimmen, speak: u => { window.__gesagt.push({ text: u.text, stimme: u.voice?.voiceURI, tempo: u.rate, lang: u.lang }); ss._u = u; }, cancel: () => { window.__stopp++; }, addEventListener() {} };
  Object.defineProperty(window, 'speechSynthesis', { value: ss, configurable: true });
};

test('Vorlesen: Knopf an jeder Vorlage, beste Stimme automatisch, Stimme und Tempo wählbar, zweites Tippen stoppt', async () => {
  const { ctx, p } = await geraet({ init: SPRACHE });
  p.antwort = () => vorlage({ projekt_id: 'p_a', kontakt_id: 'k_1', titel: 'Abnahme', zusammenfassung: 'Erika fragt, ob die Abnahme Freitag passt.', sicherheit: 0.95, antwort_noetig: true,
    entwuerfe: [{ kontakt_id: 'k_1', empfaenger: 'Erika Elektro', kanal: 'wa', betreff: '', text: 'Freitag passt.' }] });
  await erfassen(p, { von: 'Erika Elektro', text: 'Passt Freitag für die Abnahme?' });
  await sichtbar(p, '.karte .laut');
  await p.click('.karte .laut');
  let g = await p.evaluate(() => window.__gesagt.at(-1));
  assert.equal(g.text, 'WhatsApp von Erika Elektro. Passt Freitag für die Abnahme? Vorschlag für die Antwort an Erika Elektro: Freitag passt.');
  assert.equal(g.stimme, 'com.apple.voice.premium.de-DE.Anna', 'Premium-Stimme zuerst');
  assert.equal(await p.locator('.karte .laut.an').count(), 1);
  // zweites Tippen stoppt
  const stopp = await p.evaluate(() => window.__stopp);
  await p.click('.karte .laut');
  assert.equal(await p.evaluate(() => window.__stopp), stopp + 1);
  assert.equal(await p.locator('.karte .laut.an').count(), 0);
  // Nachricht geöffnet: Vorlesen-Knopf mit Symbol
  await p.click('.karte [data-a="eingang"]');
  await sichtbar(p, '#blatt [data-a="vorlesen"] svg');
  await p.click('#blatt [data-a="zu"]');
  // Einstellungen: deutsche Stimmen, Premium zuerst, englische fehlen
  await p.click('#f-mehr'); await p.click('#blatt [data-m="einst"]');
  await p.waitForFunction(() => document.querySelectorAll('#e-stimme option').length === 4);
  const opts = await p.$$eval('#e-stimme option', o => o.map(x => x.textContent));
  assert.deepEqual(opts, ['Automatisch: beste deutsche Stimme', 'Anna (Premium)', 'Anna (Standard)', 'Markus (Standard)']);
  await p.click('#e-probe');
  assert.match((await p.evaluate(() => window.__gesagt.at(-1))).text, /^Guten Morgen/);
  await p.selectOption('#e-stimme', 'markus');
  await p.fill('#e-tempo', '1.2');
  await p.evaluate(() => window.speechSynthesis._u.onend()); // Probe zu Ende gesprochen
  await p.click('#e-ok');
  await p.click('.karte .laut');
  g = await p.evaluate(() => window.__gesagt.at(-1));
  assert.equal(g.stimme, 'markus'); assert.equal(g.tempo, 1.2);
  const ein = await p.evaluate(async () => (await import('/js/db.js')).einstellungen());
  assert.equal(ein.stimme, 'markus'); assert.equal(ein.tempo, 1.2);
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});
