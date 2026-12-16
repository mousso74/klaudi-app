// End-to-End (iPhone-Größe): lange Mails gekappt, Signatur/Verlauf/Fehlerdetails eingeklappt, Knöpfe schnell erreichbar (1.15)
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

import { daten } from './nachricht-daten.mjs';

async function geraet() {
  const ctx = await browser.newContext({ ...devices['iPhone 14'], deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  p.fehler = [];
  p.on('pageerror', e => p.fehler.push(e.message));
  p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) p.fehler.push(m.text()); });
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
  // 1.17: Original bei ausgewerteten Nachrichten zugeklappt – aufklappen wie ein Nutzer
  const orig = p.locator('#blatt details.pk-original');
  if (await orig.count() && !(await orig.evaluate(d => d.open))) await orig.locator(':scope > summary').click();
}
// 1.17: Hauptknopf steht fest unten im Blatt, ohne Scrollen sichtbar
const unten = (p, sel) => p.evaluate(s => { const b = document.querySelector('#blatt ' + s).getBoundingClientRect(); return b.bottom <= innerHeight + 1 && b.top >= 0; }, sel);
// Abstand des Knopfs vom oberen Rand des Blatts (so weit muss man scrollen)
const tiefe = (p, sel) => p.evaluate(s => { const h = document.querySelector('#blatt .blatt-huelle'), b = [...h.querySelectorAll(s)].pop(); return b.getBoundingClientRect().top - h.getBoundingClientRect().top + h.scrollTop; }, sel);

test('Lange Mail: höchstens halbe Bildschirmhöhe, „Ganze Nachricht zeigen“ klappt auf und zu, Beiwerk eingeklappt', async () => {
  const { ctx, p } = await geraet();
  await oeffnen(p, 'e_lang');
  const kern = p.locator('#blatt .n-kern');
  const hoehe = await kern.evaluate(x => x.getBoundingClientRect().height);
  const vh = await p.evaluate(() => innerHeight);
  assert.ok(hoehe <= vh * 0.46, `Kern ${hoehe}px bei ${vh}px Bildschirm`);
  await p.locator('#blatt [data-a="n-mehr"]').waitFor({ state: 'visible' });
  assert.ok(await unten(p, '.pk-fuss [data-a="erledigen"]'), 'Ablegen-Knopf ohne Scrollen sichtbar');
  // Beiwerk eingeklappt, Titel stimmt
  const rest = p.locator('#blatt details.n-rest');
  assert.equal(await rest.evaluate(x => x.open), false);
  assert.match(await rest.locator('summary').innerText(), /Signatur und älterer Verlauf ausgeblendet · zeigen/);
  assert.equal(await p.getByText('Amtsgericht Musterstadt').first().isVisible(), false);
  // Aufklappen: ganzer Text, Knopf heißt „Weniger zeigen“
  await p.click('#blatt [data-a="n-mehr"]');
  assert.equal(await p.locator('#blatt [data-a="n-mehr"]').innerText(), 'Weniger zeigen');
  assert.ok(await kern.evaluate(x => x.scrollHeight <= x.clientHeight + 1 && !x.classList.contains('gekappt')));
  await p.getByText('Ende des Protokolls.').first().waitFor({ state: 'visible' });
  assert.ok(await unten(p, '.pk-fuss [data-a="erledigen"]'), 'aufgeklappt bleibt der Ablegen-Knopf unten sichtbar');
  await p.click('#blatt [data-a="n-mehr"]');
  assert.equal(await p.locator('#blatt [data-a="n-mehr"]').innerText(), 'Ganze Nachricht zeigen');
  // Beiwerk aufklappen
  await rest.locator('summary').click();
  await p.getByText('Amtsgericht Musterstadt').first().waitFor({ state: 'visible' });
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});

test('Unzustellbar-Meldung: Kernsatz sichtbar, technische Details eingeklappt, Knopf „Von klaudi auswerten lassen“ mit Erklärung', async () => {
  const { ctx, p } = await geraet();
  await oeffnen(p, 'e_bounce');
  const kern = await p.locator('#blatt .n-kern').innerText();
  assert.match(kern, /could not be delivered[\s\S]*max@example\.org/);
  assert.doesNotMatch(kern, /Possible reason|SMTP/);
  assert.equal(await p.locator('#blatt [data-a="n-mehr"]').isVisible(), false, 'kurzer Kern: kein Aufklapp-Knopf');
  assert.match(await p.locator('#blatt details.n-rest summary').innerText(), /Technische Details ausgeblendet/);
  const inhalt = await p.locator('#blatt-inhalt').innerText();
  assert.match(inhalt, /Noch nicht ausgewertet\. Dabei liest klaudi die Nachricht/);
  assert.match(inhalt, /Von klaudi auswerten lassen/);
  assert.doesNotMatch(inhalt, /ordnen lassen/);
  const vh = await p.evaluate(() => innerHeight);
  const loeschen = await tiefe(p, '[data-a="eingang-loeschen"]');
  assert.ok(loeschen < vh * 2, `Löschen bei ${loeschen}px, Bildschirm ${vh}px`);
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});

test('Kurze WhatsApp: unverändert, kein Knopf, nichts eingeklappt; ausgewertete Nachricht: „Neu auswerten lassen“', async () => {
  const { ctx, p } = await geraet();
  await oeffnen(p, 'e_kurz');
  assert.equal(await p.locator('#blatt .n-kern').innerText(), 'Gerüst steht.');
  assert.equal(await p.locator('#blatt .n-kern.gekappt').count(), 0);
  assert.equal(await p.locator('#blatt [data-a="n-mehr"]').isVisible(), false);
  assert.equal(await p.locator('#blatt details.n-rest').count(), 0);
  await p.getByText('Neu auswerten', { exact: true }).first().waitFor({ state: 'visible' });
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});
