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
  // 1.18: Start ist „Home“; Projektliste unter „Projekte“
  await p.click('.tab[data-tab="projekte"]');
  await text(p, 'Testhaus Alpha');
  await p.click('#k-home');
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
// 1.18: Prüfliste steht hinter der Kachel im Home
async function pruefliste(p) {
  await p.click('#k-home');
  await p.locator('[data-a="pruefen-auf"]').waitFor({ timeout: 6000 });
  await p.click('[data-a="pruefen-auf"]');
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
  assert.match(JSON.stringify(p.claude[0].body.messages), /einziges aktives Projekt des Absenders/);
  // Kalenderhilfe steht im Kontext (Rechnen statt deuten)
  assert.match(JSON.stringify(p.claude[0].body), /KALENDERHILFE/);
  const h = await inhalt(p);
  assert.ok(!h.includes('Bitte kurz prüfen'));
  assert.match(h, /Testhaus Alpha[\s\S]*Neu/);
  // Projekt öffnen → gelesen, Chip weg
  await p.click('[data-a="projekt"]:has-text("Testhaus Alpha")');
  await text(p, 'Erika: Kabel im EG liegt.');
  await p.click('.tab[data-tab="projekte"]');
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
  await pruefliste(p);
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
  await pruefliste(p);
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
  await text(p, '1 Absender ausgeschlossen');
  await p.click('#e-sperr summary');
  await text(p, 'Fenster Rabatt');
  await p.click('[data-a="sperre-weg"]');
  await toast(p, /wieder gespeichert/);
  assert.ok(!(await p.locator('#blatt [data-a="sperre-weg"]').count()), 'Liste leer');
  await text(p, 'Von niemandem ausgeschlossen');
  await p.click('#blatt [data-a="zu"]');
  await erfassen(p, { von: 'Fenster Rabatt', text: 'Neue Aktion' });
  await warteBis(async () => p.claude.length === n + 1);
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});

test('Nicht speichern: lange Liste als Auswahl mit Suchfeld, alphabetisch, Aufheben lässt Liste offen', async () => {
  const { ctx, p } = await geraet();
  await p.evaluate(async () => { const { einstellungen, einstellungenSpeichern } = await import('/js/db.js');
    const e = await einstellungen();
    await einstellungenSpeichern({ ...e, gesperrt: [{ name: 'Zeitarbeit Nord' }, { name: 'baumarkt Angebote', email: 'news@baumarkt.example' }, { tel: '+49 151 0000111' }, { name: 'Ärger Versand' }, { name: 'Fenster Rabatt', tel: '+49 170 0000222' }, { email: 'info@werbung.example' }] }); });
  await p.reload();
  await sichtbar(p, '#f-mehr');
  await p.click('#f-mehr'); await p.click('#blatt [data-m="einst"]');
  await text(p, '6 Absender ausgeschlossen');
  assert.equal(await p.locator('#e-sperr .sperre').first().isVisible(), false, 'Liste ist zugeklappt');
  await p.click('#e-sperr summary');
  const namen = () => p.$$eval('#e-sperr .sperre:not([hidden]) b', l => l.map(x => x.textContent));
  assert.deepEqual(await namen(), ['+49 151 0000111', 'Ärger Versand', 'baumarkt Angebote', 'Fenster Rabatt', 'info@werbung.example', 'Zeitarbeit Nord']);
  await p.fill('#e-sperr-such', 'fens');
  assert.deepEqual(await namen(), ['Fenster Rabatt']);
  await p.fill('#e-sperr-such', '0170 0000');
  assert.deepEqual(await namen(), ['Fenster Rabatt'], 'Suche nach Nummer findet unabhängig von der Schreibweise');
  await p.fill('#e-sperr-such', 'baumarkt.example');
  assert.deepEqual(await namen(), ['baumarkt Angebote'], 'Suche findet auch die Mail-Adresse');
  await p.fill('#e-sperr-such', 'xyz');
  assert.deepEqual(await namen(), []);
  await sichtbar(p, '#e-sperr-leer');
  await p.fill('#e-sperr-such', 'a');
  // ungespeicherte Eingabe im Blatt bleibt beim Aufheben erhalten
  await p.fill('#e-name', 'Noch nicht gespeichert');
  await p.locator('#e-sperr .sperre', { hasText: 'Ärger Versand' }).locator('[data-a="sperre-weg"]').click();
  await toast(p, /wieder gespeichert/);
  await text(p, '5 Absender ausgeschlossen');
  assert.equal(await p.locator('#e-sperr').getAttribute('open'), '', 'Liste bleibt offen');
  assert.equal(await p.inputValue('#e-sperr-such'), 'a', 'Suche bleibt stehen');
  assert.equal(await p.inputValue('#e-name'), 'Noch nicht gespeichert');
  assert.ok(!(await namen()).includes('Ärger Versand'));
  const gespeichert = await p.evaluate(async () => (await (await import('/js/db.js')).einstellungen()).gesperrt.map(g => g.name || g.tel || g.email));
  assert.equal(gespeichert.length, 5); assert.ok(!gespeichert.includes('Ärger Versand'));
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});

