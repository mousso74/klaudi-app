// Vorlesen von überall: Texte (Node), Sprachbefehl „Lies … vor“, langes Drücken und Abspielbalken (iPhone-Größe, Claude als Attrappe).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { appServer, startpaket } from './umgebung.mjs';
import { lesenBefehl, lesenAusAuswahl, nachrichtText, standText, kontaktImText, istLesebefehl } from '../js/vorlesen.js';

// ---------- reine Funktionen ----------
const HEUTE = new Date('2026-12-01T09:00:00');
const D = {
  projekte: [
    { id: 'p1', name: 'M93 Marschnerstraße', kurznamen: ['M93', 'Marschner'], stand: { zeit: '2026-11-30T10:00:00', punkte: [{ thema: 'Stand Bau', text: 'Rohbau fertig' }, { thema: 'Offene Punkte', text: 'Fenster fehlen' }, { thema: 'Stand Bau', text: 'Dach dicht' }] }, vermerke: [{ art: 'Info', text: 'Kran weg' }] },
    { id: 'p2', name: 'Osteranger 55', kurznamen: ['Osteranger'] }],
  kontakte: [{ id: 'k1', name: 'Kian Muster' }, { id: 'k2', name: 'Erika Elektro' }, { id: 'k3', name: 'Paul Muster' }],
  eingang: [
    { id: 'e1', kanal: 'wa', kontaktId: 'k1', projektId: 'p2', text: 'Fliesen kommen morgen', zeit: '2026-12-01T06:00:00', status: 'abgelegt', gelesen: true },
    { id: 'e0', kanal: 'wa', kontaktId: 'k1', projektId: 'p2', text: 'Ältere Nachricht', zeit: '2026-11-20T06:00:00', status: 'abgelegt', gelesen: true },
    { id: 'e2', kanal: 'mail', kontaktId: 'k2', projektId: 'p1', text: 'Abnahme Freitag', zeit: '2026-11-29T06:00:00', status: 'vorgelegt', vorlage: { entwuerfe: [{ empfaenger: 'Erika Elektro', text: 'Passt' }] } },
    { id: 'e3', kanal: 'wa', kontaktId: 'k2', projektId: 'p1', richtung: 'aus', text: 'Danke', zeit: '2026-11-30T06:00:00', status: 'erledigt' }],
  aufgaben: [{ id: 'a1', projektId: 'p1', text: 'Fenster bestellen', faellig: '2026-12-05' }, { id: 'a2', projektId: 'p1', text: 'Erledigtes', erledigt: true }],
  termine: [{ id: 't1', projektId: 'p1', titel: 'Baubesprechung', datum: '2026-12-02', uhrzeit: '10:00', kontaktId: 'k2' }, { id: 't2', projektId: 'p2', titel: 'Fliesen', datum: '2026-12-10', uhrzeit: '' }]
};
const lies = (s, opt = {}) => lesenBefehl(s, D, { heute: HEUTE, ...opt });

test('Lesebefehl erkennen, sonst bleibt es eine Frage', () => {
  for (const s of ['Lies mir den Bautenstand M93 vor', 'Kannst du mir die Termine vorlesen?', 'Lese die Aufgaben vor']) assert.ok(istLesebefehl(s), s);
  for (const s of ['Was hat Kian gesagt?', 'Schreib Erika, dass es passt', 'Lieferung kommt vormittags']) assert.equal(lies(s), null, s);
});

test('„Lies mir den Bautenstand M93 vor“ → ganzer Stand, nach Themen', () => {
  const r = lies('Lies mir den Bautenstand M93 vor');
  assert.equal(r.titel, 'Stand M93 Marschnerstraße');
  assert.equal(r.text, 'Stand M93 Marschnerstraße, gestern, 10:00 Uhr. Stand Bau: Rohbau fertig. Dach dicht. Offene Punkte: Fenster fehlen.');
  assert.match(lies('Lies den Stand von Marschner vor').text, /Rohbau fertig/);
  assert.match(lies('Lies mir den Stand vor', { gesetzt: 'p1' }).text, /Rohbau fertig/, 'auf der Projektseite gilt das Projekt');
  assert.deepEqual(lies('Lies mir den Stand vor'), { unklar: true }, 'ohne Projekt entscheidet Claude');
  assert.match(lies('Lies den Stand von Osteranger vor').text, /noch keinen Stand/);
});

