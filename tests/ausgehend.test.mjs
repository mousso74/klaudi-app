// End-to-End: selbst gesendete Nachrichten (WhatsApp vom Handy über Unipile, Gmail „Gesendet“) landen ohne Rückfrage im Verlauf.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { worker, attrappe, appServer, PASSWORT, ANTHROPIC_KEY } from './umgebung.mjs';

const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = require(require.resolve('playwright', { paths: [process.env.NODE_PATH || '', '/usr/lib/node_modules', '/usr/local/lib/node_modules'] })); }
const { chromium, devices } = pw;

let browser, W, A, APP;
before(async () => {
  A = await attrappe();
  W = await worker({ APP_PASSWORT: PASSWORT, ANTHROPIC_API_KEY: ANTHROPIC_KEY, ANTHROPIC_URL: A.url, STT_URL: A.url + '/stt', UNIPILE_DSN: A.url + '/v2', UNIPILE_KEY: 'unipile-key', UNIPILE_ACCOUNT_ID: 'acc_01test', KUGEL_API_KEY: 'kugel-key', KUGEL_URL: A.url, APP_ORIGIN: 'https://mousso74.github.io' });
  APP = await appServer({ server: W.url });
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); await APP?.stop(); await W?.stop(); await A?.stop(); });

const api = async (pfad, token, body) => (await fetch(W.url + pfad, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: body ? JSON.stringify(body) : undefined })).json();
const signiert = (roh, geheim = 'whsec-test-geheim', t = Math.floor(Date.now() / 1000)) => `t=${t},v0=` + crypto.createHmac('sha256', geheim).update(`${t}.${roh}`).digest('hex');
const vor = min => new Date(Date.now() - min * 60000).toISOString();