test('Lange Einträge überlappen nicht und ragen nicht seitlich heraus (Aufgaben, Termine, Projekte, Kontakte)', async () => {
  const { ctx, p } = await geraet();
  await p.evaluate(async () => { const { db } = await import('/js/db.js');
    const lang = 'Genehmigtes Regulatory Bundle (BUa2e51414d7594594bdbc24dcf49c8a2ab) der Nummer zuweisen und danach den Webhook im Konto prüfen, dann Bescheid geben';
    const heute = new Date().toISOString().slice(0, 10);
    for (let i = 0; i < 8; i++) await db.speichere('aufgaben', { id: 'a_lang' + i, text: (i % 2 ? 'Kurz ' : lang + ' ') + i, faellig: heute, erledigt: false, erstellt: new Date().toISOString() });
    for (let i = 0; i < 3; i++) await db.speichere('termine', { id: 't_lang' + i, titel: lang, datum: heute, uhrzeit: '0' + (8 + i) + ':00', erstellt: new Date().toISOString() });
    await db.speichere('kontakte', { id: 'k_lang', name: 'Sehr langer Firmenname Gebäudetechnik und Sanitärinstallationen GmbH & Co. KG', firma: lang, rolle: 'Gewerk', tel: '', email: '' });
  });
  await p.reload(); await sichtbar(p, '#f-mehr');
  for (const t of ['kalender', 'projekte', 'kontakte']) {
    await p.click(`.tab[data-tab="${t}"]`); await p.waitForTimeout(200);
    const r = await p.evaluate(() => {
      const kinder = [...document.querySelector('#inhalt').children].filter(el => el.offsetParent);
      const ueber = [];
      for (let i = 1; i < kinder.length; i++) { const a = kinder[i - 1].getBoundingClientRect(), b = kinder[i].getBoundingClientRect(); if (b.top < a.bottom - 0.5) ueber.push(kinder[i - 1].innerText.slice(0, 30)); }
      // Inhalt eines Eintrags passt in seinen Kasten
      const gequetscht = kinder.filter(el => el.scrollHeight > el.clientHeight + 1 && getComputedStyle(el).overflowY === 'visible').map(el => el.innerText.slice(0, 30));
      const breit = [...document.querySelectorAll('#inhalt *')].filter(el => el.offsetParent && el.getBoundingClientRect().right > innerWidth + 0.5).map(el => el.className + ':' + el.innerText.slice(0, 20));
      return { ueber, gequetscht, breit, n: kinder.length };
    });
    assert.ok(r.n > 3, t + ': Liste gefüllt');
    assert.deepEqual(r.ueber, [], t + ': Zeilen überlappen');
    assert.deepEqual(r.gequetscht, [], t + ': Zeilen zusammengestaucht');
    assert.deepEqual(r.breit, [], t + ': Text ragt rechts heraus');
  }
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});

