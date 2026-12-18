// End-to-End: App in iPhone-Größe (Playwright), echter Worker, Attrappen für Claude und WhatsApp.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { worker, attrappe, appServer, PASSWORT, ANTHROPIC_KEY, OPENAI_KEY, APP_SECRET, VERIFY_TOKEN, signatur, waNachricht, startpaket } from './umgebung.mjs';

const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = require(require.resolve('playwright', { paths: [process.env.NODE_PATH || '', '/usr/lib/node_modules', '/usr/local/lib/node_modules'] })); }
const { chromium, devices } = pw;

const VORLAGE = {
  projekt_id: 'p_a', neues_projekt: { name: '', adresse: '' }, kontakt_id: 'k_1', neuer_kontakt: { name: '', firma: '', rolle: '', tel: '', email: '' },
  titel: 'Kabel verlegt · Alpha', zusammenfassung: 'Erika meldet: Kabel liegt, Abnahme kann kommen.', chip: 'Info', dringend: false,
  entwuerfe: [{ kontakt_id: 'k_1', empfaenger: 'Erika Elektro', kanal: 'wa', betreff: '', text: 'Danke, passt. Abnahme wie geplant.' }],
  termine: [], aufgaben: [], vermerke: [{ art: 'Info', text: 'Kabel verlegt' }],
  sicherheit: 0.92, rueckfrage: { frage: '', optionen: [] }, antwort_noetig: true
};

let browser, W, A, APP, APP_LOKAL;
before(async () => {
  A = await attrappe();
  A.claudeAntwort = () => VORLAGE;
  W = await worker({ APP_PASSWORT: PASSWORT, ANTHROPIC_API_KEY: ANTHROPIC_KEY, APP_SECRET, VERIFY_TOKEN, WA_TOKEN: 'wa-token', WA_PHONE_ID: '555', ANTHROPIC_URL: A.url, GRAPH_URL: A.url, STT_URL: A.url + '/stt', APP_ORIGIN: 'https://mousso74.github.io', OPENAI_API_KEY: OPENAI_KEY, OPENAI_URL: A.url + '/v1' });
  APP = await appServer({ server: W.url });
  APP_LOKAL = await appServer();
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); await APP?.stop(); await APP_LOKAL?.stop(); await W?.stop(); await A?.stop(); });

async function geraet(url) {
  const ctx = await browser.newContext({ ...devices['iPhone 14'], deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  p.fehler = []; p.anfragen = [];
  p.on('pageerror', e => p.fehler.push(e.message));
  p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) p.fehler.push(m.text()); });
  p.on('dialog', d => d.accept());
  p.on('request', r => p.anfragen.push({ url: r.url(), headers: r.headers() }));
  await p.goto(url);
  return { ctx, p };
}
const sichtbar = (p, sel, timeout = 8000) => p.locator(sel).first().waitFor({ state: 'visible', timeout });
const text = (p, t, timeout = 8000) => p.getByText(t, { exact: false }).first().waitFor({ state: 'visible', timeout });
const weg = (p, t, timeout = 8000) => p.waitForFunction(x => !document.querySelector('#inhalt').innerText.includes(x), t, { timeout });
// Ab 1.14 steht die ganze Projektliste eingeklappt unter „Heute“: ob ein Projekt angekommen ist, über die Suche prüfen
async function projektDa(p, name, timeout = 8000) {
  await p.click('.tab[data-tab="projekte"]'); // 1.18: Start ist „Home“
  await sichtbar(p, '#suche', timeout);
  await p.fill('#suche', name);
  await p.locator('#inhalt .plist[data-a="projekt"]', { hasText: name }).first().waitFor({ state: 'visible', timeout });
  await p.fill('#suche', '');
}
async function abgleichen(p) {
  // Die Meldung kann sofort von der nächsten überschrieben werden („1 neue Nachricht.“), daher jede Änderung mitschreiben
  await p.evaluate(() => { window.__sync = false; const t = document.querySelector('#toast'); window.__syncBeob?.disconnect();
    window.__syncBeob = new MutationObserver(() => { if (/Abgeglichen|Alles aktuell/.test(t.textContent)) window.__sync = true; }); window.__syncBeob.observe(t, { childList: true, characterData: true, subtree: true, attributes: true }); });
  await p.click('#f-mehr');
  await p.click('#blatt [data-m="sync"]');
  await p.waitForFunction(() => window.__sync, null, { timeout: 10000 });
  await p.waitForTimeout(300);
}
async function anmelden(p, passwort = PASSWORT) {
  await sichtbar(p, '#a-pw');
  assert.equal(await p.locator('#a-server').isVisible(), false, 'Server-Adresse ist fest eingestellt und bleibt verborgen');
  await p.fill('#a-pw', passwort);
  await p.click('#a-ok');
}

