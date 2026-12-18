// End-to-End (iPhone-Größe) für 1.17: Prüfen gebündelt, „Nur zur Info“, Auswahl, Rückgängig, Absender ausblenden,
// Prüfkarte auf einen Bildschirm, Leiste unten. Erfundene Testdaten.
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

const jetzt = m => new Date(Date.now() - m * 60000).toISOString();
const V = x => ({ titel: 'Info', zusammenfassung: 'Zur Kenntnis.', vermerke: [], entwuerfe: [], termine: [], aufgaben: [], aufgaben_erledigt: [], sicherheit: 0.95, rueckfrage: { frage: '', optionen: [] }, ...x });
const ein = (id, x) => ({ id, richtung: 'ein', kanal: 'mail', text: 'Text ' + id, zeit: jetzt(5), status: 'vorgelegt', fotos: [], ...x });
const daten = () => ({
  kontakte: [
    { id: 'k_e', name: 'Erika Beispiel', email: 'erika@example.org', tel: '+491700000001' },
    { id: 'k_f', name: 'Fritz Fliese', email: 'fritz@example.org' },
    { id: 'k_n', name: 'Baustoff Rundbrief', email: 'rundbrief@example.net' }],
  projekte: [
    { id: 'p_m', name: 'Musterweg 3', status: 'läuft', beteiligte: [{ kontaktId: 'k_e' }, { kontaktId: 'k_n' }], vermerke: [] },
    { id: 'p_s', name: 'Sonnenstraße 9', status: 'läuft', beteiligte: [{ kontaktId: 'k_f' }], vermerke: [] }],
  eingang: [
    // drei „Nur zur Info“
    ein('i1', { von: 'Erika Beispiel', email: 'erika@example.org', kontaktId: 'k_e', projektId: 'p_m', zeit: jetzt(10), vorlage: V({ zusammenfassung: 'Lieferschein Estrich' }) }),
    ein('i2', { von: 'Fritz Fliese', email: 'fritz@example.org', kontaktId: 'k_f', projektId: 'p_s', zeit: jetzt(11), vorlage: V({ zusammenfassung: 'Fliesenmuster verschickt' }) }),
    ein('i3', { von: 'Baustoff Rundbrief', email: 'rundbrief@example.net', kontaktId: 'k_n', projektId: 'p_m', zeit: jetzt(12), vorlage: V({ zusammenfassung: 'Preisliste Dezember' }) }),
    // Antwort nötig
    ein('a1', { kanal: 'wa', von: 'Erika Beispiel', tel: '+491700000001', kontaktId: 'k_e', projektId: 'p_m', zeit: jetzt(3), vorlage: V({ titel: 'Abnahme', zusammenfassung: 'Erika fragt nach der Abnahme.',
      entwuerfe: [{ kontakt_id: 'k_e', empfaenger: 'Erika Beispiel', kanal: 'wa', betreff: '', text: 'Freitag 8 Uhr passt.' }] }) }),
    // Aufgabe im anderen Projekt
    ein('t1', { von: 'Fritz Fliese', email: 'fritz@example.org', kontaktId: 'k_f', projektId: 'p_s', zeit: jetzt(4), vorlage: V({ titel: 'Fugen', zusammenfassung: 'Fugenfarbe festlegen.', aufgaben: [{ text: 'Fugenfarbe festlegen', faellig: '' }] }) }),
    // ohne Projekt, noch nicht ausgewertet
    ein('o1', { von: 'Unbekannt Neu', email: 'neu@example.com', kontaktId: '', projektId: '', zeit: jetzt(6), status: 'neu' })]
});

