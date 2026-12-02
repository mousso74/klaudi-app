// Server-Tests gegen den echten Worker (wrangler dev, lokale D1-Datenbank)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { worker, attrappe, PASSWORT, ANTHROPIC_KEY, APP_SECRET, VERIFY_TOKEN, signatur, waNachricht } from './umgebung.mjs';

let W, A;
const ORIGIN = 'http://localhost:9999';
before(async () => {
  A = await attrappe();
  W = await worker({ APP_PASSWORT: PASSWORT, ANTHROPIC_API_KEY: ANTHROPIC_KEY, APP_SECRET, VERIFY_TOKEN, WA_TOKEN: 'wa-token', WA_PHONE_ID: '555', ANTHROPIC_URL: A.url, GRAPH_URL: A.url, STT_URL: A.url + '/stt' });
});
after(async () => { await W?.stop(); await A?.stop(); });

const anfrage = (pfad, { token, body, method, headers = {} } = {}) => fetch(W.url + pfad, {
  method: method || (body ? 'POST' : 'GET'),
  headers: { 'Content-Type': 'application/json', Origin: ORIGIN, ...(token ? { Authorization: 'Bearer ' + token } : {}), ...headers },
  body: body ? JSON.stringify(body) : undefined
});
const json = async (pfad, opt) => { const r = await anfrage(pfad, opt); return { status: r.status, d: await r.json().catch(() => null), r }; };
const standJetzt = async t => { let st = 0, d; do { d = (await json('/api/sync?seit=' + st, { token: t })).d; st = d.stand; } while (d.mehr); return st; };
const login = async (geraet = 'Test') => (await json('/api/login', { body: { passwort: PASSWORT, geraet } })).d.token;

test('Startseite und CORS', async () => {
  const r = await fetch(W.url + '/', { headers: { Origin: ORIGIN } });
  assert.equal(r.status, 200);
  const o = await fetch(W.url + '/api/sync', { method: 'OPTIONS', headers: { Origin: ORIGIN, 'Access-Control-Request-Headers': 'authorization,content-type,x-klaudi-token' } });
  assert.equal(o.headers.get('access-control-allow-origin'), ORIGIN);
  assert.match(o.headers.get('access-control-allow-headers'), /x-klaudi-token/);
  const fremd = await fetch(W.url + '/', { headers: { Origin: 'https://boese.example' } });
  assert.notEqual(fremd.headers.get('access-control-allow-origin'), 'https://boese.example');
});

test('Anmeldung: falsches Passwort, richtiges Passwort, geschützte Pfade', async () => {
  let x = await json('/api/login', { body: { passwort: 'falsch' }, headers: { 'CF-Connecting-IP': '10.0.0.1' } });
  assert.equal(x.status, 401); assert.equal(x.d.fehler, 'Passwort falsch.');
  x = await json('/api/status');
  assert.equal(x.status, 401); assert.equal(x.d.abgemeldet, true);
  x = await json('/api/status', { token: 'erfunden' });
  assert.equal(x.status, 401);
  x = await json('/api/login', { body: { passwort: PASSWORT, geraet: 'iPhone' } });
  assert.equal(x.status, 200); assert.equal(x.d.token.length, 64); assert.equal(x.d.claude, true); assert.equal(x.d.whatsapp, true);
  const tk = x.d.token;
  x = await json('/api/status', { token: tk });
  assert.equal((await json('/api/stimme', { token: tk, body: { text: 'Hallo' } })).status, 501, 'ohne KUGEL_API_KEY: nicht eingerichtet');
  assert.equal(x.status, 200); assert.equal(x.d.version, 9); assert.equal(x.d.kosten, true); assert.deepEqual(x.d.ki, { claude: true, openai: false, kimi: false }); assert.equal(x.d.stimme, false); assert.equal(x.d.abschreiben, true);
});