test('„Lies die letzte Nachricht von Kian vor“ → Originaltext, auch auf einer anderen Projektseite', () => {
  const r = lies('Lies die letzte Nachricht von Kian vor');
  assert.equal(r.text, 'WhatsApp von Kian Muster, heute, 6:00 Uhr. Fliesen kommen morgen.');
  assert.deepEqual(lies('Lies die letzte Nachricht von Kian vor', { gesetzt: 'p1' }), r, 'Person genannt: Projektseite schränkt nicht ein');
  // offene Antwort wird mitgelesen, gesendete Nachrichten zählen nicht als „letzte Nachricht von“
  assert.equal(lies('Lies die letzte Nachricht von Erika vor').text, 'E-Mail von Erika Elektro, Sonntag 29. November. Abnahme Freitag. Vorschlag für die Antwort an Erika Elektro: Passt.');
  assert.match(lies('Lies mir die letzten zwei Nachrichten von Kian vor').text, /^2 Nachrichten von Kian Muster\. .*Fliesen kommen morgen.*Ältere Nachricht/);
  assert.match(lies('Lies mir die neuen Nachrichten vor').text, /^Eine neue Nachricht\. E-Mail von Erika/);
  assert.match(lies('Lies die letzte Mail vor').text, /^E-Mail von Erika/);
  // „Muster“ passt auf zwei Kontakte → Claude entscheidet
  assert.deepEqual(kontaktImText('Nachricht von Muster', D.kontakte), { mehrdeutig: true });
  assert.deepEqual(lies('Lies die Nachricht von Muster vor'), { unklar: true });
  assert.equal(kontaktImText('von Paul Muster', D.kontakte).id, 'k3');
  assert.deepEqual(lies('Lies vor, was der Elektriker geschrieben hat'), { unklar: true });
});

test('Aufgaben, Termine, Vermerke vorlesen', () => {
  assert.equal(lies('Lies mir die Aufgaben von M93 vor').text, 'Eine offene Aufgabe in M93 Marschnerstraße. Fenster bestellen. Fällig Samstag 5. Dezember.');
  assert.match(lies('Lies die Aufgaben vor').text, /M93 Marschnerstraße: Fenster bestellen/);
  assert.equal(lies('Lies mir die Termine morgen vor').text, 'Ein Termin morgen, Mittwoch 2. Dezember. 10:00 Uhr: Baubesprechung, M93 Marschnerstraße, mit Erika Elektro.');
  assert.equal(lies('Lies die Termine heute vor').text, 'Keine Termine heute.');
  assert.equal(lies('Lies die Termine von Osteranger vor').text, 'Ein Termin in Osteranger 55, Donnerstag 10. Dezember. Ganztägig: Fliesen.');
  assert.equal(lies('Lies die Vermerke von M93 vor').text, 'Vermerke M93 Marschnerstraße. Info: Kran weg.');
});

test('Auswahl von Claude → Text aus den echten Daten', () => {
  assert.match(lesenAusAuswahl({ was: 'nachrichten', eingang_ids: ['e2', 'gibtsnicht'], projekt_id: '' }, D, { heute: HEUTE }).text, /^E-Mail von Erika Elektro.*Abnahme Freitag/);
  assert.equal(lesenAusAuswahl({ was: 'nachrichten', eingang_ids: ['gibtsnicht'], projekt_id: '' }, D), null);
  assert.equal(lesenAusAuswahl({ was: 'stand', eingang_ids: [], projekt_id: 'p1' }, D).titel, 'Stand M93 Marschnerstraße');
  assert.equal(lesenAusAuswahl({ was: '', eingang_ids: [], projekt_id: '' }, D), null);
  assert.equal(standText({ name: 'X' }), 'Für X gibt es noch keinen Stand.');
  // lange Mails: Zusammenfassung statt Signaturen vorlesen
  const lang = { kanal: 'mail', kontaktId: 'k2', text: 'x'.repeat(1500), zeit: '2026-12-01T08:00:00', vorlage: { zusammenfassung: 'Erika bestätigt Freitag.' } };
  assert.equal(nachrichtText(lang, D, { heute: HEUTE }), 'E-Mail von Erika Elektro, heute, 8:00 Uhr. Zusammengefasst: Erika bestätigt Freitag.');
});

