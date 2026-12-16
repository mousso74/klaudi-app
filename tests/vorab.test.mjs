// Auswerten auf dem Server (1.16): neue Nachrichten bekommen ihre KI-Vorlage beim Eintreffen, Gmail-Filter (Skript v5)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { worker, attrappe, PASSWORT, ANTHROPIC_KEY } from './umgebung.mjs';

let W, A;
before(async () => {
  A = await attrappe();
  W = await worker({ VORAB: '1', APP_PASSWORT: PASSWORT, ANTHROPIC_API_KEY: ANTHROPIC_KEY, MOONSHOT_API_KEY: 'kimi-key', ANTHROPIC_URL: A.url, MOONSHOT_URL: A.url + '/moonshot/v1' });
});
after(async () => { if (process.env.LOG) console.log(W?.log()); await W?.stop(); await A?.stop(); });

const json = async (pfad, { token, body } = {}) => {
  const r = await fetch(W.url + pfad, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, d: await r.json().catch(() => null) };
};
const login = async () => (await json('/api/login', { body: { passwort: PASSWORT, geraet: 'Test' } })).d.token;
const alle = async t => { let st = 0, d, z = []; do { d = (await json('/api/sync?seit=' + st, { token: t })).d; z = z.concat(d.aenderungen); st = d.stand; } while (d.mehr); return z; };
const obj = async (t, id) => (await alle(t)).filter(z => z.id === id).at(-1)?.obj;
const warte = async (bed, ms = 10000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await bed()) return true; await new Promise(r => setTimeout(r, 200)); } return false; };
const lauf = () => fetch(W.url + '/__scheduled?cron=' + encodeURIComponent('*/5 * * * *'));

// Erfundene Testdaten
const VORLAGE = { projekt_id: 'p_v', neues_projekt: { name: '', adresse: '' }, kontakt_id: 'k_v', neuer_kontakt: { name: '', firma: '', rolle: '', tel: '', email: '' }, sicherheit: 0.95,
  rueckfrage: { frage: '', optionen: [] }, antwort_noetig: true, titel: 'Fliesen Bad', zusammenfassung: 'Fragt nach Fliesenfarbe.', chip: 'Antwort', dringend: false,
  entwuerfe: [{ kontakt_id: 'k_v', empfaenger: 'Fritz Fliese', kanal: 'mail', betreff: 'Re: Fliesen', text: 'Grau, wie besprochen.' }], termine: [], aufgaben: [], aufgaben_erledigt: [], vermerke: [] };
let pfad, t;

test('Gmail-Skript v5: Benachrichtigungen und Foren werden markiert, Werbung und Soziales bleiben draußen', async () => {
  t = await login();
  await json('/api/sync', { token: t, body: { aenderungen: [
    { s: 'einstellungen', id: 'profil', t: Date.now(), obj: { id: 'profil', name: 'Test', modelle: { ordnen: 'kimi-k3' }, gesperrt: [{ email: 'nerv@example.org' }] } },
    { s: 'projekte', id: 'p_v', t: Date.now(), obj: { id: 'p_v', name: 'Vogelweg 7', kurznamen: ['Vogelweg'], status: 'läuft', beteiligte: [{ kontaktId: 'k_v' }] } },
    { s: 'kontakte', id: 'k_v', t: Date.now(), obj: { id: 'k_v', name: 'Fritz Fliese', email: 'fritz@fliese-beispiel.de' } }] } });
  const { skript } = (await json('/api/mailskript', { token: t })).d;
  assert.match(skript, /const VERSION = 5/);
  assert.match(skript, /-category:promotions -category:social'/);
  assert.doesNotMatch(skript, /-category:forums/);
  assert.match(skript, /\['updates', 'forums'\]/);
  new Function(skript.replace(/^const /gm, 'var '));
  pfad = new URL(skript.match(/const KLAUDI = '([^']+)'/)[1]).pathname;
  const jetzt = new Date().toISOString();
  const m = (id, x) => ({ id, von: 'X', email: 'x@example.org', betreff: 'Hallo', text: 'Text', zeit: jetzt, anhaenge: [], ...x });
  const r = await fetch(W.url + pfad, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ v: 5, nachrichten: [
    m('upd_fremd', { kat: 'updates', von: 'Paketdienst', email: 'noreply@paket.example', betreff: 'Ihr Paket kommt' }),
    m('upd_kontakt', { kat: 'updates', von: 'Fritz Fliese', email: 'Fritz@Fliese-Beispiel.de', betreff: 'Rechnung 12' }),
    m('frm_domain', { kat: 'forums', von: 'Büro Fliese', email: 'buero@fliese-beispiel.de', betreff: 'Verteiler' }),
    m('frm_projekt', { kat: 'forums', von: 'Verteiler', email: 'liste@verteiler.example', betreff: 'Baubesprechung Vogelweg 7' }),
    m('frm_fremd', { kat: 'forums', von: 'Strom AG', email: 'info@strom.example', betreff: 'Ihr Tarif wird günstiger' }),
    m('frei_fremd', { kat: 'forums', von: 'Max', email: 'max@gmail.com', betreff: 'Hallo' }),
    m('normal', { von: 'Unbekannt', email: 'neu@example.org', betreff: 'Anfrage' })] }) });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).neu, 4);
  const ids = (await alle(t)).filter(z => z.s === 'eingang').map(z => z.id);
  for (const id of ['upd_kontakt', 'frm_domain', 'frm_projekt', 'normal']) assert.ok(ids.includes('gm_' + id), id);
  for (const id of ['upd_fremd', 'frm_fremd', 'frei_fremd']) assert.ok(!ids.includes('gm_' + id), id);
});