test('Zwei iPhones: Anmeldung, Startpaket, Sync, Löschen, WhatsApp, Claude über Server, Senden', async () => {
  const a = await geraet(APP.url);
  // falsches Passwort
  await anmelden(a.p, 'falsch');
  await a.p.waitForFunction(() => document.querySelector('#a-fehler')?.textContent === 'Passwort falsch.', null, { timeout: 5000 });
  // richtig, leeres Konto → Startpaket
  await a.p.fill('#a-pw', PASSWORT); await a.p.click('#a-ok');
  await sichtbar(a.p, '#sp-code');
  await a.p.fill('#sp-code', startpaket());
  await a.p.click('#sp-ok');
  await projektDa(a.p, 'Testhaus Alpha');
  await a.p.waitForTimeout(2500); // Hintergrund-Abgleich nach Änderung (1,5 s)

  // Gerät B meldet sich an und hat sofort alles
  const b = await geraet(APP.url);
  await anmelden(b.p);
  await projektDa(b.p, 'Testhaus Alpha');
  await projektDa(b.p, 'Testhaus Beta');
  assert.equal(await b.p.locator('#sp-code').isVisible().catch(() => false), false, 'B soll kein Startpaket verlangen');
  // Einstellungen (Name, Signatur) kamen mit, Gerätedaten nicht
  await b.p.click('#f-mehr'); await b.p.click('#blatt [data-m="einst"]');
  assert.equal(await b.p.inputValue('#e-name'), 'Test Nutzer');
  assert.equal(await b.p.inputValue('#e-sig'), 'Viele Grüße Test');
  assert.equal(await b.p.locator('#e-key').count(), 0, 'kein API-Schlüssel-Feld, wenn angemeldet');
  await b.p.click('#blatt [data-a="zu"]').catch(() => b.p.keyboard.press('Escape'));

  // A legt Projekt an → B sieht es
  await a.p.click('[data-a="neues-projekt"]');
  await a.p.fill('#p-name', 'Testhaus Gamma'); await a.p.click('#p-ok');
  await a.p.waitForTimeout(2500);
  await abgleichen(b.p);
  await b.p.click('[data-a="zurueck"]').catch(() => {});
  await projektDa(b.p, 'Testhaus Gamma');

  // B ändert, A ändert danach dasselbe Projekt: spätere Änderung gewinnt überall
  await b.p.click('.tab[data-tab="projekte"]');
  await b.p.click('[data-a="projekt"][data-id]:has-text("Testhaus Gamma")');
  await b.p.click('[data-a="projekt-bearbeiten"]');
  await b.p.fill('#p-adresse', 'Adresse von B'); await b.p.click('#p-ok');
  await b.p.waitForTimeout(2500);
  await abgleichen(a.p);
  await a.p.click('.tab[data-tab="projekte"]');
  await a.p.click('[data-a="projekt"][data-id]:has-text("Testhaus Gamma")');
  await text(a.p, 'Adresse von B');
  await a.p.click('[data-a="projekt-bearbeiten"]');
  await a.p.fill('#p-adresse', 'Adresse von A'); await a.p.click('#p-ok');
  await a.p.waitForTimeout(2500);
  await abgleichen(b.p);
  await text(b.p, 'Adresse von A');

  // B löscht das Projekt → bei A weg
  await b.p.click('[data-a="projekt-bearbeiten"]');
  await b.p.click('#p-weg');
  await b.p.waitForTimeout(2500);
  await a.p.click('.tab[data-tab="projekte"]');
  await abgleichen(a.p);
  await weg(a.p, 'Testhaus Gamma');

  // WhatsApp-Nachricht kommt beim Server an (App beider Geräte offen)
  const vorher = A.claude.length;
  const body = waNachricht({ id: 'wamid.e2e1', von: '491701234567', name: 'Erika WA', text: 'Kabel liegt, Abnahme kann kommen.' });
  const r = await fetch(W.url + '/webhook', { method: 'POST', body, headers: { 'x-hub-signature-256': signatur(body) } });
  assert.equal(r.status, 200);
  await Promise.all([abgleichen(a.p), abgleichen(b.p)]);
  // genau ein Gerät ordnet ein
  await new Promise(r => setTimeout(r, 2500));
  assert.equal(A.claude.length - vorher, 1, 'genau ein Claude-Aufruf für die Nachricht');
  const anfrage = A.claude.at(-1);
  assert.equal(anfrage.headers['x-api-key'], ANTHROPIC_KEY, 'Schlüssel kommt vom Server');
  assert.match(JSON.stringify(anfrage.body.messages), /Kabel liegt/);
  // beide Geräte zeigen die Vorlage mit Entwurf
  await abgleichen(a.p); await abgleichen(b.p);
  // 1.17: Liste kompakt, Entwurf steht in der Prüfkarte
  for (const g of [a, b]) {
    await g.p.click('#k-home'); await g.p.click('[data-a="pruefen-auf"]'); // 1.18: Prüfliste hinter der Kachel
    await text(g.p, 'Erika Elektro'); // Kontakt über die Nummer erkannt
    await g.p.click('.gruppe .zeile[data-a="eingang"]:has-text("Erika Elektro")');
    await text(g.p, 'Danke, passt. Abnahme wie geplant.');
  }
  await a.p.click('#blatt [data-a="zu"]');
  // Senden auf B → geht direkt über die WhatsApp Cloud API raus
  const gVorher = A.graph.length;
  await b.p.click('#blatt .pk-fuss [data-a="ew-senden"]');
  await b.p.waitForFunction(() => /Gesendet/.test(document.querySelector('#toast').textContent), null, { timeout: 5000 });
  const raus = A.graph.slice(gVorher).find(g => g.url.endsWith('/messages'));
  assert.ok(raus, 'Nachricht an Cloud API');
  assert.equal(JSON.parse(raus.body).to, '491701234567');
  assert.equal(JSON.parse(raus.body).text.body, 'Danke, passt. Abnahme wie geplant.');
  await b.p.waitForTimeout(2500);
  await abgleichen(a.p);
  await weg(a.p, 'Danke, passt. Abnahme wie geplant.');

  // Kein Gerät hat je mit einem echten Schlüssel direkt bei Anthropic angefragt
  for (const g of [a, b]) {
    assert.equal(g.p.anfragen.filter(x => x.url.includes('api.anthropic.com')).length, 0);
    assert.equal(g.p.anfragen.filter(x => JSON.stringify(x.headers).includes(ANTHROPIC_KEY)).length, 0);
  }

  // Kalender-Abo: A holt den geheimen Link, der Feed enthält die Termine vom Server
  await a.p.click('.tab[data-tab="kalender"]');
  await a.p.click('[data-a="kal-abo"]');
  await sichtbar(a.p, '#blatt a[href^="webcal:"]');
  const abo = (await a.p.getAttribute('#blatt a[href^="webcal:"]', 'href')).replace(/^webcal:/, 'http:');
  assert.ok(abo.startsWith(W.url.replace(/^https?:/, 'http:') + '/kalender/'), abo);
  const feed = await (await fetch(abo)).text();
  assert.match(feed, /BEGIN:VCALENDAR[\s\S]*Testhaus Alpha · Abnahme Elektro/);
  await a.p.click('#blatt [data-a="zu"]');
  await a.p.click('.tab[data-tab="projekte"]');

  // Gmail verbinden: Skript holen, eine Mail kommt über den geheimen Link, A ordnet sie mit Claude ein
  await a.p.click('#f-mehr'); await a.p.click('#blatt [data-m="einst"]');
  await a.p.click('#blatt [data-a="gmail"]');
  await sichtbar(a.p, '#gm-skript');
  const skript = await a.p.inputValue('#gm-skript');
  const ziel = skript.match(/const KLAUDI = '([^']+)'/)[1];
  await a.p.click('#blatt [data-a="zu"]');
  const vorMail = A.claude.length;
  A.claudeAntwort = () => ({ ...VORLAGE, titel: 'Mail Abnahme', zusammenfassung: 'Erika fragt per Mail nach der Abnahme.', entwuerfe: [{ kontakt_id: 'k_1', empfaenger: 'Erika Elektro', kanal: 'mail', betreff: 'Re: Abnahme', text: 'Freitag passt.' }] });
  const rm = await fetch(ziel, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nachrichten: [{ id: 'mail1', von: 'Erika Elektro', email: 'erika@example.com', cc: '', betreff: 'Abnahme', text: 'Passt Freitag für die Abnahme?', zeit: new Date().toISOString(), anhaenge: [] }] }) });
  assert.equal(rm.status, 200);
  await abgleichen(a.p);
  await a.p.click('#k-home'); await a.p.locator('[data-a="pruefen-auf"]').waitFor(); await a.p.click('[data-a="pruefen-auf"]');
  await text(a.p, 'Erika fragt per Mail nach der Abnahme.');
  assert.match(JSON.stringify(A.claude.slice(vorMail).map(x => x.body.messages)), /E-Mail erika@example.com/);
  A.claudeAntwort = () => VORLAGE;

  // Verbindungen in den Einstellungen: Stand je Anbindung sichtbar, Kalender lässt sich trennen
  await a.p.click('#f-mehr'); await a.p.click('#blatt [data-m="einst"]');
  await sichtbar(a.p, '#verb .verb[data-art="kalender"] .verb-stand.an');
  assert.match(await a.p.textContent('#verb .verb[data-art="kalender"]'), /Zuletzt vom iPhone abgerufen/);
  const gm = await a.p.textContent('#verb .verb[data-art="gmail"]');
  assert.match(gm, /Verbunden/); assert.match(gm, /zuletzt gemeldet/); assert.match(gm, /neue Fassung des Skripts/, 'Mail ohne Skriptversion → Hinweis');
  assert.match(await a.p.textContent('#verb .verb[data-art="unipile"]'), /Auf dem Server nicht eingerichtet/);
  assert.match(await a.p.textContent('#verb .verb[data-art="twilio"]'), /Auf dem Server nicht eingerichtet/);
  assert.equal(await a.p.locator('#verb .verb[data-art="unipile"] button').count(), 0);
  await a.p.click('#verb [data-a="verb-trennen"][data-art="kalender"]');
  await a.p.locator('#verb .verb[data-art="kalender"] [data-a="verb-trennen"]').waitFor({ state: 'detached', timeout: 5000 });
  assert.match(await a.p.textContent('#verb .verb[data-art="kalender"] [data-a="kal-abo"]'), /Verbinden/);
  assert.equal(await a.p.locator('#verb .verb[data-art="kalender"] .verb-stand.an').count(), 0);
  await text(a.p, 'iPhone-Kalender getrennt');
  assert.equal((await fetch(abo)).status, 404, 'Abo-Link nach dem Trennen ungültig');
  await a.p.click('#verb [data-a="verb-trennen"][data-art="gmail"]');
  await a.p.locator('#verb .verb[data-art="gmail"] [data-a="verb-trennen"]').waitFor({ state: 'detached', timeout: 5000 });
  assert.equal((await fetch(ziel, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"v":2,"nachrichten":[]}' })).status, 410);

  // Kosten: Kurzübersicht in den Einstellungen, Einzelheiten, eigene Preise, Datei
  await a.p.waitForFunction(() => /Summe/.test(document.querySelector('#kosten-kurz')?.textContent || ''), null, { timeout: 8000 });
  const kurz = await a.p.textContent('#kosten-kurz');
  assert.match(kurz, /Claude \(KI\)/); assert.match(kurz, /\d,\d\d\s€/); assert.doesNotMatch(kurz, /Unipile|Twilio|KugelAudio/, 'nicht eingerichtete Dienste fehlen');
  await a.p.click('#e-kosten');
  await sichtbar(a.p, '#k-monat');
  let detail = await a.p.textContent('#blatt-inhalt');
  assert.match(detail, /Anfragen/); assert.match(detail, /Tokens rein/); assert.match(detail, /Gezählt wird seit/); assert.doesNotMatch(detail, /Fixkosten je Monat(ca\. )?\d/);
  await a.p.fill('#k-kurs', '1,0'); await a.p.fill('#k-neu-name', 'Domain'); await a.p.fill('#k-neu-eur', '2,5');
  await a.p.click('#k-ok');
  await text(a.p, 'Preise gespeichert');
  await a.p.waitForFunction(() => /Domain/.test(document.querySelector('#blatt-inhalt').textContent), null, { timeout: 5000 });
  detail = await a.p.textContent('#blatt-inhalt');
  assert.match(detail, /Fixkosten je Monat\s*2,50\s€/); assert.match(detail, /Kurs 1\./);
  assert.equal(await a.p.inputValue('#k-kurs'), '1');
  const [datei] = await Promise.all([a.p.waitForEvent('download', { timeout: 5000 }), a.p.click('#k-datei')]);
  assert.match(datei.suggestedFilename(), /^klaudi-kosten-\d{4}-\d{2}\.csv$/);
  const csv = require('node:fs').readFileSync(await datei.path(), 'utf8');
  assert.match(csv, /Monat;Dienst;Posten;Menge;Euro;Quelle/); assert.match(csv, /"Domain";"Fixkosten";"1 Monat";2,5000/);
  await a.p.click('#k-standard');
  await text(a.p, 'Standardpreise gelten wieder');
  await a.p.waitForFunction(() => !/Domain/.test(document.querySelector('#blatt-inhalt').textContent), null, { timeout: 5000 });
  await a.p.click('#blatt [data-a="zu"]');

  // Abmelden auf B → Anmeldung erscheint, Sitzung ist ungültig
  await b.p.click('#f-mehr'); await b.p.click('#blatt [data-m="einst"]');
  await b.p.click('#e-abmelden');
  await sichtbar(b.p, '#a-pw');

  assert.deepEqual(a.p.fehler, [], 'Fehler auf A');
  assert.deepEqual(b.p.fehler, [], 'Fehler auf B');
  await a.ctx.close(); await b.ctx.close();
});

