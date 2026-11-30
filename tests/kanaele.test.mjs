// Server-Tests für WhatsApp über Unipile und die Mailbox über Twilio (Attrappen für beide Dienste und die Spracherkennung)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { worker, attrappe, PASSWORT, ANTHROPIC_KEY } from './umgebung.mjs';

const signiert = (body, geheim = 'whsec-test-geheim', t = Math.floor(Date.now() / 1000)) => `t=${t},v0=` + crypto.createHmac('sha256', geheim).update(`${t}.${body}`).digest('hex');

let W, A;
before(async () => {
  A = await attrappe();
  W = await worker({ APP_PASSWORT: PASSWORT, ANTHROPIC_API_KEY: ANTHROPIC_KEY, STT_URL: A.url + '/stt', UNIPILE_DSN: A.url + '/v2', UNIPILE_KEY: 'unipile-key', UNIPILE_ACCOUNT_ID: 'acc_01test',
    TWILIO_SID: 'AC123', TWILIO_TOKEN: 'twilio-token', TWILIO_API: A.url + '/2010-04-01/' });
});
after(async () => { await W?.stop(); await A?.stop(); });

const json = async (pfad, { token, body } = {}) => {
  const r = await fetch(W.url + pfad, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, d: await r.json().catch(() => null) };
};
const login = async () => (await json('/api/login', { body: { passwort: PASSWORT, geraet: 'T' } })).d.token;
const alleAenderungen = async t => { let st = 0, d, alle = []; do { d = (await json('/api/sync?seit=' + st, { token: t })).d; alle = alle.concat(d.aenderungen); st = d.stand; } while (d.mehr); return alle; };
const eingang = async (t, id) => (await alleAenderungen(t)).filter(z => z.id === id).at(-1)?.obj;
const twilioSig = (url, params, token = 'twilio-token') => crypto.createHmac('sha1', token).update(url + Object.keys(params).sort().map(k => k + params[k]).join('')).digest('base64');
const twilio = (pfad, params, sig) => {
  const url = W.url + pfad;
  return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Twilio-Signature': sig ?? twilioSig(url, params) }, body: new URLSearchParams(params).toString() });
};

test('Status meldet Unipile und Twilio', async () => {
  const t = await login();
  const { d } = await json('/api/status', { token: t });
  assert.equal(d.unipile, true); assert.equal(d.twilio, true); assert.equal(d.whatsapp, true);
  assert.equal((await json('/api/login', { body: { passwort: PASSWORT } })).d.whatsapp, true);
});

