// Server-Tests für WhatsApp über Unipile und die Mailbox über Twilio (Attrappen für beide Dienste und die Spracherkennung)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { worker, attrappe, PASSWORT, ANTHROPIC_KEY } from './umgebung.mjs';

const signiert = (body, geheim = 'whsec-test-geheim', t = Math.floor(Date.now() / 1000)) => `t=${t},v0=` + crypto.createHmac('sha256', geheim).update(`${t}.${body}`).digest('hex');

let W, A;
before(async () => {
  A = await attrappe();
  W = await worker({ APP_PASSWORT: PASSWORT, ANTHROPIC_API_KEY: ANTHROPIC_KEY, ANTHROPIC_URL: A.url, STT_URL: A.url + '/stt', UNIPILE_DSN: A.url + '/v2', UNIPILE_KEY: 'unipile-key', UNIPILE_ACCOUNT_ID: 'acc_01test',
    TWILIO_SID: 'AC123', TWILIO_TOKEN: 'twilio-token', TWILIO_API: A.url + '/2010-04-01/', KUGEL_API_KEY: 'eu-kugel-key', KUGEL_URL: A.url });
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
  // fremdes Konto, anderes Ereignis, doppelte Zustellung: nichts Neues (eigene Nachrichten: eigener Test)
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
  for (const x of ['up_msg4', 'up_msg6', 'up_msg7', 'up_msg8']) assert.equal(await eingang(t, x), undefined, x);
  assert.ok(A.unipile.every(x => x.headers['x-api-key'] === 'unipile-key'));
});

