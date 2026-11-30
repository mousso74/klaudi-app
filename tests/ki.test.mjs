// Weitere KI-Anbieter über den Server: ChatGPT (OpenAI) und Kimi (Moonshot), Verbrauch, Projektstand mit anderem Modell
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { worker, attrappe, PASSWORT, ANTHROPIC_KEY, OPENAI_KEY } from './umgebung.mjs';

let W, W2, A;
before(async () => {
  A = await attrappe();
  // W: Claude + ChatGPT, kein Kimi. W2: alle drei.
  W = await worker({ APP_PASSWORT: PASSWORT, ANTHROPIC_API_KEY: ANTHROPIC_KEY, OPENAI_API_KEY: OPENAI_KEY, ANTHROPIC_URL: A.url, OPENAI_URL: A.url + '/v1', MOONSHOT_URL: A.url + '/moonshot/v1' });
  W2 = await worker({ APP_PASSWORT: PASSWORT, ANTHROPIC_API_KEY: ANTHROPIC_KEY, OPENAI_API_KEY: OPENAI_KEY, MOONSHOT_API_KEY: 'kimi-key', ANTHROPIC_URL: A.url, OPENAI_URL: A.url + '/v1', MOONSHOT_URL: A.url + '/moonshot/v1' });
});
after(async () => { await W?.stop(); await W2?.stop(); await A?.stop(); });

const json = async (w, pfad, { token, body } = {}) => { const r = await fetch(w.url + pfad, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, d: await r.json().catch(() => null) }; };
const login = async w => (await json(w, '/api/login', { body: { passwort: PASSWORT, geraet: 'Test' } })).d.token;
const SCHEMA = { type: 'object', additionalProperties: false, required: ['antwort'], properties: { antwort: { type: 'string' } } };
const ki = (w, t, b) => json(w, '/api/ki', { token: t, body: { system: 'Du bist klaudi.', messages: [{ role: 'user', content: 'Wie ist der Stand?' }], schema: SCHEMA, effort: 'low', ...b } });

test('Status und Kosten zeigen, welche Anbieter eingerichtet sind', async () => {
  const t = await login(W);
  assert.deepEqual((await json(W, '/api/status', { token: t })).d.ki, { claude: true, openai: true, kimi: false });
  assert.deepEqual((await json(W2, '/api/status', { token: await login(W2) })).d.ki, { claude: true, openai: true, kimi: true });
  const k = (await json(W, '/api/kosten', { token: t })).d.dienste;
  assert.equal(k.openai, true); assert.equal(k.kimi, false);
  assert.equal((await json(W, '/api/ki', { body: { modell: 'gpt-6.2-sol', messages: [] } })).status, 401, 'nur angemeldet');
});

test('ChatGPT: Schlüssel nur vom Server, Schema streng, Antwort und Verbrauch', async () => {
  const t = await login(W);
  A.chatAntwort = b => { assert.equal(b.model, 'gpt-6.2-sol'); return { antwort: 'Estrich ist drin.' }; };
  const vorher = A.chat.length;
  const x = await ki(W, t, { modell: 'gpt-6.2-sol' });
  assert.equal(x.status, 200, JSON.stringify(x.d));
  assert.deepEqual(x.d, { text: '{"antwort":"Estrich ist drin."}', stop: 'ok', modell: 'gpt-6.2-sol' });
  const up = A.chat.slice(vorher);
  assert.equal(up.length, 1);
  assert.equal(up[0].url, '/v1/chat/completions');
  assert.equal(up[0].headers.authorization, 'Bearer ' + OPENAI_KEY);
  assert.equal(up[0].body.response_format.type, 'json_schema');
  assert.equal(up[0].body.response_format.json_schema.strict, true);
  assert.equal(up[0].body.reasoning_effort, 'low');
  assert.deepEqual(up[0].body.messages[0], { role: 'system', content: 'Du bist klaudi.' });
  // Verbrauch: 1000 rein (davon 400 Cache), 200 raus
  const v = (await json(W, '/api/kosten', { token: t })).d.verbrauch.filter(z => z.dienst === 'openai');
  const g = a => v.find(z => z.art === 'gpt-6.2-sol:' + a);
  assert.equal(g('ein').menge, 600); assert.equal(g('ein').n, 1);
  assert.equal(g('aus').menge, 200); assert.equal(g('cl').menge, 400);
  A.chatAntwort = null;
});