// ---------- in der App ----------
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
const SPRECH_LEER = { art: 'frage', antwort: '', quellen: [], projekt_id: '', kontakt_id: '', nachricht: { kontakt_id: '', empfaenger: '', kanal: '', betreff: '', text: '' }, termin: { titel: '', datum: '', uhrzeit: '', dauer_min: 0, notiz: '', kontakt_id: '', erinnerung_min: 0 }, vorlesen: { was: '', eingang_ids: [], projekt_id: '' } };

// Sprachausgabe des Geräts mitschreiben: was gelesen wird, Pause/Weiter; Ende per window.__ende()
const SPRACHE = () => {
  window.__gelesen = []; window.__ereignisse = [];
  let letzte = null;
  const s = window.speechSynthesis;
  s.speak = u => { letzte = u; window.__gelesen.push(u.text); };
  s.cancel = () => { window.__ereignisse.push('cancel'); };
  s.pause = () => window.__ereignisse.push('pause');
  s.resume = () => window.__ereignisse.push('resume');
  window.__ende = () => letzte?.onend?.();
};

async function geraet() {
  const ctx = await browser.newContext({ ...devices['iPhone 14'], deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  await p.addInitScript(SPRACHE);
  p.fehler = []; p.claude = []; p.antwort = () => LEER;
  p.on('pageerror', e => p.fehler.push(e.message));
  p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) p.fehler.push(m.text()); });
  p.on('dialog', d => d.accept());
  await p.route('https://api.anthropic.com/**', async r => {
    const req = r.request();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST' };
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    const body = JSON.parse(req.postData() || '{}');
    const fmt = JSON.stringify(body.output_config || {});
    const art = fmt.includes('"punkte"') ? 'stand' : fmt.includes('"quellen"') ? 'sprechen' : 'ordnen';
    p.claude.push({ art, body });
    const inhalt = p.antwort(body, art);
    await r.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(inhalt) }], usage: { input_tokens: 1, output_tokens: 1 } }) });
  });
  await p.goto(APP.url);
  await p.click('#a-lokal');
  await p.fill('#e-key', 'sk-ant-test'); await p.fill('#e-name', 'Test Nutzer');
  await p.fill('#e-paket', startpaket()); await p.click('#e-paket-ok');
  await p.click('.tab[data-tab="projekte"]');
  await p.getByText('Testhaus Alpha').first().waitFor();
  await p.evaluate(() => document.querySelector('#blatt').hidden || document.querySelector('#blatt [data-a="zu"]')?.click());
  await p.click('#f-mehr'); await p.click('#blatt [data-m="einst"]');
  if (!(await p.inputValue('#e-key'))) await p.fill('#e-key', 'sk-ant-test');
  await p.click('#e-ok');
  // eine abgelegte WhatsApp von Erika in Alpha
  p.antwort = () => vorlage({ projekt_id: 'p_a', kontakt_id: 'k_1', titel: 'Tür bestellt', zusammenfassung: 'Erika: Tür kommt KW 50.', sicherheit: 0.95 });
  await p.click('#f-mehr'); await p.click('#blatt [data-m="neu"]');
  await p.click('.kanaele button[data-kanal="wa"]');
  await p.fill('#f-von', 'Erika Elektro'); await p.fill('#f-text', 'Die Tür ist bestellt, kommt KW 50.');
  await p.click('[data-a="f-speichern"]');
  for (let i = 0; i < 60 && !(await eingang(p)).some(e => e.status === 'abgelegt'); i++) await p.waitForTimeout(150);
  assert.ok((await eingang(p)).some(e => e.status === 'abgelegt' && e.projektId === 'p_a'), 'Nachricht abgelegt');
  p.antwort = () => LEER;
  return { ctx, p };
}
const eingang = p => p.evaluate(async () => (await import('/js/db.js')).db.alle('eingang'));
const gelesen = p => p.evaluate(() => window.__gelesen.at(-1) || '');
const balken = p => p.evaluate(() => { const b = document.querySelector('#vbalken'); return { an: !b.hidden, titel: b.querySelector('#vb-titel').textContent, zustand: b.querySelector('#vb-zustand').textContent }; });
async function sagen(p, satz) {
  await p.click('#f-sprechen');
  await p.locator('#zh-text').waitFor();
  await p.fill('#zh-text', satz);
  await p.click('#zh-fertig');
}
// Gedrückt halten mit dem Finger (Touch über CDP, wie auf dem iPhone): halten, prüfen, loslassen
async function halten(p, sel, { ms = 800, vorLoslassen } = {}) {
  const el = p.locator(sel).first();
  await el.scrollIntoViewIfNeeded();
  const b = await el.boundingBox();
  const pt = [{ x: b.x + Math.min(40, b.width / 2), y: b.y + b.height / 2 }];
  const cdp = await p.context().newCDPSession(p);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt });
  await p.waitForTimeout(ms);
  await vorLoslassen?.();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await p.waitForTimeout(250);
  await cdp.detach();
}