test('Ohne Server: lokal mit eigenem Schlüssel, Eingang ordnen, per WhatsApp-Link senden', async () => {
  const { ctx, p } = await geraet(APP_LOKAL.url);
  const anth = [];
  await p.route('https://api.anthropic.com/**', async r => {
    const req = r.request();
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST' } });
    anth.push({ headers: req.headers(), body: JSON.parse(req.postData() || '{}') });
    const v = { ...VORLAGE, projekt_id: '', kontakt_id: '', neues_projekt: { name: 'Heizung Berger', adresse: '' }, neuer_kontakt: { name: 'Gisela Berger', firma: '', rolle: 'Kunde', tel: '0171 7654321', email: '' },
      entwuerfe: [{ kontakt_id: '', empfaenger: 'Gisela Berger', kanal: 'wa', betreff: '', text: 'Hallo Frau Berger, Donnerstag 8 Uhr?' }] };
    await r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(v) }], usage: { input_tokens: 1, output_tokens: 1 } }) });
  });
  await sichtbar(p, '#a-server'); // ohne feste Adresse ist das Feld sichtbar
  await p.click('#a-lokal');
  await sichtbar(p, '#e-key');
  await p.fill('#e-name', 'Lokal Nutzer'); await p.fill('#e-key', 'sk-ant-lokal-test');
  await p.click('#e-ok');
  await p.click('#f-mehr'); await p.click('#blatt [data-m="neu"]');
  await p.fill('#f-von', 'Gisela Berger'); await p.fill('#f-text', 'Die Heizung tropft wieder.');
  await p.click('[data-a="f-speichern"]');
  await p.click('#k-home'); await p.click('[data-a="pruefen-auf"]');
  await p.click('.zeile[data-a="eingang"]:has-text("Gisela Berger")');
  await text(p, 'Hallo Frau Berger, Donnerstag 8 Uhr?');
  assert.equal(anth.length, 1, JSON.stringify(anth.map(x => x.headers)));
  assert.ok(anth[0].headers['x-api-key'] === 'sk-ant-lokal-test' || anth[0].headers.authorization === 'Bearer sk-ant-lokal-test');
  assert.equal(anth[0].body.model, 'claude-opus-5-5');
  await ctx.route('https://wa.me/**', r => r.fulfill({ status: 200, contentType: 'text/html', body: 'wa' }));
  const neu = ctx.waitForEvent('page', { timeout: 5000 });
  await p.click('#blatt .pk-fuss [data-a="ew-senden"]');
  const wa = await neu;
  await wa.waitForLoadState();
  assert.match(wa.url(), /wa\.me\/491717654321/);
  await p.waitForTimeout(500);
  await text(p, 'Heizung Berger'); // Projekt wurde angelegt
  // Neu laden: Daten bleiben (IndexedDB)
  await p.reload();
  await text(p, 'Heizung Berger');
  assert.equal(await p.locator('#a-pw').isVisible().catch(() => false), false, 'nach Einrichtung keine Anmeldung');
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});

