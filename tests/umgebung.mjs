// Testumgebung: echter Worker (wrangler dev, lokale D1), App als statische Seite, Attrappen für Anthropic und Meta.
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PASSWORT = 'test-passwort-123';
export const ANTHROPIC_KEY = 'sk-ant-server-geheim';
export const APP_SECRET = 'meta-app-secret';
export const VERIFY_TOKEN = 'verify-123';
export const OPENAI_KEY = 'sk-openai-test';

const freierPort = () => new Promise(ok => { const s = http.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });

// Attrappe für api.anthropic.com und graph.facebook.com
export async function attrappe() {
  const port = await freierPort();
  const a = { port, url: `http://127.0.0.1:${port}`, kugel: [], claude: [], graph: [], stt: [], unipile: [], upHooks: [], twilio: [], twNummern: [], upUsers: {}, upChats: {}, upKonto: null, upChatListe: [], upMsgs: {}, sttText: 'Hallo, hier ist Berger, bitte zurückrufen.', claudeAntwort: null, chat: [], chatAntwort: null, chatFehler: null };
  a.server = http.createServer(async (req, res) => {
    let body = ''; for await (const c of req) body += c;
    const send = (status, obj, typ = 'application/json') => { res.writeHead(status, { 'content-type': typ, 'request-id': 'req_test' }); res.end(typeof obj === 'string' || Buffer.isBuffer(obj) ? obj : JSON.stringify(obj)); };
    if (req.url === '/v1/tts/generate') { // KugelAudio
      const b = JSON.parse(body || '{}');
      a.kugel.push({ headers: req.headers, body: b });
      if (req.headers.authorization !== 'Bearer kugel-key') return send(401, { error: 'Invalid API key', error_code: 'UNAUTHORIZED', code: 401 });
      if (a.kugelPleite) return send(402, { error: 'Insufficient credits', error_code: 'INSUFFICIENT_CREDITS', code: 402 });
      res.writeHead(200, { 'content-type': 'audio/pcm', 'x-sample-rate': '24000', 'x-audio-format': 'pcm_s16le' });
      return res.end(Buffer.alloc(4800)); // 0,1 s Stille
    }
    // OpenAI (/v1/…) und Kimi (/moonshot/v1/…): Chat Completions und Modell-Liste
    if (/\/v1\/models$/.test(req.url)) {
      const kimi = req.url.startsWith('/moonshot/');
      if (req.headers.authorization !== 'Bearer ' + (kimi ? 'kimi-key' : OPENAI_KEY)) return send(401, { error: { message: 'Incorrect API key', type: 'invalid_request_error' } });
      return send(200, { object: 'list', data: (kimi ? ['kimi-k3', 'kimi-k2.6', 'moonshot-v1-embedding'] : ['gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6-luna', 'gpt-6.1-terra', 'gpt-realtime-2', 'text-embedding-3-large', 'gpt-5.5-pro']).map(id => ({ id, object: 'model' })) });
    }
    if (/\/v1\/chat\/completions$/.test(req.url)) {
      const b = JSON.parse(body || '{}'), kimi = req.url.startsWith('/moonshot/');
      a.chat.push({ url: req.url, headers: req.headers, body: b, anbieter: kimi ? 'kimi' : 'openai' });
      if (req.headers.authorization !== 'Bearer ' + (kimi ? 'kimi-key' : OPENAI_KEY)) return send(401, { error: { message: 'Incorrect API key', type: 'invalid_request_error' } });
      const f = a.chatFehler?.(b); if (f) return send(f[0], f[1]);
      // a.chatPause: Antwort verzögern, a.chatMax: wie viele Anfragen höchstens gleichzeitig liefen
      if (a.chatPause) { a.chatLaeuft = (a.chatLaeuft || 0) + 1; a.chatMax = Math.max(a.chatMax || 0, a.chatLaeuft); await new Promise(r => setTimeout(r, a.chatPause)); a.chatLaeuft--; }
      const inhalt = a.chatAntwort ? a.chatAntwort(b) : { ok: true };
      return send(200, { id: 'chatcmpl-test', object: 'chat.completion', model: b.model, choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: typeof inhalt === 'string' ? inhalt : JSON.stringify(inhalt) } }],
        usage: a.chatUsage || { prompt_tokens: 1000, completion_tokens: 200, total_tokens: 1200, prompt_tokens_details: { cached_tokens: 400 } } });
    }
    if (req.url.startsWith('/v1/messages')) {
      const b = JSON.parse(body || '{}');
      a.claude.push({ url: req.url, headers: req.headers, body: b });
      if (a.claudePause) { a.claudeLaeuft = (a.claudeLaeuft || 0) + 1; a.claudeMax = Math.max(a.claudeMax || 0, a.claudeLaeuft); await new Promise(r => setTimeout(r, a.claudePause)); a.claudeLaeuft--; }
      const inhalt = a.claudeAntwort ? a.claudeAntwort(b) : { ok: true };
      return send(200, { id: 'msg_test', type: 'message', role: 'assistant', model: b.model, stop_reason: 'end_turn', content: [{ type: 'text', text: typeof inhalt === 'string' ? inhalt : JSON.stringify(inhalt) }], usage: a.claudeUsage || { input_tokens: 1, output_tokens: 1 } });
    }
    if (req.url.startsWith('/v2/')) { // Unipile API v2
      a.unipile.push({ url: req.url, method: req.method, headers: req.headers, body });
      if (req.headers['x-api-key'] !== 'unipile-key') return send(401, { title: 'Unauthorized' });
      const u = req.url.replace(/\/$/, '');
      // a.upAccountKey: Key ist ein Account API Key → Webhooks verboten (wie Unipile v2)
      if (a.upAccountKey && u === '/v2/webhooks/endpoints') return send(403, { status: 403, type: 'errors/insufficient_permissions', title: 'Forbidden' });
      if (u === '/v2/webhooks/endpoints' && req.method === 'GET') return send(200, { object: 'WebhookEndpointList', items: a.upHooks.map(({ secret, ...h }) => h) });
      if (/^\/v2\/webhooks\/endpoints\/[^/]+$/.test(u) && req.method === 'DELETE') { const id = decodeURIComponent(u.split('/').pop()); a.upHooks = a.upHooks.filter(h => h.id !== id); return send(200, { object: 'WebhookEndpointDeleted', id }); }
      if (u === '/v2/webhooks/endpoints' && req.method === 'POST') { const h = { object: 'WebhookEndpoint', id: 'we_' + (a.upHooks.length + 1), secret: 'whsec-test-geheim', enabled: true, ...JSON.parse(body) }; a.upHooks.push(h); return send(200, h); }
      // a.upKonto: Antwort für GET /accounts/{id} ([status, body]), a.upChatListe / a.upMsgs[chat]: Nachholen
      if (/^\/v2\/accounts\/[^/?]+$/.test(u) && req.method === 'GET') { const [st, b] = a.upKonto || [200, { object: 'Account', type: 'WHATSAPP', sources: [{ status: 'OK' }] }]; return send(st, b); }
      if (/^\/v2\/acc_[^/]+\/chats\?/.test(u) && req.method === 'GET') return send(200, { object: 'ChatList', items: a.upChatListe || [] });
      if (/^\/v2\/acc_[^/]+\/chats\/[^/]+\/messages\?/.test(u) && req.method === 'GET') return send(200, { object: 'MessageList', items: (a.upMsgs || {})[decodeURIComponent(u.split('/chats/')[1].split('/')[0])] || [] });
      if (/\/attachments\/att_audio$/.test(u)) return send(200, crypto.randomBytes(40 * 1024), 'audio/ogg');
      if (/\/attachments\/att_img$/.test(u)) return send(200, crypto.randomBytes(20 * 1024), 'image/jpeg');
      if (/^\/v2\/acc_[^/]+\/users\/[^/]+$/.test(u) && a.upUsers[decodeURIComponent(u.split('/').pop())]) return send(200, a.upUsers[decodeURIComponent(u.split('/').pop())]);
      if (/^\/v2\/acc_[^/]+\/chats\/[^/]+$/.test(u) && req.method === 'GET') { const c = a.upChats[decodeURIComponent(u.split('/').pop())]; return c ? send(200, c) : send(404, { status: 404 }); }
      if (/^\/v2\/acc_[^/]+\/users\/[^/]+$/.test(u)) return send(200, { object: 'User', id: decodeURIComponent(u.split('/').pop()), display_name: 'Lid Nutzer', public_identifier: '+49 151 2345678' });
      if (/^\/v2\/acc_[^/]+\/chats\/[^/]+\/messages\/send$/.test(u)) return send(200, { object: 'MessageSent', message_id: 'um1' });
      if (/^\/v2\/acc_[^/]+\/chats\/send$/.test(u)) return send(200, { object: 'ChatStarted', chat_id: 'chat_neu', message_id: ['um2'] });
      return send(404, { title: 'unbekannt' });
    }
    if (req.url.startsWith('/2010-04-01/')) { // Twilio-Aufnahme
      a.twilio.push({ url: req.url, headers: req.headers });
      if (req.headers.authorization !== 'Basic ' + Buffer.from('AC123:twilio-token').toString('base64')) return send(401, { message: 'auth' });
      if (req.url === '/2010-04-01/Accounts/AC123/IncomingPhoneNumbers.json') return send(200, { incoming_phone_numbers: a.twNummern });
      if (req.url.startsWith('/2010-04-01/Accounts/AC123/Usage/Records.json')) return a.twUsage ? send(200, { usage_records: a.twUsage }) : send(500, { message: 'kaputt' });
      const pn = req.url.match(/^\/2010-04-01\/Accounts\/AC123\/IncomingPhoneNumbers\/(PN\w+)\.json$/);
      if (pn && req.method === 'POST') { const n = a.twNummern.find(x => x.sid === pn[1]); if (!n) return send(404, {}); const f = new URLSearchParams(body); n.voice_url = f.get('VoiceUrl'); n.voice_method = f.get('VoiceMethod'); return send(200, n); }
      return send(200, crypto.randomBytes(30 * 1024), 'audio/mpeg');
    }
    if (req.url === '/stt') { const b = JSON.parse(body || '{}'); a.stt.push(b); return send(200, { text: a.sttText }); }
    a.graph.push({ url: req.url, method: req.method, headers: req.headers, body });
    if (req.url.endsWith('/messages')) return send(200, { messages: [{ id: 'wamid.raus' + a.graph.length }] });
    if (req.url.endsWith('/bild.jpg')) return send(200, crypto.randomBytes(900 * 1024), 'image/jpeg');
    if (/\/v23\.0\/media/.test(req.url)) return send(200, { url: a.url + '/bild.jpg', mime_type: 'image/jpeg', file_size: 900 * 1024 });
    send(404, { error: { message: 'unbekannt' } });
  });
  await new Promise(ok => a.server.listen(port, '127.0.0.1', ok));
  a.stop = () => new Promise(ok => a.server.close(ok));
  return a;
}