test('Neue Nachricht wird sofort auf dem Server ausgewertet: Kimi scheitert, Claude springt ein, die App bekommt die fertige Vorlage', async () => {
  A.chatFehler = () => [429, { error: { message: 'Your account is suspended due to insufficient balance', type: 'exceeded_current_quota_error' } }];
  A.claudeAntwort = b => /Welche Farbe/.test(JSON.stringify(b.messages)) ? VORLAGE : 'kein json';
  const c0 = A.claude.length, k0 = A.chat.length;
  const r = await fetch(W.url + pfad, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ v: 5, nachrichten: [
    { id: 'farbe', von: 'Fritz Fliese', email: 'fritz@fliese-beispiel.de', betreff: 'Fliesen', text: 'Welche Farbe sollen die Fliesen im Bad haben?', zeit: new Date().toISOString(), anhaenge: [] }] }) });
  assert.equal((await r.json()).neu, 1);
  // gleich nach dem Eintreffen (ohne 5-Minuten-Lauf)
  assert.ok(await warte(async () => (await obj(t, 'gm_farbe'))?.vorab), 'Vorlage vom Server');
  const e = await obj(t, 'gm_farbe');
  assert.equal(e.status, 'neu'); assert.equal(e.roh, true, 'entschieden wird weiter in der App');
  assert.equal(e.vorab, 'claude-opus-5-5');
  assert.equal(e.vorlage.entwuerfe[0].text, 'Grau, wie besprochen.');
  assert.ok(A.chat.length > k0, 'erst Kimi versucht'); assert.equal(A.chat.slice(k0)[0].body.model, 'kimi-k3');
  assert.ok(A.claude.length > c0);
  // Die App darf die Nachricht danach übernehmen (Sperre wieder frei)
  assert.equal((await json('/api/nehmen', { token: t, body: { id: 'gm_farbe' } })).d.ok, true);
  A.chatFehler = null;
});

test('5-Minuten-Lauf: wertet Liegengebliebenes aus, höchstens 2 gleichzeitig, nichts doppelt, Gesperrte und Gesendetes nicht', async () => {
  const jetzt = Date.now();
  const roh = (id, x = {}) => ({ s: 'eingang', id, t: jetzt, obj: { id, richtung: 'ein', kanal: 'wa', von: 'Fritz Fliese', tel: '+491700000077', kontaktId: '', projektId: '', text: 'Nachricht ' + id, zeit: new Date(jetzt).toISOString(), status: 'neu', roh: true, fotos: [], ...x } });
  await json('/api/sync', { token: t, body: { aenderungen: [roh('w1'), roh('w2'), roh('w3'), roh('w4'), roh('w5'),
    roh('gesperrt', { kanal: 'mail', email: 'nerv@example.org' }), roh('aus', { richtung: 'aus' }), roh('fertig', { status: 'vorgelegt', roh: false })] } });
  const gesehen = [];
  A.claudeAntwort = b => { gesehen.push((JSON.stringify(b.messages).match(/Nachricht (\w+)/) || [])[1]); return VORLAGE; };
  // Kimi antwortet jetzt (langsam), um Gleichzeitigkeit zu messen
  A.chatAntwort = b => { gesehen.push((JSON.stringify(b.messages).match(/Nachricht (\w+)/) || [])[1]); return VORLAGE; };
  A.chatPause = 300; A.chatMax = 0;
  assert.equal((await lauf()).status, 200);
  assert.ok(await warte(async () => { const z = await alle(t); return ['w1', 'w2', 'w3', 'w4', 'w5'].every(id => z.filter(x => x.id === id).at(-1)?.obj?.vorab); }, 20000), 'alle fünf ausgewertet');
  A.chatPause = 0;
  assert.ok(A.chatMax >= 1 && A.chatMax <= 2, 'höchstens 2 gleichzeitig, waren ' + A.chatMax);
  for (const id of ['gesperrt', 'aus', 'fertig']) assert.ok(!gesehen.includes(id), id + ' nicht ausgewertet');
  assert.equal(new Set(gesehen.filter(x => /^w\d$/.test(x))).size, gesehen.filter(x => /^w\d$/.test(x)).length, 'keine doppelt');
  // zweiter Lauf: nichts mehr zu tun
  const nurW = () => gesehen.filter(x => /^w\d$/.test(x || '')).length, n = nurW();
  await lauf(); await new Promise(r => setTimeout(r, 1000));
  assert.equal(nurW(), n);
  A.chatAntwort = null; A.claudeAntwort = null;
});

test('Nach 3 Fehlversuchen bleibt die Nachricht für die App liegen', async () => {
  await json('/api/sync', { token: t, body: { aenderungen: [{ s: 'einstellungen', id: 'profil', t: Date.now() + 5, obj: { id: 'profil', name: 'Test', gesperrt: [{ email: 'nerv@example.org' }] } }] } });
  await json('/api/sync', { token: t, body: { aenderungen: [{ s: 'eingang', id: 'kaputt', t: Date.now(), obj: { id: 'kaputt', richtung: 'ein', kanal: 'wa', von: 'Y', text: 'Nachricht kaputt', zeit: new Date().toISOString(), status: 'neu', roh: true, fotos: [] } }] } });
  let n = 0;
  A.claudeAntwort = b => { if (/Nachricht kaputt/.test(JSON.stringify(b.messages))) n++; return 'kein json'; };
  for (let i = 0; i < 5; i++) { await lauf(); await new Promise(r => setTimeout(r, 700)); }
  assert.equal(n, 3);
  // eigene Änderungen liefert der Abgleich nicht zurück: mit einem zweiten Gerät lesen
  const e = await obj(await login(), 'kaputt');
  assert.equal(e.vorab, undefined); assert.equal(e.status, 'neu');
  A.claudeAntwort = null;
});