test('Unipile v2: Webhook-Endpunkt wird angelegt, signierte Nachrichten mit Foto und Sprachnachricht landen im Eingang', async () => {
  const t = await login();
  assert.equal((await json('/api/unipile')).status, 401);
  let r = await json('/api/unipile', { token: t, body: {} });
  assert.equal(r.status, 200, JSON.stringify(r.d)); assert.equal(r.d.neu, true);
  assert.equal(A.upHooks.length, 1);
  const hook = A.upHooks[0];
  assert.deepEqual(hook.trigger_events, ['message.new']); assert.deepEqual(hook.account_ids, ['acc_01test']);
  assert.match(hook.url, /\/unipile\/[0-9a-f]{48}$/);
  assert.ok(A.unipile.some(x => x.method === 'POST' && x.url === '/v2/webhooks/endpoints/'));
  // zweites Mal: kein doppelter Endpunkt
  r = await json('/api/unipile', { token: t, body: {} });
  assert.equal(r.d.neu, false); assert.equal(A.upHooks.length, 1);
  const pfad = new URL(hook.url).pathname;
  const ereignis = (m = {}, o = {}) => ({ id: 'evt_1', created_at: new Date().toISOString(), account_id: 'acc_01test', account_provider: 'WHATSAPP', type: 'message.new',
    payload: { object: 'Message', id: 'msg1', chat_id: '491701234567@s.whatsapp.net', sender_id: '491701234567@s.whatsapp.net', text: 'Fliesen sind da', timestamp: new Date().toISOString(),
      is_sender: false, is_event: false, is_hidden: false, attachments: [], provider: 'whatsapp', ...m }, ...o });
  const n = A.stt.length;
  const senden = (b, sig) => { const roh = JSON.stringify(b); return fetch(W.url + pfad, { method: 'POST', headers: { 'Content-Type': 'application/json', 'unipile-signature': sig ?? signiert(roh) }, body: roh }); };
  assert.equal((await senden(ereignis({ attachments: [{ object: 'Attachment', id: 'att_img', type: 'img', mimetype: 'image/jpeg', is_unavailable: false }] }))).status, 200);
  // Sprachnachricht mit Inhalt direkt im Ereignis (content), ohne Nachladen
  assert.equal((await senden(ereignis({ id: 'msg2', text: '', attachments: [{ object: 'Attachment', id: 'att_x', type: 'audio', voice_note: true, mimetype: 'audio/ogg', content: Buffer.from('OggS-test').toString('base64') }] }))).status, 200);
  // Absender nur mit @lid-ID: Nummer und Name werden nachgeschlagen
  assert.equal((await senden(ereignis({ id: 'msg5', sender_id: '12345@lid', chat_id: '12345@lid', text: 'Hallo' }))).status, 200);
  // eigene Nachricht, fremdes Konto, anderes Ereignis, doppelte Zustellung: nichts Neues
  await senden(ereignis({ id: 'msg3', is_sender: true }));
  await senden(ereignis({ id: 'msg4' }, { account_id: 'acc_fremd' }));
  await senden(ereignis({ id: 'msg6' }, { type: 'message.update' }));
  await senden(ereignis());
  // falsche oder alte Signatur, falscher Schlüssel im Pfad
  assert.equal((await senden(ereignis({ id: 'msg7' }), 't=1,v0=abc')).status, 401);
  const roh = JSON.stringify(ereignis({ id: 'msg8' }));
  assert.equal((await fetch(W.url + pfad, { method: 'POST', headers: { 'unipile-signature': signiert(roh, 'whsec-test-geheim', Math.floor(Date.now() / 1000) - 3600) }, body: roh })).status, 401);
  assert.equal((await fetch(W.url + '/unipile/' + 'c'.repeat(48), { method: 'POST', body: '{}' })).status, 404);
  const e1 = await eingang(t, 'up_msg1');
  assert.equal(e1.kanal, 'wa'); assert.equal(e1.tel, '+491701234567'); assert.equal(e1.unipileChat, '491701234567@s.whatsapp.net'); assert.equal(e1.roh, true);
  assert.equal(e1.text, 'Fliesen sind da'); assert.equal(e1.fotos.length, 1); assert.match(e1.fotos[0], /^data:image\/jpeg;base64,/);
  assert.ok(A.unipile.some(x => x.url === '/v2/acc_01test/chats/491701234567%40s.whatsapp.net/messages/msg1/attachments/att_img'));
  const e2 = await eingang(t, 'up_msg2');
  assert.equal(e2.text, '[Sprachnachricht] Hallo, hier ist Berger, bitte zurückrufen.'); assert.equal(e2.sprachnachricht, true);
  assert.ok(!A.unipile.some(x => x.url.includes('att_x')), 'Inhalt kam schon mit');
  const e5 = await eingang(t, 'up_msg5');
  assert.equal(e5.tel, '+491512345678'); assert.equal(e5.von, 'Lid Nutzer'); assert.equal(e5.unipileChat, '12345@lid');
  assert.equal(A.stt.length, n + 1);
  for (const x of ['up_msg3', 'up_msg4', 'up_msg6', 'up_msg7', 'up_msg8']) assert.equal(await eingang(t, x), undefined, x);
  assert.ok(A.unipile.every(x => x.headers['x-api-key'] === 'unipile-key'));
});

test('Unipile v2: Account API Key statt Service Key → klare Meldung „Service Key nötig“', async () => {
  const t = await login();
  const vorher = A.upHooks.length;
  A.upAccountKey = true;
  try {
    const r = await json('/api/unipile', { token: t, body: {} });
    assert.equal(r.status, 502);
    assert.match(r.d.fehler, /Service Key nötig/); assert.match(r.d.fehler, /403/);
    assert.equal(A.upHooks.length, vorher, 'kein Endpunkt angelegt');
  } finally { A.upAccountKey = false; }
  // mit gültigem Service Key klappt es wieder
  const r = await json('/api/unipile', { token: t, body: {} });
  assert.equal(r.status, 200, JSON.stringify(r.d));
});

