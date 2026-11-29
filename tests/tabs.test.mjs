// Mehrere Tabs: alte klaudi-Version hält die Datenbank offen → Hinweis statt Hängen; neue Versionen geben die Datenbank frei.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { appServer } from './umgebung.mjs';

const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = require(require.resolve('playwright', { paths: [process.env.NODE_PATH || '', '/usr/lib/node_modules', '/usr/local/lib/node_modules'] })); }
const { chromium, devices } = pw;

let browser, APP;
before(async () => { APP = await appServer({ server: 'http://127.0.0.1:9' }); browser = await chromium.launch(); });
after(async () => { await browser?.close(); await APP?.stop(); });

// Ein Tab derselben Herkunft, der wie die alte Version die Datenbank in Version 1 offen hält (ohne onversionchange)
async function alterTab(ctx) {
  const p = await ctx.newPage();
  await p.goto(APP.url + '/manifest.webmanifest');
  await p.evaluate(() => new Promise((ok, nein) => {
    const r = indexedDB.open('klaudi', 1);
    r.onupgradeneeded = () => { for (const s of ['projekte', 'kontakte', 'eingang', 'termine', 'aufgaben', 'einstellungen']) r.result.createObjectStore(s, { keyPath: 'id' }); };
    r.onsuccess = () => { window.alteDb = r.result; ok(); };
    r.onerror = () => nein(r.error);
  }));
  return p;
}

test('Alte Version in anderem Tab blockiert die Datenbank: Hinweis erscheint, nach dem Schließen geht die Anmeldung weiter', async () => {
  const ctx = await browser.newContext({ ...devices['iPhone 14'], deviceScaleFactor: 1 });
  const alt = await alterTab(ctx);
  const p = await ctx.newPage();
  const fehler = []; p.on('pageerror', e => fehler.push(e.message));
  await p.goto(APP.url);
  await p.locator('#db-hinweis').waitFor({ state: 'visible', timeout: 6000 });
  assert.match(await p.textContent('#db-hinweis'), /in einem anderen Tab oder Fenster offen/);
  assert.equal(await p.locator('#a-pw').isVisible().catch(() => false), false, 'ohne Datenbank noch keine Anmeldung');
  // alter Tab wird geschlossen → hier geht es von selbst weiter
  await alt.close();
  await p.locator('#a-pw').waitFor({ state: 'visible', timeout: 6000 });
  await p.locator('#db-hinweis').waitFor({ state: 'detached', timeout: 3000 });
  const info = await p.evaluate(() => new Promise(ok => { const r = indexedDB.open('klaudi'); r.onsuccess = () => { ok({ v: r.result.version, stores: [...r.result.objectStoreNames] }); r.result.close(); }; }));
  assert.equal(info.v, 2); assert.ok(info.stores.includes('warteschlange'));
  assert.deepEqual(fehler, []);
  await ctx.close();
});

test('Neue Version gibt die Datenbank frei: ein späteres Update in einem anderen Tab wird nicht blockiert', async () => {
  const ctx = await browser.newContext({ ...devices['iPhone 14'], deviceScaleFactor: 1 });
  const a = await ctx.newPage();
  await a.goto(APP.url);
  await a.locator('#a-pw').waitFor({ state: 'visible', timeout: 6000 });
  const neuGeladen = a.waitForEvent('load', { timeout: 6000 });
  const b = await ctx.newPage();
  await b.goto(APP.url + '/manifest.webmanifest');
  // simuliert eine künftige klaudi-Version mit höherer Datenbank-Version
  const ergebnis = await b.evaluate(() => new Promise(ok => {
    const r = indexedDB.open('klaudi', 3);
    const uhr = setTimeout(() => ok('haengt'), 4000);
    r.onblocked = () => {};
    r.onsuccess = () => { clearTimeout(uhr); r.result.close(); ok('offen'); };
    r.onerror = () => { clearTimeout(uhr); ok('fehler'); };
  }));
  assert.equal(ergebnis, 'offen', 'Upgrade im anderen Tab läuft durch');
  await neuGeladen; // der erste Tab lädt neu, um die neue Version zu holen
  await ctx.close();
});

test('Zwei Tabs derselben Version arbeiten parallel ohne Hinweis', async () => {
  const ctx = await browser.newContext({ ...devices['iPhone 14'], deviceScaleFactor: 1 });
  const a = await ctx.newPage(), b = await ctx.newPage();
  await a.goto(APP.url); await a.locator('#a-pw').waitFor({ state: 'visible', timeout: 6000 });
  await b.goto(APP.url); await b.locator('#a-pw').waitFor({ state: 'visible', timeout: 6000 });
  await b.waitForTimeout(4500); // länger als die Wartezeit für den Hinweis
  assert.equal(await a.locator('#db-hinweis').count() + await b.locator('#db-hinweis').count(), 0);
  await ctx.close();
});