test('Modell kann kein json_schema: zweiter Versuch mit json_object und Schema im Text', async () => {
  const t = await login(W);
  A.chatFehler = b => b.response_format?.type === 'json_schema' ? [400, { error: { message: "Invalid parameter: 'response_format' of type 'json_schema' is not supported with this model.", type: 'invalid_request_error' } }] : null;
  A.chatAntwort = () => '```json\n{"antwort":"ok"}\n```';
  const vorher = A.chat.length;
  const x = await ki(W, t, { modell: 'gpt-6-luna' });
  assert.equal(x.status, 200, JSON.stringify(x.d));
  const up = A.chat.slice(vorher);
  assert.equal(up.length, 2);
  assert.deepEqual(up[1].body.response_format, { type: 'json_object' });
  assert.equal(up[1].body.reasoning_effort, undefined);
  assert.match(up[1].body.messages[0].content, /JSON-Schema/);
  A.chatFehler = null; A.chatAntwort = null;
});

test('Fehler verständlich: Kimi ohne Schlüssel, Modell unbekannt, Schlüssel ungültig, Guthaben leer', async () => {
  const t = await login(W);
  let x = await ki(W, t, { modell: 'kimi-k3' });
  assert.equal(x.status, 400); assert.match(x.d.fehler, /Kimi.*kein Schlüssel.*MOONSHOT_API_KEY/);
  A.chatFehler = () => [404, { error: { message: 'The model `gpt-9` does not exist', type: 'invalid_request_error' } }];
  x = await ki(W, t, { modell: 'gpt-9' });
  assert.equal(x.status, 404); assert.match(x.d.fehler, /ChatGPT: Dieses Modell gibt es nicht/);
  A.chatFehler = () => [429, { error: { message: 'You exceeded your current quota', type: 'insufficient_quota' } }];
  x = await ki(W, t, { modell: 'gpt-6.2-sol' });
  assert.equal(x.status, 429); assert.match(x.d.fehler, /Guthaben/);
  A.chatFehler = () => [500, { error: { message: 'kaputt' } }];
  x = await ki(W, t, { modell: 'gpt-6.2-sol' });
  assert.equal(x.status, 502); assert.match(x.d.fehler, /ChatGPT-Fehler \(500\)/);
  A.chatFehler = null;
  const v = (await json(W, '/api/kosten', { token: t })).d.verbrauch;
  assert.ok(!v.some(z => /gpt-9/.test(z.art)), 'Fehler zählen nicht');
});

test('Kimi: eigene Adresse und Schlüssel, json_object mit Schema im System-Text', async () => {
  const t = await login(W2);
  A.chatAntwort = () => ({ antwort: 'Kimi sagt hallo' });
  const vorher = A.chat.length;
  const x = await ki(W2, t, { modell: 'kimi-k3', messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'QUJD' } }, { type: 'text', text: 'Foto?' }] }] });
  assert.equal(x.status, 200, JSON.stringify(x.d));
  const up = A.chat.slice(vorher)[0];
  assert.equal(up.url, '/moonshot/v1/chat/completions'); assert.equal(up.headers.authorization, 'Bearer kimi-key');
  assert.deepEqual(up.body.response_format, { type: 'json_object' });
  assert.match(up.body.messages[0].content, /JSON-Schema/);
  assert.equal(up.body.messages[1].content[0].image_url.url, 'data:image/png;base64,QUJD');
  const v = (await json(W2, '/api/kosten', { token: t })).d.verbrauch;
  assert.ok(v.some(z => z.dienst === 'kimi' && z.art === 'kimi-k3:ein'));
  A.chatAntwort = null;
});