test('Alle Ansichten rendern ohne Fehler (Projekte, Projekt, Kontakte, Kalender, Einstellungen)', async () => {
  const { ctx, p } = await geraet(APP_LOKAL.url);
  await p.click('#a-lokal');
  await p.click('#e-demo').catch(async () => { await p.click('#f-mehr'); await p.click('#blatt [data-m="einst"]'); await p.click('#e-demo'); });
  await p.waitForTimeout(500);
  await p.click('.tab[data-tab="projekte"]');
  await p.click('[data-a="projekt"]');
  await p.waitForTimeout(200);
  for (const tab of ['kontakte', 'kalender', 'projekte']) { await p.click(`.tab[data-tab="${tab}"]`); await p.waitForTimeout(200); }
  await p.click('.tab[data-tab="kontakte"]'); await p.click('[data-a="kontakt"]'); await p.waitForTimeout(200);
  await p.click('#f-mehr'); await p.click('#blatt [data-m="einst"]'); await sichtbar(p, '#e-name');
  // keine horizontale Scrollleiste auf iPhone-Breite
  const breit = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(breit <= 0, 'kein horizontales Scrollen: ' + breit);
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});

test('Offline: Änderung ohne Netz wird nachgereicht, Anmeldung bleibt nach Neustart', async () => {
  const a = await geraet(APP.url);
  await anmelden(a.p);
  await projektDa(a.p, 'Testhaus Alpha');
  await a.p.waitForTimeout(1000);
  await a.ctx.setOffline(true);
  await a.p.click('.tab[data-tab="projekte"]');
  await a.p.click('[data-a="neues-projekt"]');
  await a.p.fill('#p-name', 'Offline Delta'); await a.p.click('#p-ok');
  await a.p.waitForTimeout(2500); // Abgleich scheitert still
  await a.ctx.setOffline(false);
  await a.p.reload(); // App neu geöffnet: bleibt angemeldet, Warteschlange wird abgearbeitet
  await projektDa(a.p, 'Offline Delta');
  assert.equal(await a.p.locator('#a-pw').isVisible().catch(() => false), false, 'nach Neustart weiter angemeldet');
  await a.p.waitForTimeout(1500);
  const b = await geraet(APP.url);
  await anmelden(b.p);
  await projektDa(b.p, 'Offline Delta');
  assert.deepEqual(a.p.fehler.filter(f => !/fetch|Failed/.test(f)), []);
  assert.deepEqual(b.p.fehler, []);
  await a.ctx.close(); await b.ctx.close();
});

