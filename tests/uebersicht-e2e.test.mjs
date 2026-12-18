// End-to-End (iPhone-Größe): einheitliche Übersicht auf Projekte, Kontakte, Kalender (1.14)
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
const tagIso = (minus = 0) => { const d = new Date(); d.setDate(d.getDate() - minus); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
const um = (minus, uhr) => new Date(`${tagIso(minus)}T${uhr}:00`).toISOString();

// Erfundene Testdaten, keine echten Personen
function testdaten() {
  const projekte = [
    { id: 'p_laut', name: 'Laut Straße 1', status: 'läuft', beteiligte: [{ kontaktId: 'k_a' }], vermerke: [] },
    { id: 'p_leise', name: 'Leise Weg 2', status: 'läuft', beteiligte: [{ kontaktId: 'k_b' }], vermerke: [] },
    { id: 'p_still', name: 'Still Gasse 3', status: 'läuft', beteiligte: [{ kontaktId: 'k_c' }], vermerke: [] }
  ];
  const kontakte = [
    { id: 'k_a', name: 'Anna Bau', tel: '+491700000011' },
    { id: 'k_b', name: 'Bert Maler', email: 'bert@example.org' },
    { id: 'k_c', name: 'Carla Still', tel: '+491700000033' }
  ];
  const e = (id, x) => ({ id, fotos: [], status: 'erledigt', gelesen: true, ...x });
  const eingang = [
    e('e1', { richtung: 'ein', kanal: 'wa', kontaktId: 'k_a', projektId: 'p_laut', text: 'Gerüst steht', zeit: um(0, '00:01') }),
    e('e2', { richtung: 'aus', kanal: 'wa', kontaktId: 'k_a', projektId: 'p_laut', text: 'Danke', zeit: um(0, '00:02') }),
    e('e3', { richtung: 'ein', kanal: 'wa', kontaktId: 'k_a', projektId: 'p_laut', text: 'Material kommt', zeit: um(0, '00:03') }),
    e('e4', { richtung: 'aus', kanal: 'wa', kontaktId: 'k_a', projektId: 'p_laut', text: 'Passt', zeit: um(0, '00:04') }),
    e('e5', { richtung: 'aus', kanal: 'mail', kontaktId: 'k_b', projektId: 'p_leise', email: 'bert@example.org', text: 'Angebot bitte bis Freitag', zeit: um(0, '00:06') }),
    e('e6', { richtung: 'aus', kanal: 'wa', kontaktId: '', projektId: '', tel: '+491700000099', von: '+491700000099', text: 'Melde mich morgen', zeit: um(0, '00:05') }),
    e('e7', { richtung: 'ein', kanal: 'wa', kontaktId: 'k_c', projektId: 'p_still', text: 'Schlüssel liegt', zeit: um(1, '12:00') })
  ];
  const aufgaben = [
    { id: 'a1', text: 'Rechnung prüfen', faellig: tagIso(3), projektId: 'p_laut', erledigt: false },
    { id: 'a2', text: 'Abnahme vorbereiten', faellig: tagIso(0), projektId: 'p_leise', erledigt: false },
    { id: 'a3', text: 'Fliesen bemustern', faellig: tagIso(-5), projektId: 'p_still', erledigt: false },
    { id: 'a4', text: 'Ordner sortieren', erledigt: false }
  ];
  return { projekte, kontakte, eingang, aufgaben };
}

async function geraet(mehr = null, uhr = '') {
  const ctx = await browser.newContext({ ...devices['iPhone 14'], deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  p.fehler = [];
  p.on('pageerror', e => p.fehler.push(e.message));
  p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) p.fehler.push(m.text()); });
  p.on('dialog', d => d.accept());
  if (uhr) await p.clock.setFixedTime(new Date(`${tagIso(0)}T${uhr}:00`));
  await p.goto(APP.url);
  await p.click('#a-lokal');
  await p.fill('#e-name', 'Test'); await p.fill('#e-key', 'sk-ant-test');
  await p.click('#e-ok');
  await p.evaluate(async d => {
    const { db } = await import('/js/db.js');
    for (const [s, liste] of Object.entries(d)) for (const x of liste) await db.speichere(s, x);
  }, mehr ? mehr(testdaten()) : testdaten());
  await p.reload();
  await p.locator('.tab[data-tab="projekte"]').waitFor();
  return { ctx, p };
}
const inhaltText = p => p.locator('#inhalt').innerText();