test('Baustellentauglich: große Schrift und daumengroße Tasten auf allen Seiten', async () => {
  const { ctx, p } = await geraet();
  const groesse = (sel) => p.$eval(sel, el => { const r = el.getBoundingClientRect(); return { h: r.height, w: r.width, f: parseFloat(getComputedStyle(el).fontSize) }; });
  assert.ok((await groesse('body')).f >= 18, 'Grundschrift mindestens 18 px');
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && innerWidth === 390), 'Seite passt in die iPhone-Breite');
  const fuss = await p.$eval('#f-mehr', el => el.getBoundingClientRect().right);
  assert.ok(fuss <= 390, 'Mehr-Taste liegt ganz im Bild');
  // 1.17: Sprechen und Reiter unten groß (Handwerkerhände), „Mehr“ selten gebraucht oben
  assert.ok((await groesse('#f-sprechen')).h >= 64, '#f-sprechen ist daumengroß');
  assert.ok((await groesse('#f-sprechen .mik')).h >= 80, 'Mikrofon 84 px');
  assert.ok((await groesse('#f-mehr')).h >= 44, '#f-mehr mindestens 44 px');
  assert.ok((await groesse('#k-home')).h >= 70, 'Home unten groß');
  assert.equal(await p.$eval('.sch-txt', el => el.scrollWidth <= el.clientWidth), true, '„Tippen zum Sprechen“ wird nicht abgeschnitten');
  for (const t of ['home', 'projekte', 'kontakte', 'kalender']) {
    await p.click(`.tab[data-tab="${t}"]`);
    assert.ok((await groesse(`.tab[data-tab="${t}"]`)).h >= 70);
    // keine Schrift im Inhalt unter 14 px, nichts ragt seitlich heraus
    const klein = await p.evaluate(() => [...document.querySelectorAll('#inhalt *')].filter(el => el.childNodes.length && [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && el.offsetParent && parseFloat(getComputedStyle(el).fontSize) < 14).map(el => el.className + ':' + el.textContent.slice(0, 20)));
    assert.deepEqual(klein, [], t + ': Schrift zu klein');
    assert.ok(await p.evaluate(() => document.querySelector('#inhalt').scrollWidth <= document.querySelector('#inhalt').clientWidth + 1), t + ': kein seitliches Scrollen');
  }
  // Speichern bleibt im langen Einstellungsblatt unten erreichbar und ist groß
  await p.click('#f-mehr'); await p.click('#blatt [data-m="einst"]');
  const ok = await groesse('#e-ok');
  assert.ok(ok.h >= 56, 'Speichern ist groß');
  const imBild = await p.$eval('#e-ok', el => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; });
  assert.ok(imBild, 'Speichern ist ohne Scrollen sichtbar');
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
  await pruefliste(p);
  await text(p, 'Bitte kurz prüfen');
  await p.click('.gruppe [data-a="eingang"]:has-text("Erika Elektro")');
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
  await p.click('.tab[data-tab="projekte"]');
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
  await p.click('.tab[data-tab="projekte"]');
  await p.waitForTimeout(200);
  assert.equal(await p.locator('[data-a="projekt"]:has-text("Testhaus Beta")').count(), 0);
  await p.click('[data-a="archiv"]');
  await sichtbar(p, '[data-a="projekt"]:has-text("Testhaus Beta")');
  // Abendfrage in den Einstellungen einschalten (Zeit in der Vergangenheit) → Karte erscheint, „Heute nicht“ blendet sie aus
  await p.click('#f-mehr'); await p.click('#blatt [data-m="einst"]');
  await p.check('#e-abend'); await p.fill('#e-abend-zeit', '00:00'); await p.check('#e-vorlesen');
  await p.click('#e-ok');
  await p.click('#k-home');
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
    { name: 'Anna', lang: 'de-DE', voiceURI: 'com.apple.voice.premium.de-DE.Anna' }, { name: 'Markus', lang: 'de-DE', voiceURI: 'markus' },
    { name: 'Helena', lang: 'de-DE', voiceURI: 'com.apple.voice.compact.de-DE.Helena' }, { name: 'Helena', lang: 'de-DE', voiceURI: 'com.apple.speech.synthesis.voice.helena' }];
  window.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
  const ss = { getVoices: () => stimmen, speak: u => { window.__gesagt.push({ text: u.text, stimme: u.voice?.voiceURI, tempo: u.rate, lang: u.lang }); ss._u = u; }, cancel: () => { window.__stopp++; }, addEventListener() {} };
  Object.defineProperty(window, 'speechSynthesis', { value: ss, configurable: true });
};