test('Anmeldung: Sperre nach 10 Fehlversuchen je IP', async () => {
  const ip = { 'CF-Connecting-IP': '10.9.9.9' };
  for (let i = 0; i < 10; i++) assert.equal((await json('/api/login', { body: { passwort: 'x' + i }, headers: ip })).status, 401);
  const x = await json('/api/login', { body: { passwort: PASSWORT }, headers: ip });
  assert.equal(x.status, 429);
  // andere IP ist nicht betroffen
  assert.equal((await json('/api/login', { body: { passwort: PASSWORT }, headers: { 'CF-Connecting-IP': '10.9.9.8' } })).status, 200);
});

test('Abmelden macht den Sitzungsschlüssel ungültig', async () => {
  const t = await login();
  assert.equal((await json('/api/status', { token: t })).status, 200);
  assert.equal((await json('/api/logout', { token: t, body: {} })).status, 200);
  assert.equal((await json('/api/status', { token: t })).status, 401);
});

test('Sync: zwei Geräte, letzte Änderung gewinnt, eigene Änderungen kommen nicht zurück', async () => {
  const a = await login('A'), b = await login('B');
  const start = (await json('/api/sync?seit=0', { token: b })).d;
  const stand0 = start.stand;
  let x = await json('/api/sync', { token: a, body: { aenderungen: [{ s: 'projekte', id: 'p1', t: 1000, obj: { id: 'p1', name: 'Eins' } }, { s: 'kontakte', id: 'k1', t: 1000, obj: { id: 'k1', name: 'K' } }, { s: 'boese', id: 'x', t: 1, obj: {} }] } });
  assert.equal(x.d.uebernommen, 2); assert.deepEqual(x.d.abgelehnt, []);
  // A bekommt eigene Änderungen nicht zurück, B schon
  const beiA = (await json('/api/sync?seit=' + stand0, { token: a })).d;
  assert.equal(beiA.aenderungen.length, 0); assert.ok(beiA.stand > stand0);
  const beiB = (await json('/api/sync?seit=' + stand0, { token: b })).d;
  assert.deepEqual(beiB.aenderungen.map(e => e.id).sort(), ['k1', 'p1']);
  assert.equal(beiB.mehr, false); assert.ok(beiB.db);
  // ältere Fassung wird abgelehnt, Server schickt seine aktuelle zurück
  x = await json('/api/sync', { token: b, body: { aenderungen: [{ s: 'projekte', id: 'p1', t: 900, obj: { id: 'p1', name: 'Alt' } }] } });
  assert.equal(x.d.uebernommen, 0); assert.equal(x.d.abgelehnt[0].obj.name, 'Eins');
  // neuere Fassung gewinnt
  x = await json('/api/sync', { token: b, body: { aenderungen: [{ s: 'projekte', id: 'p1', t: 2000, obj: { id: 'p1', name: 'Zwei' } }] } });
  assert.equal(x.d.uebernommen, 1);
  const n = (await json('/api/sync?seit=' + beiA.stand, { token: a })).d;
  assert.equal(n.aenderungen.length, 1); assert.equal(n.aenderungen[0].obj.name, 'Zwei');
  // Löschen
  await json('/api/sync', { token: a, body: { aenderungen: [{ s: 'kontakte', id: 'k1', t: 3000, geloescht: true, obj: null }] } });
  const l = (await json('/api/sync?seit=' + beiB.stand, { token: b })).d;
  const k = l.aenderungen.find(e => e.id === 'k1');
  assert.equal(k.geloescht, true); assert.equal(k.obj, null);
});

