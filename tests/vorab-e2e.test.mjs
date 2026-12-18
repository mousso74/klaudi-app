// End-to-End (iPhone-Größe), 1.16: vom Server ausgewertete Nachrichten gehen ohne KI-Anfrage durch,
// schon selbst beantwortete Entwürfe schließen sich, die App fragt höchstens 2 Nachrichten gleichzeitig an.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { worker, attrappe, appServer, PASSWORT, ANTHROPIC_KEY } from './umgebung.mjs';

const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = require(require.resolve('playwright', { paths: [process.env.NODE_PATH || '', '/usr/lib/node_modules', '/usr/local/lib/node_modules'] })); }
const { chromium, devices } = pw;

let browser, W, A, APP;
before(async () => {
  A = await attrappe();
  W = await worker({ APP_PASSWORT: PASSWORT, ANTHROPIC_API_KEY: ANTHROPIC_KEY, ANTHROPIC_URL: A.url, APP_ORIGIN: 'https://mousso74.github.io' });
  APP = await appServer({ server: W.url });
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); await APP?.stop(); await W?.stop(); await A?.stop(); });

const api = async (pfad, { token, body } = {}) => (await fetch(W.url + pfad, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined })).json();

// Erfundene Testdaten
const vorlage = (x = {}) => ({ projekt_id: 'p_v', neues_projekt: { name: '', adresse: '' }, kontakt_id: 'k_v', neuer_kontakt: { name: '', firma: '', rolle: '', tel: '', email: '' }, sicherheit: 0.95,
  rueckfrage: { frage: '', optionen: [] }, antwort_noetig: true, titel: 'Fliesen Bad', zusammenfassung: 'Fragt nach der Fliesenfarbe.', chip: 'Antwort', dringend: false,
  entwuerfe: [{ kontakt_id: 'k_v', empfaenger: 'Fritz Fliese', kanal: 'mail', betreff: 'Re: Fliesen', text: 'Grau, wie besprochen.' }], termine: [], aufgaben: [], aufgaben_erledigt: [], vermerke: [], ...x });