test('Home (1.18): „Projekte heute“ das lauteste zuerst, aufklappbar; Reiter Projekte ist die ganze Liste mit Suche', async () => {
  const { ctx, p } = await geraet();
  await p.getByText('Laut Straße 1').first().waitFor();
  const heute = await p.locator('#inhalt details.hm-p summary b').allInnerTexts();
  assert.deepEqual(heute, ['Laut Straße 1', 'Leise Weg 2'], 'Laut (4 heute) vor Leise (1 heute, aber neuer)');
  assert.doesNotMatch(await inhaltText(p), /Still Gasse 3/, 'gestern aktiv: nicht im Home');
  // aufklappen zeigt, was heute reinkam, und führt ins Projekt
  await p.click('details.hm-p:has-text("Laut Straße 1") summary');
  await p.locator('details.hm-p[open] [data-a="projekt"]').waitFor();
  await p.click('details.hm-p[open] [data-a="projekt"]');
  await p.locator('.projektkopf').first().waitFor();
  assert.match(await p.locator('[data-a="zurueck"]').first().innerText(), /Home/);
  // Reiter Projekte: alle, A bis Z, Suche
  await p.click('.tab[data-tab="projekte"]');
  const alle = await p.locator('#inhalt .plist[data-a="projekt"] b').allInnerTexts();
  assert.deepEqual(alle, [...alle].sort((a, b) => a.localeCompare(b, 'de')), 'A bis Z');
  assert.ok(alle.includes('Still Gasse 3'));
  assert.doesNotMatch(await inhaltText(p), /Bitte kurz prüfen/, 'Prüfen steht im Home, nicht hier');
  await p.fill('#suche', 'Still');
  await p.getByText('1 Treffer').first().waitFor();
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});

test('Kontakte: wer heute dran war (auch Gesendetes ohne Kontakt), Gestern aufklappbar, Zuordnen legt den Kontakt an', async () => {
  const { ctx, p } = await geraet();
  await p.click('.tab[data-tab="kontakte"]');
  await p.getByText('Heute').first().waitFor();
  const zeilen = await p.locator('#inhalt > .zeile.komm').evaluateAll(l => l.map(x => x.innerText));
  assert.equal(zeilen.length, 3, zeilen.join(' | '));
  assert.match(zeilen[0], /Bert Maler\s*1 Mail · von dir/);
  assert.doesNotMatch(zeilen.join(' '), /Angebot bitte|Melde mich/, 'kein Nachrichtentext');
  assert.match(zeilen[1], /\+491700000099[\s\S]*Zuordnen/);
  assert.match(zeilen[2], /Anna Bau\s*4 WhatsApp/);
  // Gestern eingeklappt
  assert.equal(await p.locator('details[data-klapp="gestern"]').getAttribute('open'), null);
  await p.click('details[data-klapp="gestern"] summary');
  await p.getByText('Carla Still').first().waitFor();
  // Liste aller Kontakte eingeklappt, Suche findet trotzdem
  assert.equal(await p.locator('#inhalt > .zeile[data-a="kontakt"]:not(.komm)').count(), 0);
  await p.click('[data-a="liste-klapp"][data-tab="kontakte"]');
  assert.equal(await p.locator('#inhalt > .zeile[data-a="kontakt"]:not(.komm)').count(), 3);
  // Unbekannte Nummer zuordnen: neuer Kontakt
  await p.click('.zeile.komm:has-text("Zuordnen")');
  await p.locator('#blatt').getByText('Empfänger').waitFor();
  await p.click('#blatt [data-a="zk-neu"]');
  await p.fill('#z-nk-name', 'Dora Neu');
  assert.equal(await p.inputValue('#z-nk-tel'), '+491700000099');
  await p.click('#blatt [data-a="erledigen"]');
  await p.waitForFunction(() => document.querySelector('#blatt').hidden);
  const nachher = await p.locator('#inhalt > .zeile.komm').evaluateAll(l => l.map(x => x.innerText));
  assert.ok(nachher.some(t => /Dora Neu/.test(t) && !/Zuordnen/.test(t)), nachher.join(' | '));
  assert.match(await inhaltText(p), /4 Kontakte/);
  const breit = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(breit <= 0, 'kein horizontales Scrollen: ' + breit);
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});