test('Sync: große Einträge (Fotos) werden gestückelt und vollständig geliefert', async () => {
  const a = await login('A'), b = await login('B');
  const stand0 = (await json('/api/sync?seit=0', { token: b })).d;
  let stand = stand0.stand; while ((await json('/api/sync?seit=' + stand, { token: b })).d.mehr) stand = (await json('/api/sync?seit=' + stand, { token: b })).d.stand;
  const foto = 'data:image/jpeg;base64,' + 'A'.repeat(1_700_000);
  const x = await json('/api/sync', { token: a, body: { aenderungen: [{ s: 'eingang', id: 'e_foto', t: Date.now(), obj: { id: 'e_foto', fotos: [foto, foto] } }] } });
  assert.equal(x.d.uebernommen, 1);
  const d = (await json('/api/sync?seit=' + stand, { token: b })).d;
  const e = d.aenderungen.find(z => z.id === 'e_foto');
  assert.equal(e.obj.fotos.length, 2); assert.equal(e.obj.fotos[1], foto);
  // Überschreiben mit kleinem Inhalt entfernt die Stücke
  await json('/api/sync', { token: a, body: { aenderungen: [{ s: 'eingang', id: 'e_foto', t: Date.now() + 1, obj: { id: 'e_foto', fotos: [] } }] } });
  const d2 = (await json('/api/sync?seit=' + d.stand, { token: b })).d;
  assert.deepEqual(d2.aenderungen.find(z => z.id === 'e_foto').obj.fotos, []);
});

test('Sync: seitenweises Abholen liefert alles lückenlos', async () => {
  const a = await login('A'), b = await login('B');
  let stand = 0, mehr = true;
  while (mehr) { const d = (await json('/api/sync?seit=' + stand, { token: b })).d; stand = d.stand; mehr = d.mehr; }
  const viele = Array.from({ length: 450 }, (_, i) => ({ s: 'aufgaben', id: 'a' + i, t: 5000, obj: { id: 'a' + i, text: 'Aufgabe ' + i } }));
  assert.equal((await json('/api/sync', { token: a, body: { aenderungen: viele } })).d.uebernommen, 450);
  const ids = new Set(); let seiten = 0; mehr = true;
  while (mehr) { const d = (await json('/api/sync?seit=' + stand, { token: b })).d; d.aenderungen.forEach(e => ids.add(e.id)); stand = d.stand; mehr = d.mehr; seiten++; }
  assert.equal(ids.size, 450); assert.ok(seiten >= 3);
});

test('Claude-Weiterleitung: Schlüssel kommt vom Server, nur Messages-API erlaubt', async () => {
  const t = await login();
  A.claudeAntwort = () => 'hallo';
  const r = await anfrage('/claude/v1/messages', { headers: { 'x-klaudi-token': t, Authorization: 'Bearer ueber-server', 'anthropic-version': '2026-10-21', 'anthropic-beta': 'server-side-fallback-2026-07-01' }, body: { model: 'claude-opus-5-5', max_tokens: 10, messages: [{ role: 'user', content: 'hi' }] } });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('access-control-allow-origin'), ORIGIN);
  const d = await r.json(); assert.equal(d.content[0].text, 'hallo');
  const up = A.claude.at(-1);
  assert.equal(up.headers['x-api-key'], ANTHROPIC_KEY);
  assert.equal(up.headers['anthropic-beta'], 'server-side-fallback-2026-07-01');
  assert.equal(up.headers['anthropic-version'], '2026-10-21');
  assert.equal(up.headers.authorization, undefined, 'Platzhalter-Authorization wird nicht weitergereicht');
  assert.equal(up.body.model, 'claude-opus-5-5');
  assert.equal((await anfrage('/claude/v1/models', { token: t, body: {} })).status, 404);
  assert.equal((await anfrage('/claude/v1/messages', { body: {} })).status, 401);
});