test('Unipile v2: vom Handy gesendete Nachrichten kommen als ausgehend mit dem Gesprächspartner, Gruppen nie', async () => {
  const t = await login();
  if (!A.upHooks.length) await json('/api/unipile', { token: t, body: {} });
  const pfad = new URL(A.upHooks[0].url).pathname;
  const senden = async m => { const roh = JSON.stringify({ id: 'evt', account_id: 'acc_01test', type: 'message.new', payload: { object: 'Message', timestamp: new Date().toISOString(), is_sender: false, attachments: [], ...m } });
    assert.equal((await fetch(W.url + pfad, { method: 'POST', headers: { 'Content-Type': 'application/json', 'unipile-signature': signiert(roh) }, body: roh })).status, 200); };
  A.upUsers['491705550000@s.whatsapp.net'] = { object: 'UserProfile', id: '491705550000@s.whatsapp.net', display_name: '+49 170 5550000', specifics: { contact_name: 'Olga Ofen' } };
  // 1:1-Chat mit Nummer als Chat-ID: Absender bin ich, Kontakt ist Olga
  await senden({ id: 'o1', is_sender: true, text: 'Komme morgen um 8.', chat_id: '491705550000@s.whatsapp.net', sender_id: '491799999999@s.whatsapp.net' });
  // Chat-ID von Unipile (keine Nummer): Gesprächspartner aus dem Chat
  A.upChats['chat_olga'] = { object: 'Chat', id: 'chat_olga', type: 0, is_1to1: true, attendee_provider_id: '491705550000@s.whatsapp.net' };
  await senden({ id: 'o2', is_sender: true, text: 'Und Fliesen bringe ich mit.', chat_id: 'chat_olga', sender_id: 'ich' });
  // Gruppen: weder eingehend noch ausgehend
  A.upChats['chat_gruppe'] = { object: 'Chat', id: 'chat_gruppe', type: 1, is_1to1: false, name: 'Baustelle', attendee_provider_id: '1203630@g.us' };
  await senden({ id: 'g1', text: 'Gerüst kommt Montag', chat_id: 'chat_gruppe', sender_id: '491704440000@s.whatsapp.net' });
  await senden({ id: 'g2', is_sender: true, text: 'Danke', chat_id: 'chat_gruppe', sender_id: 'ich' });
  await senden({ id: 'g3', text: 'Hallo Gruppe', chat_id: '1203630@g.us', sender_id: '491704440000@s.whatsapp.net' });
  const o1 = await eingang(t, 'up_o1'), o2 = await eingang(t, 'up_o2');
  assert.equal(o1.richtung, 'aus'); assert.equal(o1.tel, '+491705550000'); assert.equal(o1.von, 'Olga Ofen'); assert.equal(o1.text, 'Komme morgen um 8.'); assert.equal(o1.roh, true); assert.equal(o1.unipileChat, '491705550000@s.whatsapp.net');
  assert.equal(o2.richtung, 'aus'); assert.equal(o2.tel, '+491705550000'); assert.equal(o2.von, 'Olga Ofen');
  for (const x of ['up_g1', 'up_g2', 'up_g3']) assert.equal(await eingang(t, x), undefined, x);
  // WhatsApp-Status: über status@broadcast oder einen Chat, der dorthin zeigt, nie gespeichert
  await senden({ id: 's1', text: 'Mein Urlaub', chat_id: 'status@broadcast', sender_id: '491705550000@s.whatsapp.net' });
  await senden({ id: 's2', text: 'Neues Foto', chat_id: 'x', sender_id: '491705550000@s.whatsapp.net', chat_provider_id: 'status@broadcast' });
  // Status-Chat, aus dem vor dem Update schon etwas gespeichert wurde: wird beim ersten Erkennen wieder entfernt
  await json('/api/sync', { token: t, body: { aenderungen: [{ s: 'eingang', id: 'up_altstatus', t: Date.now(), obj: { id: 'up_altstatus', richtung: 'ein', kanal: 'wa', text: 'Alter Status', unipileChat: 'chat_status' } }] } });
  A.upChats['chat_status'] = { object: 'Chat', id: 'chat_status', type: 0, is_1to1: false, provider_id: 'status@broadcast', attendee_provider_id: '491705550000@s.whatsapp.net' };
  await senden({ id: 's3', text: 'Story', chat_id: 'chat_status', sender_id: '491705550000@s.whatsapp.net' });
  const t2 = await login();
  for (const x of ['up_s1', 'up_s2', 'up_s3', 'up_altstatus']) assert.ok(!(await eingang(t2, x)), x);
  // Chat-Angaben werden gemerkt: kein zweites Nachschlagen
  const vorher = A.unipile.filter(x => x.url.endsWith('/chats/chat_gruppe')).length;
  await senden({ id: 'g4', text: 'Noch was', chat_id: 'chat_gruppe', sender_id: '491704440000@s.whatsapp.net' });
  assert.equal(A.unipile.filter(x => x.url.endsWith('/chats/chat_gruppe')).length, vorher);
  // über klaudi gesendet: Unipile meldet dieselbe Nachricht zurück, sie ist schon da (gleiche ID)
  const r = await json('/api/senden', { token: t, body: { an: '+491705550000', text: 'Bis morgen', chat: 'chat_olga' } });
  assert.equal(r.d.id, 'um1');
  await json('/api/sync', { token: t, body: { aenderungen: [{ s: 'eingang', id: 'up_um1', t: Date.now(), obj: { id: 'up_um1', richtung: 'aus', kanal: 'wa', text: 'Bis morgen', ausKlaudi: true, status: 'erledigt' } }] } });
  await senden({ id: 'um1', is_sender: true, text: 'Bis morgen', chat_id: 'chat_olga', sender_id: 'ich' });
  const um = await eingang(await login(), 'up_um1');
  assert.equal(um.ausKlaudi, true); assert.equal(um.roh, undefined);
});

