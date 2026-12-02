// End-to-End (iPhone-Größe): Entwurf mit einem Knopf ändern (1.15.1)
// Sprache: Mikrofon zum Beenden antippen → Änderung wird sofort übernommen, kein zweiter Knopf.
// Getippt: ein Knopf „Übernehmen“. Spracherkennung und Claude sind Attrappen.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { appServer } from './umgebung.mjs';

const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = require(require.resolve('playwright', { paths: [process.env.NODE_PATH || '', '/usr/lib/node_modules', '/usr/local/lib/node_modules'] })); }
const { chromium, devices } = pw;

let browser, APP;
before(async () => { APP = await appServer(); browser = await chromium.launch(); });
after(async () => { await browser?.close(); await APP?.stop(); });

const ENTWURF = 'Hallo Frau Beispiel, danke für das Protokoll. Termin Donnerstag 14 Uhr passt.';
const daten = () => ({
  kontakte: [{ id: 'k_e', name: 'Erika Beispiel', email: 'erika@example.org' }],
  projekte: [{ id: 'p_m', name: 'Musterweg 3', status: 'läuft', beteiligte: [{ kontaktId: 'k_e' }], vermerke: [] }],
  eingang: [{ id: 'e_1', richtung: 'ein', kanal: 'mail', von: 'Erika Beispiel', email: 'erika@example.org', kontaktId: 'k_e', projektId: 'p_m',
    text: 'Betreff: Termin\n\nPasst Donnerstag 14 Uhr?', zeit: new Date().toISOString(), status: 'vorgelegt', fotos: [],
    vorlage: { titel: 'Termin', zusammenfassung: 'Terminfrage', vermerke: [], termine: [], aufgaben: [], aufgaben_erledigt: [], sicherheit: 0.9, rueckfrage: { frage: '', optionen: [] },
      entwuerfe: [{ kontakt_id: 'k_e', empfaenger: 'Erika Beispiel', kanal: 'mail', betreff: 'Re: Termin', text: ENTWURF }] } }]
});

// Attrappe der Spracherkennung: der Test spricht über window.__sprich(text), stop() meldet das Ende wie das Gerät
const SPRACHE = `(() => {
  window.__sr = []; window.__srEndeMelden = true;
  class SR {
    constructor() { this.onresult = null; this.onend = null; this.onerror = null; this.aktiv = false; window.__sr.push(this); }
    start() { this.aktiv = true; }
    stop() { if (!this.aktiv) return; this.aktiv = false; if (window.__srEndeMelden) setTimeout(() => this.onend?.(), 50); }
    abort() { this.stop(); }
  }
  window.SpeechRecognition = SR; window.webkitSpeechRecognition = SR;
  window.__sprich = t => { const r = window.__sr.at(-1); const erg = [{ 0: { transcript: t }, isFinal: true, length: 1 }]; r.onresult?.({ resultIndex: 0, results: erg }); };
  window.__srAktiv = () => !!window.__sr.at(-1)?.aktiv;
})();`;