test('WhatsApp: Webhook prüft Signatur und legt Nachricht als Eingang ab (auch doppelt zugestellt nur einmal)', async () => {
  const t = await login();
  let stand = 0, mehr = true;
  while (mehr) { const d = (await json('/api/sync?seit=' + stand, { token: t })).d; stand = d.stand; mehr = d.mehr; }
  assert.equal((await fetch(W.url + `/webhook?hub.mode=subscribe&hub.verify_token=${VERIFY_TOKEN}&hub.challenge=42`)).status, 200);
  assert.equal((await fetch(W.url + '/webhook?hub.mode=subscribe&hub.verify_token=falsch&hub.challenge=42')).status, 403);
  const body = waNachricht({ id: 'wamid.1', von: '491701234567', name: 'Erika', text: 'Kabel liegt' });
  assert.equal((await fetch(W.url + '/webhook', { method: 'POST', body, headers: { 'x-hub-signature-256': 'sha256=00' } })).status, 401);
  for (let i = 0; i < 2; i++) assert.equal((await fetch(W.url + '/webhook', { method: 'POST', body, headers: { 'x-hub-signature-256': signatur(body) } })).status, 200);
  const d = (await json('/api/sync?seit=' + stand, { token: t })).d;
  const e = d.aenderungen.filter(z => z.id === 'wa_wamid.1');
  assert.equal(e.length, 1);
  assert.equal(e[0].obj.text, 'Kabel liegt'); assert.equal(e[0].obj.tel, '+491701234567'); assert.equal(e[0].obj.roh, true);
  // Bildnachricht: Foto wird geladen
  const bild = waNachricht({ id: 'wamid.2', von: '491701234567', name: 'Erika', text: 'Foto', bild: true });
  await fetch(W.url + '/webhook', { method: 'POST', body: bild, headers: { 'x-hub-signature-256': signatur(bild) } });
  const d2 = (await json('/api/sync?seit=' + d.stand, { token: t })).d;
  const f = d2.aenderungen.find(z => z.id === 'wa_wamid.2');
  assert.match(f.obj.fotos[0], /^data:image\/jpeg;base64,/);
  assert.ok(f.obj.fotos[0].length > 1_000_000);
});

test('WhatsApp: nur ein Gerät übernimmt eine Nachricht', async () => {
  const a = await login('A'), b = await login('B');
  assert.equal((await json('/api/nehmen', { token: a, body: { id: 'wa_x' } })).d.ok, true);
  assert.equal((await json('/api/nehmen', { token: b, body: { id: 'wa_x' } })).d.ok, false);
  assert.equal((await json('/api/nehmen', { token: a, body: { id: 'wa_x' } })).d.ok, true);
});

test('WhatsApp senden über die Cloud API', async () => {
  const t = await login();
  const x = await json('/api/senden', { token: t, body: { an: '0170 1234567', text: 'Passt.' } });
  assert.equal(x.status, 200); assert.ok(x.d.id);
  const g = A.graph.at(-1);
  assert.equal(g.url, '/v23.0/555/messages');
  assert.equal(g.headers.authorization, 'Bearer wa-token');
  assert.deepEqual(JSON.parse(g.body).to, '491701234567');
  assert.equal((await json('/api/senden', { token: t, body: { an: '', text: '' } })).status, 400);
});