test('Gesendete WhatsApp und Mails: Kontakt und Projekt aus dem Gespräch, kein Claude, keine Rückfrage, keine Doppelten, keine Gruppen', async () => {
  const t = (await (await fetch(W.url + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ passwort: PASSWORT }) })).json()).token;
  const jetzt = Date.now();
  await api('/api/sync', t, { aenderungen: [
    { s: 'kontakte', id: 'k_1', t: jetzt, obj: { id: 'k_1', name: 'Erika Elektro', firma: 'Elektro Test GmbH', rolle: 'Gewerk', tel: '0170 1234567', email: 'erika@example.com' } },
    { s: 'projekte', id: 'p_a', t: jetzt, obj: { id: 'p_a', name: 'Testhaus Alpha', adresse: 'Musterweg 1', status: 'läuft', beteiligte: [{ kontaktId: 'k_1', rolle: 'Elektro' }] } },
    { s: 'projekte', id: 'p_b', t: jetzt, obj: { id: 'p_b', name: 'Testhaus Beta', adresse: 'Musterweg 2', status: 'läuft', beteiligte: [{ kontaktId: 'k_1', rolle: 'Elektro' }] } },
    { s: 'eingang', id: 'e_alt', t: jetzt, obj: { id: 'e_alt', richtung: 'ein', kanal: 'wa', kontaktId: 'k_1', projektId: 'p_b', tel: '+491701234567', text: 'Wann soll ich in Beta die Dosen setzen?', zeit: vor(20), status: 'erledigt', zuordnungBestaetigt: true, unipileChat: 'chat_erika' } },
    // so legt klaudi einen Eintrag an, wenn über den WhatsApp-Link gesendet wurde
    { s: 'eingang', id: 'e_link', t: jetzt, obj: { id: 'e_link', richtung: 'aus', kanal: 'wa', kontaktId: 'k_1', projektId: 'p_b', tel: '+491701234567', von: 'Erika Elektro', text: 'Donnerstag ab 7 Uhr.', zeit: vor(3), status: 'erledigt', bezug: 'e_alt', ausKlaudi: true } }
  ] });
  const r = await api('/api/unipile', t, {});
  assert.equal(r.ok, true);
  const hook = A.upHooks.at(-1), pfad = new URL(hook.url).pathname;
  const wa = async m => { const roh = JSON.stringify({ id: 'evt', account_id: 'acc_01test', type: 'message.new', payload: { object: 'Message', timestamp: new Date().toISOString(), attachments: [], is_sender: true, sender_id: 'ich', ...m } });
    assert.equal((await fetch(W.url + pfad, { method: 'POST', headers: { 'Content-Type': 'application/json', 'unipile-signature': signiert(roh, hook.secret) }, body: roh })).status, 200); };
  A.upChats['chat_erika'] = { object: 'Chat', id: 'chat_erika', type: 0, is_1to1: true, attendee_provider_id: '491701234567@s.whatsapp.net' };
  A.upChats['chat_neu'] = { object: 'Chat', id: 'chat_neu', type: 0, is_1to1: true, attendee_provider_id: '491709876543@s.whatsapp.net' };
  A.upChats['chat_gruppe'] = { object: 'Chat', id: 'chat_gruppe', type: 1, is_1to1: false, name: 'Baustelle Alpha' };
  await wa({ id: 'w1', text: 'Donnerstag ab 7 Uhr.', chat_id: 'chat_erika' });            // dieselbe Nachricht wie e_link → ersetzt sie
  await wa({ id: 'w2', text: 'Und bitte die Schlitze vorher fräsen.', chat_id: 'chat_erika' }); // Gespräch → Beta
  await wa({ id: 'w3', text: 'Grüße an alle', chat_id: 'chat_gruppe' });                    // Gruppe → nie
  await wa({ id: 'w4', text: 'Ich melde mich morgen.', chat_id: 'chat_neu' });              // unbekannte Nummer
  await wa({ id: 'w5', is_sender: false, sender_id: '491701234567@s.whatsapp.net', text: 'Gruppe eingehend', chat_id: 'chat_gruppe' });
  // Gmail: Skript v3 schickt eine gesendete Mail an Erika
  const { skript } = await api('/api/mailskript', t);
  const ziel = skript.match(/const KLAUDI = '([^']+)'/)[1];
  await fetch(ziel, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ v: 3, nachrichten: [
    { id: 'm1', aus: true, von: 'Test Nutzer', email: 'ich@example.com', an: 'Erika Elektro <erika@example.com>', betreff: 'Dosen Beta', text: 'Hallo Erika, anbei der Plan für die Dosen.', zeit: new Date().toISOString(), anhaenge: [] }] }) });

  const ctx = await browser.newContext({ ...devices['iPhone 14'], deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const fehler = []; p.on('pageerror', e => fehler.push(e.message));
  p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) fehler.push(m.text()); });
  await p.goto(APP.url);
  await p.locator('#a-pw').waitFor({ state: 'visible' });
  const claudeVorher = A.claude.length;
  await p.fill('#a-pw', PASSWORT); await p.click('#a-ok');
  await p.getByText('Testhaus Beta').first().waitFor({ state: 'visible' });
  const liste = () => p.evaluate(async () => (await import('/js/db.js')).db.alle('eingang'));
  const t0 = Date.now();
  while (!((await liste()).filter(e => e.richtung === 'aus' && !e.roh).length >= 4)) { if (Date.now() - t0 > 15000) throw new Error('Zeit abgelaufen: ' + JSON.stringify((await liste()).map(e => [e.id, e.roh, e.status]))); await p.waitForTimeout(250); }
  await p.waitForTimeout(500);
  const l = await liste(), id = x => l.find(e => e.id === x);
  assert.equal(id('e_link'), undefined, 'Eintrag vom Link-Senden durch die echte Nachricht ersetzt');
  assert.deepEqual([id('up_w1').kontaktId, id('up_w1').projektId, id('up_w1').bezug, id('up_w1').status], ['k_1', 'p_b', 'e_alt', 'erledigt']);
  assert.deepEqual([id('up_w2').kontaktId, id('up_w2').projektId], ['k_1', 'p_b']);
  assert.equal(id('up_w2').von, 'Erika Elektro');
  assert.deepEqual([id('gm_m1').richtung, id('gm_m1').kontaktId, id('gm_m1').projektId], ['aus', 'k_1', 'p_b']);
  assert.equal(id('up_w4').kontaktId, ''); assert.equal(id('up_w4').projektId, ''); assert.equal(id('up_w4').tel, '+491709876543');
  for (const x of ['up_w3', 'up_w5']) assert.equal(id(x), undefined, x);
  assert.equal(A.claude.length, claudeVorher, 'kein Claude-Aufruf für eigene Nachrichten');
  // nichts davon wartet auf den Anwender
  const start = await p.evaluate(() => document.querySelector('#inhalt').innerText);
  assert.doesNotMatch(start, /Bitte kurz prüfen|Nicht zugeordnet/);
  // im Verlauf des Projekts sichtbar
  await p.click('.tab[data-tab="projekte"]');
  await p.click('[data-a="projekt"][data-id="p_b"]');
  await p.click('[data-klapp="verlauf"] summary');
  const verlauf = await p.textContent('[data-klapp="verlauf"]');
  assert.match(verlauf, /Du an Erika Elektro · WhatsApp/); assert.match(verlauf, /Schlitze vorher fräsen/); assert.match(verlauf, /Du an Erika Elektro · E-Mail/);
  assert.equal((verlauf.match(/Donnerstag ab 7 Uhr/g) || []).length, 1, 'nur einmal im Verlauf');
  assert.deepEqual(fehler, []);
  await ctx.close();
});