async function geraet() {
  const ctx = await browser.newContext({ ...devices['iPhone 14'], deviceScaleFactor: 1 });
  await ctx.addInitScript(SPRACHE);
  const p = await ctx.newPage();
  p.fehler = []; p.claude = [];
  p.on('pageerror', e => p.fehler.push(e.message));
  p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) p.fehler.push(m.text()); });
  // Claude-Attrappe: gibt den „überarbeiteten“ Entwurf mit der Anweisung zurück
  await ctx.route(/api\.anthropic\.com\/v1\/messages/, async route => {
    const b = JSON.parse(route.request().postData() || '{}');
    p.claude.push(b);
    const anw = /Anweisung des Chefs: (.*)$/s.exec(b.messages?.[0]?.content || '')?.[1] || '';
    const text = 'Hallo Frau Beispiel, danke. GEÄNDERT: ' + anw;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'msg_t', type: 'message', role: 'assistant', model: b.model, stop_reason: 'end_turn', content: [{ type: 'text', text }], usage: { input_tokens: 1, output_tokens: 1 } }) });
  });
  await p.goto(APP.url);
  await p.click('#a-lokal');
  await p.fill('#e-name', 'Test'); await p.fill('#e-key', 'sk-ant-test');
  await p.click('#e-ok');
  await p.evaluate(async d => {
    const { db } = await import('/js/db.js');
    for (const [s, liste] of Object.entries(d)) for (const x of liste) await db.speichere(s, x);
  }, daten());
  await p.reload();
  await p.locator('.tab[data-tab="projekte"]').waitFor();
  return { ctx, p };
}
async function oeffnen(p) {
  await p.evaluate(() => { const b = document.createElement('button'); b.dataset.a = 'eingang'; b.dataset.id = 'e_1'; b.hidden = true; document.body.append(b); b.click(); b.remove(); });
  await p.locator('#blatt #ew-0').waitFor();
}
const entwurfText = p => p.locator('#blatt #ew-0').innerText();
const gespeichert = p => p.evaluate(async () => { const { db } = await import('/js/db.js'); return (await db.alle('eingang')).find(e => e.id === 'e_1'); });

test('Sprache: Ändern startet Aufnahme, zweites Antippen beendet und übernimmt sofort', async () => {
  const { ctx, p } = await geraet();
  await oeffnen(p);
  await p.click('#blatt [data-a="ew-sprechen"]');
  await p.locator('#k-mik.laeuft').waitFor();
  assert.ok(await p.evaluate(() => window.__srAktiv()), 'Aufnahme läuft gleich nach „Ändern“');
  assert.match(await p.locator('#k-hinweis').innerText(), /Zum Beenden Mikrofon antippen/);
  await p.evaluate(() => window.__sprich('Donnerstag lieber um 9'));
  assert.equal(await p.inputValue('#k-text'), 'Donnerstag lieber um 9');
  // EIN Antippen: Aufnahme stoppt, Entwurf wird geändert, zurück in der Nachricht
  await p.click('#k-mik');
  await p.locator('#blatt #ew-0', { hasText: 'GEÄNDERT: Donnerstag lieber um 9' }).waitFor({ timeout: 5000 });
  assert.equal(p.claude.length, 1, 'genau eine Überarbeitung');
  assert.equal(await p.locator('#k-mik').count(), 0, 'Korrekturblatt ist zu');
  const e = await gespeichert(p);
  assert.match(e.vorlage.entwuerfe[0].text, /GEÄNDERT: Donnerstag lieber um 9/);
  assert.deepEqual(e.vorlage.entwuerfe[0].korrekturen, ['Donnerstag lieber um 9']);
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});

test('Sprache: Gerät meldet das Ende nicht → wird trotzdem übernommen, nur einmal', async () => {
  const { ctx, p } = await geraet();
  await p.evaluate(() => { window.__srEndeMelden = false; });
  await oeffnen(p);
  await p.click('#blatt [data-a="ew-sprechen"]');
  await p.locator('#k-mik.laeuft').waitFor();
  await p.evaluate(() => window.__sprich('Gruß an das Team'));
  await p.click('#k-mik');
  await p.locator('#blatt #ew-0', { hasText: 'GEÄNDERT: Gruß an das Team' }).waitFor({ timeout: 5000 });
  await p.waitForTimeout(500);
  assert.equal(p.claude.length, 1);
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});

test('Sprache: Ende gemeldet und Notfall-Zeit abgelaufen → keine doppelte Überarbeitung', async () => {
  const { ctx, p } = await geraet();
  await oeffnen(p);
  await p.click('#blatt [data-a="ew-sprechen"]');
  await p.locator('#k-mik.laeuft').waitFor();
  await p.evaluate(() => window.__sprich('kürzer'));
  await p.click('#k-mik');
  await p.locator('#blatt #ew-0', { hasText: 'GEÄNDERT: kürzer' }).waitFor({ timeout: 5000 });
  await p.waitForTimeout(2000); // länger als die Notfall-Zeit
  assert.equal(p.claude.length, 1);
  await ctx.close();
});