test('Vorlesen: Knopf an jeder Vorlage, beste Stimme automatisch, Stimme und Tempo wählbar, zweites Tippen stoppt', async () => {
  const { ctx, p } = await geraet({ init: SPRACHE });
  p.antwort = () => vorlage({ projekt_id: 'p_a', kontakt_id: 'k_1', titel: 'Abnahme', zusammenfassung: 'Erika fragt, ob die Abnahme Freitag passt.', sicherheit: 0.95, antwort_noetig: true,
    entwuerfe: [{ kontakt_id: 'k_1', empfaenger: 'Erika Elektro', kanal: 'wa', betreff: '', text: 'Freitag passt.' }] });
  await erfassen(p, { von: 'Erika Elektro', text: 'Passt Freitag für die Abnahme?' });
  await pruefliste(p);
  // 1.17: Prüfliste kompakt, Vorlesen oben in der geöffneten Nachricht (lang drücken liest auch in der Liste)
  await sichtbar(p, '.gruppe [data-a="eingang"]');
  await p.click('.gruppe [data-a="eingang"]');
  await sichtbar(p, '#blatt .laut');
  await p.click('#blatt .laut');
  let g = await p.evaluate(() => window.__gesagt.at(-1));
  assert.match(g.text, /^WhatsApp von Erika Elektro, heute, \d+:\d\d Uhr\. Passt Freitag für die Abnahme\? Vorschlag für die Antwort an Erika Elektro: Freitag passt\.$/, 'mit Zeitpunkt');
  assert.equal(g.stimme, 'com.apple.voice.premium.de-DE.Anna', 'Premium-Stimme zuerst');
  assert.equal(await p.locator('#blatt .laut.an').count(), 1);
  // zweites Tippen stoppt
  const stopp = await p.evaluate(() => window.__stopp);
  await p.click('#blatt .laut');
  assert.equal(await p.evaluate(() => window.__stopp), stopp + 1);
  assert.equal(await p.locator('#blatt .laut.an').count(), 0);
  // Nachricht geöffnet: Vorlesen-Knopf mit Symbol
  await sichtbar(p, '#blatt [data-a="vorlesen"] svg');
  await p.click('#blatt [data-a="zu"]');
  // Einstellungen: deutsche Stimmen, Premium zuerst, englische fehlen
  await p.click('#f-mehr'); await p.click('#blatt [data-m="einst"]');
  await p.waitForFunction(() => document.querySelectorAll('#e-stimme option').length === 6);
  const opts = await p.$$eval('#e-stimme option', o => o.map(x => x.textContent));
  assert.deepEqual(opts, ['Automatisch: beste deutsche Stimme', 'Anna (Premium)', 'Anna (Standard)', 'Helena (Standard) 1', 'Helena (Standard) 2', 'Markus (Standard)'], 'Premium nur an der Kennung erkannt, gleiche Namen nummeriert');
  await p.click('#e-probe');
  assert.match((await p.evaluate(() => window.__gesagt.at(-1))).text, /^Guten Morgen/);
  await p.selectOption('#e-stimme', 'markus');
  await p.fill('#e-tempo', '1.2');
  await p.evaluate(() => window.speechSynthesis._u.onend()); // Probe zu Ende gesprochen
  await p.click('#e-ok');
  await p.click('.gruppe [data-a="eingang"]');
  await p.click('#blatt .laut');
  g = await p.evaluate(() => window.__gesagt.at(-1));
  assert.equal(g.stimme, 'markus'); assert.equal(g.tempo, 1.2);
  const ein = await p.evaluate(async () => (await import('/js/db.js')).einstellungen());
  assert.equal(ein.stimme, 'markus'); assert.equal(ein.tempo, 1.2);
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});