test('Nach Tagen ohne App: Server-Vorlagen sofort, beantwortete Entwürfe abgelegt, Rest höchstens 2 gleichzeitig', async () => {
  const b = (await api('/api/login', { body: { passwort: PASSWORT, geraet: 'Server-Seite' } })).token;
  const h = n => new Date(Date.now() - 3 * 864e5 + n * 3600e3).toISOString();
  const ein = (id, x) => ({ s: 'eingang', id, t: Date.now(), obj: { id, richtung: 'ein', kanal: 'mail', von: 'Fritz Fliese', email: 'fritz@fliese-beispiel.de', kontaktId: '', projektId: '', text: 'Betreff: Fliesen\n\nText ' + id, zeit: h(0), status: 'neu', roh: true, fotos: [], ...x } });
  await api('/api/sync', { token: b, body: { aenderungen: [
    { s: 'projekte', id: 'p_v', t: Date.now(), obj: { id: 'p_v', name: 'Vogelweg 7', status: 'läuft', beteiligte: [{ kontaktId: 'k_v' }], vermerke: [] } },
    { s: 'kontakte', id: 'k_v', t: Date.now(), obj: { id: 'k_v', name: 'Fritz Fliese', email: 'fritz@fliese-beispiel.de' } },
    ein('v_offen', { vorab: 'claude-opus-5-5', vorlage: vorlage(), zeit: h(1) }),
    ein('v_beantwortet', { vorab: 'claude-opus-5-5', vorlage: vorlage({ titel: 'Fugenfarbe' }), zeit: h(2), text: 'Betreff: Fugen\n\nWelche Fugenfarbe?' }),
    // Armin hat am Mac schon geantwortet (Gmail „Gesendet“)
    { s: 'eingang', id: 'gm_antwort', t: Date.now(), obj: { id: 'gm_antwort', richtung: 'aus', kanal: 'mail', von: 'Fritz Fliese', email: 'fritz@fliese-beispiel.de', kontaktId: '', projektId: '', text: 'Betreff: Re: Fugen\n\nFugen grau.', zeit: h(3), status: 'neu', roh: true, fotos: [] } },
    ...[1, 2, 3, 4, 5].map(i => ein('w' + i, { kanal: 'wa', email: '', tel: '+491700000066', von: 'Unbekannt ' + i, zeit: h(4 + i), text: 'Nachricht w' + i }))] } });
  A.claude.length = 0; A.claudePause = 400; A.claudeMax = 0;
  A.claudeAntwort = () => vorlage({ projekt_id: '', kontakt_id: '', sicherheit: 0.2, antwort_noetig: false, entwuerfe: [], titel: 'Info', neuer_kontakt: { name: '', firma: '', rolle: '', tel: '', email: '' } });

  const ctx = await browser.newContext({ ...devices['iPhone 14'], deviceScaleFactor: 1 });
  const p = await ctx.newPage(); const fehler = [];
  p.on('pageerror', e => fehler.push(e.message));
  p.on('dialog', d => d.accept());
  await p.goto(APP.url);
  await p.locator('#a-pw').waitFor();
  await p.fill('#a-pw', PASSWORT); await p.click('#a-ok');
  const lesen = id => p.evaluate(async i => { const { db } = await import('/js/db.js'); return (await db.alle('eingang')).find(x => x.id === i); }, id);
  const t0 = Date.now();
  while (Date.now() - t0 < 25000) {
    const alle = await Promise.all(['v_offen', 'v_beantwortet', 'w1', 'w2', 'w3', 'w4', 'w5'].map(lesen));
    if (alle.every(x => x && x.status && x.status !== 'neu')) break;
    await p.waitForTimeout(300);
  }
  const offen = await lesen('v_offen'), beantw = await lesen('v_beantwortet');
  assert.equal(offen.status, 'vorgelegt'); assert.equal(offen.projektId, 'p_v'); assert.equal(offen.vorab, undefined);
  assert.equal(offen.vorlage.entwuerfe[0].gesendet, undefined, 'nicht beantwortet: Entwurf bleibt');
  assert.equal(beantw.status, 'abgelegt', 'schon selbst beantwortet: abgelegt');
  assert.equal(beantw.vorlage.entwuerfe[0].extern, 'gm_antwort');
  assert.equal(beantw.beantwortet.id, 'gm_antwort');
  const gefragt = A.claude.map(c => JSON.stringify(c.body.messages));
  assert.ok(!gefragt.some(x => /Text v_offen|Text v_beantwortet/.test(x)), 'Server-Vorlagen ohne neue KI-Anfrage');
  assert.equal(gefragt.filter(x => /Nachricht w\d/.test(x)).length, 5, 'die fünf ohne Vorlage fragt die App selbst');
  assert.ok(A.claudeMax <= 2, 'höchstens 2 gleichzeitig, waren ' + A.claudeMax);
  // Anzeige: offene Karte da, beantwortete nicht
  await p.click('#k-home'); await p.click('[data-a="pruefen-auf"]');
  await p.locator('#inhalt .zeile[data-id="v_offen"]').waitFor();
  assert.equal(await p.locator('#inhalt .zeile[data-id="v_beantwortet"]').count(), 0);
  assert.doesNotMatch(await p.locator('#inhalt').innerText(), /Fugenfarbe/);
  // In der Nachricht steht, dass schon geantwortet wurde
  await p.evaluate(() => { const x = document.createElement('button'); x.dataset.a = 'eingang'; x.dataset.id = 'v_beantwortet'; x.hidden = true; document.body.append(x); x.click(); x.remove(); });
  await p.getByText('Schon selbst beantwortet').first().waitFor();
  assert.deepEqual(fehler, []);
  A.claudePause = 0; A.claudeAntwort = null;
  await ctx.close();
});