test('Kalender-Abo: geheimer Link, Termine mit Erinnerung, Abendfrage, gelöschte fehlen', async () => {
  const t = await login();
  const jetzt = Date.now(), morgen = new Date(jetzt + 86400000).toISOString().slice(0, 10);
  await json('/api/sync', { token: t, body: { aenderungen: [
    { s: 'projekte', id: 'pk1', t: jetzt, obj: { id: 'pk1', name: 'Haus Lind', adresse: 'Lindenweg 3, München' } },
    { s: 'termine', id: 'tk1', t: jetzt, obj: { id: 'tk1', projektId: 'pk1', titel: 'Abnahme Estrich, Teil 2', datum: morgen, uhrzeit: '23:30', dauerMin: 90, erinnerungMin: 60, notiz: 'Zeile1\nZeile2' } },
    { s: 'termine', id: 'tk2', t: jetzt, obj: { id: 'tk2', titel: 'Ganztägig', datum: morgen, uhrzeit: '' } },
    { s: 'termine', id: 'tk3', t: jetzt, geloescht: true, obj: null },
    { s: 'einstellungen', id: 'profil', t: jetzt, obj: { id: 'profil', name: 'Test', abendfrage: { an: true, uhrzeit: '18:30', seit: '2026-11-01' } } }
  ] } });
  // ohne Anmeldung kein Link
  assert.equal((await json('/api/kalender')).status, 401);
  const { d } = await json('/api/kalender', { token: t });
  assert.match(d.url, /\/kalender\/[0-9a-f]{48}\.ics$/);
  // gleicher Link bei erneutem Abruf
  assert.equal((await json('/api/kalender', { token: t })).d.url, d.url);
  const pfad = new URL(d.url).pathname;
  const r = await fetch(W.url + pfad);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /text\/calendar/);
  const ics = await r.text();
  const f = ics.replace(/\r\n /g, '');
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n') && ics.endsWith('END:VCALENDAR\r\n'));
  assert.ok(ics.split('\r\n').every(z => z.length <= 75), 'Zeilen gefaltet');
  const tag = morgen.replace(/-/g, '');
  assert.match(f, new RegExp(`DTSTART;TZID=Europe/Berlin:${tag}T233000`));
  // 23:30 + 90 Min. geht in den nächsten Tag
  const ueber = new Date(Date.UTC(+morgen.slice(0, 4), +morgen.slice(5, 7) - 1, +morgen.slice(8, 10) + 1)).toISOString().slice(0, 10).replace(/-/g, '');
  assert.match(f, new RegExp(`DTEND;TZID=Europe/Berlin:${ueber}T010000`));
  assert.match(f, /SUMMARY:Haus Lind · Abnahme Estrich\\, Teil 2/);
  assert.match(f, /DESCRIPTION:Zeile1\\nZeile2/);
  assert.match(f, /LOCATION:Lindenweg 3\\, München/);
  assert.match(f, /TRIGGER:-PT60M/);
  assert.match(f, new RegExp(`DTSTART;VALUE=DATE:${tag}`));
  assert.ok(!f.includes('tk3@klaudi'));
  assert.match(f, /UID:abendfrage@klaudi[\s\S]*DTSTART;TZID=Europe\/Berlin:20261101T183000[\s\S]*RRULE:FREQ=DAILY/);
  assert.match(f, /BEGIN:VTIMEZONE/);
  // falscher Schlüssel
  assert.equal((await fetch(W.url + '/kalender/' + 'a'.repeat(48) + '.ics')).status, 404);
  // neuer Link macht den alten ungültig
  const neu = (await json('/api/kalender', { token: t, body: { neu: true } })).d.url;
  assert.notEqual(neu, d.url);
  assert.equal((await fetch(W.url + pfad)).status, 404);
  assert.equal((await fetch(W.url + new URL(neu).pathname)).status, 200);
  // Abendfrage aus: kein Serientermin mehr
  await json('/api/sync', { token: t, body: { aenderungen: [{ s: 'einstellungen', id: 'profil', t: jetzt + 1, obj: { id: 'profil', abendfrage: { an: false, uhrzeit: '18:30' } } }] } });
  assert.ok(!(await (await fetch(W.url + new URL(neu).pathname)).text()).includes('abendfrage@klaudi'));
});

test('WhatsApp-Sprachnachricht wird abgeschrieben', async () => {
  const t = await login();
  const stand = await standJetzt(t);
  const n = A.stt.length;
  const body = JSON.stringify({ entry: [{ changes: [{ value: { contacts: [{ wa_id: '491701234567', profile: { name: 'Erika' } }],
    messages: [{ id: 'wamid.audio1', from: '491701234567', timestamp: String(Math.floor(Date.now() / 1000)), type: 'audio', audio: { id: 'media7', mime_type: 'audio/ogg' } }] } }] }] });
  assert.equal((await fetch(W.url + '/webhook', { method: 'POST', body, headers: { 'x-hub-signature-256': signatur(body) } })).status, 200);
  assert.equal(A.stt.length, n + 1);
  assert.equal(A.stt.at(-1).modell, '@cf/openai/whisper-large-v3-turbo');
  assert.equal(A.stt.at(-1).language, 'de');
  assert.ok(A.stt.at(-1).audio.length > 1_000_000, 'Audio als base64');
  const e = (await json('/api/sync?seit=' + stand, { token: t })).d.aenderungen.find(z => z.id === 'wa_wamid.audio1');
  assert.equal(e.obj.text, '[Sprachnachricht] Hallo, hier ist Berger, bitte zurückrufen.');
  assert.equal(e.obj.sprachnachricht, true);
});