test('Bestehende Installation mit eigenem Schlüssel wird nach dem Update zur Anmeldung geführt, Daten kommen mit', async () => {
  const { ctx, p } = await geraet(APP.url);
  await sichtbar(p, '#a-pw');
  // Zustand einer älteren Version simulieren: eingerichtet, eigener Schlüssel, ein lokales Projekt
  await p.evaluate(async () => {
    const m = await import('/js/db.js');
    await m.einstellungenSpeichern({ eingerichtet: true, apiKey: 'sk-ant-alt', name: 'Alt' });
    await m.db.speichere('projekte', { id: 'p_lokal_alt', name: 'Lokales Altprojekt', status: 'läuft', beteiligte: [], vermerke: [] });
  });
  await p.reload();
  await anmelden(p);
  await projektDa(p, 'Lokales Altprojekt');
  await projektDa(p, 'Testhaus Alpha'); // Serverdaten kommen dazu
  await p.waitForTimeout(500);
  const b = await geraet(APP.url);
  await anmelden(b.p);
  await projektDa(b.p, 'Lokales Altprojekt'); // lokales Projekt ist jetzt auch auf dem Server
  // der Name vom Server („Test Nutzer“) wird nicht vom alten Gerät überschrieben
  await b.p.click('#f-mehr'); await b.p.click('#blatt [data-m="einst"]');
  assert.equal(await b.p.inputValue('#e-name'), 'Test Nutzer');
  assert.deepEqual(p.fehler, []); assert.deepEqual(b.p.fehler, []);
  await ctx.close(); await b.ctx.close();
});