test('Vorlesen mit der Server-Stimme: beim ersten Start gewählt, Probe hören lädt WAV vom Server, ohne Guthaben liest die iPhone-Stimme', async () => {
  const ctx = await browser.newContext({ ...devices['iPhone 14'], deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const fehler = []; p.on('pageerror', e => fehler.push(e.message));
  await p.addInitScript(() => {
    window.__gesagt = []; window.__gespielt = [];
    window.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
    const ss = { getVoices: () => [{ name: 'Anna', lang: 'de-DE', voiceURI: 'anna' }], speak: u => { window.__gesagt.push(u.text); setTimeout(() => u.onend?.(), 50); }, cancel() {}, addEventListener() {} };
    Object.defineProperty(window, 'speechSynthesis', { value: ss, configurable: true });
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () { window.__gespielt.push(this.src.slice(0, 20)); setTimeout(() => this.dispatchEvent(new Event('ended')), 50); return Promise.resolve(); };
  });
  await p.goto(APP.url);
  await p.locator('#a-pw').waitFor({ state: 'visible' });
  await p.fill('#a-pw', PASSWORT); await p.click('#a-ok');
  for (let i = 0; ; i++) {
    if (await p.evaluate(async () => (await (await import('/js/db.js')).einstellungen()).stimme) === '__server') break;
    assert.ok(i < 50, 'Server-Stimme wurde nach der Anmeldung nicht gewählt'); await p.waitForTimeout(200);
  }
  await p.evaluate(() => document.querySelector('#blatt').hidden || document.querySelector('#blatt [data-a="zu"]')?.click());
  await p.click('#f-mehr'); await p.click('#blatt [data-m="einst"]');
  await p.waitForFunction(() => document.querySelector('#e-stimme')?.value === '__server');
  assert.match(await p.textContent('#e-stimme option[value="__server"]'), /Tanja \(klaudi-Stimme\)/);
  const n = A.kugel.length;
  await p.click('#e-probe');
  await p.waitForFunction(() => window.__gespielt.some(s => s.startsWith('blob:')), null, { timeout: 8000 });
  assert.equal(A.kugel.length, n + 1); assert.match(A.kugel.at(-1).body.text, /Erika Elektro/);
  assert.deepEqual(await p.evaluate(() => window.__gesagt), [], 'iPhone-Stimme blieb still');
  // kein Guthaben: ehrlicher Hinweis, iPhone-Stimme springt ein
  A.kugelPleite = true;
  await p.fill('#e-tempo', '1.1');
  await p.click('#e-probe');
  await p.waitForFunction(() => window.__gesagt.length === 1, null, { timeout: 8000 });
  await p.waitForFunction(() => /Kein Guthaben bei KugelAudio\. Die iPhone-Stimme liest vor\./.test(document.querySelector('#toast').textContent));
  A.kugelPleite = false;
  // Gerätestimme gewählt: kein Serveraufruf
  await p.selectOption('#e-stimme', '');
  const m = A.kugel.length;
  await p.click('#e-probe');
  await p.waitForFunction(() => window.__gesagt.length === 2);
  assert.equal(A.kugel.length, m);
  assert.deepEqual(fehler, []);
  await ctx.close();
});

test('Server-Stimme kommt später dazu: Einstellungen fragen frisch nach, Tanja erscheint ohne Neustart; fehlt sie, sagt klaudi es', async () => {
  const ctx = await browser.newContext({ ...devices['iPhone 14'], deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const fehler = []; p.on('pageerror', e => fehler.push(e.message));
  await p.addInitScript(() => {
    window.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
    const v = [{ name: 'Anna', lang: 'de-DE', voiceURI: 'com.apple.voice.compact.de-DE.Anna' }, { name: 'Anna', lang: 'de-DE', voiceURI: 'com.apple.eloquence.de-DE.Anna' }];
    Object.defineProperty(window, 'speechSynthesis', { value: { getVoices: () => v, speak() {}, cancel() {}, addEventListener() {} }, configurable: true });
  });
  // Server meldet zunächst keine Stimme (Schlüssel noch nicht hinterlegt)
  let ohneStimme = true;
  await p.route('**/api/status', async r => { const res = await r.fetch(); const d = await res.json(); if (ohneStimme) d.stimme = false; await r.fulfill({ response: res, json: d }); });
  await p.goto(APP.url);
  await p.locator('#a-pw').waitFor({ state: 'visible' });
  await p.fill('#a-pw', PASSWORT); await p.click('#a-ok');
  for (let i = 0; ; i++) {
    if (await p.evaluate(async () => (await (await import('/js/db.js')).einstellungen()).stimmeServerFehlt) === true) break;
    assert.ok(i < 50, 'Status wurde nach der Anmeldung nicht abgefragt'); await p.waitForTimeout(200);
  }
  await p.evaluate(() => document.querySelector('#blatt').hidden || document.querySelector('#blatt [data-a="zu"]')?.click());
  await p.click('#f-mehr'); await p.click('#blatt [data-m="einst"]');
  await p.waitForFunction(() => /noch nicht eingerichtet/.test(document.querySelector('#e-stimme-hinweis')?.textContent || ''));
  assert.equal(await p.locator('#e-stimme option[value="__server"]').count(), 0);
  assert.deepEqual(await p.$$eval('#e-stimme option', o => o.map(x => x.textContent)), ['Automatisch: beste deutsche Stimme', 'Anna (Standard) 1', 'Anna (Standard) 2']);
  await p.evaluate(() => document.querySelector('#blatt [data-a="zu"]')?.click());
  // Schlüssel ist jetzt da: Einstellungen erneut öffnen → Tanja steht drin und ist gewählt, ohne App-Neustart
  ohneStimme = false;
  await p.click('#f-mehr'); await p.click('#blatt [data-m="einst"]');
  await p.waitForFunction(() => document.querySelector('#e-stimme')?.value === '__server', null, { timeout: 8000 });
  assert.match(await p.textContent('#e-stimme option[value="__server"]'), /Tanja \(klaudi-Stimme\)/);
  assert.match(await p.textContent('#e-stimme-hinweis'), /klaudi-Stimme vom Server/);
  assert.equal(await p.evaluate(async () => (await (await import('/js/db.js')).einstellungen()).stimme), '__server');
  // Eigene Wahl bleibt beim nächsten Öffnen erhalten
  await p.selectOption('#e-stimme', 'com.apple.eloquence.de-DE.Anna'); await p.click('#e-ok');
  await p.click('#f-mehr'); await p.click('#blatt [data-m="einst"]');
  await p.waitForFunction(() => document.querySelector('#e-stimme')?.dataset.gefuellt === '1');
  await p.waitForTimeout(500);
  assert.equal(await p.inputValue('#e-stimme'), 'com.apple.eloquence.de-DE.Anna');
  assert.deepEqual(fehler, []);
  await ctx.close();
});

test('Tasten reagieren sichtbar: gedrückt-Zustand, Probe hören zeigt „Lädt …“, dann „Stopp“, zweites Tippen stoppt', async () => {
  const ctx = await browser.newContext({ ...devices['iPhone 14'], deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const fehler = []; p.on('pageerror', e => fehler.push(e.message));
  await p.addInitScript(() => {
    window.__gesagt = []; window.__audio = null;
    window.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
    const ss = { getVoices: () => [{ name: 'Anna', lang: 'de-DE', voiceURI: 'anna' }], speak: u => { window.__gesagt.push(u); }, cancel() { const u = window.__gesagt.at(-1); setTimeout(() => u?.onend?.(), 0); }, addEventListener() {} };
    Object.defineProperty(window, 'speechSynthesis', { value: ss, configurable: true });
    // Abspielen endet erst, wenn der Test es sagt
    HTMLMediaElement.prototype.play = function () { if (this.src.startsWith('blob:')) window.__audio = this; return Promise.resolve(); };
    HTMLMediaElement.prototype.pause = function () {};
  });
  await p.goto(APP.url);
  await p.locator('#a-pw').waitFor({ state: 'visible' });
  await p.fill('#a-pw', PASSWORT); await p.click('#a-ok');
  for (let i = 0; ; i++) {
    if (await p.evaluate(async () => (await (await import('/js/db.js')).einstellungen()).stimme) === '__server') break;
    assert.ok(i < 50); await p.waitForTimeout(200);
  }
  await p.evaluate(() => document.querySelector('#blatt').hidden || document.querySelector('#blatt [data-a="zu"]')?.click());
  await p.click('#f-mehr'); await p.click('#blatt [data-m="einst"]');
  await p.waitForFunction(() => document.querySelector('#e-stimme')?.value === '__server');
  // gedrückt-Zustand beim Antippen
  const probe = p.locator('#e-probe');
  await probe.scrollIntoViewIfNeeded(); const box = await probe.boundingBox();
  await p.mouse.move(box.x + 10, box.y + 10); await p.mouse.down();
  assert.match(await probe.getAttribute('class'), /gedrueckt/);
  const schatten = await probe.evaluate(b => getComputedStyle(b).boxShadow);
  assert.notEqual(schatten, 'none', 'Taste wird beim Drücken dunkler');
  // Server antwortet langsam: „Lädt …“ sichtbar
  await p.route('**/api/stimme', async r => { await new Promise(ok => setTimeout(ok, 600)); await r.continue(); });
  await p.mouse.up();
  await p.waitForFunction(() => /Lädt/.test(document.querySelector('#e-probe').textContent));
  assert.match(await probe.getAttribute('class'), /laedt/);
  await p.waitForFunction(() => /Stopp/.test(document.querySelector('#e-probe').textContent), null, { timeout: 8000 });
  assert.match(await probe.getAttribute('class'), /spricht/);
  await p.waitForFunction(() => !document.querySelector('#e-probe').classList.contains('gedrueckt'));
  // Ende der Aufnahme: Taste wieder normal
  await p.evaluate(() => window.__audio.dispatchEvent(new Event('ended')));
  await p.waitForFunction(() => /Probe hören/.test(document.querySelector('#e-probe').textContent));
  assert.doesNotMatch(await probe.getAttribute('class'), /spricht|laedt/);
  // zweites Tippen stoppt
  await probe.click();
  await p.waitForFunction(() => /Stopp/.test(document.querySelector('#e-probe').textContent), null, { timeout: 8000 });
  await probe.click();
  await p.waitForFunction(() => /Probe hören/.test(document.querySelector('#e-probe').textContent));
  // Gerätestimme: sofort „Stopp“, nach Ende wieder normal
  await p.selectOption('#e-stimme', '');
  await probe.click();
  await p.waitForFunction(() => /Stopp/.test(document.querySelector('#e-probe').textContent));
  await p.evaluate(() => window.__gesagt.at(-1).onend());
  await p.waitForFunction(() => /Probe hören/.test(document.querySelector('#e-probe').textContent));
  assert.deepEqual(fehler, []);
  await ctx.close();
});

test('„Dieses Gerät neu laden“ holt auch alles zurück, was dieses Gerät selbst angelegt hat', async () => {
  const ctx = await browser.newContext({ ...devices['iPhone 14'], deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const fehler = []; p.on('pageerror', e => fehler.push(e.message));
  p.on('dialog', d => d.accept());
  await p.goto(APP.url);
  await p.locator('#a-pw').waitFor({ state: 'visible' });
  await p.fill('#a-pw', PASSWORT); await p.click('#a-ok');
  await p.waitForFunction(async () => !!(await (await import('/js/db.js')).einstellungen()).token);
  // Auf diesem Gerät angelegt (wie per Hand): lokal speichern und zum Hochladen vormerken
  await p.evaluate(async () => {
    const { db } = await import('/js/db.js'), { vormerken } = await import('/js/sync.js');
    for (let i = 0; i < 5; i++) { const k = { id: 'k-eigen-' + i, name: 'Eigener Kontakt ' + i }; await db.speichere('kontakte', k); await vormerken('kontakte', k.id, k); }
    const pr = { id: 'p-eigen', name: 'Eigenes Projekt', status: 'läuft', beteiligte: [{ kontaktId: 'k-eigen-0', rolle: 'Elektro' }], vermerke: [] };
    await db.speichere('projekte', pr); await vormerken('projekte', pr.id, pr);
  });
  await p.reload();
  await p.waitForFunction(async () => (await (await import('/js/db.js')).db.alle('warteschlange')).length === 0, null, { timeout: 10000 });
  await p.evaluate(() => document.querySelector('#blatt').hidden || document.querySelector('#blatt [data-a="zu"]')?.click());
  await p.click('#f-mehr'); await p.click('#blatt [data-m="einst"]');
  await p.locator('#e-neuladen').scrollIntoViewIfNeeded(); await p.click('#e-neuladen');
  await p.waitForFunction(async () => { const { db } = await import('/js/db.js'); const k = await db.alle('kontakte'), pr = await db.alle('projekte');
    return ['k-eigen-0', 'k-eigen-4'].every(id => k.some(x => x.id === id)) && pr.some(x => x.id === 'p-eigen' && x.beteiligte?.[0]?.kontaktId === 'k-eigen-0'); }, null, { timeout: 10000 });
  await p.waitForFunction(() => /Abgeglichen/.test(document.querySelector('#toast').textContent));
  // Danach normaler Abgleich: nichts doppelt
  const vorher = await p.evaluate(async () => (await (await import('/js/db.js')).db.alle('kontakte')).length);
  await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await p.waitForTimeout(800);
  assert.equal(await p.evaluate(async () => (await (await import('/js/db.js')).db.alle('kontakte')).length), vorher);
  assert.deepEqual(fehler, []);
  await ctx.close();
});
