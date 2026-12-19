// End-to-End (iPhone-Größe) für 1.18: Home = was heute dran ist.
// Reihenfolge: Termin in < 60 Min · Prüfen-Kachel · Zurückrufen · Heute · Projekte heute. Erfundene Testdaten.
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

const p2 = n => String(n).padStart(2, '0');
const tagIso = (plus = 0) => { const d = new Date(); d.setDate(d.getDate() + plus); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
const um = (uhr, plus = 0) => new Date(`${tagIso(plus)}T${uhr}:00`).toISOString();
const V = x => ({ titel: 'Info', zusammenfassung: 'Zur Kenntnis.', vermerke: [], entwuerfe: [], termine: [], aufgaben: [], aufgaben_erledigt: [], sicherheit: 0.95, rueckfrage: { frage: '', optionen: [] }, ...x });
const daten = () => ({
  kontakte: [{ id: 'k_b', name: 'Bernd Estrich', tel: '+491700000011' }, { id: 'k_m', name: 'Mia Maler', tel: '+491700000012' }],
  projekte: [{ id: 'p_l', name: 'Lindenweg 4', status: 'läuft', beteiligte: [{ kontaktId: 'k_b' }], vermerke: [] },
    { id: 'p_r', name: 'Rosenweg 8', status: 'läuft', beteiligte: [{ kontaktId: 'k_m' }], vermerke: [] },
    { id: 'p_s', name: 'Stillweg 1', status: 'läuft', beteiligte: [], vermerke: [] }],
  termine: [{ id: 't1', datum: tagIso(0), uhrzeit: '10:00', dauerMin: 60, titel: 'Abnahme Estrich', projektId: 'p_l', kontaktId: 'k_b' },
    { id: 't2', datum: tagIso(0), uhrzeit: '14:30', dauerMin: 60, titel: 'Bemusterung', projektId: 'p_r' },
    { id: 't3', datum: tagIso(1), uhrzeit: '08:00', dauerMin: 60, titel: 'Morgen', projektId: 'p_s' }],
  aufgaben: [{ id: 'a1', text: 'Mängelliste schicken', faellig: tagIso(-2), projektId: 'p_r', erledigt: false },
    { id: 'a2', text: 'Später', faellig: tagIso(5), projektId: 'p_s', erledigt: false }],
  eingang: [
    // Mailbox: offen
    { id: 'm1', richtung: 'ein', kanal: 'tel', von: 'Bernd Estrich', tel: '+491700000011', kontaktId: 'k_b', projektId: 'p_l', text: 'Bitte zurückrufen wegen Estrich.', zeit: um('08:10'), status: 'abgelegt', gelesen: true, vorlage: V({ zusammenfassung: 'Bernd bittet um Rückruf zum Estrich.' }), fotos: [] },
    // Mailbox: schon per WhatsApp beantwortet
    { id: 'm2', richtung: 'ein', kanal: 'tel', von: 'Mia Maler', tel: '+491700000012', kontaktId: 'k_m', projektId: 'p_r', text: 'Ruf mal an.', zeit: um('07:00'), status: 'abgelegt', gelesen: true, fotos: [] },
    { id: 'w2', richtung: 'aus', kanal: 'wa', von: 'Mia Maler', tel: '+491700000012', kontaktId: 'k_m', projektId: 'p_r', text: 'Rufe gleich an.', zeit: um('07:30'), status: 'erledigt', fotos: [] },
    // Offen zum Prüfen
    { id: 'e1', richtung: 'ein', kanal: 'wa', von: 'Mia Maler', tel: '+491700000012', kontaktId: 'k_m', projektId: 'p_r', text: 'Farbe Flur?', zeit: um('08:30'), status: 'vorgelegt', vorlage: V({ titel: 'Farbe Flur', zusammenfassung: 'Mia fragt nach der Farbe im Flur.' }), fotos: [] }]
});

async function geraet(uhr = '09:30') {
  const ctx = await browser.newContext({ ...devices['iPhone 14'], deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  p.fehler = [];
  p.on('pageerror', e => p.fehler.push(e.message));
  p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) p.fehler.push(m.text()); });
  p.on('dialog', d => d.accept());
  await ctx.route('https://api.anthropic.com/**', r => r.abort());
  await p.clock.setFixedTime(new Date(`${tagIso(0)}T${uhr}:00`));
  await p.goto(APP.url);
  await p.click('#a-lokal');
  await p.fill('#e-name', 'Test'); await p.fill('#e-key', 'sk-ant-test');
  await p.click('#e-ok');
  await p.evaluate(async d => { const { db } = await import('/js/db.js'); for (const [s, l] of Object.entries(d)) for (const x of l) await db.speichere(s, x); }, daten());
  await p.reload();
  await p.locator('.hm-k').first().waitFor();
  return { ctx, p };
}