test('Sprachbefehl: „Lies die letzte Nachricht von Erika vor“ liest sofort, ohne Claude; Balken mit Pause, Weiter, Stopp', async () => {
  const { ctx, p } = await geraet();
  const vorher = p.claude.length;
  await sagen(p, 'Lies die letzte Nachricht von Erika vor');
  await p.waitForFunction(() => window.__gelesen.length > 0);
  assert.match(await gelesen(p), /^WhatsApp von Erika Elektro, heute, \d+:\d\d Uhr\. Die Tür ist bestellt, kommt KW 50\.$/);
  assert.equal(p.claude.length, vorher, 'kein Claude-Aufruf');
  assert.equal(await p.locator('#blatt').isHidden(), true, 'Zuhör-Blatt ist zu');
  assert.deepEqual(await balken(p), { an: true, titel: 'Nachricht von Erika Elektro', zustand: 'Liest vor' });
  // Balken: daumengroße Tasten, über dem Sprech-Knopf, ohne ihn zu verdecken
  await p.waitForTimeout(300); // Einblenden abwarten
  const [vb, fuss] = await Promise.all(['#vb-stopp', '#f-sprechen'].map(s => p.locator(s).boundingBox()));
  assert.ok(vb.height >= 52 && vb.width >= 52, 'Stopp ist groß genug');
  assert.ok(vb.y + vb.height <= fuss.y, 'Balken liegt über dem Sprech-Knopf');
  await p.click('#vb-pause');
  assert.equal((await balken(p)).zustand, 'Pausiert');
  assert.equal(await p.getAttribute('#vb-pause', 'aria-label'), 'Weiter');
  await p.click('#vb-pause');
  assert.equal((await balken(p)).zustand, 'Liest vor');
  assert.deepEqual((await p.evaluate(() => window.__ereignisse)).filter(x => x !== 'cancel'), ['pause', 'resume']);
  await p.click('#vb-stopp');
  assert.equal((await balken(p)).an, false, 'Stopp blendet den Balken aus');
  // Ende der Ausgabe blendet ihn ebenfalls aus
  await sagen(p, 'Lies mir die Termine von Alpha vor');
  await p.waitForFunction(() => window.__gelesen.length > 1);
  assert.match(await gelesen(p), /^Ein Termin in Testhaus Alpha, \w+ \d+\. \w+\. 10:00 Uhr: Abnahme Elektro\.$/);
  assert.equal((await balken(p)).titel, 'Termine Testhaus Alpha');
  await p.evaluate(() => window.__ende());
  await p.waitForFunction(() => document.querySelector('#vbalken').hidden);
  assert.equal(p.claude.length, vorher, 'immer noch kein Claude-Aufruf');
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});

test('Sprachbefehl unklar → Claude wählt aus, gelesen wird der Originaltext', async () => {
  const { ctx, p } = await geraet();
  const id = (await p.evaluate(async () => (await import('/js/db.js')).db.alle('eingang')))[0].id;
  p.antwort = (b, art) => { assert.equal(art, 'sprechen'); return { ...SPRECH_LEER, art: 'vorlesen', antwort: 'Ich lese die Nachricht vor.', vorlesen: { was: 'nachrichten', eingang_ids: [id], projekt_id: '' } }; };
  await sagen(p, 'Lies vor, was der Elektriker geschrieben hat');
  await p.waitForFunction(() => window.__gelesen.length > 0);
  assert.match(await gelesen(p), /^WhatsApp von Erika Elektro, .*Die Tür ist bestellt, kommt KW 50\.$/);
  const anfrage = p.claude.at(-1);
  assert.equal(anfrage.art, 'sprechen');
  assert.match(JSON.stringify(anfrage.body.output_config), /"vorlesen"/, 'Schema kennt „vorlesen“');
  assert.match(anfrage.body.system, /- vorlesen: Er will sich etwas vorlesen lassen/);
  // Claude findet nichts Passendes → Antwort wird gezeigt und vorgelesen
  p.antwort = () => ({ ...SPRECH_LEER, art: 'vorlesen', antwort: 'Dazu habe ich nichts gefunden.', vorlesen: { was: 'nachrichten', eingang_ids: ['erfunden'], projekt_id: '' } });
  await sagen(p, 'Lies vor, was der Maler geschrieben hat');
  await p.getByText('Dazu habe ich nichts gefunden.').first().waitFor();
  await p.waitForFunction(() => window.__gelesen.at(-1) === 'Dazu habe ich nichts gefunden.');
  assert.equal((await balken(p)).titel, 'Antwort');
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});