test('Gmail-Eingang: Skript mit geheimem Link, Mails und Mailbox-Aufnahmen landen im Eingang, doppelt nur einmal', async () => {
  const t = await login();
  assert.equal((await json('/api/mailskript')).status, 401);
  const { skript } = (await json('/api/mailskript', { token: t })).d;
  const ziel = skript.match(/const KLAUDI = '([^']+)'/)[1];
  assert.match(ziel, /\/eingang\/mail\/[0-9a-f]{48}$/);
  assert.match(skript, /function einrichten\(\)/); assert.match(skript, /everyMinutes\(5\)/);
  // Skript ist gültiges JavaScript
  new Function(skript.replace(/^const /gm, 'var '));
  const pfad = new URL(ziel).pathname;
  const stand = await standJetzt(t);
  const mail = { id: '18c0abc', von: 'Erika Elektro', email: 'Erika@Example.com', cc: 'chef@example.com', betreff: 'Abnahme Elektro', text: 'Hallo, Abnahme Freitag?', zeit: new Date().toISOString(),
    anhaenge: [{ name: 'foto.jpg', mime: 'image/jpeg', daten: Buffer.from('bild').toString('base64') }, { name: 'rechnung.pdf', mime: 'application/pdf', daten: 'AAAA' }] };
  const n = A.stt.length;
  // FRITZ!Box-Anrufbeantworter: WAV-Anhang, eigene Nummer hinter „für“ darf nicht als Anrufer gelten
  const box = { id: '18c0def', von: 'FRITZ!Box', email: 'box@example.com', betreff: 'Nachricht von Max Muster (0170 7654321) für 089 123456', text: 'Neue Nachricht auf Anrufbeantworter 1.', zeit: new Date().toISOString(),
    anhaenge: [{ name: 'Sprachnachricht.wav', mime: 'application/octet-stream', daten: Buffer.from('RIFF....WAVE').toString('base64') }] };
  const unbekannt = { ...box, id: '18c0ghi', betreff: 'Nachricht von Unbekannt für 089 123456' };
  // Reply-To (Skript v4): Antworten sollen dorthin; gleiche Adresse wie From wird nicht doppelt gemerkt
  const mitAntwortAn = { ...mail, id: '18c0rt1', antwortAn: '"Assistenz" <Assistenz@Example.com>', anhaenge: [] };
  const gleichesAntwortAn = { ...mail, id: '18c0rt2', antwortAn: 'erika@example.com', anhaenge: [] };
  let r = await fetch(W.url + pfad, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nachrichten: [mail, box, unbekannt, mitAntwortAn, gleichesAntwortAn] }) });
  assert.equal(r.status, 200); assert.equal((await r.json()).neu, 5);
  // doppelt geschickt (Skript läuft überlappend): nichts Neues
  r = await fetch(W.url + pfad, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nachrichten: [mail] }) });
  assert.equal((await r.json()).neu, 0);
  assert.equal(A.stt.length, n + 2, 'nur die Mailbox-Aufnahmen werden abgeschrieben');
  const ae = (await json('/api/sync?seit=' + stand, { token: t })).d.aenderungen;
  const m = ae.find(z => z.id === 'gm_18c0abc').obj;
  assert.equal(m.kanal, 'mail'); assert.equal(m.email, 'erika@example.com'); assert.equal(m.roh, true); assert.equal(m.status, 'neu');
  assert.equal(m.text, 'Betreff: Abnahme Elektro\n\nHallo, Abnahme Freitag?');
  assert.equal(m.cc, 'chef@example.com');
  assert.equal(m.antwortAn, undefined);
  assert.equal(ae.find(z => z.id === 'gm_18c0rt1').obj.antwortAn, 'assistenz@example.com');
  assert.equal(ae.find(z => z.id === 'gm_18c0rt2').obj.antwortAn, undefined);
  assert.equal(m.fotos.length, 1); assert.match(m.fotos[0], /^data:image\/jpeg;base64,/);
  const b = ae.find(z => z.id === 'gm_18c0def').obj;
  assert.equal(b.kanal, 'tel'); assert.equal(b.tel, '+491707654321'); assert.equal(b.von, '+491707654321');
  assert.equal(b.text, '[Mailbox] Hallo, hier ist Berger, bitte zurückrufen.');
  const u = ae.find(z => z.id === 'gm_18c0ghi').obj;
  assert.equal(u.tel, ''); assert.equal(u.von, 'Mailbox'); assert.equal(u.kanal, 'tel');
  // selbst gesendet (Skript v3): ausgehend, Kontakt ist der erste Empfänger
  assert.match(skript, /in:sent/); assert.match(skript, /const VERSION = 4/); assert.match(skript, /getReplyTo\(\)/); assert.match(skript, /getAliases/); assert.match(skript, /isDraft/);
  const gesendet = { id: '18c0aus', aus: true, von: 'Test Nutzer', email: 'ich@example.com', an: '"Erika Elektro" <Erika@Example.com>, buero@example.com', betreff: 'Re: Abnahme Elektro', text: 'Freitag 10 Uhr passt.', zeit: new Date().toISOString(), anhaenge: [] };
  r = await fetch(W.url + pfad, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ v: 3, nachrichten: [gesendet] }) });
  assert.equal((await r.json()).neu, 1);
  const g = (await json('/api/sync?seit=' + stand, { token: t })).d.aenderungen.find(z => z.id === 'gm_18c0aus').obj;
  assert.equal(g.richtung, 'aus'); assert.equal(g.kanal, 'mail'); assert.equal(g.email, 'erika@example.com'); assert.equal(g.von, 'Erika Elektro'); assert.equal(g.roh, true);
  assert.equal(g.text, 'Betreff: Re: Abnahme Elektro\n\nFreitag 10 Uhr passt.');
  // falscher Schlüssel; neuer Link macht alten ungültig
  assert.equal((await fetch(W.url + '/eingang/mail/' + 'b'.repeat(48), { method: 'POST', body: '{}' })).status, 404);
  await json('/api/mailskript', { token: t, body: { neu: true } });
  assert.equal((await fetch(W.url + pfad, { method: 'POST', body: JSON.stringify({ nachrichten: [] }) })).status, 404);
});