test('Projektseite: Definition, Stand mit Quelle und eigener Aussage, kompakte Zeile, Verlauf und Beteiligte eingeklappt', async () => {
  const { ctx, p } = await geraet();
  p.antwort = () => vorlage({ projekt_id: 'p_a', kontakt_id: 'k_1', titel: 'Kabel EG', zusammenfassung: 'Erika: Kabel im EG liegt.', sicherheit: 0.95 });
  await erfassen(p, { von: 'Erika Elektro', text: 'Kabel im EG liegt.' });
  await warteBis(async () => (await eingang(p)).some(e => e.status === 'abgelegt'));
  const quelle = (await eingang(p))[0];
  let standAnfragen = 0;
  p.antwort = (b, art) => { assert.equal(art, 'stand'); standAnfragen++; return { punkte: [
    { thema: 'Stand Bau', text: 'Elektro: Kabel im EG verlegt.', quellen: [quelle.id], von_hand_id: '', widerspruch: false, hinweis: '' },
    { thema: 'Offene Punkte', text: 'Abnahme Elektro am 03.12.', quellen: ['erfunden'], von_hand_id: '', widerspruch: false, hinweis: '' }] }; };
  await p.click('[data-a="projekt"]:has-text("Testhaus Alpha")');
  await text(p, 'Elektro: Kabel im EG verlegt.');
  assert.equal(standAnfragen, 1);
  const anfrage = JSON.stringify(p.claude.at(-1).body);
  assert.match(anfrage, /Kabel im EG liegt/); assert.match(anfrage, /BISHERIGER STAND/);
  // Reihenfolge: Definition (Regeln, Kurznamen) → Stand → kompakte Zeile → Verlauf/Beteiligte eingeklappt
  const h = await inhalt(p);
  const pos = x => h.toLowerCase().indexOf(x.toLowerCase());
  assert.ok(pos('Kurznamen') >= 0 && pos('Kurznamen') < pos('Aktueller Stand') && pos('Aktueller Stand') < pos('offenen Aufgaben') && pos('offenen Aufgaben') < pos('Verlauf ('), h);
  // Der Termin im Startpaket liegt drei Tage nach heute
  const tt = new Date(Date.now() + 3 * 864e5), tag = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][tt.getDay()];
  assert.ok(h.includes(`Keine offenen Aufgaben · nächster Termin ${tag} ${String(tt.getDate()).padStart(2, '0')}.${String(tt.getMonth() + 1).padStart(2, '0')}. 10:00`), h);
  assert.equal(await p.locator('details.klapp[data-klapp="beteiligte"]').getAttribute('open'), null);
  assert.equal(await p.locator('.beteiligt:has-text("Erika Elektro")').isVisible(), false, 'Beteiligte eingeklappt');
  assert.match(h, /Verlauf \(1\)/); assert.match(h, /Beteiligte \(1\)/);
  // Aussage antippen → Quelle; erfundene Quelle zählt nicht
  await p.click('.stand-punkt:has-text("Kabel im EG verlegt")');
  await sichtbar(p, `#blatt [data-a="eingang"][data-id="${quelle.id}"]`);
  await p.click('#blatt [data-a="zu"]');
  await p.click('.stand-punkt:has-text("Abnahme Elektro")');
  await text(p, 'Ohne Quelle.');
  // von Hand korrigieren → bleibt beim nächsten Fortschreiben
  await p.fill('#sp-text', 'Abnahme Elektro am 04.12. um 9 Uhr.');
  await p.click('#sp-ok');
  await text(p, 'Abnahme Elektro am 04.12. um 9 Uhr.');
  assert.match(await inhalt(p), /von dir/);
  // erneut öffnen ohne Neues: kein neuer Claude-Aufruf
  await p.click('[data-a="zurueck"]'); await p.click('[data-a="projekt"]:has-text("Testhaus Alpha")');
  await text(p, 'Aktueller Stand'); await p.waitForTimeout(500);
  assert.equal(standAnfragen, 1, 'nur wenn es Neues gibt');
  // neue Nachricht → beim Öffnen fortgeschrieben, Hand-Aussage geht als von_hand mit und bleibt
  await p.click('[data-a="zurueck"]');
  p.antwort = () => vorlage({ projekt_id: 'p_a', kontakt_id: 'k_1', titel: 'Licht', zusammenfassung: 'Erika: Licht im OG fertig.', sicherheit: 0.95 });
  await erfassen(p, { von: 'Erika Elektro', text: 'Licht im OG ist fertig.' });
  await warteBis(async () => (await eingang(p)).filter(e => e.status === 'abgelegt').length === 2);
  p.antwort = (b) => { standAnfragen++; assert.match(JSON.stringify(b), /von_hand\\":true/); return { punkte: [{ thema: 'Stand Bau', text: 'Elektro: EG und OG fertig.', quellen: [], von_hand_id: '', widerspruch: false, hinweis: '' }] }; };
  await p.click('[data-a="projekt"]:has-text("Testhaus Alpha")');
  await text(p, 'Elektro: EG und OG fertig.');
  assert.equal(standAnfragen, 2);
  assert.match(await inhalt(p), /Abnahme Elektro am 04\.12\. um 9 Uhr\./, 'Hand-Aussage bleibt, auch wenn Claude sie weglässt');
  // Beteiligte aufklappen
  await p.click('details.klapp[data-klapp="beteiligte"] summary');
  await sichtbar(p, '.beteiligt:has-text("Erika Elektro")');
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});

test('Aufgaben: Tippen öffnet, Erledigt mit Rückgängig, erledigte eingeklappt, klaudi schlägt Erledigen vor', async () => {
  const { ctx, p } = await geraet();
  p.antwort = () => ({ punkte: [] });
  await p.click('.tab[data-tab="projekte"]');
  await p.click('[data-a="projekt"]:has-text("Testhaus Alpha")');
  await p.click('[data-a="projekt-aufgaben"]');
  await p.click('#blatt [data-a="aufgabe-neu"]');
  await p.fill('#a-text', 'Kabel EG verlegen'); await p.click('#a-ok');
  await p.click('[data-a="projekt-aufgaben"]');
  await p.click('#blatt [data-a="aufgabe-neu"]');
  await p.fill('#a-text', 'Steckdosen setzen'); await p.click('#a-ok');
  await text(p, '2 offene Aufgaben');
  await p.click('[data-a="projekt-aufgaben"]');
  // Tippen hakt NICHT ab, sondern öffnet
  await p.click('#blatt [data-a="aufgabe"]:has-text("Steckdosen setzen")');
  await sichtbar(p, '#au-ok');
  const aufg = () => p.evaluate(async () => (await import('/js/db.js')).db.alle('aufgaben'));
  assert.ok((await aufg()).every(a => !a.erledigt));
  await p.click('#au-ok');
  await sichtbar(p, '#toast.aktion button');
  assert.ok((await aufg()).find(a => a.text === 'Steckdosen setzen').erledigt);
  await p.click('#toast.aktion button');
  await warteBis(async () => !(await aufg()).find(a => a.text === 'Steckdosen setzen').erledigt);
  // erledigte eingeklappt
  await p.click('#blatt [data-a="aufgabe"]:has-text("Steckdosen setzen")');
  await p.click('#au-ok');
  await sichtbar(p, '#blatt details.klapp summary:has-text("Erledigt (1)")');
  assert.equal(await p.locator('#blatt [data-a="aufgabe"]:has-text("Steckdosen setzen")').isVisible(), false);
  await p.click('#blatt [data-a="zu"]');
  await text(p, '1 offene Aufgabe');
  // klaudi erkennt in einer Nachricht, dass eine Aufgabe erledigt ist → nur Vorschlag, nicht still abgelegt
  const kabel = (await aufg()).find(a => a.text === 'Kabel EG verlegen');
  p.antwort = (b, art) => art === 'stand' ? { punkte: [] } : vorlage({ projekt_id: 'p_a', kontakt_id: 'k_1', titel: 'Kabel liegt', zusammenfassung: 'Erika: Kabel im EG liegt.', sicherheit: 0.95, aufgaben_erledigt: [{ aufgabe_id: kabel.id, grund: 'Erika: Kabel liegt' }, { aufgabe_id: 'gibtsnicht', grund: 'x' }] });
  await p.click('[data-a="zurueck"]');
  await erfassen(p, { von: 'Erika Elektro', text: 'Kabel im EG liegt.' });
  await warteBis(async () => (await eingang(p)).some(e => e.status === 'vorgelegt'));
  assert.match(JSON.stringify(p.claude.find(c => c.art === 'ordnen' && JSON.stringify(c.body).includes('Kabel im EG liegt')).body), /OFFENE AUFGABEN:[^\]]*Kabel EG verlegen/);
  await pruefliste(p);
  await text(p, 'Erledigt?');
  assert.ok(!(await aufg()).find(a => a.id === kabel.id).erledigt, 'ohne Freigabe nicht erledigt');
  await p.click('[data-a="eingang"]:has-text("Erika Elektro")');
  await sichtbar(p, '#blatt [data-a="ve-ok"]');
  assert.equal(await p.locator('#blatt [data-a="ve-ok"]').count(), 1, 'nur echte Aufgaben');
  await p.click('#blatt [data-a="ve-ok"]');
  await warteBis(async () => (await aufg()).find(a => a.id === kabel.id).erledigt);
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});