test('Unipile v2: Absender-Name aus Adressbuch, Profil oder Chat, nur Nummer als Rückfall, gemerkt', async () => {
  const t = await login();
  if (!A.upHooks.length) await json('/api/unipile', { token: t, body: {} });
  const pfad = new URL(A.upHooks[0].url).pathname;
  const senden = async m => { const roh = JSON.stringify({ id: 'evt', account_id: 'acc_01test', type: 'message.new', payload: { object: 'Message', text: 'Hallo', timestamp: new Date().toISOString(), is_sender: false, attachments: [], ...m } });
    assert.equal((await fetch(W.url + pfad, { method: 'POST', headers: { 'Content-Type': 'application/json', 'unipile-signature': signiert(roh) }, body: roh })).status, 200); };
  A.upUsers['491709990000@s.whatsapp.net'] = { object: 'UserProfile', id: '491709990000@s.whatsapp.net', display_name: '+49 170 9990000', specifics: { contact_name: 'Hans Hauser' } };
  A.upUsers['491708880000@s.whatsapp.net'] = { object: 'UserProfile', id: '491708880000@s.whatsapp.net', display_name: '491708880000' };
  A.upChats['491708880000@s.whatsapp.net'] = { object: 'Chat', id: '491708880000@s.whatsapp.net', type: '1to1', is_1to1: true, name: 'Grete Glas' };
  A.upUsers['491707770000@s.whatsapp.net'] = { object: 'UserProfile', id: '491707770000@s.whatsapp.net', display_name: '' };
  await senden({ id: 'n1', sender_id: '491709990000@s.whatsapp.net', chat_id: '491709990000@s.whatsapp.net' });
  await senden({ id: 'n2', sender_id: '491708880000@s.whatsapp.net', chat_id: '491708880000@s.whatsapp.net' });
  await senden({ id: 'n3', sender_id: '491707770000@s.whatsapp.net', chat_id: '491707770000@s.whatsapp.net' });
  await senden({ id: 'n4', sender_id: '491706660000@s.whatsapp.net', chat_id: '491706660000@s.whatsapp.net', sender: { id: '491706660000@s.whatsapp.net', display_name: 'Paula Putz' } });
  const n1 = await eingang(t, 'up_n1'), n2 = await eingang(t, 'up_n2'), n3 = await eingang(t, 'up_n3'), n4 = await eingang(t, 'up_n4');
  assert.equal(n1.von, 'Hans Hauser'); assert.equal(n1.waName, 'Hans Hauser'); assert.equal(n1.tel, '+491709990000');
  assert.equal(n2.von, 'Grete Glas', 'Chat-Titel, wenn das Profil nur die Nummer hat');
  assert.equal(n3.von, '+491707770000'); assert.equal(n3.waName, '');
  assert.equal(n4.von, 'Paula Putz');
  // zweite Nachricht desselben Absenders: Name gemerkt, kein neues Nachschlagen
  const vorher = A.unipile.filter(x => x.url.includes('/users/491709990000')).length;
  await senden({ id: 'n5', sender_id: '491709990000@s.whatsapp.net', chat_id: '491709990000@s.whatsapp.net' });
  assert.equal((await eingang(t, 'up_n5')).von, 'Hans Hauser');
  assert.equal(A.unipile.filter(x => x.url.includes('/users/491709990000')).length, vorher);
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

test('Verbindungen: Status je Anbindung, Trennen und wieder Verbinden (Kalender, Gmail, Unipile, Twilio)', async () => {
  const t = await login();
  assert.equal((await json('/api/verbindungen')).status, 401);
  assert.equal((await json('/api/trennen', { body: { art: 'kalender' } })).status, 401);
  assert.equal((await json('/api/trennen', { token: t, body: { art: 'quatsch' } })).status, 400);
  A.twNummern = [{ sid: 'PN1', phone_number: '+4989000111', voice_url: '' }];
  const status = async () => (await json('/api/verbindungen', { token: t })).d;

  // Kalender: Abruf wird vermerkt, Trennen macht den Link ungültig
  const { url: abo } = (await json('/api/kalender', { token: t })).d;
  assert.equal((await fetch(abo)).status, 200);
  let v = await status();
  assert.equal(v.kalender.an, true); assert.ok(v.kalender.zuletzt > Date.now() - 60000);
  let r = await json('/api/trennen', { token: t, body: { art: 'kalender' } });
  assert.equal(r.status, 200); assert.equal(r.d.verbindungen.kalender.an, false); assert.equal(r.d.verbindungen.kalender.zuletzt, null);
  assert.equal((await fetch(abo)).status, 404);
  const { url: abo2 } = (await json('/api/kalender', { token: t })).d;
  assert.notEqual(abo2, abo); assert.equal((await status()).kalender.an, true);

  // Gmail: Skript v2 meldet sich, altes Skript wird erkannt, nach dem Trennen 410 → Skript schaltet sich ab
  const { skript } = (await json('/api/mailskript', { token: t })).d;
  assert.match(skript, /const VERSION = 5;/); assert.match(skript, /code === 404 \|\| code === 410/); assert.match(skript, /deleteTrigger/);
  new Function(skript.replace(/^const /gm, 'var '));
  const ziel = skript.match(/const KLAUDI = '([^']+)'/)[1];
  const mail = b => fetch(ziel, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
  assert.equal((await mail({ v: 2, nachrichten: [] })).status, 200);
  assert.equal((await status()).gmail.skriptAlt, true, 'Fassung 2 nimmt gesendete Mails nicht mit');
  assert.equal((await mail({ v: 4, nachrichten: [] })).status, 200);
  assert.equal((await status()).gmail.skriptAlt, true, 'Fassung 4 kennt den Filter für Updates/Foren nicht');
  assert.equal((await mail({ v: 5, nachrichten: [] })).status, 200);
  v = await status();
  assert.equal(v.gmail.an, true); assert.ok(v.gmail.zuletzt > Date.now() - 60000); assert.equal(v.gmail.skriptAlt, false); assert.equal(v.gmail.skriptVersion, 5);
  assert.equal((await mail({ nachrichten: [] })).status, 200);
  assert.equal((await status()).gmail.skriptAlt, true, 'Skript ohne Version gilt als alt');
  r = await json('/api/trennen', { token: t, body: { art: 'gmail' } });
  assert.equal(r.d.verbindungen.gmail.an, false);
  assert.equal((await mail({ v: 2, nachrichten: [] })).status, 410);

  // Unipile: Trennen löscht den Webhook bei Unipile, Zustellungen und Senden über Unipile hören auf
  v = await status();
  assert.equal(v.unipile.eingerichtet, true); assert.equal(v.unipile.an, true); assert.ok(v.unipile.zuletzt > 0, 'letzte Zustellung vermerkt');
  assert.equal(A.upHooks.length, 1);
  const hookPfad = new URL(A.upHooks[0].url).pathname;
  r = await json('/api/trennen', { token: t, body: { art: 'unipile' } });
  assert.equal(r.status, 200, JSON.stringify(r.d)); assert.equal(r.d.warnung, undefined);
  assert.equal(A.upHooks.length, 0, 'Webhook bei Unipile gelöscht');
  assert.ok(A.unipile.some(x => x.method === 'DELETE' && x.url.startsWith('/v2/webhooks/endpoints/we_')));
  assert.equal(r.d.verbindungen.unipile.an, false);
  assert.equal((await fetch(W.url + hookPfad, { method: 'POST', body: '{}' })).status, 404);
  const vorher = A.unipile.length;
  r = await json('/api/senden', { token: t, body: { an: '+49 170 1234567', text: 'Test', chat: '491701234567@s.whatsapp.net' } });
  assert.notEqual(r.status, 200); assert.equal(A.unipile.slice(vorher).filter(x => /messages\/send|chats\/send/.test(x.url)).length, 0, 'nicht mehr über Unipile');
  r = await json('/api/unipile', { token: t, body: {} });
  assert.equal(r.status, 200); assert.equal(r.d.neu, true); assert.equal(A.upHooks.length, 1);
  assert.equal((await status()).unipile.an, true);
  assert.equal((await json('/api/senden', { token: t, body: { an: '+49 170 1234567', text: 'Test', chat: '491701234567@s.whatsapp.net' } })).status, 200);

  // Twilio: Verbinden stellt die einzige Nummer auf klaudi um, Trennen sagt Anrufern „nicht aktiv“
  v = await status();
  assert.equal(v.twilio.eingerichtet, true); assert.deepEqual(v.twilio.nummern, [{ nummer: '+4989000111', klaudi: false }]);
  r = await json('/api/twilio', { token: t, body: {} });
  assert.equal(r.status, 200, JSON.stringify(r.d)); assert.equal(r.d.hinweis, undefined);
  assert.equal(A.twNummern[0].voice_url, W.url + '/twilio/anruf'); assert.equal(A.twNummern[0].voice_method, 'POST');
  assert.deepEqual(r.d.verbindungen.twilio.nummern, [{ nummer: '+4989000111', klaudi: true }]);
  const anruf = { AccountSid: 'AC123', CallSid: 'CA9', From: '+491701234567', To: '+4989000111' };
  r = await json('/api/trennen', { token: t, body: { art: 'twilio' } });
  assert.equal(r.d.verbindungen.twilio.an, false);
  let xml = await (await twilio('/twilio/anruf', anruf)).text();
  assert.match(xml, /nicht aktiv/); assert.doesNotMatch(xml, /<Record/); assert.match(xml, /<Hangup\/>/);
  const n = A.stt.length;
  await twilio('/twilio/aufnahme?von=x', { AccountSid: 'AC123', CallSid: 'CA9', RecordingSid: 'RE9', RecordingUrl: A.url + '/2010-04-01/Accounts/AC123/Recordings/RE9', RecordingStatus: 'completed', RecordingDuration: '5' });
  assert.equal(A.stt.length, n, 'getrennt: keine Aufnahme mehr');
  r = await json('/api/twilio', { token: t, body: {} });
  assert.equal(r.d.verbindungen.twilio.an, true);
  xml = await (await twilio('/twilio/anruf', anruf)).text();
  assert.match(xml, /<Record /);
  assert.ok((await status()).twilio.zuletzt > Date.now() - 60000);
  // mehrere Nummern: nichts automatisch umstellen, Hinweis
  A.twNummern = [{ sid: 'PN2', phone_number: '+4930111', voice_url: '' }, { sid: 'PN3', phone_number: '+4940222', voice_url: '' }];
  r = await json('/api/twilio', { token: t, body: {} });
  assert.match(r.d.hinweis, /Mehrere Nummern/); assert.ok(A.twNummern.every(x => !x.voice_url));
  A.twNummern = [];
});

test('Server-Stimme (KugelAudio): nur angemeldet, Schlüssel bleibt auf dem Server, WAV zurück, ehrliche Fehler', async () => {
  const t = await login();
  assert.equal((await json('/api/status', { token: t })).d.stimme, true);
  assert.equal((await fetch(W.url + '/api/stimme', { method: 'POST', body: JSON.stringify({ text: 'Hallo' }) })).status, 401);
  const r = await fetch(W.url + '/api/stimme', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t }, body: JSON.stringify({ text: 'Guten Morgen, das Kabel liegt.', tempo: 1.3 }) });
  assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'audio/wav');
  const b = Buffer.from(await r.arrayBuffer());
  assert.equal(b.toString('ascii', 0, 4), 'RIFF'); assert.equal(b.toString('ascii', 8, 12), 'WAVE'); assert.equal(b.readUInt32LE(24), 24000); assert.equal(b.length, 44 + 4800);
  const k = A.kugel.at(-1);
  assert.equal(k.headers.authorization, 'Bearer kugel-key', 'ohne „eu-“, nur vom Server');
  assert.deepEqual(k.body, { text: 'Guten Morgen, das Kabel liegt.', model_id: 'kugel-3.5', voice_id: 1704, language: 'de', sample_rate: 24000, speed: 1.2 });
  assert.equal((await json('/api/stimme', { token: t, body: { text: ' ' } })).status, 400);
  A.kugelPleite = true;
  const f = await json('/api/stimme', { token: t, body: { text: 'Noch ein Satz.' } });
  A.kugelPleite = false;
  assert.equal(f.status, 502); assert.equal(f.d.fehler, 'Kein Guthaben bei KugelAudio.'); assert.equal(f.d.code, 'INSUFFICIENT_CREDITS');
});