test('Home: Start der App, Reihenfolge Termin gleich · Prüfen · Zurückrufen · Heute · Projekte heute', async () => {
  const { ctx, p } = await geraet();
  assert.equal(await p.locator('.tab.an').getAttribute('data-tab'), 'home', 'App startet im Home');
  assert.match(await p.locator('.hm-dran').innerText(), /In 30 Min: Abnahme Estrich[\s\S]*Lindenweg 4 · 10:00 Uhr/);
  const reihe = await p.locator('#inhalt > *').evaluateAll(xs => xs.map(x => x.classList.contains('hm-dran') ? 'dran' : x.dataset.a === 'pruefen-auf' ? 'pruefen' : x.querySelector('h3')?.firstChild?.textContent.trim() || '').filter(Boolean));
  assert.deepEqual(reihe, ['dran', 'pruefen', 'Zurückrufen · 1', 'Heute', 'Projekte heute']);
  // Prüfen-Kachel mit Zahl, Zahl auch am Home-Symbol
  assert.match(await p.locator('[data-a="pruefen-auf"]').innerText(), /^1\s*Bitte kurz prüfen\s*1 nur zur Info/);
  assert.equal(await p.locator('#k-zahl').innerText(), '1');
  // Heute: beide Termine, überfällige Aufgabe, nichts von morgen
  const heute = await p.locator('.hm-k:has(h3:text-is("Heute"))').innerText();
  assert.match(heute, /10:00[\s\S]*Lindenweg 4[\s\S]*14:30[\s\S]*Rosenweg 8/);
  assert.match(heute, /1 überfällig[\s\S]*Mängelliste schicken/);
  assert.doesNotMatch(heute, /Morgen|Später/);
  // Ohne Termin in der nächsten Stunde keine Zeile oben
  await ctx.close();
  const b = await geraet('11:30');
  assert.equal(await b.p.locator('.hm-dran').count(), 0);
  assert.deepEqual(b.p.fehler, []);
  await b.ctx.close();
});

test('Zurückrufen: grüner Anrufknopf, Abhaken mit Rückgängig; schon beantwortete Anrufe fehlen', async () => {
  const { ctx, p } = await geraet();
  const rr = p.locator('.hm-k:has(h3:has-text("Zurückrufen"))');
  assert.equal(await rr.locator('.hm-r').count(), 1, 'Mia hat schon eine WhatsApp bekommen');
  assert.match(await rr.innerText(), /Bernd Estrich[\s\S]*Bernd bittet um Rückruf/);
  assert.equal(await rr.locator('a.hm-ruf').getAttribute('href'), 'tel:+491700000011');
  const b = await rr.locator('a.hm-ruf').boundingBox();
  assert.ok(b.width >= 56 && b.height >= 56, 'Anrufknopf daumengroß');
  await rr.locator('[data-a="rueckruf-ok"]').click();
  await p.locator('#toast .toast-knopf').waitFor();
  assert.equal(await p.locator('.hm-k:has(h3:has-text("Zurückrufen"))').count(), 0, 'Block verschwindet');
  await p.click('#toast .toast-knopf');
  await p.waitForFunction(() => /Rückgängig gemacht/.test(document.querySelector('#toast').textContent));
  await p.locator('.hm-k:has(h3:has-text("Zurückrufen")) .hm-r').waitFor();
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});