test('Langes Drücken liest vor (Nachricht, Projekt, Termin, Aufgabe), kurzes Tippen öffnet wie bisher', async () => {
  const { ctx, p } = await geraet();
  // Projekt in der Liste: noch kein Stand → letzte Nachricht
  let geprueft = false;
  await halten(p, '[data-a="projekt"]:has-text("Testhaus Alpha")', { vorLoslassen: async () => {
    assert.deepEqual(await balken(p), { an: true, titel: 'Testhaus Alpha', zustand: 'Loslassen zum Vorlesen' });
    assert.equal(await p.locator('.lang-an').count(), 1, 'gedrückte Zeile ist markiert');
    assert.equal(await p.evaluate(() => window.__gelesen.length), 0, 'erst beim Loslassen');
    geprueft = true;
  } });
  assert.ok(geprueft);
  assert.match(await gelesen(p), /^Testhaus Alpha\. Noch kein Stand\. Zuletzt: WhatsApp von Erika Elektro/);
  assert.equal(await p.locator('.projektkopf').count(), 0, 'Loslassen öffnet das Projekt nicht');
  assert.equal(await p.locator('.lang-an').count(), 0);
  assert.equal((await balken(p)).zustand, 'Liest vor');

  // Kurz tippen öffnet weiterhin
  await p.click('[data-a="projekt"]:has-text("Testhaus Alpha")');
  await p.locator('.projektkopf').waitFor();
  // Stand von Hand → langes Drücken auf eine Aussage liest den ganzen Stand
  await p.evaluate(async () => {
    const { db } = await import('/js/db.js');
    const pr = (await db.alle('projekte')).find(x => x.id === 'p_a');
    pr.stand = { bis: '9999', zeit: new Date().toISOString(), punkte: [{ id: 's1', thema: 'Stand Bau', text: 'Elektro im EG fertig', quellen: [] }, { id: 's2', thema: 'Offene Punkte', text: 'Tür kommt KW 50', quellen: [] }] };
    await db.speichere('projekte', pr);
  });
  await p.reload(); await p.click('.tab[data-tab="projekte"]'); await p.locator('[data-a="projekt"]').first().waitFor();
  await p.click('[data-a="projekt"]:has-text("Testhaus Alpha")');
  await p.locator('.stand-punkt').first().waitFor();
  await halten(p, '.stand-punkt');
  assert.match(await gelesen(p), /^Stand Testhaus Alpha, heute, .*Stand Bau: Elektro im EG fertig\. Offene Punkte: Tür kommt KW 50\.$/);
  assert.equal(await p.locator('#blatt').isHidden(), true, 'Aussage-Blatt bleibt zu');
  // Verlauf-Eintrag (Nachricht)
  await p.click('details[data-klapp="verlauf"] summary');
  await halten(p, '.verlauf [data-a="eingang"]');
  assert.match(await gelesen(p), /^WhatsApp von Erika Elektro, heute, .*Die Tür ist bestellt/);
  assert.equal(await p.locator('#blatt').isHidden(), true, 'Nachricht öffnet sich nicht');
  // Aufgaben und Termine hinter der kompakten Zeile
  await halten(p, '[data-a="projekt-aufgaben"]');
  assert.match(await gelesen(p), /^Keine offenen Aufgaben in Testhaus Alpha\. Ein Termin in Testhaus Alpha, .*10:00 Uhr: Abnahme Elektro\.$/);
  // Im Blatt: Termin gedrückt halten, Balken liegt dann unten im Blatt
  await p.click('[data-a="projekt-aufgaben"]');
  await p.locator('#blatt [data-a="termin"]').waitFor();
  await halten(p, '#blatt [data-a="termin"]');
  assert.match(await gelesen(p), /10:00 Uhr: Abnahme Elektro, Testhaus Alpha\.$/);
  assert.equal(await p.locator('#t-titel, #blatt h2:has-text("Termin bearbeiten")').count(), 0, 'Termin-Formular öffnet sich nicht');
  const [vb, huelle] = await Promise.all(['#vbalken', '#blatt .blatt-huelle'].map(s => p.locator(s).boundingBox()));
  assert.ok(vb.y + vb.height <= huelle.y + huelle.height + 1, 'Balken sichtbar über dem Blatt');
  // Kalender: Tag gedrückt halten → Termine des Tages
  await p.click('#blatt [data-a="zu"]');
  await p.click('.tab[data-tab="kalender"]');
  const tag = await p.evaluate(async () => (await import('/js/db.js')).db.alle('termine').then(l => l[0].datum));
  // Termin liegt je nach Wochentag in der nächsten Woche
  if (!(await p.locator(`[data-a="tag"][data-d="${tag}"]`).count())) await p.click('[data-a="woche"][data-d="7"]');
  await halten(p, `[data-a="tag"][data-d="${tag}"]`);
  assert.match(await gelesen(p), /^Ein Termin, \w+ \d+\. \w+\. 10:00 Uhr: Abnahme Elektro/);
  // Kontakte: gedrückt halten → letzte Nachricht des Kontakts
  await p.click('.tab[data-tab="kontakte"]');
  await halten(p, '[data-a="kontakt"]:has-text("Erika Elektro")');
  assert.match(await gelesen(p), /^WhatsApp von Erika Elektro/);
  assert.equal(await p.locator('.tab[data-tab="kontakte"].an').count(), 1, 'Kontaktseite öffnet sich nicht');
  // Wischen (Finger bewegt sich) liest nicht
  const n = await p.evaluate(() => window.__gelesen.length);
  const el = await p.locator('[data-a="kontakt"]').first().boundingBox();
  const cdp = await ctx.newCDPSession(p);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: el.x + 30, y: el.y + 10 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: el.x + 30, y: el.y + 60 }] });
  await p.waitForTimeout(800);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await p.waitForTimeout(200);
  assert.equal(await p.evaluate(() => window.__gelesen.length), n, 'beim Wischen wird nichts gelesen');
  // Gedrückt halten im Suchfeld/Textfeld bleibt normales Bearbeiten
  await p.click('.tab[data-tab="projekte"]');
  await halten(p, '#suche');
  assert.equal(await p.evaluate(() => window.__gelesen.length), n, 'Suchfeld liest nicht vor');
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});