async function geraet() {
  const ctx = await browser.newContext({ ...devices['iPhone 14'], deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  p.fehler = []; p.ki = 0;
  p.on('pageerror', e => p.fehler.push(e.message));
  p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) p.fehler.push(m.text()); });
  p.on('dialog', d => d.accept());
  // Keine echte KI: jede Anfrage zählt und scheitert
  await ctx.route('https://api.anthropic.com/**', r => { p.ki++; r.abort(); });
  await p.goto(APP.url);
  await p.click('#a-lokal');
  await p.fill('#e-name', 'Test'); await p.fill('#e-key', 'sk-ant-test');
  await p.click('#e-ok');
  await p.evaluate(async d => {
    const { db } = await import('/js/db.js');
    for (const [s, liste] of Object.entries(d)) for (const x of liste) await db.speichere(s, x);
  }, daten());
  await p.reload();
  // 1.18: Prüfen als Kachel im Home, die Liste dahinter
  await p.locator('[data-a="pruefen-auf"]').waitFor();
  await p.click('[data-a="pruefen-auf"]');
  await p.locator('#pruefen').waitFor();
  return { ctx, p };
}
const status = (p, id) => p.evaluate(async i => (await (await import('/js/db.js')).db.alle('eingang')).find(x => x.id === i)?.status, id);
const offenIds = p => p.evaluate(async () => (await (await import('/js/db.js')).db.alle('eingang')).filter(x => ['neu', 'vorgelegt', 'frage'].includes(x.status)).map(x => x.id).sort());

test('Prüfen gebündelt: je Projekt ein Block, „Nur zur Info“ mit Alle ablegen, „Ohne Projekt“; Glocke zählt', async () => {
  const { ctx, p } = await geraet();
  assert.match(await p.locator('#pruefen').innerText(), /Bitte kurz prüfen · 6/);
  const bloecke = await p.locator('.gruppe .gkopf b').allInnerTexts();
  assert.deepEqual(bloecke.sort(), ['Musterweg 3', 'Nur zur Info', 'Ohne Projekt', 'Sonnenstraße 9'].sort());
  const info = p.locator('.gruppe.info');
  assert.match(await info.innerText(), /Lieferschein Estrich/);
  assert.equal(await info.locator('[data-a="g-ablegen"]').innerText(), 'Alle 3 ablegen');
  // Block mit offener Antwort bietet kein Sammel-Ablegen für diese Nachricht
  const muster = p.locator('.gruppe:has(.gkopf b:text-is("Musterweg 3"))');
  assert.equal(await muster.locator('[data-a="g-ablegen"]').count(), 0);
  assert.equal(await p.locator('#k-zahl').innerText(), '6');
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});

test('Alle ablegen mit Rückgängig (6 Sekunden), danach Durchsehen: alle angehakt, Ausnahme abhaken', async () => {
  const { ctx, p } = await geraet();
  await p.click('.gruppe.info [data-a="g-ablegen"]');
  await p.locator('#toast .toast-knopf').waitFor();
  assert.equal(await p.locator('#toast .toast-knopf').innerText(), 'Rückgängig');
  assert.equal(await status(p, 'i1'), 'erledigt');
  assert.equal(await p.locator('.gruppe.info').count(), 0);
  // Hinweis steht als Streifen über der Leiste
  const t = await p.locator('#toast').boundingBox(), l = await p.locator('.leiste').boundingBox();
  assert.ok(t.y + t.height <= l.y + 1, 'Hinweis über der Leiste');
  assert.ok(t.width >= 300, 'breiter Streifen');
  await p.click('#toast .toast-knopf');
  await p.waitForFunction(() => /Rückgängig gemacht/.test(document.querySelector('#toast').textContent));
  await p.locator('.gruppe.info').waitFor();
  assert.deepEqual(await offenIds(p), ['a1', 'i1', 'i2', 'i3', 'o1', 't1']);
  // Durchsehen
  await p.click('[data-a="info-durchsehen"]');
  assert.equal(await p.locator('.zeile.wahl').count(), 3);
  assert.equal(await p.locator('.zeile.wahl.gew').count(), 3, 'alle vorab angehakt');
  assert.equal(await p.locator('.leiste').isVisible(), false, 'untere Leiste weicht der Auswahl-Leiste');
  await p.click('.zeile.wahl[data-id="i2"]');
  assert.equal(await p.locator('[data-a="ausw-ablegen"]').innerText(), '2 ablegen');
  await p.click('[data-a="ausw-ablegen"]');
  await p.locator('.leiste').waitFor();
  assert.deepEqual(await offenIds(p), ['a1', 'i2', 'o1', 't1']);
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});