test('Nachricht mit neuer Mail-Adresse: Kontakt mit einem Tipp ergänzen statt Aufgabe, Aufgaben antippbar, klare Knöpfe', async () => {
  const { ctx, p } = await geraet();
  const aufg = () => p.evaluate(async () => (await import('/js/db.js')).db.alle('aufgaben'));
  p.antwort = (b, art) => art === 'stand' ? { punkte: [] } : vorlage({ projekt_id: 'p_a', kontakt_id: 'k_1', titel: 'Neue Mail-Adresse', zusammenfassung: 'Erika schickt ihre neue Mail-Adresse.', sicherheit: 0.95,
    vermerke: [{ art: 'Info', text: 'Neue Mail: erika.neu@elektro-test.de' }], aufgaben: [{ text: 'E-Mail erika.neu@elektro-test.de beim Kontakt hinterlegen', faellig: '' }, { text: 'Angebot Elektro prüfen', faellig: '' }] });
  await erfassen(p, { von: 'Erika Elektro', text: 'Meine neue Mail ist erika.neu@elektro-test.de' });
  await warteBis(async () => (await eingang(p)).some(e => e.status === 'vorgelegt'));
  await pruefliste(p);
  await p.click('[data-a="eingang"]:has-text("Erika Elektro")');
  // Vor dem Übernehmen: Vorschau mit Hinweis, Kontakt ergänzen mit einem Tipp
  await text(p, 'Wird auch angelegt');
  assert.equal(await p.locator('#blatt [data-a="kd-ok"]').count(), 1, 'bekannte Nummer und Adresse nicht nochmal');
  assert.equal(await p.locator('#blatt [data-a="erledigen"]').innerText(), 'Ablegen');
  assert.match(await p.locator('#blatt [data-a="neu-ordnen"]').innerText(), /Neu auswerten/);
  await p.click('#blatt [data-a="kd-ok"]');
  await text(p, 'Aufgabe abgehakt');
  const k = (await p.evaluate(async () => (await import('/js/db.js')).db.alle('kontakte'))).find(x => x.id === 'k_1');
  assert.equal(k.email, 'erika@example.com'); assert.deepEqual(k.emails, ['erika.neu@elektro-test.de']);
  assert.equal(await p.locator('#blatt [data-a="kd-ok"]').count(), 0);
  assert.equal(await p.locator('#blatt').getByText('beim Kontakt hinterlegen').count(), 0, 'Vorschlag fällt weg');
  // Übernehmen legt nur die echte Aufgabe an
  await p.click('#blatt [data-a="erledigen"]');
  await warteBis(async () => (await aufg()).length === 1);
  assert.equal((await aufg())[0].text, 'Angebot Elektro prüfen');
  // Wieder öffnen (über den Verlauf im Projekt): „Fertig“, Aufgabe antippbar, Erledigt führt zurück zur Nachricht
  await p.click('.tab[data-tab="projekte"]');
  await p.click('[data-a="projekt"]:has-text("Testhaus Alpha")');
  await p.click('details.klapp summary:has-text("Verlauf")');
  await p.click('details.klapp [data-a="eingang"]:has-text("Erika Elektro")');
  await sichtbar(p, '#blatt [data-a="aufgabe"]:has-text("Angebot Elektro prüfen")');
  assert.equal(await p.locator('#blatt [data-a="erledigen"]').innerText(), 'Fertig');
  await p.click('#blatt [data-a="aufgabe"]:has-text("Angebot Elektro prüfen")');
  await p.click('#au-ok');
  await sichtbar(p, '#blatt [data-a="erledigen"]');
  assert.ok((await aufg())[0].erledigt);
  await p.click('#blatt [data-a="erledigen"]');
  await warteBis(async () => await p.locator('#blatt').isHidden());
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});