test('Sprache: nichts gesagt → Antippen schließt ohne Änderung', async () => {
  const { ctx, p } = await geraet();
  await oeffnen(p);
  await p.click('#blatt [data-a="ew-sprechen"]');
  await p.locator('#k-mik.laeuft').waitFor();
  await p.click('#k-mik');
  await p.locator('#blatt #ew-0').waitFor({ timeout: 5000 });
  assert.equal(await entwurfText(p), ENTWURF);
  assert.equal(p.claude.length, 0);
  await ctx.close();
});

test('Tippen: ins Feld tippen hält die Aufnahme an, „Übernehmen“ ändert den Entwurf', async () => {
  const { ctx, p } = await geraet();
  await oeffnen(p);
  await p.click('#blatt [data-a="ew-sprechen"]');
  await p.locator('#k-mik.laeuft').waitFor();
  await p.click('#k-text');
  assert.equal(await p.evaluate(() => window.__srAktiv()), false, 'Aufnahme angehalten');
  assert.equal(await p.locator('#k-mik.laeuft').count(), 0);
  await p.fill('#k-text', 'Freitag statt Donnerstag');
  // späte Ergebnisse der Spracherkennung überschreiben den getippten Text nicht
  await p.evaluate(() => window.__sprich('Störgeräusch'));
  assert.equal(await p.inputValue('#k-text'), 'Freitag statt Donnerstag');
  await p.click('#k-ok');
  await p.locator('#blatt #ew-0', { hasText: 'GEÄNDERT: Freitag statt Donnerstag' }).waitFor({ timeout: 5000 });
  assert.equal(p.claude.length, 1);
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});

test('Gesprochen, aber „Übernehmen“ getippt statt Mikrofon → einmal übernommen', async () => {
  const { ctx, p } = await geraet();
  await oeffnen(p);
  await p.click('#blatt [data-a="ew-sprechen"]');
  await p.locator('#k-mik.laeuft').waitFor();
  await p.evaluate(() => window.__sprich('mit Gruß von Max'));
  await p.click('#k-ok');
  await p.locator('#blatt #ew-0', { hasText: 'GEÄNDERT: mit Gruß von Max' }).waitFor({ timeout: 5000 });
  await p.waitForTimeout(1800);
  assert.equal(p.claude.length, 1);
  await ctx.close();
});

test('Abbrechen: Aufnahme stoppt, Entwurf bleibt, keine Überarbeitung', async () => {
  const { ctx, p } = await geraet();
  await oeffnen(p);
  await p.click('#blatt [data-a="ew-sprechen"]');
  await p.locator('#k-mik.laeuft').waitFor();
  await p.evaluate(() => window.__sprich('ganz anders'));
  await p.click('#k-ab');
  await p.locator('#blatt #ew-0').waitFor();
  await p.waitForTimeout(1800);
  assert.equal(await entwurfText(p), ENTWURF);
  assert.equal(p.claude.length, 0);
  assert.equal(await p.evaluate(() => window.__srAktiv()), false);
  await ctx.close();
});

test('Ohne Spracherkennung: Hinweis auf iPhone-Tastatur, Tippen + Übernehmen geht', async () => {
  const { ctx, p } = await geraet();
  await p.evaluate(() => { delete window.SpeechRecognition; delete window.webkitSpeechRecognition; });
  await oeffnen(p);
  await p.click('#blatt [data-a="ew-sprechen"]');
  await p.locator('#k-hinweis', { hasText: 'iPhone-Tastatur' }).waitFor();
  await p.fill('#k-text', 'kürzer bitte');
  await p.click('#k-ok');
  await p.locator('#blatt #ew-0', { hasText: 'GEÄNDERT: kürzer bitte' }).waitFor({ timeout: 5000 });
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});
