// End-to-End (iPhone-Größe): Antwort auf eine Mail geht an die Adresse, von der die Mail kam (1.15.2)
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

// Erfundene Testdaten: Kontakt mit Firmenadresse als Hauptadresse, Mail kommt von seiner privaten Adresse
const vorlage = (entwuerfe) => ({ titel: 'Termin heute', zusammenfassung: 'Fragt, ob 19:15 passt', kontakt_id: 'k_m', vermerke: [], entwuerfe, termine: [], aufgaben: [], aufgaben_erledigt: [], sicherheit: 0.9, rueckfrage: { frage: '', optionen: [] } });
const daten = () => ({
  kontakte: [
    { id: 'k_m', name: 'Max Muster', email: 'max@firma.example', emails: ['max.privat@example.com'] },
    { id: 'k_w', name: 'Willi Wa', tel: '+491701112233' },
    { id: 'k_b', name: 'Bea Bau', email: 'bea@example.org' }
  ],
  projekte: [{ id: 'p_m', name: 'Musterweg 3', status: 'läuft', beteiligte: [{ kontaktId: 'k_m' }, { kontaktId: 'k_b' }], vermerke: [] }],
  eingang: [
    { id: 'e_privat', richtung: 'ein', kanal: 'mail', von: 'Max Muster', email: 'max.privat@example.com', kontaktId: 'k_m', projektId: 'p_m', text: 'Betreff: Termin heute\n\nPasst dir 19:15?', zeit: new Date().toISOString(), status: 'vorgelegt', fotos: [],
      vorlage: vorlage([{ kontakt_id: 'k_m', empfaenger: 'Max Muster', kanal: 'mail', betreff: 'Re: Termin heute', text: 'Passt.' }, { kontakt_id: 'k_b', empfaenger: 'Bea Bau', kanal: 'mail', betreff: 'Termin heute', text: 'Zur Info.' }]) },
    // Kontakt nur mit Handynummer bekannt, Mail kommt erstmals per E-Mail
    { id: 'e_ohne', richtung: 'ein', kanal: 'mail', von: 'Willi Wa', email: 'willi@example.com', kontaktId: 'k_w', projektId: 'p_m', text: 'Betreff: Frage\n\nKurze Frage?', zeit: new Date().toISOString(), status: 'vorgelegt', fotos: [],
      vorlage: { ...vorlage([{ kontakt_id: 'k_w', empfaenger: 'Willi Wa', kanal: 'mail', betreff: 'Re: Frage', text: 'Ja.' }]), kontakt_id: 'k_w' } },
    { id: 'e_replyto', richtung: 'ein', kanal: 'mail', von: 'Max Muster', email: 'max.privat@example.com', antwortAn: 'assistenz@example.com', kontaktId: 'k_m', projektId: 'p_m', text: 'Betreff: Rückfrage\n\nBitte an meine Assistenz antworten.', zeit: new Date().toISOString(), status: 'vorgelegt', fotos: [],
      vorlage: vorlage([{ kontakt_id: 'k_m', empfaenger: 'Max Muster', kanal: 'mail', betreff: 'Re: Rückfrage', text: 'Gern.' }]) }
  ]
});

async function geraet() {
  const ctx = await browser.newContext({ ...devices['iPhone 14'], deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  p.fehler = [];
  p.on('pageerror', e => p.fehler.push(e.message));
  p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|mailto/.test(m.text())) p.fehler.push(m.text()); });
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
async function oeffnen(p, id) {
  await p.evaluate(id => { const b = document.createElement('button'); b.dataset.a = 'eingang'; b.dataset.id = id; b.hidden = true; document.body.append(b); b.click(); b.remove(); }, id);
  await p.locator('#blatt .nachricht').waitFor({ state: 'attached' });
}
const ziele = p => p.locator('#blatt .pk-ziel').allInnerTexts();
// Ausgehender Eintrag, den klaudi beim Freigeben speichert
const ausgehend = (p, bezug) => p.evaluate(async b => { const { db } = await import('/js/db.js'); return (await db.alle('eingang')).filter(x => x.bezug === b && x.richtung === 'aus').map(x => ({ email: x.email, von: x.von })); }, bezug);

test('Antwort an Absenderadresse der Mail, nicht an Hauptadresse des Kontakts; zweiter Entwurf an Beteiligten', async () => {
  const { ctx, p } = await geraet();
  await oeffnen(p, 'e_privat');
  assert.deepEqual(await ziele(p), ['E-Mail an max.privat@example.com', 'E-Mail an bea@example.org']);
  const links = []; p.on('request', r => links.push(r.url())); p.on('framenavigated', f => links.push(f.url()));
  await p.click('#blatt [data-a="ew-senden"][data-i="0"]');
  await p.waitForTimeout(400);
  assert.deepEqual([...new Set(links.filter(u => u.startsWith('mailto:')))], ['mailto:max.privat%40example.com?subject=Re%3A%20Termin%20heute&body=Passt.']);
  assert.deepEqual(await ausgehend(p, 'e_privat'), [{ email: 'max.privat@example.com', von: 'Max Muster' }]);
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});

test('Kontakt ohne E-Mail-Adresse: Antwort trotzdem an Absender, nicht „Adresse fehlt“', async () => {
  const { ctx, p } = await geraet();
  await oeffnen(p, 'e_ohne');
  assert.deepEqual(await ziele(p), ['E-Mail an willi@example.com']);
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});

test('Reply-To gesetzt: Antwort an Reply-To', async () => {
  const { ctx, p } = await geraet();
  await oeffnen(p, 'e_replyto');
  assert.deepEqual(await ziele(p), ['E-Mail an assistenz@example.com']);
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});