test('Claude geht auch über /api/ki und wird als Claude gezählt', async () => {
  const t = await login(W);
  A.claudeAntwort = b => { assert.equal(b.output_config.format.type, 'json_schema'); return { antwort: 'Claude' }; };
  const x = await ki(W, t, { modell: 'claude-haiku-5-5' });
  assert.equal(x.status, 200); assert.equal(x.d.text, '{"antwort":"Claude"}');
  assert.equal(A.claude.at(-1).headers['x-api-key'], ANTHROPIC_KEY);
  assert.ok((await json(W, '/api/kosten', { token: t })).d.verbrauch.some(z => z.dienst === 'claude' && z.art === 'claude-haiku-5-5:ein'));
  A.claudeAntwort = null;
});

test('Modell-Liste: nur Chat-Modelle der eingerichteten Anbieter', async () => {
  const d = (await json(W2, '/api/ki/modelle', { token: await login(W2) })).d;
  assert.deepEqual(d.da, { claude: true, openai: true, kimi: true });
  assert.deepEqual(d.openai.modelle, ['gpt-6-luna', 'gpt-6.1-terra', 'gpt-6.2-astra', 'gpt-6.2-sol']);
  assert.deepEqual(d.kimi.modelle, ['kimi-k2.6', 'kimi-k3']);
  const d1 = (await json(W, '/api/ki/modelle', { token: await login(W) })).d;
  assert.equal(d1.kimi, undefined);
});

test('Projektstand im Hintergrund mit dem Modell aus den Einstellungen (ChatGPT), ohne Schlüssel zurück auf Claude', async () => {
  const t = await login(W);
  const jetzt = new Date().toISOString();
  const sync = aenderungen => json(W, '/api/sync', { token: t, body: { aenderungen } });
  await sync([
    { s: 'einstellungen', id: 'profil', t: Date.now(), obj: { id: 'profil', modell: 'claude-opus-5-5', modelle: { stand: 'gpt-6-luna' } } },
    { s: 'projekte', id: 'p_ki', t: Date.now(), obj: { id: 'p_ki', name: 'KI Haus', status: 'läuft', beteiligte: [], stand: { bis: '2026-01-01T00:00:00Z', punkte: [] } } },
    { s: 'eingang', id: 'e_ki1', t: Date.now(), obj: { id: 'e_ki1', richtung: 'ein', kanal: 'wa', von: 'Bauleiter', projektId: 'p_ki', text: 'Dach ist dicht.', zeit: jetzt, status: 'abgelegt' } }]);
  const c0 = A.chat.length, a0 = A.claude.length;
  A.chatAntwort = b => { assert.equal(b.model, 'gpt-6-luna'); return { punkte: [{ thema: 'Stand Bau', text: 'Dach dicht.', quellen: ['e_ki1'], von_hand_id: '', widerspruch: false, hinweis: '' }] }; };
  assert.equal((await fetch(W.url + '/__scheduled?cron=23+*+*+*+*')).status, 200);
  const t0 = Date.now(); while (A.chat.length === c0 && Date.now() - t0 < 8000) await new Promise(r => setTimeout(r, 200));
  assert.equal(A.chat.length, c0 + 1, 'Stand über ChatGPT'); assert.equal(A.claude.length, a0, 'nicht über Claude');
  // Kimi gewählt, aber auf W kein Kimi-Schlüssel: Claude springt ein
  await sync([
    { s: 'einstellungen', id: 'profil', t: Date.now() + 1, obj: { id: 'profil', modelle: { stand: 'kimi-k3' } } },
    { s: 'eingang', id: 'e_ki2', t: Date.now(), obj: { id: 'e_ki2', richtung: 'ein', kanal: 'wa', von: 'Bauleiter', projektId: 'p_ki', text: 'Fenster kommen Montag.', zeit: new Date(Date.now() + 1000).toISOString(), status: 'abgelegt' } }]);
  A.claudeAntwort = () => ({ punkte: [] });
  const a1 = A.claude.length, c1 = A.chat.length;
  await fetch(W.url + '/__scheduled?cron=23+*+*+*+*');
  const t1 = Date.now(); while (A.claude.length === a1 && Date.now() - t1 < 8000) await new Promise(r => setTimeout(r, 200));
  assert.equal(A.claude.length, a1 + 1); assert.equal(A.claude.at(-1).body.model, 'claude-opus-5-5'); assert.equal(A.chat.length, c1);
  A.chatAntwort = null; A.claudeAntwort = null;
});