// Worker lokal starten. vars werden als --var übergeben.
export async function worker(vars = {}) {
  const port = await freierPort();
  const persist = fs.mkdtempSync(path.join(os.tmpdir(), 'klaudi-d1-'));
  const args = ['wrangler', 'dev', '--local', '--port', String(port), '--ip', '127.0.0.1', '--persist-to', persist, '--show-interactive-dev-session=false', '--log-level', process.env.WLOG || 'warn', '--test-scheduled',
    ...Object.entries({ LANGSAM: '0', VORAB: '0', ...vars }).flatMap(([k, v]) => ['--var', `${k}:${v}`])];
  const kind = spawn('npx', args, { cwd: path.join(WURZEL, 'server'), env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  let log = '';
  kind.stdout.on('data', d => log += d); kind.stderr.on('data', d => log += d);
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 120; i++) {
    const ok = await fetch(url + '/').then(r => r.ok).catch(() => false);
    if (ok) break;
    if (kind.exitCode !== null) throw new Error('Worker beendet:\n' + log);
    await new Promise(r => setTimeout(r, 500));
    if (i === 119) throw new Error('Worker startet nicht:\n' + log);
  }
  return { url, port, log: () => log, stop: async () => { try { process.kill(-kind.pid, 'SIGTERM'); } catch {} await new Promise(r => kind.exitCode !== null ? r() : kind.once('exit', r)); kind.stdout.destroy(); kind.stderr.destroy(); fs.rmSync(persist, { recursive: true, force: true }); } };
}

// App als statische Seite ausliefern (wie GitHub Pages). config.js kann überschrieben werden.
export async function appServer({ server = '' } = {}) {
  const port = await freierPort();
  const typen = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };
  const s = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    // Testserver statt echter Adresse; ohne server: rein lokal
    if (p === '/js/config.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(`export const SERVER = ${JSON.stringify(server)};`); }
    const datei = path.join(WURZEL, p);
    if (!datei.startsWith(WURZEL) || !fs.existsSync(datei) || fs.statSync(datei).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': typen[path.extname(datei)] || 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(datei).pipe(res);
  });
  await new Promise(ok => s.listen(port, '127.0.0.1', ok));
  return { url: `http://localhost:${port}`, stop: () => new Promise(ok => s.close(ok)) };
}