test('Projekte heute aufklappbar; Prüfen-Kachel führt zur Liste und verschwindet, wenn nichts offen ist', async () => {
  const { ctx, p } = await geraet();
  const namen = await p.locator('details.hm-p summary b').allInnerTexts();
  assert.deepEqual(namen.sort(), ['Lindenweg 4', 'Rosenweg 8'], 'Stillweg ohne Bewegung heute fehlt');
  await p.click('details.hm-p:has-text("Rosenweg 8") summary');
  const auf = p.locator('details.hm-p[open]');
  assert.match(await auf.innerText(), /14:30 Bemusterung[\s\S]*Mia Maler: Farbe Flur[\s\S]*Projekt öffnen/);
  await auf.locator('[data-a="eingang"]').first().click();
  await p.locator('#blatt .pk-titel').waitFor();
  await p.click('#blatt [data-a="zu"]');
  assert.equal(await p.locator('details.hm-p[open]').count(), 1, 'bleibt aufgeklappt');
  // Prüfen
  await p.click('[data-a="pruefen-auf"]');
  await p.locator('#pruefen').waitFor();
  assert.match(await p.locator('[data-a="zurueck"]').innerText(), /Home/);
  await p.click('.gruppe [data-a="g-ablegen"]');
  await p.locator('#toast .toast-knopf').waitFor();
  await p.click('[data-a="zurueck"]');
  assert.equal(await p.locator('[data-a="pruefen-auf"]').count(), 0, 'nichts offen: keine Kachel');
  assert.equal(await p.locator('#k-zahl').isVisible(), false);
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});

test('Sprechen-Knopf liegt immer über dem Inhalt, auch beim Scrollen; unten genug Platz für den letzten Eintrag', async () => {
  const { ctx, p } = await geraet();
  // viele Projekte, damit die Seiten scrollen
  await p.evaluate(async () => { const { db } = await import('/js/db.js'); for (let i = 0; i < 25; i++) await db.speichere('projekte', { id: 'p_x' + i, name: 'Langes Projekt ' + i, status: 'läuft', beteiligte: [], vermerke: [] }); });
  await p.reload(); await p.locator('.hm-k').first().waitFor();
  const oben = async () => p.evaluate(() => {
    const m = document.querySelector('#f-sprechen .mik, #f-sprechen').getBoundingClientRect();
    // oberer Rand des Kreises (über der Leiste) und Mitte
    return [[m.left + m.width / 2, m.top + 8], [m.left + m.width / 2, m.top + m.height / 2], [m.left + 14, m.top + m.height / 2]]
      .every(([x, y]) => document.getElementById('f-sprechen').contains(document.elementFromPoint(x, y)));
  });
  for (const tab of ['home', 'projekte', 'kalender', 'kontakte']) {
    await p.click(`.tab[data-tab="${tab}"]`); await p.waitForTimeout(150);
    for (const y of [0, 120, 400, 99999]) {
      await p.evaluate(y => { document.querySelector('#inhalt').scrollTop = y; }, y); await p.waitForTimeout(60);
      assert.ok(await oben(), `${tab}, gescrollt ${y}: Knopf verdeckt`);
    }
  }
  // ganz unten: letzter Projekteintrag endet über dem Kreis
  await p.click('.tab[data-tab="projekte"]'); await p.evaluate(() => { document.querySelector('#inhalt').scrollTop = 99999; }); await p.waitForTimeout(100);
  const [letzt, kreis] = await p.evaluate(() => [[...document.querySelectorAll('#inhalt [data-a="projekt"]')].at(-1).getBoundingClientRect().bottom, document.querySelector('#f-sprechen .mik').getBoundingClientRect().top]);
  assert.ok(letzt <= kreis + 1, `letzter Eintrag (${letzt}) ragt unter den Kreis (${kreis})`);
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});