test('Projektstand im Hintergrund (stündlich): nur Projekte mit neuen zugeordneten Nachrichten, Hand-Aussagen bleiben', async () => {
  const t = await login();
  const jetzt = new Date().toISOString();
  await json('/api/sync', { token: t, body: { aenderungen: [
    { s: 'projekte', id: 'p_st', t: Date.now(), obj: { id: 'p_st', name: 'Stand Haus', status: 'läuft', beteiligte: [], stand: { bis: '2026-01-01T00:00:00Z', zeit: '2026-01-01T00:00:00Z', punkte: [{ id: 'h1', thema: 'Stand Bau', text: 'Dach dicht.', vonHand: true, quellen: [] }] } } },
    { s: 'projekte', id: 'p_ruhig', t: Date.now(), obj: { id: 'p_ruhig', name: 'Ruhig', status: 'läuft', beteiligte: [], stand: { bis: '2099-01-01T00:00:00Z', punkte: [] } } },
    { s: 'eingang', id: 'e_st1', t: Date.now(), obj: { id: 'e_st1', richtung: 'ein', kanal: 'wa', von: 'Bauleiter', projektId: 'p_st', text: 'Estrich ist drin.', zeit: jetzt, status: 'abgelegt' } },
    { s: 'eingang', id: 'e_st2', t: Date.now(), obj: { id: 'e_st2', richtung: 'ein', kanal: 'wa', von: 'X', projektId: 'p_st', text: 'unbestätigt', zeit: jetzt, status: 'vorgelegt' } }] } });
  const vorher = A.claude.length;
  A.claudeAntwort = b => { assert.ok(JSON.stringify(b.output_config).includes('punkte')); return { punkte: [{ thema: 'Stand Bau', text: 'Estrich eingebracht.', quellen: ['e_st1', 'fremd'], von_hand_id: '', widerspruch: false, hinweis: '' }] }; };
  const lauf = async () => { const r = await fetch(W.url + '/__scheduled?cron=23+*+*+*+*'); assert.equal(r.status, 200); };
  await lauf();
  const t2 = await login('Leser');
  const projektObj = async () => { let st = 0, d, alle = []; do { d = (await json('/api/sync?seit=' + st, { token: t2 })).d; alle = alle.concat(d.aenderungen); st = d.stand; } while (d.mehr); return alle.filter(z => z.id === 'p_st').at(-1).obj; };
  let p; const t0 = Date.now();
  do { p = await projektObj(); if (p.stand.punkte.length > 1) break; await new Promise(r => setTimeout(r, 200)); } while (Date.now() - t0 < 8000);
  const neu = A.claude.slice(vorher);
  assert.equal(neu.length, 1, 'nur das Projekt mit Neuem');
  assert.match(JSON.stringify(neu[0].body), /Estrich ist drin/); assert.doesNotMatch(JSON.stringify(neu[0].body), /unbestätigt/);
  assert.equal(neu[0].headers['x-api-key'], ANTHROPIC_KEY);
  assert.deepEqual(p.stand.punkte.map(x => x.text), ['Estrich eingebracht.', 'Dach dicht.']);
  assert.deepEqual(p.stand.punkte[0].quellen, ['e_st1']);
  assert.ok(p.stand.bis >= jetzt.slice(0, 16));
  // zweiter Lauf ohne Neues: kein Aufruf
  await lauf(); await new Promise(r => setTimeout(r, 800));
  assert.equal(A.claude.length, vorher + 1);
  A.claudeAntwort = null;
});