test('Auswählen: mehrere löschen, Rückgängig holt sie zurück; Hinweis verschwindet nach 6 Sekunden', async () => {
  const { ctx, p } = await geraet();
  await p.click('#pruefen [data-a="auswahl-start"]');
  assert.equal(await p.locator('.zeile.wahl').count(), 6);
  assert.equal(await p.locator('[data-a="ausw-loeschen"]').isDisabled(), true);
  await p.click('.zeile.wahl[data-id="t1"]'); await p.click('.zeile.wahl[data-id="o1"]');
  assert.match(await p.locator('.selkopf').innerText(), /2 ausgewählt/);
  const h = (await p.locator('.auswahl-leiste button').first().boundingBox()).height;
  assert.ok(h >= 60, 'Knöpfe der Auswahl-Leiste ' + h);
  await p.click('[data-a="ausw-loeschen"]');
  await p.locator('#toast .toast-knopf').waitFor();
  assert.deepEqual(await offenIds(p), ['a1', 'i1', 'i2', 'i3']);
  await p.click('#toast .toast-knopf');
  await p.waitForFunction(() => /Rückgängig gemacht/.test(document.querySelector('#toast').textContent));
  assert.deepEqual(await offenIds(p), ['a1', 'i1', 'i2', 'i3', 'o1', 't1']);
  assert.equal(await p.locator('.gruppe .zeile[data-id="o1"]').count(), 1);
  // Ohne Tippen: nach 6 Sekunden weg
  await p.click('.gruppe.info [data-a="g-ablegen"]');
  await p.locator('#toast .toast-knopf').waitFor();
  await p.waitForTimeout(4500);
  assert.equal(await p.locator('#toast').isVisible(), true, 'nach 4,5 s noch da');
  await p.waitForTimeout(2000);
  assert.equal(await p.locator('#toast').isVisible(), false, 'nach 6,5 s weg');
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});

test('Prüfkarte: auf einen Bildschirm, Hauptknopf unten 64 px, Original zugeklappt, Zuordnung hinter „Ändern“', async () => {
  const { ctx, p } = await geraet();
  await p.click('.gruppe .zeile[data-id="a1"]');
  await p.locator('#blatt .pk-titel').waitFor();
  const haupt = p.locator('#blatt .pk-haupt .knopf.ja');
  assert.equal(await haupt.innerText(), 'Senden & ablegen'.replace('Senden', (await haupt.innerText()).startsWith('Öffnen') ? 'Öffnen' : 'Senden'));
  const b = await haupt.boundingBox(), vh = await p.evaluate(() => innerHeight);
  assert.ok(b.height >= 62, 'Hauptknopf ' + b.height);
  assert.ok(b.y + b.height <= vh + 1, 'Hauptknopf ohne Scrollen sichtbar');
  assert.equal(await p.locator('#blatt .pk-mik').isVisible(), true);
  assert.equal(await p.locator('#blatt details.pk-original').evaluate(d => d.open), false);
  assert.match(await p.locator('#blatt .pk-sum').innerText(), /Erika fragt nach der Abnahme/);
  assert.equal(await p.locator('#z-bereich').isVisible(), false, 'Zuordnung klar: zugeklappt');
  await p.click('#blatt [data-a="zuord-auf"]');
  assert.equal(await p.locator('#z-bereich').isVisible(), true);
  assert.equal(await p.locator('#blatt [data-a="absender-ausblenden"]').isVisible(), true);
  assert.equal(await p.locator('#blatt [data-a="nz-weg"]').isVisible(), true);
  assert.match(await p.locator('#blatt .pk-neben').innerText(), /Nur ablegen[\s\S]*Neu auswerten[\s\S]*Löschen/);
  // Aufgabe: „Wird auch angelegt“, Hauptknopf „Ablegen“
  await p.click('#blatt [data-a="zu"]');
  await p.click('.gruppe .zeile[data-id="t1"]');
  await p.getByText('Wird auch angelegt').first().waitFor();
  assert.equal(await p.locator('#blatt .pk-fuss .knopf.ja').innerText(), 'Ablegen');
  await p.click('#blatt .pk-fuss .knopf.ja');
  await p.locator('#toast .toast-knopf').waitFor();
  assert.match(await p.locator('#toast').innerText(), /Abgelegt in Sonnenstraße 9/);
  assert.equal(await status(p, 't1'), 'erledigt');
  assert.ok((await p.evaluate(async () => (await (await import('/js/db.js')).db.alle('aufgaben')).map(a => a.text))).includes('Fugenfarbe festlegen'));
  await p.click('#toast .toast-knopf');
  await p.waitForFunction(() => document.querySelector('.gruppe .zeile[data-id="t1"]'));
  assert.ok(!(await p.evaluate(async () => (await (await import('/js/db.js')).db.alle('aufgaben')).map(a => a.text))).includes('Fugenfarbe festlegen'), 'Rückgängig nimmt die Aufgabe wieder raus');
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});