test('Unipile v2: Antwort im bestehenden Chat, neue Nummer startet neuen Chat', async () => {
  const t = await login();
  const vorher = A.unipile.length;
  let r = await json('/api/senden', { token: t, body: { an: '+49 170 1234567', text: 'Danke, passt.', chat: '491701234567@s.whatsapp.net' } });
  assert.equal(r.status, 200, JSON.stringify(r.d)); assert.equal(r.d.chat, '491701234567@s.whatsapp.net'); assert.equal(r.d.id, 'um1');
  let x = A.unipile.slice(vorher).find(z => z.method === 'POST');
  assert.equal(x.url, '/v2/acc_01test/chats/491701234567%40s.whatsapp.net/messages/send');
  assert.deepEqual(JSON.parse(x.body), { text: 'Danke, passt.' }); assert.match(x.headers['content-type'], /json/);
  r = await json('/api/senden', { token: t, body: { an: '0171 7654321', text: 'Guten Tag' } });
  assert.equal(r.status, 200); assert.equal(r.d.chat, 'chat_neu'); assert.equal(r.d.id, 'um2');
  x = A.unipile.at(-1);
  assert.equal(x.url, '/v2/acc_01test/chats/send'); assert.deepEqual(JSON.parse(x.body), { users_ids: '491717654321@s.whatsapp.net', text: 'Guten Tag' });
});

test('Twilio-Mailbox: Ansage mit Aufnahme, Aufnahme wird geladen und abgeschrieben, falsche Signatur abgelehnt', async () => {
  const t = await login();
  await json('/api/sync', { token: t, body: { aenderungen: [{ s: 'einstellungen', id: 'profil', t: Date.now(), obj: { id: 'profil', name: 'Max & Co' } }] } });
  const anruf = { AccountSid: 'AC123', CallSid: 'CA1', From: '+491701234567', To: '+4989123456', ForwardedFrom: '+491799999999' };
  assert.equal((await twilio('/twilio/anruf', anruf, 'falsch')).status, 403);
  assert.equal((await twilio('/twilio/anruf', { ...anruf, AccountSid: 'ACfremd' })).status, 403);
  let r = await twilio('/twilio/anruf', anruf);
  assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /xml/);
  const xml = await r.text();
  assert.match(xml, /<Say language="de-DE">Guten Tag, Sie sind mit der Mailbox von Max &amp; Co verbunden\./);
  assert.match(xml, /<Record [^>]*recordingStatusCallback="[^"]*\/twilio\/aufnahme\?von=%2B491701234567"/);
  const cb = new URL(xml.match(/recordingStatusCallback="([^"]+)"/)[1].replace(/&amp;/g, '&'));
  const aufnahme = { AccountSid: 'AC123', CallSid: 'CA1', RecordingSid: 'RE1', RecordingUrl: A.url + '/2010-04-01/Accounts/AC123/Recordings/RE1', RecordingStatus: 'completed', RecordingDuration: '14', RecordingSource: 'RecordVerb' };
  const n = A.stt.length;
  r = await twilio(cb.pathname + cb.search, aufnahme);
  assert.equal(r.status, 200);
  assert.equal(A.twilio.at(-1).url, '/2010-04-01/Accounts/AC123/Recordings/RE1.mp3');
  assert.equal(A.stt.length, n + 1);
  const e = await eingang(t, 'tw_RE1');
  assert.equal(e.kanal, 'tel'); assert.equal(e.tel, '+491701234567'); assert.equal(e.dauer, 14); assert.equal(e.roh, true);
  assert.equal(e.text, '[Mailbox] Hallo, hier ist Berger, bitte zurückrufen.');
  // fremde Aufnahme-Adresse wird nie geladen
  const vorher = A.twilio.length;
  await twilio('/twilio/aufnahme?von=x', { ...aufnahme, RecordingSid: 'RE2', RecordingUrl: 'https://boese.example/x' });
  assert.equal(A.twilio.length, vorher); assert.equal(await eingang(t, 'tw_RE2'), undefined);
  // Ende des Anrufs
  assert.match(await (await twilio('/twilio/ende', { AccountSid: 'AC123', CallSid: 'CA1' })).text(), /<Hangup\/>/);
});