test('Doppelte Kontakte: gleiche Handynummer automatisch, gleicher Name als Vorschlag, Beteiligte nur einmal', async () => {
  const { ctx, p } = await geraet();
  await p.evaluate(async () => {
    const { db } = await import('/js/db.js');
    await db.speichere('kontakte', { id: 'k_c1', name: 'Cem Aydin', email: 'cem@fliesen-y.de', tel: '', erstellt: '2026-11-01' });
    await db.speichere('kontakte', { id: 'k_c2', name: 'Cem', tel: '0170 5555555', erstellt: '2026-11-20' });
    await db.speichere('kontakte', { id: 'k_c3', name: 'Cem Y.', tel: '+491705555555', erstellt: '2026-11-25' });
    await db.speichere('kontakte', { id: 'k_i1', name: 'Hans Bau', email: 'info@bau.de', erstellt: '2026-11-01' });
    await db.speichere('kontakte', { id: 'k_i2', name: 'Grete Bau', email: 'info@bau.de', erstellt: '2026-11-02' });
    const pa = await db.hole('projekte', 'p_a');
    pa.beteiligte = [...pa.beteiligte, { kontaktId: 'k_c1', rolle: 'Fliesen' }, { kontaktId: 'k_c3', rolle: 'Fliesen' }, { kontaktId: 'k_c1', rolle: '' }];
    await db.speichere('projekte', pa);
    await db.speichere('eingang', { id: 'e_c3', richtung: 'ein', kanal: 'wa', von: 'Cem Y.', tel: '+491705555555', kontaktId: 'k_c3', projektId: 'p_a', text: 'Fliesen kommen', zeit: new Date().toISOString(), status: 'erledigt' });
  });
  await p.reload();
  await text(p, 'Testhaus Alpha');
  const k = () => p.evaluate(async () => (await import('/js/db.js')).db.alle('kontakte'));
  await warteBis(async () => !(await k()).some(x => x.id === 'k_c3'));
  const liste = await k();
  // gleiche Handynummer: c2 und c3 sind einer (der ältere bleibt); c1 (nur Mail) bleibt Vorschlag; Sammeladresse nie
  assert.ok(liste.some(x => x.id === 'k_c2') && liste.some(x => x.id === 'k_c1') && liste.some(x => x.id === 'k_i1') && liste.some(x => x.id === 'k_i2'));
  const e = await p.evaluate(async () => (await import('/js/db.js')).db.hole('eingang', 'e_c3'));
  assert.equal(e.kontaktId, 'k_c2', 'Nachricht wandert mit');
  let pa = await p.evaluate(async () => (await import('/js/db.js')).db.hole('projekte', 'p_a'));
  assert.deepEqual(pa.beteiligte.map(b => b.kontaktId).sort(), ['k_1', 'k_c1', 'k_c2'], 'jeder nur einmal');
  // Kontakte: „Mögliche Doppelte“ für Cem / Cem Aydin? Nur Vorname gegen vollen Namen ohne gleiche Firma → kein Vorschlag; gleicher voller Name schon
  await p.evaluate(async () => { const { db } = await import('/js/db.js'); await db.speichere('kontakte', { id: 'k_c4', name: 'Cem Aydin', tel: '0171 9999999', erstellt: '2026-11-28' }); });
  await p.reload();
  await p.click('.tab[data-tab="kontakte"]');
  await sichtbar(p, '[data-a="doppelte"]');
  await p.click('[data-a="doppelte"]');
  await text(p, 'gleicher Name');
  await p.click('#blatt [data-a="doppelt-ja"]');
  await text(p, 'Zusammengeführt');
  await warteBis(async () => !(await k()).some(x => x.id === 'k_c4'));
  const c1 = (await k()).find(x => x.id === 'k_c1');
  assert.deepEqual([c1.tel, c1.email], ['0171 9999999', 'cem@fliesen-y.de']);
  assert.equal(await p.locator('[data-a="doppelte"]').count(), 0);
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});