test('Sync: „neu laden“ (voll=1) holt auch die eigenen Einträge des Geräts, normaler Abgleich nicht', async () => {
  const a = await login('iPhone'), b = await login('Mac');
  const t = Date.now();
  await json('/api/sync', { token: a, body: { aenderungen: [
    { s: 'kontakte', id: 'k-voll-1', t, obj: { id: 'k-voll-1', name: 'Erika Elektro' } },
    { s: 'projekte', id: 'p-voll-1', t, obj: { id: 'p-voll-1', name: 'Musterstraße 1' } }] } });
  await json('/api/sync', { token: b, body: { aenderungen: [{ s: 'kontakte', id: 'k-voll-2', t, obj: { id: 'k-voll-2', name: 'Max Maler' } }] } });
  const holen = async (tk, voll) => { const ids = []; let seit = 0, mehr = true; while (mehr) { const d = (await json('/api/sync?seit=' + seit + (voll ? '&voll=1' : ''), { token: tk })).d; ids.push(...d.aenderungen.map(x => x.id)); seit = d.stand; mehr = d.mehr; } return ids; };
  const normal = await holen(a, false), voll = await holen(a, true);
  assert.ok(!normal.includes('k-voll-1') && normal.includes('k-voll-2'), 'normal: nur fremde Änderungen');
  for (const id of ['k-voll-1', 'p-voll-1', 'k-voll-2']) assert.ok(voll.includes(id), 'voll: ' + id);
});
