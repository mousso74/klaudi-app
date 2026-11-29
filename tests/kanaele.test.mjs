// Server-Tests für WhatsApp über Unipile und die Mailbox über Twilio (Attrappen für beide Dienste und die Spracherkennung)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { worker, attrappe, PASSWORT, ANTHROPIC_KEY } from './umgebung.mjs';

let W, A;
before(async () => {
  A = await attrappe();
  W = await worker({ APP_PASSWORT: PASSWORT, ANTHROPIC_API_KEY: ANTHROPIC_KEY, STT_URL: A.url + '/stt', UNIPILE_DSN: A.url, UNIPILE_KEY: 'unipile-key', UNIPILE_ACCOUNT_ID: 'acc1',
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

test('Unipile: Webhook wird angemeldet, Nachrichten mit Foto und Sprachnachricht landen im Eingang', async () => {
  const t = await login();
  assert.equal((await json('/api/unipile')).status, 401);
  let r = await json('/api/unipile', { token: t, body: {} });
  assert.equal(r.status, 200); assert.equal(r.d.neu, true);
  assert.equal(A.upHooks.length, 1);
  const hook = A.upHooks[0];
  assert.equal(hook.source, 'messaging'); assert.deepEqual(hook.events, ['message_received']);
  assert.match(hook.request_url, /\/unipile\/[0-9a-f]{48}$/);
  // zweites Mal: kein doppelter Webhook
  r = await json('/api/unipile', { token: t, body: {} });
  assert.equal(r.d.neu, false); assert.equal(A.upHooks.length, 1);
  const pfad = new URL(hook.request_url).pathname;
  const nachricht = (o = {}) => ({ event: 'message_received', account_id: 'acc1', account_type: 'WHATSAPP', account_info: { type: 'WHATSAPP', user_id: '491799999999@s.whatsapp.net' },
    chat_id: 'chat1', timestamp: new Date().toISOString(), message_id: 'msg1', message: 'Fliesen sind da', sender: { attendee_name: 'Erika', attendee_provider_id: '491701234567@s.whatsapp.net' },
    attendees: [{}, {}], attachments: [], ...o });
  const n = A.stt.length;
  const senden = b => fetch(W.url + pfad, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
  assert.equal((await senden(nachricht({ attachments: [{ id: 'att_img', type: 'img', mimetype: 'image/jpeg' }] }))).status, 200);
  assert.equal((await senden(nachricht({ message_id: 'msg2', message: '', attachments: [{ id: 'att_audio', type: 'audio', mimetype: 'audio/ogg' }] }))).status, 200);
  // eigene Nachricht vom Handy, fremdes Konto, doppelte Zustellung: nichts Neues
  await senden(nachricht({ message_id: 'msg3', sender: { attendee_provider_id: '491799999999@s.whatsapp.net' } }));
  await senden(nachricht({ message_id: 'msg4', account_id: 'fremd' }));
  await senden(nachricht());
  // falscher Schlüssel
  assert.equal((await fetch(W.url + '/unipile/' + 'c'.repeat(48), { method: 'POST', body: '{}' })).status, 404);
  const e1 = await eingang(t, 'up_msg1');
  assert.equal(e1.kanal, 'wa'); assert.equal(e1.tel, '+491701234567'); assert.equal(e1.von, 'Erika'); assert.equal(e1.unipileChat, 'chat1'); assert.equal(e1.roh, true);
  assert.equal(e1.text, 'Fliesen sind da'); assert.equal(e1.fotos.length, 1); assert.match(e1.fotos[0], /^data:image\/jpeg;base64,/);
  const e2 = await eingang(t, 'up_msg2');
  assert.equal(e2.text, '[Sprachnachricht] Hallo, hier ist Berger, bitte zurückrufen.'); assert.equal(e2.sprachnachricht, true);
  assert.equal(A.stt.length, n + 1);
  assert.equal(await eingang(t, 'up_msg3'), undefined); assert.equal(await eingang(t, 'up_msg4'), undefined);
  assert.ok(A.unipile.every(x => x.headers['x-api-key'] === 'unipile-key'));
});

test('Unipile: Antwort im bestehenden Chat, neue Nummer startet neuen Chat', async () => {
  const t = await login();
  const vorher = A.unipile.length;
  let r = await json('/api/senden', { token: t, body: { an: '+49 170 1234567', text: 'Danke, passt.', chat: 'chat1' } });
  assert.equal(r.status, 200); assert.equal(r.d.chat, 'chat1');
  let x = A.unipile.slice(vorher).find(z => z.method === 'POST');
  assert.equal(x.url, '/api/v1/chats/chat1/messages'); assert.match(x.body, /Danke, passt\./);
  r = await json('/api/senden', { token: t, body: { an: '0171 7654321', text: 'Guten Tag' } });
  assert.equal(r.status, 200); assert.equal(r.d.chat, 'chat_neu');
  x = A.unipile.at(-1);
  assert.equal(x.url, '/api/v1/chats'); assert.match(x.body, /491717654321@s\.whatsapp\.net/); assert.match(x.body, /acc1/); assert.match(x.body, /Guten Tag/);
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