test('Sprechen auf der Projektseite: Projekt gesetzt und sichtbar, lässt sich abwählen', async () => {
  const { ctx, p } = await geraet();
  p.antwort = () => ({ punkte: [] });
  await p.click('.tab[data-tab="projekte"]');
  await p.click('[data-a="projekt"]:has-text("Testhaus Beta")');
  await p.click('#f-sprechen');
  await sichtbar(p, '#zh-gilt');
  assert.match(await p.textContent('#zh-gilt'), /Gilt für: Testhaus Beta/);
  p.antwort = (b, art) => art === 'sprechen' ? { art: 'ablage', antwort: 'Halte ich fest.', quellen: [], projekt_id: '', kontakt_id: '', nachricht: { kontakt_id: '', empfaenger: '', kanal: '', betreff: '', text: '' }, termin: { titel: '', datum: '', uhrzeit: '', dauer_min: 0, notiz: '', kontakt_id: '', erinnerung_min: 0 } }
    : art === 'stand' ? { punkte: [] } : vorlage({ projekt_id: '', titel: 'Notiz', zusammenfassung: 'Fenster bestellt.', sicherheit: 0.5 });
  await p.fill('#zh-text', 'Fenster sind bestellt.');
  await p.click('#zh-fertig');
  await warteBis(async () => (await eingang(p)).some(e => e.text === 'Fenster sind bestellt.'));
  assert.match(JSON.stringify(p.claude.find(c => c.art === 'sprechen').body), /spricht gerade auf der Seite des Projekts „Testhaus Beta“/);
  const memo = (await eingang(p)).find(e => e.text === 'Fenster sind bestellt.');
  assert.equal(memo.projektId, 'p_b');
  // abgewählt: kein gesetztes Projekt
  await p.click('#f-sprechen');
  await p.click('#zh-gilt-weg');
  assert.equal(await p.locator('#zh-gilt').count(), 0);
  const n = p.claude.length;
  await p.fill('#zh-text', 'Allgemeine Notiz.');
  await p.click('#zh-fertig');
  await warteBis(async () => p.claude.length > n);
  assert.doesNotMatch(JSON.stringify(p.claude[n].body), /spricht gerade auf der Seite/);
  await ctx.close();
});