test('Ausgeblendeter Absender (1.17): über „Ändern“ ausblenden, nächste Nachricht still ins Projekt, keine KI-Anfrage, nie unter Prüfen', async () => {
  const b = (await api('/api/login', { body: { passwort: PASSWORT, geraet: 'Server-Seite' } })).token;
  const rb = (id, x) => ({ s: 'eingang', id, t: Date.now(), obj: { id, richtung: 'ein', kanal: 'mail', von: 'Rundbrief Beispiel', email: 'rundbrief@beispiel-baustoff.de', kontaktId: 'k_r', projektId: '', text: 'Betreff: Preisliste\n\nText ' + id, zeit: new Date().toISOString(), status: 'neu', roh: true, fotos: [], ...x } });
  await api('/api/sync', { token: b, body: { aenderungen: [
    { s: 'kontakte', id: 'k_r', t: Date.now(), obj: { id: 'k_r', name: 'Rundbrief Beispiel', email: 'rundbrief@beispiel-baustoff.de' } },
    { s: 'projekte', id: 'p_r', t: Date.now(), obj: { id: 'p_r', name: 'Rosenweg 4', status: 'läuft', beteiligte: [{ kontaktId: 'k_r' }], vermerke: [] } },
    rb('r_1', { vorab: 'claude-opus-5-5', vorlage: vorlage({ projekt_id: 'p_r', kontakt_id: 'k_r', antwort_noetig: false, entwuerfe: [], aufgaben: [{ text: 'Preise prüfen', faellig: '' }], titel: 'Preisliste' }) })] } });
  const ctx = await browser.newContext({ ...devices['iPhone 14'], deviceScaleFactor: 1 });
  const p = await ctx.newPage(); const fehler = [];
  p.on('pageerror', e => fehler.push(e.message));
  await p.goto(APP.url);
  await p.locator('#a-pw').waitFor();
  await p.fill('#a-pw', PASSWORT); await p.click('#a-ok');
  await p.locator('[data-a="pruefen-auf"]').waitFor({ timeout: 15000 }); await p.click('[data-a="pruefen-auf"]');
  await p.locator('.zeile[data-id="r_1"]').waitFor({ timeout: 15000 });
  await p.click('.zeile[data-id="r_1"]');
  await p.click('#blatt [data-a="zuord-auf"]');
  await p.click('#blatt [data-a="absender-ausblenden"]');
  await p.locator('#toast .toast-knopf').waitFor();
  await p.waitForTimeout(2500); // Einstellungen gehen zum Server
  A.claude.length = 0;
  await api('/api/sync', { token: b, body: { aenderungen: [rb('r_2')] } });
  await p.reload();
  const lesen = id => p.evaluate(async i => (await (await import('/js/db.js')).db.alle('eingang')).find(x => x.id === i), id);
  for (let t0 = Date.now(); (await lesen('r_2'))?.status !== 'abgelegt'; await p.waitForTimeout(300)) assert.ok(Date.now() - t0 < 15000, 'still abgelegt: ' + (await lesen('r_2'))?.status);
  const r = await lesen('r_2');
  assert.equal(r.ausgeblendet, true); assert.equal(r.projektId, 'p_r', 'im Projekt des Kontakts');
  await p.waitForTimeout(1500);
  assert.ok(!A.claude.some(c => /Text r_2/.test(JSON.stringify(c.body))), 'keine KI-Anfrage, weder Server noch App');
  if (await p.locator('[data-a="pruefen-auf"]').count()) await p.click('[data-a="pruefen-auf"]');
  assert.equal(await p.locator('.gruppe .zeile[data-id="r_2"]').count(), 0, 'nicht unter Prüfen: ' + await p.locator('.zeile[data-id="r_2"]').evaluateAll(xs => xs.map(x => x.parentElement.className + '|' + x.parentElement.previousElementSibling?.textContent).join()));
  assert.deepEqual(fehler, []);
  await ctx.close();
});