test('Absender ausblenden: still abgelegt, nicht mehr unter Prüfen; in Einstellungen wieder freigeben', async () => {
  const { ctx, p } = await geraet();
  await p.click('.gruppe .zeile[data-id="i3"]');
  await p.click('#blatt [data-a="zuord-auf"]');
  await p.click('#blatt [data-a="absender-ausblenden"]');
  await p.locator('#toast .toast-knopf').waitFor();
  assert.equal(await status(p, 'i3'), 'abgelegt');
  const ein = await p.evaluate(async () => (await import('/js/db.js')).einstellungen());
  assert.equal(ein.ausgeblendet.length, 1);
  assert.equal(ein.ausgeblendet[0].email, 'rundbrief@example.net');
  // weitere offene Nachrichten dieses Absenders gibt es nicht; neue kommen still ins Projekt (siehe vorab-e2e)
  assert.equal(await p.locator('.zeile[data-id="i3"]').count(), 0);
  // Einstellungen: wieder zeigen
  await p.click('#f-mehr'); await p.click('#blatt [data-m="einst"]');
  await p.locator('#e-ausbl').waitFor({ state: 'attached' });
  await p.locator('#e-ausbl summary').click();
  await p.click('#e-ausbl [data-a="ausbl-weg"]');
  assert.deepEqual((await p.evaluate(async () => (await import('/js/db.js')).einstellungen())).ausgeblendet, []);
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});

test('Leiste unten: Home · Projekte · Sprechen · Kalender · Kontakte, große Tasten; Home-Kachel zählt; Kalender mit Dauer-Knöpfen', async () => {
  const { ctx, p } = await geraet();
  const tabs = await p.locator('.leiste > *').evaluateAll(xs => xs.map(x => ({ t: x.innerText.trim().replace(/\s+/g, ' '), w: x.getBoundingClientRect().width, h: x.getBoundingClientRect().height })));
  assert.deepEqual(tabs.map(x => x.t.replace(/^\d+ /, '').replace(/ \d+$/, '')), ['Home', 'Projekte', 'Sprechen', 'Kalender', 'Kontakte']);
  for (const x of tabs) assert.ok(x.h >= 70 && x.w >= 64, JSON.stringify(x));
  const leiste = await p.locator('.leiste').boundingBox(), vh = await p.evaluate(() => innerHeight);
  assert.ok(leiste.y + leiste.height >= vh - 40, 'Leiste unten');
  assert.equal(await p.locator('#k-glocke').count(), 0, 'kein eigener Prüfen-Reiter mehr');
  assert.equal(await p.locator('#k-zahl').innerText(), '6', 'Zahl am Home-Symbol');
  // Zurück ins Home: Kachel mit Zahl, öffnet die Prüfliste
  await p.click('[data-a="zurueck"]');
  assert.match(await p.locator('[data-a="pruefen-auf"]').innerText(), /6\s*Bitte kurz prüfen/);
  await p.click('[data-a="pruefen-auf"]');
  await p.locator('#pruefen').waitFor();
  // Termin: Dauer-Knöpfe
  await p.click('.tab[data-tab="kalender"]');
  await p.click('#inhalt [data-a="termin-neu"]');
  await p.locator('#t-dauer-wahl').waitFor();
  assert.deepEqual(await p.locator('#t-dauer-wahl button').allInnerTexts(), ['30 Min', '1 Std', '2 Std', 'Halber Tag', 'Andere']);
  await p.click('#t-dauer-wahl button:text-is("2 Std")');
  assert.equal(await p.inputValue('#t-dauer'), '120');
  assert.deepEqual(p.fehler, []);
  await ctx.close();
});