test('WhatsApp von unbekannter Nummer: Name sichtbar, Vorschlag aus Mail-Kontakt, Nummer wird ergänzt, neuer Kontakt und neues Projekt', async () => {
  // Kontakt aus dem Mail-Eingang: Name und Adresse, aber keine Nummer
  const t = (await (await fetch(W.url + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ passwort: PASSWORT }) })).json()).token;
  await fetch(W.url + '/api/sync', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t }, body: JSON.stringify({ aenderungen: [
    { s: 'kontakte', id: 'k_anna', t: Date.now(), obj: { id: 'k_anna', name: 'Dr. Anna Schmidt', firma: 'Statik Schmidt', rolle: 'Planer', email: 'anna@example.com', tel: '' } },
    { s: 'projekte', id: 'p_b', t: Date.now(), obj: { id: 'p_b', name: 'Testhaus Beta', adresse: 'Musterweg 2', status: 'Planung', beteiligte: [] } }] }) });
  const a = await geraet(APP.url);
  await anmelden(a.p);
  await projektDa(a.p, 'Testhaus Beta');
  A.claudeAntwort = () => ({ ...VORLAGE, projekt_id: '', kontakt_id: '', neuer_kontakt: { name: '', firma: '', rolle: '', tel: '', email: '' }, entwuerfe: [], antwort_noetig: false, sicherheit: 0.3, titel: 'Statik Frage', zusammenfassung: 'Frage zur Statik.' });
  const wa = async (id, von, name, txt) => { const body = waNachricht({ id, von, name, text: txt }); assert.equal((await fetch(W.url + '/webhook', { method: 'POST', body, headers: { 'x-hub-signature-256': signatur(body) } })).status, 200); };
  const liste = () => a.p.evaluate(async () => (await import('/js/db.js')).db.alle('eingang'));
  const warte = async (fn, ms = 8000) => { const t0 = Date.now(); while (!(await fn())) { if (Date.now() - t0 > ms) throw new Error('Zeit abgelaufen'); await a.p.waitForTimeout(200); } };
  await wa('wamid.anna1', '491515555555', 'Anna Schmidt', 'Kurze Frage zur Statik der Decke.');
  await abgleichen(a.p);
  await warte(async () => (await liste()).find(e => e.id === 'wa_wamid.anna1')?.status === 'nichtzugeordnet');

  // Eingang öffnen: Name statt nur Nummer, Nummer daneben, Vorschlag aus dem Mail-Kontakt
  await a.p.click('#k-home'); await a.p.click('[data-a="pruefen-auf"]');
  await a.p.click('[data-a="nz-liste"]');
  await a.p.click('[data-a="eingang"][data-id="wa_wamid.anna1"]');
  await sichtbar(a.p, '#z-k-box .zk-treffer');
  const kopf = await a.p.textContent('#blatt .pk-wer');
  assert.match(kopf, /Anna Schmidt/); assert.match(kopf, /\+491515555555/);
  const vor = a.p.locator('#z-k-box .zk-treffer').first();
  assert.equal(await vor.getAttribute('data-id'), 'k_anna'); assert.match(await vor.textContent(), /Vorschlag: ähnlicher Name/);
  // Suche über die Firma findet denselben Kontakt
  await a.p.fill('#z-k-suche', 'statik');
  await sichtbar(a.p, '#z-k-box .zk-treffer[data-id="k_anna"]');
  assert.equal(await a.p.locator('#z-k-box .zk-treffer').count(), 1);
  await a.p.click('#z-k-box .zk-treffer[data-id="k_anna"]');
  await sichtbar(a.p, '#z-k-box .zk-wahl');
  assert.match(await a.p.textContent('#z-k-box'), /Nummer \+491515555555 wird beim Kontakt ergänzt/);
  // neues Projekt direkt anlegen
  await a.p.selectOption('#z-projekt', '__frei');
  await sichtbar(a.p, '#z-np-name');
  await a.p.fill('#z-np-name', 'Deckenstatik Musterweg');
  await a.p.click('#blatt [data-a="erledigen"]');
  await warte(async () => (await a.p.evaluate(async () => (await import('/js/db.js')).db.alle('kontakte'))).find(k => k.id === 'k_anna')?.tel === '+491515555555');
  await warte(async () => (await liste()).find(e => e.id === 'wa_wamid.anna1')?.status === 'erledigt');
  const projekte = await a.p.evaluate(async () => (await import('/js/db.js')).db.alle('projekte'));
  const neuP = projekte.find(p => p.name === 'Deckenstatik Musterweg');
  assert.ok(neuP, 'neues Projekt angelegt'); assert.ok(neuP.beteiligte.some(b => b.kontaktId === 'k_anna'), 'Anna ist Beteiligte');
  const e1 = (await liste()).find(e => e.id === 'wa_wamid.anna1');
  assert.equal(e1.kontaktId, 'k_anna'); assert.equal(e1.projektId, neuP.id);

  // nächste WhatsApp derselben Nummer: klaudi erkennt Anna selbst
  await wa('wamid.anna2', '491515555555', 'Anna Schmidt', 'Und noch eine Frage.');
  await abgleichen(a.p);
  await warte(async () => { const e = (await liste()).find(x => x.id === 'wa_wamid.anna2'); return e && e.status !== 'neu'; });
  assert.equal((await liste()).find(x => x.id === 'wa_wamid.anna2').kontaktId, 'k_anna');

  // ganz neuer Absender: Name aus WhatsApp vorbelegt, Kontakt mit Nummer anlegen
  await wa('wamid.neu1', '491516666666', 'Theo Trocken', 'Estrich ist fertig.');
  await abgleichen(a.p);
  await warte(async () => (await liste()).find(e => e.id === 'wa_wamid.neu1')?.status === 'nichtzugeordnet');
  await a.p.click('#k-home'); await a.p.click('[data-a="pruefen-auf"]');
  await a.p.click('[data-a="nz-liste"]');
  await a.p.click('[data-a="eingang"][data-id="wa_wamid.neu1"]');
  await sichtbar(a.p, '#z-k-box [data-a="zk-neu"]');
  assert.match(await a.p.textContent('#z-k-box [data-a="zk-neu"]'), /Neuer Kontakt: Theo Trocken/);
  await a.p.click('#z-k-box [data-a="zk-neu"]');
  assert.equal(await a.p.inputValue('#z-nk-name'), 'Theo Trocken'); assert.equal(await a.p.inputValue('#z-nk-tel'), '+491516666666');
  await a.p.fill('#z-nk-firma', 'Trocken Estrich'); await a.p.selectOption('#z-nk-rolle', 'Gewerk');
  await a.p.selectOption('#z-projekt', 'p_b');
  await a.p.click('#blatt [data-a="erledigen"]');
  await warte(async () => (await liste()).find(e => e.id === 'wa_wamid.neu1')?.status === 'erledigt');
  const theo = (await a.p.evaluate(async () => (await import('/js/db.js')).db.alle('kontakte'))).find(k => k.name === 'Theo Trocken');
  assert.equal(theo.tel, '+491516666666'); assert.equal(theo.firma, 'Trocken Estrich'); assert.equal(theo.rolle, 'Gewerk');
  const e3 = (await liste()).find(e => e.id === 'wa_wamid.neu1');
  assert.equal(e3.kontaktId, theo.id); assert.equal(e3.projektId, 'p_b');
  A.claudeAntwort = () => VORLAGE;
  assert.deepEqual(a.p.fehler, []);
  await a.ctx.close();
});