test('Kalender: heute fällige Aufgaben mit Überfälligem rot zuerst, Rest eingeklappt', async () => {
  const { ctx, p } = await geraet();
  await p.click('.tab[data-tab="kalender"]');
  await p.getByText('Heute fällig').first().waitFor();
  assert.match(await inhaltText(p), /1 überfällig/);
  const oben = await p.locator('#inhalt > .aufgabe').evaluateAll(l => l.map(x => ({ t: x.querySelector('b').textContent, ueber: x.classList.contains('ueber') })));
  assert.deepEqual(oben, [{ t: 'Rechnung prüfen', ueber: true }, { t: 'Abnahme vorbereiten', ueber: false }]);
  assert.match(await inhaltText(p), /überfällig seit/);
  assert.match(await inhaltText(p), /2 weitere offene Aufgaben/);
  assert.doesNotMatch(await inhaltText(p), /Fliesen bemustern/);
  await p.click('[data-a="liste-klapp"][data-tab="kalender"]');
  const alle = await p.locator('#inhalt > .aufgabe b').allTextContents();
  assert.deepEqual(alle, ['Rechnung prüfen', 'Abnahme vorbereiten', 'Fliesen bemustern', 'Ordner sortieren']);
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});

test('Heute zeigt höchstens 4 Einträge, der Rest steht hinter „+N weitere“', async () => {
  const { ctx, p } = await geraet(d => {
    for (let i = 1; i <= 4; i++) {
      d.kontakte.push({ id: 'k_x' + i, name: 'Extra ' + i, tel: '+4917000001' + i });
      d.eingang.push({ id: 'x' + i, richtung: 'ein', kanal: 'wa', kontaktId: 'k_x' + i, projektId: '', text: 'Hallo', fotos: [], status: 'erledigt', gelesen: true, zeit: um(0, '00:0' + i) });
    }
    return d;
  });
  await p.click('.tab[data-tab="kontakte"]');
  await p.locator('.zeile.komm').first().waitFor();
  assert.equal(await p.locator('#inhalt > .zeile.komm').count(), 4);
  assert.equal((await p.textContent('[data-a="heute-alle"]')).trim(), '3 weitere');
  await p.click('[data-a="heute-alle"]');
  assert.equal(await p.locator('#inhalt > .zeile.komm').count(), 7);
  await p.click('[data-a="heute-alle"]');
  assert.equal(await p.locator('#inhalt > .zeile.komm').count(), 4);
  const breit = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(breit <= 0, 'kein horizontales Scrollen: ' + breit);
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});

test('Kalender: vergangene Termine bleiben durchgestrichen sichtbar, ganztägige ab 18 Uhr', async () => {
  const { ctx, p } = await geraet(d => {
    d.termine = [
      { id: 't_frueh', titel: 'Baubesprechung', datum: tagIso(0), uhrzeit: '10:00', dauerMin: 60, projektId: 'p_laut' },
      { id: 't_spaet', titel: 'Abnahme', datum: tagIso(0), uhrzeit: '15:00', dauerMin: 60, projektId: 'p_leise' },
      { id: 't_ganz', titel: 'Lieferung', datum: tagIso(0), uhrzeit: '', projektId: 'p_still' }
    ];
    return d;
  }, '14:00');
  await p.click('.tab[data-tab="kalender"]');
  await p.locator('.termin[data-id="t_frueh"]').waitFor();
  const vorbei = () => p.locator('.termin').evaluateAll(l => Object.fromEntries(l.map(x => [x.dataset.id, x.classList.contains('vorbei')])));
  assert.deepEqual(await vorbei(), { t_ganz: false, t_frueh: true, t_spaet: false });
  assert.equal(await p.locator('.termin[data-id="t_frueh"] b').evaluate(b => getComputedStyle(b).textDecorationLine), 'line-through');
  // Projektseite: der nächste Termin ist der noch kommende, nicht der vorbei
  await p.click('.tab[data-tab="projekte"]');
  await p.click('[data-a="liste-klapp"][data-tab="projekte"]').catch(() => {});
  await p.click('#inhalt .plist[data-a="projekt"]:has-text("Laut Straße 1")');
  assert.match(await p.locator('.kompakt').innerText(), /kein Termin/);
  await p.click('.tab[data-tab="kalender"]');
  await p.clock.setFixedTime(new Date(`${tagIso(0)}T17:59:00`));
  await p.click('.tab[data-tab="kalender"]');
  assert.deepEqual(await vorbei(), { t_ganz: false, t_frueh: true, t_spaet: true });
  await p.clock.setFixedTime(new Date(`${tagIso(0)}T18:00:00`));
  await p.click('.tab[data-tab="kalender"]');
  assert.deepEqual(await vorbei(), { t_ganz: true, t_frueh: true, t_spaet: true });
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});