test('Kosten: Server zählt Claude, Stimme, Mailbox, Abschreiben und WhatsApp mit, Twilio liefert die echte Abrechnung', async () => {
  const t = await login();
  assert.equal((await json('/api/kosten')).status, 401, 'nur angemeldet');
  const vorher = (await json('/api/kosten', { token: t })).d;
  assert.match(vorher.monat, /^\d{4}-\d{2}$/); assert.ok(vorher.monate.includes(vorher.monat));
  assert.equal(vorher.dienste.twilio, true); assert.equal(vorher.dienste.kugel, true);
  const z = (d, dienst, art) => d.verbrauch.find(x => x.dienst === dienst && x.art === art) || { menge: 0, n: 0 };
  // Claude über den Server, mit Ersatzmodell-Runden; Token-Zählen kostet nichts und zählt nicht
  A.claudeAntwort = () => 'hallo';
  A.claudeUsage = { input_tokens: 1200, output_tokens: 300, cache_read_input_tokens: 5000, cache_creation_input_tokens: 100, server_tool_use: { web_search_requests: 2 } };
  const claude = body => fetch(W.url + '/claude/v1/messages' + (body.pfad || ''), { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-klaudi-token': t }, body: JSON.stringify(body) });
  let r = await claude({ model: 'claude-opus-5-5', max_tokens: 10, messages: [{ role: 'user', content: 'hi' }] });
  assert.equal(r.status, 200); assert.equal((await r.json()).content[0].text, 'hallo', 'Antwort kommt unverändert an');
  A.claudeUsage = { input_tokens: 999, output_tokens: 999, iterations: [{ type: 'message', model: 'claude-opus-5-5', input_tokens: 10, output_tokens: 0 }, { type: 'fallback_message', model: 'claude-opus-5', input_tokens: 20, output_tokens: 7 }] };
  await (await claude({ model: 'claude-opus-5-5', max_tokens: 10, messages: [{ role: 'user', content: 'hi' }] })).text();
  A.claudeUsage = null;
  await (await fetch(W.url + '/claude/v1/messages/count_tokens', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-klaudi-token': t }, body: JSON.stringify({ model: 'claude-opus-5-5', messages: [] }) })).text();
  // Vorlesen (0,1 s Audio)
  assert.equal((await fetch(W.url + '/api/stimme', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t }, body: JSON.stringify({ text: 'Zwölf Zeichen' }) })).status, 200);
  // Mailbox: Anruf und Aufnahme (20 s), wird abgeschrieben
  const anruf = { AccountSid: 'AC123', CallSid: 'CAk', From: '+491701112233', To: '+4989123456' };
  await (await twilio('/twilio/anruf', anruf)).text();
  await (await twilio('/twilio/aufnahme?von=%2B491701112233', { ...anruf, RecordingSid: 'REk', RecordingUrl: A.url + '/2010-04-01/Accounts/AC123/Recordings/REk', RecordingStatus: 'completed', RecordingDuration: '20' })).text();
  // WhatsApp-Antwort über Unipile
  assert.equal((await json('/api/senden', { token: t, body: { an: '+49 170 1112233', text: 'Danke', chat: 'chat_k' } })).status, 200);

  A.twUsage = [{ category: 'totalprice', description: 'Total Price', price: '1.75', price_unit: 'usd', usage: '1.75', usage_unit: 'usd' },
    { category: 'calls', description: 'Voice Minutes', price: '0.25', price_unit: 'usd', usage: '1', usage_unit: 'minutes' },
    { category: 'calls-inbound', description: 'Inbound Voice Minutes', price: '0.25', price_unit: 'usd', usage: '1', usage_unit: 'minutes' },
    { category: 'phonenumbers', description: 'Phone Numbers', price: '1.5', price_unit: 'usd', usage: '1', usage_unit: 'numbers' },
    { category: 'sms', description: 'SMS', price: '0', price_unit: 'usd', usage: '0', usage_unit: 'messages' }];
  const d = (await json('/api/kosten', { token: t })).d;
  const plus = (dienst, art) => ({ menge: z(d, dienst, art).menge - z(vorher, dienst, art).menge, n: z(d, dienst, art).n - z(vorher, dienst, art).n });
  assert.deepEqual(plus('claude', 'claude-opus-5-5:ein'), { menge: 1210, n: 2 });
  assert.deepEqual(plus('claude', 'claude-opus-5-5:aus'), { menge: 300, n: 0 });
  assert.equal(plus('claude', 'claude-opus-5-5:cl').menge, 5000);
  assert.equal(plus('claude', 'claude-opus-5-5:cs').menge, 100);
  assert.equal(plus('claude', 'claude-opus-5-5:web').menge, 2);
  assert.deepEqual(plus('claude', 'claude-opus-5:ein'), { menge: 20, n: 1 }, 'Ersatzmodell mit eigenem Preis');
  assert.equal(plus('claude', 'claude-opus-5:aus').menge, 7);
  assert.ok(Math.abs(plus('kugel', 'sekunden').menge - 0.1) < 1e-9); assert.equal(plus('kugel', 'sekunden').n, 1);
  assert.equal(plus('kugel', 'zeichen').menge, 13);
  assert.deepEqual(plus('twilio', 'anruf'), { menge: 0, n: 1 });
  assert.deepEqual(plus('twilio', 'aufnahme'), { menge: 20, n: 1 });
  assert.deepEqual(plus('cloudflare', 'abschreiben'), { menge: 20, n: 1 }, 'Länge der Aufnahme von Twilio');
  assert.equal(plus('unipile', 'gesendet').n, 1);
  assert.ok(d.seit > 0);
  assert.equal(d.twilio.summe, 1.75); assert.equal(d.twilio.waehrung, 'USD');
  assert.deepEqual(d.twilio.posten.map(p => p.kategorie), ['calls', 'calls-inbound', 'phonenumbers'], 'ohne Summe und ohne kostenlose Posten');
  assert.match(A.twilio.at(-1).url, new RegExp(`StartDate=${d.monat}-01&EndDate=${d.monat}-(28|29|30|31)`));
  // Twilio kaputt → ehrliche Meldung statt Absturz; anderer Monat ohne Verbrauch
  A.twUsage = null;
  const f = (await json('/api/kosten?monat=2020-02', { token: t })).d;
  assert.equal(f.monat, '2020-02'); assert.deepEqual(f.verbrauch, []); assert.equal(f.twilio.fehler, 'Twilio antwortet mit 500');
  assert.match(A.twilio.at(-1).url, /StartDate=2020-02-01&EndDate=2020-02-29/);
  assert.equal((await json('/api/kosten?monat=boese', { token: t })).d.monat, d.monat, 'ungültiger Monat → aktueller');
});

test('Unipile: 5-Minuten-Lauf erneuert das Webhook-Geheimnis einmal, holt Verpasstes gedrosselt nach und meldet ein abgelaufenes Abo', async () => {
  const t = await login();
  if (!A.upHooks.length) await json('/api/unipile', { token: t, body: {} });
  // Der Lauf arbeitet nach der Antwort weiter (waitUntil): warten, bis keine Anfragen an Unipile mehr kommen
  const lauf = async () => {
    assert.equal((await fetch(W.url + '/__scheduled?cron=' + encodeURIComponent('*/5 * * * *'))).status, 200);
    let n = -1; while (n !== A.unipile.length) { n = A.unipile.length; await new Promise(r => setTimeout(r, 600)); }
  };
  const altPfad = new URL(A.upHooks.at(-1).url).pathname;
  // Abo abgelaufen: Fehler in den Verbindungen, sonst nichts
  A.upKonto = [403, { status: 403, type: 'errors/inactive_subscription', title: 'Forbidden', detail: 'Inactive subscription' }];
  await lauf();
  let v = (await json('/api/verbindungen', { token: t })).d.unipile;
  assert.equal(v.fehler, 'Inactive subscription');
  assert.equal(new URL(A.upHooks.at(-1).url).pathname, altPfad, 'ohne Abo keine Änderung');
  A.upKonto = null;
  // Verpasste Nachrichten: 20 in einem Chat (eine schon da), eine Gruppe, eine zu alte
  const jetzt = Date.now(), chat = '491702223333@s.whatsapp.net';
  A.upChatListe = [{ id: chat, timestamp: new Date(jetzt - 1000).toISOString() }, { id: '1203630@g.us', timestamp: new Date(jetzt - 2000).toISOString() }, { id: 'alt@s.whatsapp.net', timestamp: new Date(jetzt - 40 * 864e5).toISOString() }];
  A.upMsgs = { [chat]: Array.from({ length: 20 }, (_, i) => ({ object: 'Message', id: 'nach' + i, sender_id: chat, text: 'Nachgeholt ' + i, timestamp: new Date(jetzt - (20 - i) * 60000).toISOString(), is_sender: false, attachments: [] })),
    '1203630@g.us': [{ id: 'grp1', sender_id: '491700000001@s.whatsapp.net', text: 'Gruppe', timestamp: new Date(jetzt - 5000).toISOString() }],
    'alt@s.whatsapp.net': [{ id: 'alt1', sender_id: 'alt@s.whatsapp.net', text: 'Alt', timestamp: new Date(jetzt - 40 * 864e5).toISOString() }] };
  // eine Nachricht kam schon über den Webhook
  const sende = (pfad, b, geheim) => { const roh = JSON.stringify(b); return fetch(W.url + pfad, { method: 'POST', headers: { 'Content-Type': 'application/json', 'unipile-signature': signiert(roh, geheim) }, body: roh }); };
  assert.equal((await sende(altPfad, { type: 'message.new', account_id: 'acc_01test', payload: { ...A.upMsgs[chat][3], chat_id: chat } })).status, 200);
  await lauf(); // Abo wieder da: Fehler weg, Geheimnis erneuert
  v = (await json('/api/verbindungen', { token: t })).d.unipile;
  assert.equal(v.fehler, ''); assert.equal(v.an, true);
  assert.equal(A.upHooks.length, 1, 'alter Webhook gelöscht, genau ein neuer');
  const neuPfad = new URL(A.upHooks[0].url).pathname;
  assert.notEqual(neuPfad, altPfad); assert.match(neuPfad, /^\/unipile\/[0-9a-f]{48}$/);
  assert.equal((await sende(altPfad, { type: 'message.new', account_id: 'acc_01test', payload: { id: 'x', chat_id: chat } })).status, 404, 'alter Pfad tot');
  await lauf(); // Nachholen startet: höchstens 15 je Lauf
  const nachgeholt = async () => (await alleAenderungen(t)).filter(z => /^up_nach\d+$/.test(z.id) && z.obj);
  let da = new Set((await nachgeholt()).map(z => z.id));
  assert.equal(da.size, 16, '1 per Webhook + 15 nachgeholt');
  assert.equal((await json('/api/verbindungen', { token: t })).d.unipile.nachholen, true);
  await lauf();
  const alle = await nachgeholt();
  da = new Set(alle.map(z => z.id));
  assert.equal(da.size, 20);
  assert.equal(alle.filter(z => z.id === 'up_nach3').length, 1, 'keine doppelte Ablage');
  const e = alle.find(z => z.id === 'up_nach7').obj;
  assert.equal(e.kanal, 'wa'); assert.equal(e.tel, '+491702223333'); assert.equal(e.text, 'Nachgeholt 7'); assert.equal(e.status, 'neu');
  const ids = (await alleAenderungen(t)).map(z => z.id);
  assert.ok(!ids.includes('up_grp1') && !ids.includes('up_alt1'), 'Gruppen und Altes bleiben draußen');
  assert.equal((await json('/api/verbindungen', { token: t })).d.unipile.nachholen, false, 'fertig');
  // weiterer Lauf: nichts Neues, keine weitere Erneuerung
  const hooks = A.upHooks.length; await lauf(); assert.equal(A.upHooks.length, hooks); assert.equal(new URL(A.upHooks[0].url).pathname, neuPfad);
  // von Hand nochmal nachholen: nichts doppelt
  assert.equal((await json('/api/unipile/nachholen', { token: t, body: { tage: 3 } })).status, 200);
  await lauf(); await lauf();
  assert.equal(new Set((await nachgeholt()).map(z => z.id)).size, 20);
});