test('KI wählen: ChatGPT da, Kimi ausgegraut, Einordnen mit ChatGPT, KI vergleichen', async () => {
  const a = await geraet(APP.url);
  await anmelden(a.p);
  await projektDa(a.p, 'Testhaus');
  await a.p.click('#f-mehr'); await a.p.click('#blatt [data-m="einst"]'); await sichtbar(a.p, '#e-modell');
  // Live-Liste vom Server ist da: GPT-6.1 Terra (nicht in der festen Liste) erscheint
  await a.p.waitForFunction(() => [...document.querySelectorAll('#e-modell option')].some(o => o.value === 'gpt-6.1-terra'), null, { timeout: 8000 });
  const opt = await a.p.evaluate(() => [...document.querySelectorAll('#e-modell option')].map(o => ({ v: o.value, aus: o.disabled, t: o.textContent })));
  assert.equal(opt.find(o => o.v === 'claude-opus-5-5').aus, false);
  assert.equal(opt.find(o => o.v === 'claude-haiku-5-5').aus, false);
  assert.equal(opt.find(o => o.v === 'gpt-6.2-sol').aus, false);
  assert.equal(opt.find(o => o.v === 'kimi-k3').aus, true); assert.match(opt.find(o => o.v === 'kimi-k3').t, /Schlüssel fehlt/);
  assert.equal(await a.p.inputValue('#e-modell'), 'claude-opus-5-5', 'Standard bleibt Opus 5.5');
  assert.match(await a.p.textContent('#e-ki-hinweis'), /MOONSHOT_API_KEY/);
  // Je Aufgabe: Einordnen mit GPT-6 Luna, Projektstand mit Haiku
  await a.p.click('.ki-aufgaben summary');
  await a.p.selectOption('[data-aufgabe="ordnen"]', 'gpt-6-luna');
  await a.p.selectOption('[data-aufgabe="stand"]', 'claude-haiku-5-5');
  const breit = await a.p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(breit <= 0, 'kein horizontales Scrollen: ' + breit);
  // KI testen: beide gewählten Modelle antworten
  A.chatAntwort = () => 'ok'; A.claudeAntwort = () => 'ok';
  await a.p.click('#e-test');
  await a.p.waitForFunction(() => /Alle gewählten Modelle antworten/.test(document.querySelector('#toast').textContent), null, { timeout: 10000 });
  await a.p.click('#e-ok');
  const e = await a.p.evaluate(async () => (await import('/js/db.js')).einstellungen());
  assert.deepEqual(e.modelle, { ordnen: 'gpt-6-luna', stand: 'claude-haiku-5-5' });
  // Neue WhatsApp: wird über ChatGPT eingeordnet, nicht über Claude
  const c0 = A.chat.length, k0 = A.claude.length;
  A.chatAntwort = b => { assert.equal(b.model, 'gpt-6-luna'); assert.equal(b.response_format.type, 'json_schema'); return { ...VORLAGE, titel: 'Von ChatGPT eingeordnet' }; };
  const body = waNachricht({ id: 'wamid.gpt1', von: '491701234567', name: 'Erika Elektro', text: 'Kabel liegt, Abnahme kann kommen.' });
  assert.equal((await fetch(W.url + '/webhook', { method: 'POST', body, headers: { 'x-hub-signature-256': signatur(body) } })).status, 200);
  await abgleichen(a.p);
  for (let t0 = Date.now(); !(await a.p.evaluate(async () => (await (await import('/js/db.js')).db.alle('eingang')).some(x => x.vorlage?.titel === 'Von ChatGPT eingeordnet'))); await a.p.waitForTimeout(200))
    assert.ok(Date.now() - t0 < 10000, 'Vorlage von ChatGPT kommt an');
  assert.ok(A.chat.slice(c0).some(x => x.body.model === 'gpt-6-luna'));
  assert.equal(A.claude.slice(k0).filter(x => /NEUER EINGANG/.test(JSON.stringify(x.body))).length, 0, 'Claude wurde zum Einordnen nicht gefragt');
  // KI vergleichen: Opus und GPT antworten nebeneinander, nichts wird gespeichert
  const vorher = (await a.p.evaluate(async () => (await import('/js/db.js')).db.alle('eingang'))).length;
  A.claudeAntwort = () => ({ art: 'frage', antwort: 'Antwort von Claude.', quellen: [], projekt_id: '', kontakt_id: '', nachricht: { kontakt_id: '', empfaenger: '', kanal: '', betreff: '', text: '' }, termin: { titel: '', datum: '', uhrzeit: '', dauer_min: 0, notiz: '', kontakt_id: '', erinnerung_min: 0 } });
  A.chatAntwort = () => ({ art: 'frage', antwort: 'Antwort von ChatGPT.', quellen: [{ eingang_id: 'x', beschreibung: 'WhatsApp von Erika' }], projekt_id: '', kontakt_id: '', nachricht: { kontakt_id: '', empfaenger: '', kanal: '', betreff: '', text: '' }, termin: { titel: '', datum: '', uhrzeit: '', dauer_min: 0, notiz: '', kontakt_id: '', erinnerung_min: 0 } });
  await a.p.click('#f-mehr'); await a.p.click('#blatt [data-m="einst"]'); await sichtbar(a.p, '#e-vergleich');
  await a.p.click('#e-vergleich'); await sichtbar(a.p, '#v-los');
  const gewaehlt = await a.p.evaluate(() => [...document.querySelectorAll('.v-modelle input:checked')].map(x => x.value));
  assert.ok(gewaehlt.includes('claude-opus-5-5') && gewaehlt.some(m => m.startsWith('gpt-')), 'Vorauswahl: Opus und ein GPT ' + gewaehlt);
  assert.ok(!(await a.p.evaluate(() => [...document.querySelectorAll('.v-modelle input')].map(x => x.value))).some(m => m.startsWith('kimi')), 'Kimi ohne Schlüssel nicht wählbar');
  await a.p.click('#v-los');
  await text(a.p, 'Antwort von ChatGPT.', 10000); await text(a.p, 'Antwort von Claude.');
  assert.match(await a.p.textContent('#v-ergebnis'), /WhatsApp von Erika/);
  assert.equal((await a.p.evaluate(async () => (await import('/js/db.js')).db.alle('eingang'))).length, vorher, 'nichts gespeichert');
  // Kosten zeigen ChatGPT als eigenen Dienst
  await a.p.click('#blatt .zurueck, #blatt [data-a="zu"]').catch(() => {});
  A.chatAntwort = null; A.claudeAntwort = () => VORLAGE;
  const d = await (await fetch(W.url + '/api/kosten', { headers: { Authorization: 'Bearer ' + (await a.p.evaluate(async () => (await import('/js/db.js')).einstellungen().then(e => e.token))) } })).json();
  assert.ok(d.verbrauch.some(z => z.dienst === 'openai' && z.art === 'gpt-6-luna:ein'));
  assert.deepEqual(a.p.fehler, []);
  await a.ctx.close();
});