test('Lautsprecher-Taste und Abspielbalken arbeiten zusammen', async () => {
  const { ctx, p } = await geraet();
  p.antwort = () => vorlage({ projekt_id: 'p_a', kontakt_id: 'k_1', titel: 'Rückfrage Abnahme', zusammenfassung: 'Erika fragt nach der Abnahme.', sicherheit: 0.95, antwort_noetig: true,
    entwuerfe: [{ kontakt_id: 'k_1', empfaenger: 'Erika Elektro', kanal: 'wa', betreff: '', text: 'Freitag 8 Uhr passt.' }] });
  await p.click('#f-mehr'); await p.click('#blatt [data-m="neu"]');
  await p.click('.kanaele button[data-kanal="wa"]');
  await p.fill('#f-von', 'Erika Elektro'); await p.fill('#f-text', 'Wann ist die Abnahme?');
  await p.click('[data-a="f-speichern"]');
  // 1.17: Liste kompakt, Vorlesen sitzt oben in der Prüfkarte; 1.18: Prüfliste hinter der Kachel im Home
  await p.click('#k-home'); await p.click('[data-a="pruefen-auf"]');
  await p.click('.gruppe .zeile[data-a="eingang"]:has-text("Erika Elektro")');
  await p.locator('#blatt [data-a="vorlesen"]').waitFor();
  await p.click('#blatt [data-a="vorlesen"]');
  assert.match(await gelesen(p), /^WhatsApp von Erika Elektro, heute, .*Wann ist die Abnahme\? Vorschlag für die Antwort an Erika Elektro: Freitag 8 Uhr passt\.$/);
  assert.deepEqual(await balken(p), { an: true, titel: 'WhatsApp von Erika Elektro', zustand: 'Liest vor' });
  assert.equal(await p.getAttribute('#blatt [data-a="vorlesen"]', 'aria-pressed'), 'true');
  await p.click('#vb-stopp');
  assert.equal(await p.getAttribute('#blatt [data-a="vorlesen"]', 'aria-pressed'), 'false', 'Taste zeigt das Stoppen');
  assert.equal((await balken(p)).an, false);
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});