export function signatur(body, secret = APP_SECRET) {
  return 'sha256=' + crypto.createHmac('sha256', secret).update(body).digest('hex');
}

export function waNachricht({ id, von, name, text, bild }) {
  return JSON.stringify({ entry: [{ changes: [{ value: {
    contacts: [{ wa_id: von, profile: { name } }],
    messages: [bild ? { id, from: von, timestamp: String(Math.floor(Date.now() / 1000)), type: 'image', image: { id: 'media1', caption: text } }
      : { id, from: von, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: text } }]
  } }] }] });
}

// Synthetisches Startpaket (keine echten Daten)
export function startpaket() {
  const p = {
    einstellungen: { name: 'Test Nutzer', rolle: 'planer', signatur: 'Viele Grüße Test' },
    projekte: [{ id: 'p_a', name: 'Testhaus Alpha', adresse: 'Musterweg 1', status: 'Ausführung', beteiligte: [{ kontaktId: 'k_1', rolle: 'Elektro' }], regeln: 'Immer per Sie.' },
      { id: 'p_b', name: 'Testhaus Beta', adresse: 'Musterweg 2', status: 'Planung', beteiligte: [] }],
    kontakte: [{ id: 'k_1', name: 'Erika Elektro', firma: 'Elektro Test GmbH', rolle: 'Elektro', tel: '0170 1234567', email: 'erika@example.com' }],
    termine: [{ id: 't_1', projektId: 'p_a', titel: 'Abnahme Elektro', datum: new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10), uhrzeit: '10:00', dauerMin: 60 }]
  };
  return Buffer.from(JSON.stringify(p), 'utf8').toString('base64');
}
