// klaudi-Server (Cloudflare Worker + D1-Datenbank)
// 1. Anmeldung mit Passwort → eigener Sitzungsschlüssel je Gerät
// 2. Sync: Projekte, Kontakte, Eingang, Termine, Aufgaben und Einstellungen liegen hier und auf jedem Gerät
// 3. Claude: Anfragen laufen über den Server, der API-Schlüssel liegt nur hier
// 4. WhatsApp Business Cloud API: Webhook legt Nachrichten direkt als Eingang ab, Antworten gehen über /api/senden
//
// Secrets (werden vom GitHub-Workflow gesetzt):
//   APP_PASSWORT       Passwort für die Anmeldung in der App
//   ANTHROPIC_API_KEY  Anthropic-Schlüssel
//   optional weitere KI: OPENAI_API_KEY (ChatGPT), MOONSHOT_API_KEY (Kimi). Fehlt ein Schlüssel, ist der Anbieter in der App ausgegraut.
//   optional für WhatsApp: WA_TOKEN, WA_PHONE_ID, APP_SECRET, VERIFY_TOKEN
//   optional WhatsApp über Unipile (API v2): UNIPILE_KEY (API-Key), UNIPILE_ACCOUNT_ID (acc_…), optional UNIPILE_DSN (Basis, Standard https://api.unipile.com/v2)
//   optional Mailbox über Twilio: TWILIO_SID, TWILIO_TOKEN
//   optional Vorlese-Stimme über KugelAudio (EU): KUGEL_API_KEY; Variablen KUGEL_STIMME (Voice-ID), KUGEL_MODELL
// Variablen (wrangler.toml): GRAPH_VERSION, APP_ORIGIN. Bindung: DB (D1)
// VORAB=0 schaltet das Auswerten auf dem Server ab (Tests, die nur die App-Auswertung prüfen)
// Nur für Tests: ANTHROPIC_URL, OPENAI_URL, MOONSHOT_URL, GRAPH_URL (Ziel-Adressen), LANGSAM=0

import { STAND_SCHEMA, standAnfrage, standAnwenden, standEintraege } from '../../js/stand.js';
import { ANBIETER, anbieterVon, modellFuer, zuChat, ausChat, chatModelle, jsonAus, STANDARD_MODELL } from '../../js/anbieter.js';
import { ordnenAnfrage, ordnenNachbereiten } from '../../js/ordnen.js';
import { regelZuordnung, istGesperrt, adressenVon, projekteImText, istAktiv } from '../../js/rechnen.js';

const TAG = 24 * 60 * 60 * 1000;
const SITZUNG_TAGE = 400;
const MAX_BILD = 4 * 1024 * 1024;
const MAX_AUDIO = 20 * 1024 * 1024;        // Sprachnachricht / Mailbox-Aufnahme
const STT_MODELL = '@cf/openai/whisper-large-v3-turbo';
const TEIL = 500 * 1024;             // große Einträge (Fotos) werden in Stücke dieser Länge geteilt
const SEITE_ZEILEN = 200;            // pro Abruf höchstens so viele Einträge …
const SEITE_BYTES = 6 * 1024 * 1024; // … oder ungefähr so viele Bytes
const SAMMLUNGEN = new Set(['projekte', 'kontakte', 'eingang', 'termine', 'aufgaben', 'einstellungen']);

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS daten (s TEXT NOT NULL, id TEXT NOT NULL, t INTEGER NOT NULL, st INTEGER NOT NULL, geloescht INTEGER NOT NULL DEFAULT 0, obj TEXT, teile INTEGER NOT NULL DEFAULT 0, von TEXT, PRIMARY KEY (s, id))`,
  `CREATE UNIQUE INDEX IF NOT EXISTS daten_st ON daten(st)`,
  `CREATE TABLE IF NOT EXISTS teile (s TEXT NOT NULL, id TEXT NOT NULL, nr INTEGER NOT NULL, inhalt TEXT NOT NULL, PRIMARY KEY (s, id, nr))`,
  `CREATE TABLE IF NOT EXISTS sitzungen (h TEXT PRIMARY KEY, geraet TEXT, seit INTEGER, bis INTEGER)`,
  `CREATE TABLE IF NOT EXISTS sperre (ip TEXT PRIMARY KEY, n INTEGER, bis INTEGER)`,
  `CREATE TABLE IF NOT EXISTS nahme (id TEXT PRIMARY KEY, von TEXT, t INTEGER)`,
  `CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`,
  // Verbrauch je Monat, Dienst und Posten (Tokens, Sekunden, Anzahl); bewertet wird in der App (js/kosten.js)
  `CREATE TABLE IF NOT EXISTS verbrauch (monat TEXT NOT NULL, dienst TEXT NOT NULL, art TEXT NOT NULL, menge REAL NOT NULL DEFAULT 0, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (monat, dienst, art))`
];
const schemaFertig = new WeakSet();
async function schema(env) {
  if (schemaFertig.has(env.DB)) return;
  await env.DB.batch(SCHEMA.map(q => env.DB.prepare(q)));
  await env.DB.prepare(`INSERT OR IGNORE INTO meta (k, v) VALUES ('db', ?)`).bind(zufall(8)).run();
  schemaFertig.add(env.DB);
}

export default {
  // Alle 5 Minuten: neue Nachrichten auswerten (Vorlage der KI). Stündlich (:23) zusätzlich den Projektstand fortschreiben.
  async scheduled(ev, env, ctx) {
    ctx.waitUntil((async () => {
      await unipilePflege(env).catch(err => console.log('Unipile-Pflege:', err?.message || err));
      await vorauswerten(env).catch(err => console.log('Vorauswerten:', err?.message || err));
      if (ev.cron === STAND_CRON) await standLauf(env).catch(err => console.log('Stand-Lauf:', err?.message || err));
    })());
  },
  async fetch(req, env, ctx) {
    // Nach neuem Eingang gleich die ersten Nachrichten auswerten; der Rest folgt im 5-Minuten-Lauf
    const gleichAuswerten = () => { if (ctx?.waitUntil) ctx.waitUntil(vorauswerten(env, { max: 2, sperre: false }).catch(err => console.log('Vorauswerten:', err?.message || err))); };
    const url = new URL(req.url);
    const herkunft = req.headers.get('Origin') || '';
    const erlaubt = !env.APP_ORIGIN || herkunft === env.APP_ORIGIN || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(herkunft);
    const cors = {
      'Access-Control-Allow-Origin': erlaubt ? (herkunft || '*') : env.APP_ORIGIN,
      'Access-Control-Allow-Headers': req.headers.get('Access-Control-Request-Headers') || 'Authorization, Content-Type',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Max-Age': '86400',
      'Vary': 'Origin'
    };
    const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', ...cors } });

    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (url.pathname === '/') return new Response('klaudi-Server läuft.', { headers: cors });
    if (!env.DB) return json({ fehler: 'Datenbank fehlt (D1-Bindung DB).' }, 500);
    await schema(env);

    // ---------- WhatsApp-Webhook (Meta) ----------
    if (url.pathname === '/webhook' && req.method === 'GET') {
      if (env.VERIFY_TOKEN && url.searchParams.get('hub.mode') === 'subscribe' && url.searchParams.get('hub.verify_token') === env.VERIFY_TOKEN) {
        return new Response(url.searchParams.get('hub.challenge'));
      }
      return new Response('Verboten', { status: 403 });
    }
    if (url.pathname === '/webhook' && req.method === 'POST') {
      const roh = await req.text();
      if (!(await signaturOk(roh, req.headers.get('x-hub-signature-256'), env.APP_SECRET))) return new Response('Signatur ungültig', { status: 401 });
      const daten = JSON.parse(roh);
      for (const entry of daten.entry || []) for (const ch of entry.changes || []) {
        const v = ch.value || {};
        const namen = Object.fromEntries((v.contacts || []).map(c => [c.wa_id, c.profile?.name]));
        for (const m of v.messages || []) await nachrichtAblegen(env, m, namen[m.from]);
      }
      gleichAuswerten();
      return new Response('ok');
    }

    // ---------- Kalender-Abo (öffentlich, der geheime Schlüssel steht im Link) ----------
    const kal = url.pathname.match(/^\/kalender\/([0-9a-f]{32,64})\.ics$/);
    if (kal && req.method === 'GET') {
      const k = (await env.DB.prepare(`SELECT v FROM meta WHERE k = 'kal'`).first())?.v;
      if (!k || !gleich(kal[1], k)) return new Response('Nicht gefunden', { status: 404 });
      await merke(env, 'kal_zuletzt', Date.now());
      return new Response(await kalenderIcs(env), { headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'no-cache' } });
    }

    // ---------- Gmail-Eingang (Apps-Script im eigenen Gmail schickt neue Mails, geheimer Schlüssel im Pfad) ----------
    const post = url.pathname.match(/^\/eingang\/mail\/([0-9a-f]{32,64})$/);
    if (post && req.method === 'POST') {
      const k = (await env.DB.prepare(`SELECT v FROM meta WHERE k = 'mail'`).first())?.v;
      if (!k) return new Response('Getrennt', { status: 410 });
      if (!gleich(post[1], k)) return new Response('Nicht gefunden', { status: 404 });
      const { nachrichten = [], v = 1 } = await req.json().catch(() => ({}));
      await merke(env, 'mail_zuletzt', JSON.stringify({ t: Date.now(), v: Number(v) || 1 }));
      let neu = 0, bekannt = null;
      for (const n of nachrichten.slice(0, 50)) {
        // Benachrichtigungen/Foren (Gmail-Kategorie, ab Skript v5) nur von bekannten Absendern oder mit Projektbezug
        if (n?.kat && !n.aus) { bekannt ||= await bekannteAbsender(env); if (!mailBehalten(n, bekannt)) continue; }
        if (await mailAblegen(env, n)) neu++;
      }
      if (neu) gleichAuswerten();
      return json({ ok: true, neu });
    }

    // ---------- WhatsApp über Unipile (v2): Webhook, geheimer Schlüssel im Pfad plus Signatur unipile-signature ----------
    const up = url.pathname.match(/^\/unipile\/([0-9a-f]{32,64})$/);
    if (up && req.method === 'POST') {
      const k = (await env.DB.prepare(`SELECT v FROM meta WHERE k = 'unipile'`).first())?.v;
      if (!k || !gleich(up[1], k) || !env.UNIPILE_KEY) return new Response('Nicht gefunden', { status: 404 });
      const roh = await req.text();
      const geheim = (await env.DB.prepare(`SELECT v FROM meta WHERE k = 'unipile_secret'`).first())?.v;
      if (geheim && !(await unipileSignaturOk(roh, req.headers.get('unipile-signature'), geheim))) return new Response('Signatur ungültig', { status: 401 });
      let d = {}; try { d = JSON.parse(roh); } catch {}
      await merke(env, 'unipile_zuletzt', Date.now());
      // Viele Nachrichten auf einmal (z. B. Nachlieferung nach Abo-Pause): Fehler abfangen statt abzustürzen; die KI-Auswertung übernimmt der 5-Minuten-Lauf,
      // was hier verloren geht, holt der Nachhol-Lauf (unipilePflege) über die API.
      try {
        if (d.type === 'message.new' && d.payload && (!env.UNIPILE_ACCOUNT_ID || d.account_id === env.UNIPILE_ACCOUNT_ID)) { await unipileAblegen(env, d.account_id || env.UNIPILE_ACCOUNT_ID, d.payload); await zaehle(env, 'unipile', 'nachricht', 0).catch(() => {}); }
      } catch (err) { console.log('Unipile-Webhook:', err?.message || err); return new Response('Später nochmal', { status: 503, headers: { 'Retry-After': '60' } }); }
      return new Response('ok');
    }

    // ---------- Mailbox über Twilio: Anruf annehmen, Ansage, Aufnahme ----------
    if (url.pathname.startsWith('/twilio/') && req.method === 'POST') {
      if (!env.TWILIO_SID || !env.TWILIO_TOKEN) return new Response('Nicht eingerichtet', { status: 404 });
      const roh = await req.text();
      const p = Object.fromEntries(new URLSearchParams(roh));
      if (!(await twilioSignaturOk(req.url, p, req.headers.get('x-twilio-signature'), env.TWILIO_TOKEN))) return new Response('Signatur ungültig', { status: 403 });
      if (p.AccountSid && p.AccountSid !== env.TWILIO_SID) return new Response('Falsches Konto', { status: 403 });
      const xml = t => new Response('<?xml version="1.0" encoding="UTF-8"?>' + t, { headers: { 'Content-Type': 'text/xml' } });
      const aus = await env.DB.prepare(`SELECT v FROM meta WHERE k = 'twilio_aus'`).first();
      if (aus && url.pathname === '/twilio/anruf') return xml('<Response><Say language="de-DE">Diese Mailbox ist derzeit nicht aktiv. Bitte versuchen Sie es später noch einmal. Auf Wiederhören.</Say><Hangup/></Response>');
      if (aus && url.pathname === '/twilio/aufnahme') return new Response('ok');
      if (url.pathname === '/twilio/anruf') {
        await merke(env, 'twilio_zuletzt', Date.now());
        await zaehle(env, 'twilio', 'anruf', 0);
        const profil = (await lesen(env, 'einstellungen', 'profil'))?.obj || {};
        const ansage = profil.mailboxAnsage || `Guten Tag, Sie sind mit der Mailbox${profil.name ? ' von ' + profil.name : ''} verbunden. Bitte sprechen Sie nach dem Signalton. Ich melde mich zurück.`;
        const von = p.From || '';
        const ziel = `${url.origin}/twilio/aufnahme?von=${encodeURIComponent(von)}`;
        return xml(`<Response><Say language="de-DE">${xmlText(ansage)}</Say><Record maxLength="180" timeout="6" playBeep="true" trim="trim-silence" recordingStatusCallback="${xmlText(ziel)}" recordingStatusCallbackEvent="completed" action="${xmlText(url.origin + '/twilio/ende')}"/></Response>`);
      }
      if (url.pathname === '/twilio/ende') return xml('<Response><Hangup/></Response>');
      if (url.pathname === '/twilio/aufnahme') {
        if (p.RecordingStatus === 'completed' && p.RecordingUrl) { await twilioAblegen(env, p, url.searchParams.get('von') || ''); gleichAuswerten(); }
        return new Response('ok');
      }
      return new Response('Unbekannt', { status: 404 });
    }

    // ---------- Anmeldung ----------
    if (url.pathname === '/api/login' && req.method === 'POST') {
      if (!env.APP_PASSWORT) return json({ fehler: 'Auf dem Server ist kein Passwort hinterlegt.' }, 500);
      const ip = req.headers.get('CF-Connecting-IP') || 'lokal';
      const jetzt = Date.now();
      const sp = await env.DB.prepare('SELECT n, bis FROM sperre WHERE ip = ?').bind(ip).first();
      const n = sp && sp.bis > jetzt ? sp.n : 0;
      if (n >= 10) return json({ fehler: 'Zu viele Fehlversuche. Bitte 15 Minuten warten.' }, 429);
      const { passwort, geraet } = await req.json().catch(() => ({}));
      if (!gleich(String(passwort || ''), env.APP_PASSWORT)) {
        await env.DB.prepare('INSERT OR REPLACE INTO sperre (ip, n, bis) VALUES (?, ?, ?)').bind(ip, n + 1, jetzt + 15 * 60 * 1000).run();
        if (env.LANGSAM !== '0') await new Promise(r => setTimeout(r, 800));
        return json({ fehler: 'Passwort falsch.' }, 401);
      }
      await env.DB.prepare('DELETE FROM sperre WHERE ip = ?').bind(ip).run();
      const token = zufall(32);
      await env.DB.prepare('INSERT INTO sitzungen (h, geraet, seit, bis) VALUES (?, ?, ?, ?)')
        .bind(await hash(token), String(geraet || '').slice(0, 80), jetzt, jetzt + SITZUNG_TAGE * TAG).run();
      return json({ token, claude: !!env.ANTHROPIC_API_KEY, whatsapp: waDa(env) });
    }

    // Ab hier nur mit gültiger Sitzung
    // x-klaudi-token zuerst: das Claude-SDK setzt bei /claude/* selbst einen Authorization-Header
    const token = req.headers.get('x-klaudi-token') || (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '') || '';
    let ich = '';
    if (token && env.APP_TOKEN && gleich(token, env.APP_TOKEN)) ich = 'app-token';
    else if (token) {
      const h = await hash(token);
      const s = await env.DB.prepare('SELECT bis FROM sitzungen WHERE h = ?').bind(h).first();
      if (s && s.bis > Date.now()) ich = h.slice(0, 16);
    }
    if (!ich) return json({ fehler: 'Nicht angemeldet', abgemeldet: true }, 401);

    if (url.pathname === '/api/logout' && req.method === 'POST') {
      await env.DB.prepare('DELETE FROM sitzungen WHERE h = ?').bind(await hash(token)).run();
      return json({ ok: true });
    }

    // ---------- Claude-Weiterleitung (Schlüssel bleibt auf dem Server) ----------
    if (url.pathname.startsWith('/claude/') && req.method === 'POST') {
      if (!env.ANTHROPIC_API_KEY) return json({ type: 'error', error: { type: 'authentication_error', message: 'Auf dem Server ist kein Anthropic-Schlüssel hinterlegt.' } }, 401);
      const pfad = url.pathname.slice('/claude'.length);
      if (!/^\/v1\/messages(\/count_tokens)?$/.test(pfad)) return json({ type: 'error', error: { type: 'not_found_error', message: 'Nicht erlaubt' } }, 404);
      const kopf = new Headers({ 'content-type': 'application/json', 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': req.headers.get('anthropic-version') || '2023-06-01' });
      const beta = req.headers.get('anthropic-beta'); if (beta) kopf.set('anthropic-beta', beta);
      const r = await fetch((env.ANTHROPIC_URL || 'https://api.anthropic.com') + pfad + url.search, { method: 'POST', headers: kopf, body: await req.text() });
      const h = new Headers();
      for (const k of ['content-type', 'request-id', 'retry-after', 'x-should-retry']) if (r.headers.get(k)) h.set(k, r.headers.get(k));
      for (const [k, v] of Object.entries(cors)) h.set(k, v);
      // Verbrauch mitschreiben: nur fertige Antworten (kein Stream), Token-Zählen kostet nichts
      if (r.ok && pfad === '/v1/messages' && /json/.test(r.headers.get('content-type') || '')) {
        const text = await r.text();
        try { await claudeZaehlen(env, JSON.parse(text)); } catch {}
        return new Response(text, { status: r.status, headers: h });
      }
      return new Response(r.body, { status: r.status, headers: h });
    }

    // ---------- Sync: hochladen ----------
    if (url.pathname === '/api/sync' && req.method === 'POST') {
      const { aenderungen = [] } = await req.json().catch(() => ({}));
      const abgelehnt = [];
      let uebernommen = 0;
      for (const a of aenderungen.slice(0, 500)) {
        if (!SAMMLUNGEN.has(a.s) || !a.id || typeof a.id !== 'string') continue;
        const ok = await schreiben(env, { s: a.s, id: a.id, t: Number(a.t) || 0, geloescht: !!a.geloescht, obj: a.geloescht ? null : a.obj }, ich);
        if (ok) uebernommen++;
        else { const v = await lesen(env, a.s, a.id); if (v) abgelehnt.push(v); }
      }
      return json({ uebernommen, abgelehnt });
    }

    // ---------- Sync: abholen (seitenweise, nach laufender Nummer) ----------
    if (url.pathname === '/api/sync' && req.method === 'GET') {
      const seit = Number(url.searchParams.get('seit') || 0);
      // voll=1: Gerät lädt alles neu (z.B. „Dieses Gerät neu laden“) → auch die eigenen Änderungen mitschicken
      const voll = url.searchParams.get('voll') === '1';
      const dbId = (await env.DB.prepare(`SELECT v FROM meta WHERE k = 'db'`).first())?.v;
      const { results = [] } = await env.DB.prepare('SELECT s, id, t, st, geloescht, obj, teile, von FROM daten WHERE st > ? ORDER BY st LIMIT ?').bind(seit, SEITE_ZEILEN).all();
      const aenderungen = [];
      let stand = seit, bytes = 0, mehr = results.length === SEITE_ZEILEN;
      for (const z of results) {
        if (bytes > SEITE_BYTES) { mehr = true; break; }
        stand = z.st;
        if (!voll && z.von === ich) continue; // eigene Änderungen hat das Gerät schon, außer beim vollen Neuladen
        const e = await zeileLesen(env, z);
        bytes += (e.obj ? JSON.stringify(e.obj).length : 0) + 100;
        aenderungen.push(e);
      }
      return json({ aenderungen, stand, mehr, db: dbId });
    }

    // ---------- Eingang übernehmen: nur ein Gerät ordnet eine WhatsApp-Nachricht ein ----------
    if (url.pathname === '/api/nehmen' && req.method === 'POST') {
      const { id } = await req.json().catch(() => ({}));
      if (!id) return json({ fehler: 'id fehlt' }, 400);
      const jetzt = Date.now();
      const r = await env.DB.prepare('INSERT INTO nahme (id, von, t) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET von = excluded.von, t = excluded.t WHERE nahme.von = excluded.von OR nahme.t < ?')
        .bind(String(id), ich, jetzt, jetzt - 10 * 60 * 1000).run();
      return json({ ok: r.meta.changes > 0 });
    }

    // ---------- WhatsApp senden ----------
    if (url.pathname === '/api/senden' && req.method === 'POST') {
      const { an, text, chat } = await req.json().catch(() => ({}));
      const to = nummer(an);
      if ((!to && !chat) || !text) return json({ fehler: 'Empfänger oder Text fehlt' }, 400);
      if (env.UNIPILE_KEY && env.UNIPILE_ACCOUNT_ID && !(await env.DB.prepare(`SELECT v FROM meta WHERE k = 'unipile_aus'`).first())) {
        // Antwort im bestehenden Chat, sonst neuen Chat mit der Nummer beginnen (Nutzer-ID: Nummer@s.whatsapp.net)
        const acc = encodeURIComponent(env.UNIPILE_ACCOUNT_ID);
        const r = chat
          ? await unipile(env, `/${acc}/chats/${encodeURIComponent(chat)}/messages/send`, { method: 'POST', body: JSON.stringify({ text }) })
          : await unipile(env, `/${acc}/chats/send`, { method: 'POST', body: JSON.stringify({ users_ids: to + '@s.whatsapp.net', text }) });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) return json({ fehler: d.detail || d.title || d.message || `Senden über Unipile fehlgeschlagen (${r.status})` }, 502);
        const mid = Array.isArray(d.message_id) ? d.message_id[0] : d.message_id;
        await zaehle(env, 'unipile', 'gesendet', 0);
        return json({ ok: true, id: mid || d.id || '', chat: d.chat_id || chat || '' });
      }
      if (!env.WA_TOKEN || !env.WA_PHONE_ID) return json({ fehler: 'WhatsApp ist auf dem Server noch nicht eingerichtet.' }, 501);
      const r = await fetch(`${env.GRAPH_URL || 'https://graph.facebook.com'}/${env.GRAPH_VERSION || 'v23.0'}/${env.WA_PHONE_ID}/messages`, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + env.WA_TOKEN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'text', text: { preview_url: false, body: text } })
      });
      const antwort = await r.json().catch(() => ({}));
      if (!r.ok) {
        const code = antwort?.error?.code;
        return json({ fehler: code === 131047 ? 'Das 24-Stunden-Fenster ist abgelaufen. Bitte normal über WhatsApp schreiben.' : (antwort?.error?.message || 'Senden fehlgeschlagen'), code }, 502);
      }
      await zaehle(env, 'whatsapp', 'gesendet', 0);
      return json({ ok: true, id: antwort.messages?.[0]?.id });
    }

    // ---------- Kalender-Abo: geheimen Link holen (neu: true erzeugt einen neuen, der alte gilt dann nicht mehr) ----------
    if (url.pathname === '/api/kalender' && (req.method === 'GET' || req.method === 'POST')) {
      const neu = req.method === 'POST' && (await req.json().catch(() => ({}))).neu;
      if (neu) await env.DB.prepare(`DELETE FROM meta WHERE k = 'kal'`).run();
      await env.DB.prepare(`INSERT OR IGNORE INTO meta (k, v) VALUES ('kal', ?)`).bind(zufall(24)).run();
      const k = (await env.DB.prepare(`SELECT v FROM meta WHERE k = 'kal'`).first()).v;
      return json({ url: `${url.origin}/kalender/${k}.ics` });
    }

    // ---------- Gmail verbinden: fertiges Apps-Script mit geheimem Link ----------
    if (url.pathname === '/api/mailskript' && (req.method === 'GET' || req.method === 'POST')) {
      const neu = req.method === 'POST' && (await req.json().catch(() => ({}))).neu;
      if (neu) await env.DB.prepare(`DELETE FROM meta WHERE k = 'mail'`).run();
      await env.DB.prepare(`INSERT OR IGNORE INTO meta (k, v) VALUES ('mail', ?)`).bind(zufall(24)).run();
      const k = (await env.DB.prepare(`SELECT v FROM meta WHERE k = 'mail'`).first()).v;
      return json({ skript: mailSkript(`${url.origin}/eingang/mail/${k}`) });
    }

    // ---------- Unipile einrichten: Webhook-Endpunkt bei Unipile (v2) anlegen, Signatur-Geheimnis merken ----------
    if (url.pathname === '/api/unipile' && req.method === 'POST') {
      if (!env.UNIPILE_KEY || !env.UNIPILE_ACCOUNT_ID) return json({ fehler: 'Unipile ist auf dem Server noch nicht eingerichtet (UNIPILE_KEY, UNIPILE_ACCOUNT_ID).' }, 501);
      await env.DB.prepare(`DELETE FROM meta WHERE k = 'unipile_aus'`).run();
      await env.DB.prepare(`INSERT OR IGNORE INTO meta (k, v) VALUES ('unipile', ?)`).bind(zufall(24)).run();
      const k = (await env.DB.prepare(`SELECT v FROM meta WHERE k = 'unipile'`).first()).v;
      const ziel = `${url.origin}/unipile/${k}`;
      const lr = await unipile(env, '/webhooks/endpoints').catch(() => null);
      if (lr && (lr.status === 401 || lr.status === 403)) return json({ fehler: unipileKeyFehler(lr.status) }, 502);
      const liste = lr?.ok ? await lr.json().catch(() => ({})) : {};
      const alle = Array.isArray(liste) ? liste : (liste.items || liste.data || []);
      const da = alle.find(w => w.url === ziel);
      const geheimDa = (await env.DB.prepare(`SELECT v FROM meta WHERE k = 'unipile_secret'`).first())?.v;
      if (da && (geheimDa || !da.secret)) { if (da.secret) await merkeSecret(env, da.secret); await merke(env, 'unipile_an', 1); return json({ ok: true, neu: false }); }
      const r = await unipile(env, '/webhooks/endpoints/', { method: 'POST', body: JSON.stringify({ url: ziel, trigger_events: ['message.new'], account_ids: [env.UNIPILE_ACCOUNT_ID], description: 'klaudi' }) });
      const w = await r.json().catch(() => ({}));
      if (r.status === 401 || r.status === 403) return json({ fehler: unipileKeyFehler(r.status) }, 502);
      if (!r.ok) return json({ fehler: 'Unipile lehnt den Webhook ab: ' + JSON.stringify(w).slice(0, 300) }, 502);
      if (w.secret) await merkeSecret(env, w.secret);
      await merke(env, 'unipile_an', 1);
      return json({ ok: true, neu: true });
    }

    // Verpasste WhatsApp-Nachrichten nachholen (läuft gedrosselt im 5-Minuten-Lauf)
    if (url.pathname === '/api/unipile/nachholen' && req.method === 'POST') {
      if (!env.UNIPILE_KEY || !env.UNIPILE_ACCOUNT_ID) return json({ fehler: 'Unipile ist auf dem Server nicht eingerichtet.' }, 501);
      const { tage = 14 } = await req.json().catch(() => ({}));
      await merke(env, 'unipile_nachholen', JSON.stringify({ seit: Date.now() - Math.min(Math.max(Number(tage) || 14, 1), 60) * TAG, chats: null, neu: 0 }));
      return json({ ok: true });
    }

    // ---------- Verbindungen: Status aller Anbindungen und Trennen ----------
    if (url.pathname === '/api/verbindungen' && req.method === 'GET') return json(await verbindungen(env, url.origin));

    if (url.pathname === '/api/trennen' && req.method === 'POST') {
      const { art } = await req.json().catch(() => ({}));
      const weg = (...ks) => env.DB.batch(ks.map(k => env.DB.prepare('DELETE FROM meta WHERE k = ?').bind(k)));
      let warnung = '';
      if (art === 'kalender') await weg('kal', 'kal_zuletzt');
      else if (art === 'gmail') await weg('mail', 'mail_zuletzt');
      else if (art === 'unipile') {
        if (env.UNIPILE_KEY) {
          // Webhook-Endpunkte von klaudi bei Unipile löschen; klappt das nicht, nimmt klaudi trotzdem nichts mehr an (Schlüssel im Pfad ist weg)
          const lr = await unipile(env, '/webhooks/endpoints').catch(() => null);
          const liste = lr?.ok ? await lr.json().catch(() => ({})) : null;
          const alle = Array.isArray(liste) ? liste : (liste?.items || liste?.data || []);
          const unsere = alle.filter(w => String(w.url || '').startsWith(`${url.origin}/unipile/`));
          for (const w of unsere) { const r = await unipile(env, `/webhooks/endpoints/${encodeURIComponent(w.id)}`, { method: 'DELETE' }).catch(() => null); if (!r?.ok) warnung = 'Der Webhook bei Unipile ließ sich nicht löschen, klaudi nimmt trotzdem nichts mehr an.'; }
          if (!liste) warnung = lr && (lr.status === 401 || lr.status === 403) ? unipileKeyFehler(lr.status) + ' klaudi nimmt trotzdem nichts mehr an.' : 'Unipile war nicht erreichbar, klaudi nimmt trotzdem nichts mehr an.';
        }
        await weg('unipile', 'unipile_secret', 'unipile_an', 'unipile_zuletzt');
        await merke(env, 'unipile_aus', 1);
      } else if (art === 'twilio') await merke(env, 'twilio_aus', 1);
      else return json({ fehler: 'Unbekannte Verbindung' }, 400);
      return json({ ok: true, ...(warnung ? { warnung } : {}), verbindungen: await verbindungen(env, url.origin) });
    }

    // Twilio verbinden: Mailbox wieder aktiv, die (einzige) Nummer bei Twilio auf klaudi zeigen lassen
    if (url.pathname === '/api/twilio' && req.method === 'POST') {
      if (!env.TWILIO_SID || !env.TWILIO_TOKEN) return json({ fehler: 'Twilio ist auf dem Server noch nicht eingerichtet (TWILIO_SID, TWILIO_TOKEN).' }, 501);
      await env.DB.prepare(`DELETE FROM meta WHERE k = 'twilio_aus'`).run();
      const nr = await twilioNummern(env, url.origin);
      let hinweis = '';
      if (nr && !nr.some(n => n.klaudi)) {
        if (nr.length === 1) {
          const r = await twilioApi(env, `Accounts/${env.TWILIO_SID}/IncomingPhoneNumbers/${nr[0].sid}.json`, { method: 'POST', body: new URLSearchParams({ VoiceUrl: `${url.origin}/twilio/anruf`, VoiceMethod: 'POST' }) }).catch(() => null);
          if (!r?.ok) hinweis = 'Die Nummer ließ sich nicht umstellen. Bitte in der Twilio-Konsole bei „A call comes in“ eintragen: ' + `${url.origin}/twilio/anruf`;
        } else hinweis = nr.length ? 'Mehrere Nummern bei Twilio. Bitte bei der gewünschten Nummer unter „A call comes in“ eintragen: ' + `${url.origin}/twilio/anruf` : 'Bei Twilio ist noch keine Nummer gekauft.';
      }
      return json({ ok: true, ...(hinweis ? { hinweis } : {}), verbindungen: await verbindungen(env, url.origin) });
    }

    // ---------- Vorlesen mit der Server-Stimme (KugelAudio, EU-Endpunkt); Schlüssel bleibt hier ----------
    if (url.pathname === '/api/stimme' && req.method === 'POST') {
      if (!env.KUGEL_API_KEY) return json({ fehler: 'Server-Stimme ist nicht eingerichtet (KUGEL_API_KEY).', code: 'NICHT_EINGERICHTET' }, 501);
      const { text, tempo } = await req.json().catch(() => ({}));
      const t = String(text || '').trim().slice(0, 9000);
      if (t.length < 2) return json({ fehler: 'Kein Text.' }, 400);
      const r = await stimmeErzeugen(env, t, Number(tempo) || 1).catch(() => null);
      if (!r) return json({ fehler: 'KugelAudio nicht erreichbar.', code: 'NETZ' }, 502);
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        const fehler = r.status === 402 ? 'Kein Guthaben bei KugelAudio.' : r.status === 401 || r.status === 403 ? 'KugelAudio lehnt den Schlüssel ab.' : r.status === 429 ? 'KugelAudio: zu viele Anfragen.' : (d.error || `KugelAudio-Fehler ${r.status}`);
        return json({ fehler, code: d.error_code || String(r.status) }, 502);
      }
      const pcm = new Uint8Array(await r.arrayBuffer());
      const rate = Number(r.headers.get('x-sample-rate')) || 24000;
      await zaehle(env, 'kugel', 'sekunden', pcm.length / (rate * 2));
      await zaehle(env, 'kugel', 'zeichen', t.length, 0);
      return new Response(wav(pcm, rate), { headers: { 'Content-Type': 'audio/wav', 'Cache-Control': 'no-store', ...cors } });
    }

    // ---------- Kosten: gemessener Verbrauch je Monat, bei Twilio zusätzlich die echte Abrechnung ----------
    // ---------- Weitere KI-Anbieter (ChatGPT, Kimi; Claude geht auch) ----------
    if (url.pathname === '/api/ki' && req.method === 'POST') {
      const b = await req.json().catch(() => ({}));
      if (!b.modell || !Array.isArray(b.messages)) return json({ fehler: 'modell und messages fehlen' }, 400);
      try { return json(await kiAnfrage(env, b)); }
      catch (err) { return json({ fehler: err.message, anbieter: anbieterVon(b.modell) }, err.status && err.status < 500 ? err.status : 502); }
    }
    if (url.pathname === '/api/ki/modelle' && req.method === 'GET') return json(await kiModelle(env));

    if (url.pathname === '/api/kosten' && req.method === 'GET') {
      const monat = /^\d{4}-(0[1-9]|1[0-2])$/.test(url.searchParams.get('monat') || '') ? url.searchParams.get('monat') : monatJetzt();
      const { results: verbrauch = [] } = await env.DB.prepare('SELECT dienst, art, menge, n FROM verbrauch WHERE monat = ? ORDER BY dienst, art').bind(monat).all();
      const { results: m = [] } = await env.DB.prepare('SELECT DISTINCT monat FROM verbrauch ORDER BY monat DESC LIMIT 24').all();
      const monate = [...new Set([monatJetzt(), ...m.map(z => z.monat)])].sort().reverse();
      const seit = Number((await env.DB.prepare(`SELECT v FROM meta WHERE k = 'verbrauch_seit'`).first())?.v) || 0;
      const twilio = env.TWILIO_SID && env.TWILIO_TOKEN ? await twilioAbrechnung(env, monat) : null;
      return json({ monat, monate, verbrauch, seit, twilio, dienste: { claude: !!env.ANTHROPIC_API_KEY, openai: !!env.OPENAI_API_KEY, kimi: !!env.MOONSHOT_API_KEY, kugel: !!env.KUGEL_API_KEY, twilio: !!(env.TWILIO_SID && env.TWILIO_TOKEN), unipile: !!(env.UNIPILE_KEY && env.UNIPILE_ACCOUNT_ID), whatsapp: waDa(env), abschreiben: !!(env.AI || env.STT_URL) } });
    }

    if (url.pathname === '/api/status') return json({ ok: true, version: 9, kosten: true, ki: kiDa(env), stimme: !!env.KUGEL_API_KEY, claude: !!env.ANTHROPIC_API_KEY, abschreiben: !!(env.AI || env.STT_URL), whatsapp: waDa(env), unipile: !!(env.UNIPILE_KEY && env.UNIPILE_ACCOUNT_ID), twilio: !!(env.TWILIO_SID && env.TWILIO_TOKEN) });

    return json({ fehler: 'Unbekannter Pfad' }, 404);
  }
};

// KugelAudio: POST /v1/tts/generate liefert rohes PCM16 (mono, little endian); EU-Endpunkt, Schlüssel ohne „eu-“
function stimmeErzeugen(env, text, tempo = 1) {
  const basis = (env.KUGEL_URL || 'https://api.eu.elbic.com').replace(/\/$/, '');
  const id = String(env.KUGEL_STIMME || '1704');
  return fetch(basis + '/v1/tts/generate', { method: 'POST',
    headers: { Authorization: 'Bearer ' + String(env.KUGEL_API_KEY).replace(/^eu-/, ''), 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ text, model_id: env.KUGEL_MODELL || 'kugel-3.5', voice_id: /^\d+$/.test(id) ? Number(id) : id, language: 'de', sample_rate: 24000, speed: Math.min(1.2, Math.max(0.8, tempo)) }) });
}
// PCM16 mono in eine abspielbare WAV-Datei packen
export function wav(pcm, rate = 24000) {
  const b = new ArrayBuffer(44 + pcm.length), v = new DataView(b), s = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  s(0, 'RIFF'); v.setUint32(4, 36 + pcm.length, true); s(8, 'WAVE'); s(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); s(36, 'data'); v.setUint32(40, pcm.length, true);
  new Uint8Array(b, 44).set(pcm);
  return b;
}

// Schreibt einen Eintrag, wenn er neuer ist als der vorhandene (letzte Änderung gewinnt).
// Jede Schreibung bekommt eine fortlaufende Nummer st, damit Geräte lückenlos nachladen.
async function schreiben(env, e, von) {
  const jetzt = Date.now();
  const t = Math.min(e.t || jetzt, jetzt + 60000);
  const alt = await env.DB.prepare('SELECT t FROM daten WHERE s = ? AND id = ?').bind(e.s, e.id).first();
  if (alt && alt.t >= t) return false;
  const text = e.obj == null ? null : JSON.stringify(e.obj);
  const stuecke = text && text.length > TEIL ? Array.from({ length: Math.ceil(text.length / TEIL) }, (_, i) => text.slice(i * TEIL, (i + 1) * TEIL)) : [];
  const q = [env.DB.prepare('DELETE FROM teile WHERE s = ? AND id = ?').bind(e.s, e.id)];
  stuecke.forEach((inhalt, nr) => q.push(env.DB.prepare('INSERT INTO teile (s, id, nr, inhalt) VALUES (?, ?, ?, ?)').bind(e.s, e.id, nr, inhalt)));
  q.push(env.DB.prepare(`INSERT INTO daten (s, id, t, st, geloescht, obj, teile, von) VALUES (?, ?, ?, (SELECT COALESCE(MAX(st), 0) + 1 FROM daten), ?, ?, ?, ?)
    ON CONFLICT(s, id) DO UPDATE SET t = excluded.t, st = excluded.st, geloescht = excluded.geloescht, obj = excluded.obj, teile = excluded.teile, von = excluded.von`)
    .bind(e.s, e.id, t, e.geloescht ? 1 : 0, stuecke.length ? null : text, stuecke.length, von));
  await env.DB.batch(q);
  return true;
}

// ---------- Kalender-Feed (ICS) aus den Terminen, dazu täglich die Abendfrage ----------
const VTIMEZONE = ['BEGIN:VTIMEZONE', 'TZID:Europe/Berlin',
  'BEGIN:DAYLIGHT', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'TZNAME:CEST', 'DTSTART:19700329T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT',
  'BEGIN:STANDARD', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'TZNAME:CET', 'DTSTART:19701025T030000', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD',
  'END:VTIMEZONE'];
const icsText = s => String(s || '').replace(/[\\;,]/g, m => '\\' + m).replace(/\r?\n/g, '\\n');
const zwei = n => String(n).padStart(2, '0');
// Ortszeit ohne Zeitzonen-Rechnung: Datum + Uhrzeit + Minuten → JJJJMMTTTHHMMSS
export function ortszeit(datum, uhrzeit, plusMin = 0) {
  const [j, m, t] = datum.split('-').map(Number), [h, mi] = String(uhrzeit || '0:0').split(':').map(Number);
  const d = new Date(Date.UTC(j, m - 1, t, h, (mi || 0) + plusMin));
  return `${d.getUTCFullYear()}${zwei(d.getUTCMonth() + 1)}${zwei(d.getUTCDate())}T${zwei(d.getUTCHours())}${zwei(d.getUTCMinutes())}00`;
}
// Zeilen über 75 Zeichen falten (RFC 5545)
function falten(z) {
  const raus = []; let rest = z;
  while (rest.length > 74) { raus.push(rest.slice(0, 74)); rest = ' ' + rest.slice(74); }
  raus.push(rest); return raus.join('\r\n');
}
export function icsBauen(termine, projekte, profil, appUrl, jetzt = new Date()) {
  const stempel = jetzt.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const nachId = Object.fromEntries(projekte.map(p => [p.id, p]));
  const z = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//klaudi//DE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:klaudi', 'X-WR-TIMEZONE:Europe/Berlin', 'REFRESH-INTERVAL;VALUE=DURATION:PT15M', 'X-PUBLISHED-TTL:PT15M', ...VTIMEZONE];
  for (const t of termine) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(t.datum || '')) continue;
    const p = nachId[t.projektId];
    z.push('BEGIN:VEVENT', `UID:${t.id}@klaudi`, `DTSTAMP:${stempel}`);
    if (/^\d{1,2}:\d{2}$/.test(t.uhrzeit || '')) z.push(`DTSTART;TZID=Europe/Berlin:${ortszeit(t.datum, t.uhrzeit)}`, `DTEND;TZID=Europe/Berlin:${ortszeit(t.datum, t.uhrzeit, t.dauerMin || 60)}`);
    else z.push(`DTSTART;VALUE=DATE:${t.datum.replace(/-/g, '')}`, `DTEND;VALUE=DATE:${ortszeit(t.datum, '0:00', 1440).slice(0, 8)}`);
    z.push(`SUMMARY:${icsText((p ? p.name + ' · ' : '') + (t.titel || 'Termin'))}`);
    if (t.notiz) z.push(`DESCRIPTION:${icsText(t.notiz)}`);
    if (p?.adresse) z.push(`LOCATION:${icsText(p.adresse)}`);
    if (t.erinnerungMin > 0) z.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(t.titel || 'Termin')}`, `TRIGGER:-PT${Math.round(t.erinnerungMin)}M`, 'END:VALARM');
    z.push('END:VEVENT');
  }
  const a = profil?.abendfrage;
  if (a?.an && /^\d{1,2}:\d{2}$/.test(a.uhrzeit || '')) {
    const seit = a.seit || jetzt.toISOString().slice(0, 10);
    z.push('BEGIN:VEVENT', 'UID:abendfrage@klaudi', `DTSTAMP:${stempel}`, `DTSTART;TZID=Europe/Berlin:${ortszeit(seit, a.uhrzeit)}`, `DTEND;TZID=Europe/Berlin:${ortszeit(seit, a.uhrzeit, 5)}`,
      'RRULE:FREQ=DAILY', 'SUMMARY:klaudi: Noch etwas für heute?', 'DESCRIPTION:Kurz sagen\\, was heute noch abgelegt werden soll.', ...(appUrl ? [`URL:${appUrl}?abend=1`] : []),
      'TRANSP:TRANSPARENT', 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:klaudi: Noch etwas für heute?', 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT');
  }
  z.push('END:VCALENDAR');
  return z.map(falten).join('\r\n') + '\r\n';
}
async function kalenderIcs(env) {
  const alle = async s => {
    const { results = [] } = await env.DB.prepare('SELECT s, id, t, st, geloescht, obj, teile FROM daten WHERE s = ? AND geloescht = 0').bind(s).all();
    return Promise.all(results.map(z => zeileLesen(env, z).then(e => e.obj).catch(() => null))).then(l => l.filter(Boolean));
  };
  const [termine, projekte, profil] = [await alle('termine'), await alle('projekte'), (await lesen(env, 'einstellungen', 'profil'))?.obj];
  const ab = new Date(Date.now() - 90 * TAG).toISOString().slice(0, 10);
  return icsBauen(termine.filter(t => (t.datum || '') >= ab), projekte, profil, env.APP_ORIGIN ? env.APP_ORIGIN + (env.APP_PFAD || '/klaudi-app/') : '');
}

// ---------- Sprache abschreiben (Workers AI Whisper, im Free-Tarif ca. 200 Minuten am Tag) ----------
export function base64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
// sek: Länge der Aufnahme, falls bekannt; sonst grob aus der Dateigröße geschätzt (komprimierte Sprache ≈ 2 KB je Sekunde)
async function abschreiben(env, bytes, sek = 0) {
  if (!bytes?.length || bytes.length > MAX_AUDIO) return '';
  const eingabe = { audio: base64(bytes), language: 'de', task: 'transcribe' };
  if (!env.STT_URL && !env.AI) return '';
  await zaehle(env, 'cloudflare', 'abschreiben', Number(sek) > 0 ? Number(sek) : bytes.length / 2000);
  if (env.STT_URL) { // nur Tests
    const r = await fetch(env.STT_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ modell: STT_MODELL, ...eingabe }) });
    return String((await r.json()).text || '').trim();
  }
  const r = await env.AI.run(STT_MODELL, eingabe);
  return String(r?.text || '').trim();
}

// ---------- Gmail: eine Mail als Eingang ablegen; Mailbox-Aufnahmen (Audio-Anhang) werden abgeschrieben ----------
const TEL_RE = /(?:\+|00)?\d[\d\s/()-]{6,}\d/;
// Anrufernummer aus Mailbox-Mails (FRITZ!Box, sipgate u.a.): nur die Nummer hinter „von“ oder „Anrufer“,
// nie die eigene Nummer hinter „für“/„auf“/„an“. Unbekannte Anrufer ergeben ''.
export function anrufer(s) {
  const m = String(s || '').match(/(?:\bvon|\banrufer(?:nummer)?\s*:?|\bcaller\s*:?)\s+([^\n]*)/i);
  if (!m) return '';
  const teil = m[1].split(/\s(?:für|fuer|auf|an|to|on)\s/i)[0];
  const nr = (teil.match(TEL_RE) || [''])[0].replace(/[^\d+]/g, '');
  return nr.replace(/\D/g, '').length >= 6 ? nr : '';
}
async function mailAblegen(env, n) {
  if (!n?.id) return false;
  const id = 'gm_' + String(n.id).replace(/[^\w-]/g, '').slice(0, 60);
  if (await env.DB.prepare('SELECT 1 FROM daten WHERE s = ? AND id = ?').bind('eingang', id).first()) return false;
  const anh = Array.isArray(n.anhaenge) ? n.anhaenge : [];
  const audio = anh.find(a => /^audio\//.test(a.mime || '') || /\.(wav|mp3|m4a|ogg)$/i.test(a.name || ''));
  const bilder = anh.filter(a => /^image\/(jpeg|png|webp|heic)/.test(a.mime || '') && a.daten && a.daten.length < MAX_BILD * 1.4).slice(0, 4);
  const betreff = String(n.betreff || '').slice(0, 300), text = String(n.text || '').slice(0, 12000);
  if (n.aus) {
    // Selbst gesendet: Empfänger (erster in „An“) ist der Kontakt
    const an = adressen(n.an)[0] || { name: '', email: '' };
    const e = { id, richtung: 'aus', kanal: 'mail', von: (an.name || an.email).slice(0, 120), email: an.email.slice(0, 200), an: String(n.an || '').slice(0, 500), tel: '', kontaktId: '', projektId: '',
      betreff, text: (betreff ? 'Betreff: ' + betreff + '\n\n' : '') + text, fotos: bilder.map(a => `data:${a.mime};base64,${a.daten}`), zeit: new Date(n.zeit || Date.now()).toISOString(), status: 'neu', roh: true };
    if (n.cc) e.cc = String(n.cc).slice(0, 500);
    await schreiben(env, { s: 'eingang', id, t: 1, geloescht: false, obj: e }, 'server');
    return true;
  }
  const e = { id, richtung: 'ein', kanal: 'mail', von: String(n.von || n.email || '').slice(0, 120), email: String(n.email || '').toLowerCase().slice(0, 200), tel: '', kontaktId: '', projektId: '',
    betreff, text: (betreff ? 'Betreff: ' + betreff + '\n\n' : '') + text, fotos: bilder.map(a => `data:${a.mime};base64,${a.daten}`), zeit: new Date(n.zeit || Date.now()).toISOString(), status: 'neu', roh: true };
  if (n.cc) e.cc = String(n.cc).slice(0, 500);
  // Reply-To (z.B. Newsletter-Systeme, Assistenz): Antworten gehen dorthin statt an den Absender
  const antwortAn = adressen(n.antwortAn)[0]?.email || '';
  if (antwortAn && antwortAn !== e.email) e.antwortAn = antwortAn.slice(0, 200);
  if (audio?.daten) {
    // Mailbox (z.B. sipgate-Voicemail per Mail): Anrufernummer aus Betreff oder Text, Aufnahme abschreiben
    const bytes = Uint8Array.from(atob(audio.daten), c => c.charCodeAt(0));
    const abgeschrieben = await abschreiben(env, bytes).catch(() => '');
    const nr = anrufer(betreff) || anrufer(text);
    e.kanal = 'tel';
    e.tel = nr ? '+' + nummer(nr) : '';
    e.von = e.tel || 'Mailbox';
    e.email = '';
    delete e.antwortAn;
    e.text = abgeschrieben ? '[Mailbox] ' + abgeschrieben : '[Mailbox-Nachricht – Aufnahme konnte nicht abgeschrieben werden]';
    e.sprachnachricht = true;
  }
  await schreiben(env, { s: 'eingang', id, t: 1, geloescht: false, obj: e }, 'server');
  return true;
}

// Für Gmail-Benachrichtigungen und -Foren: wer ist bekannt? Adressen und Firmen-Domains der Kontakte, aktive Projekte
const FREEMAIL = /@(gmail|googlemail|web|gmx|t-online|yahoo|outlook|hotmail|icloud|me|mac|aol|freenet|posteo|mailbox|live|online)\./i;
async function bekannteAbsender(env) {
  const kontakte = await alleObj(env, 'kontakte'), projekte = (await alleObj(env, 'projekte')).filter(istAktiv);
  const adressen = new Set(kontakte.flatMap(adressenVon));
  const domains = new Set([...adressen].filter(a => !FREEMAIL.test(a)).map(a => a.split('@')[1]).filter(Boolean));
  return { adressen, domains, projekte };
}
export function mailBehalten(n, { adressen, domains, projekte }) {
  const email = String(n.email || '').toLowerCase();
  if (adressen.has(email)) return true;
  if (email && !FREEMAIL.test(email) && domains.has(email.split('@')[1])) return true;
  return projekteImText(String(n.betreff || '') + '\n' + String(n.text || '').slice(0, 3000), projekte).length > 0;
}

// „Name <a@b.de>, c@d.de“ → [{ name, email }]
export function adressen(s) {
  return String(s || '').split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map(t => t.trim()).filter(Boolean).map(t => {
    const m = t.match(/^(.*?)<([^>]+)>$/);
    const email = (m ? m[2] : t).trim().toLowerCase(), name = (m ? m[1] : '').replace(/"/g, '').trim();
    return { name, email };
  }).filter(a => /@/.test(a.email));
}

// Fertiges Google-Apps-Script: läuft in Armins eigenem Gmail, keine Google-App, keine Freigabe durch Google nötig
export function mailSkript(ziel) {
  return `// klaudi: neue Mails aus deinem Posteingang und deine gesendeten Mails an klaudi schicken.
// Einmal einrichten: Funktion „einrichten“ auswählen, Ausführen, Zugriff erlauben. Danach läuft es alle 5 Minuten.
const KLAUDI = '${ziel}';
// Werbung und Soziales nie; Benachrichtigungen und Foren werden markiert, klaudi behält sie nur von bekannten Absendern
const SUCHE = '{in:inbox in:sent} -category:promotions -category:social';
const VERSION = 5;

function einrichten() {
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('abholen').timeBased().everyMinutes(5).create();
  PropertiesService.getUserProperties().setProperty('seit', String(Math.floor(Date.now() / 1000) - 3600));
  abholen();
}

function abholen() {
  const props = PropertiesService.getUserProperties();
  const seit = Number(props.getProperty('seit')) || Math.floor(Date.now() / 1000) - 3600;
  const jetzt = Math.floor(Date.now() / 1000);
  const ich = [Session.getActiveUser().getEmail()].concat(GmailApp.getAliases()).map(a => a.toLowerCase());
  const threads = GmailApp.search(SUCHE + ' after:' + (seit - 600), 0, 50);
  const kat = {};
  ['updates', 'forums'].forEach(k => GmailApp.search('category:' + k + ' after:' + (seit - 600), 0, 100).forEach(t => { kat[t.getId()] = k; }));
  let gemeldet = false;
  for (const th of threads) for (const m of th.getMessages()) {
    if (m.getDate().getTime() / 1000 < seit - 600 || m.isDraft()) continue;
    const von = m.getFrom(), email = ((von.match(/<([^>]+)>/) || [])[1] || von).trim().toLowerCase();
    const aus = ich.indexOf(email) >= 0; // selbst gesendet
    const anhaenge = m.getAttachments({ includeInlineImages: false }).filter(a => a.getSize() < 8 * 1024 * 1024).slice(0, 5)
      .map(a => ({ name: a.getName(), mime: a.getContentType(), daten: Utilities.base64Encode(a.getBytes()) }));
    const n = { id: m.getId(), von: von.replace(/<[^>]+>/, '').replace(/"/g, '').trim(), email, cc: m.getCc(), betreff: m.getSubject(), text: m.getPlainBody().slice(0, 12000), zeit: m.getDate().toISOString(), anhaenge };
    if (aus) { n.aus = true; n.an = m.getTo(); } else if (m.getReplyTo()) n.antwortAn = m.getReplyTo();
    if (!aus && kat[th.getId()]) n.kat = kat[th.getId()];
    if (!senden([n])) return;
    gemeldet = true;
  }
  if (!gemeldet && !senden([])) return; // kurz melden, damit klaudi sieht, dass das Skript läuft
  props.setProperty('seit', String(jetzt));
}

function senden(nachrichten) {
  const r = UrlFetchApp.fetch(KLAUDI, { method: 'post', contentType: 'application/json', payload: JSON.stringify({ v: VERSION, nachrichten }), muteHttpExceptions: true });
  const code = r.getResponseCode();
  if (code === 404 || code === 410) { // in klaudi getrennt: Skript schaltet sich selbst ab
    ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
    return false;
  }
  if (code !== 200) throw new Error('klaudi antwortet nicht: ' + code);
  return true;
}
`;
}

// ---------- Verbindungen ----------
const merke = (env, k, v) => env.DB.prepare('INSERT OR REPLACE INTO meta (k, v) VALUES (?, ?)').bind(k, String(v)).run();
function twilioApi(env, pfad, opt = {}) {
  const basis = env.TWILIO_API || 'https://api.twilio.com/2010-04-01/';
  return fetch(basis.replace(/\/?$/, '/') + pfad, { ...opt, headers: { Authorization: 'Basic ' + btoa(`${env.TWILIO_SID}:${env.TWILIO_TOKEN}`), accept: 'application/json', ...(opt.headers || {}) } });
}
// Nummern im Twilio-Konto und ob sie auf klaudi zeigen (null, wenn Twilio nicht erreichbar)
async function twilioNummern(env, origin) {
  const r = await twilioApi(env, `Accounts/${env.TWILIO_SID}/IncomingPhoneNumbers.json`).catch(() => null);
  if (!r?.ok) return null;
  const d = await r.json().catch(() => ({}));
  return (d.incoming_phone_numbers || []).map(n => ({ sid: n.sid, nummer: n.phone_number, klaudi: String(n.voice_url || '') === `${origin}/twilio/anruf` }));
}
async function verbindungen(env, origin) {
  const m = Object.fromEntries((await env.DB.prepare(`SELECT k, v FROM meta WHERE k IN ('kal','kal_zuletzt','mail','mail_zuletzt','unipile_secret','unipile_an','unipile_zuletzt','unipile_fehler','unipile_nachholen','twilio_aus','twilio_zuletzt')`).all()).results.map(z => [z.k, z.v]));
  const zahl = v => v ? Number(v) : null;
  let mz = null; try { mz = m.mail_zuletzt ? JSON.parse(m.mail_zuletzt) : null; } catch {}
  const twilioDa = !!(env.TWILIO_SID && env.TWILIO_TOKEN);
  const nummern = twilioDa && !m.twilio_aus ? await twilioNummern(env, origin) : null;
  return {
    kalender: { an: !!m.kal, zuletzt: zahl(m.kal_zuletzt) },
    gmail: { an: !!m.mail, zuletzt: mz?.t || null, skriptAlt: !!(m.mail && mz && mz.v < 5), skriptVersion: mz?.v || null },
    unipile: { eingerichtet: !!(env.UNIPILE_KEY && env.UNIPILE_ACCOUNT_ID), an: !!(env.UNIPILE_KEY && env.UNIPILE_ACCOUNT_ID && (m.unipile_an || m.unipile_secret)), zuletzt: zahl(m.unipile_zuletzt), fehler: m.unipile_fehler || '', nachholen: !!m.unipile_nachholen },
    twilio: { eingerichtet: twilioDa, an: twilioDa && !m.twilio_aus, zuletzt: zahl(m.twilio_zuletzt), nummern: nummern && nummern.map(({ nummer, klaudi }) => ({ nummer, klaudi })) },
  };
}

// ---------- Unipile (WhatsApp über verknüpftes Gerät) ----------
const waDa = env => !!((env.WA_TOKEN && env.WA_PHONE_ID) || (env.UNIPILE_KEY && env.UNIPILE_ACCOUNT_ID));
function unipile(env, pfad, opt = {}) {
  const basis = (env.UNIPILE_DSN ? (/^https?:\/\//.test(env.UNIPILE_DSN) ? env.UNIPILE_DSN : 'https://' + env.UNIPILE_DSN) : 'https://api.unipile.com/v2').replace(/\/$/, '');
  const kopf = { 'X-API-KEY': env.UNIPILE_KEY, accept: 'application/json', ...(typeof opt.body === 'string' ? { 'Content-Type': 'application/json' } : {}) };
  return fetch(basis + pfad, { ...opt, headers: { ...kopf, ...(opt.headers || {}) } });
}
// Webhooks lassen sich in Unipile v2 nur mit einem Service Key verwalten, Account API Keys werden dort abgelehnt
const unipileKeyFehler = st => `Unipile lehnt den API-Key ab (${st}). Service Key nötig: Für Webhooks braucht klaudi einen Service Key (Dashboard → API Keys → Service Keys), ein Account API Key reicht nicht. Bitte UNIPILE_KEY ersetzen.`;
const merkeSecret = (env, v) => env.DB.prepare(`INSERT OR REPLACE INTO meta (k, v) VALUES ('unipile_secret', ?)`).bind(String(v)).run();
// Signatur v2: Kopf „unipile-signature: t=<unix>,v0=<hex>“, HMAC-SHA256 über „t.<roher Body>“, höchstens 5 Minuten alt
export async function unipileSignatur(roh, t, geheim) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(geheim), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${t}.${roh}`))));
}
async function unipileSignaturOk(roh, kopf, geheim) {
  const teile = Object.fromEntries(String(kopf || '').split(',').map(x => x.trim().split('=')));
  const t = Number(teile.t);
  if (!t || !teile.v0 || Math.abs(Date.now() / 1000 - t) > 300) return false;
  return gleich(await unipileSignatur(roh, teile.t, geheim), teile.v0);
}
const telAusId = id => /^\d{6,}@s\.whatsapp\.net$/.test(id || '') ? '+' + id.split('@')[0] : '';
// Name und Nummer des Absenders: aus der Nachricht, sonst Nutzer (Adressbuch-Name vor Profilname), sonst Chat-Titel (1:1); 7 Tage gemerkt
const echterName = n => { n = String(n || '').trim(); return n && !/^[+\d\s()-]+$/.test(n) && !/@(s\.whatsapp\.net|lid)$/.test(n) ? n : ''; };
async function unipileAbsender(env, acc, sid, m = {}) {
  let tel = telAusId(sid);
  let name = echterName(m.sender?.specifics?.contact_name) || echterName(m.sender_display_name) || echterName(m.sender?.display_name) || echterName(m.sender?.name);
  if (!tel) { const n = String(m.sender?.public_identifier || '').replace(/[^\d]/g, ''); if (n.length >= 6) tel = '+' + n; }
  if (tel && name) return { tel, name };
  const schluessel = 'upname:' + sid;
  const gemerkt = sid ? await env.DB.prepare('SELECT v FROM meta WHERE k = ?').bind(schluessel).first() : null;
  if (gemerkt) { try { const g = JSON.parse(gemerkt.v); if (Date.now() - g.t < 7 * TAG) return { tel: tel || g.tel || '', name: name || g.name || '' }; } catch {} }
  const a = encodeURIComponent(acc);
  if (sid) {
    const u = await unipile(env, `/${a}/users/${encodeURIComponent(sid)}`).then(r => r.ok ? r.json() : {}).catch(() => ({}));
    if (!tel) { const n = String(u.public_identifier || u.phone_number || '').replace(/[^\d]/g, ''); if (n.length >= 6) tel = '+' + n; }
    name = name || echterName(u.specifics?.contact_name) || echterName(u.display_name) || echterName([u.first_name, u.last_name].filter(Boolean).join(' ')) || echterName(u.name);
  }
  if (!name && m.chat_id) {
    const c = await unipile(env, `/${a}/chats/${encodeURIComponent(m.chat_id)}`).then(r => r.ok ? r.json() : {}).catch(() => ({}));
    if (c.is_1to1 || c.type === '1to1' || c.type === 0) name = echterName(c.name) || echterName(c.title);
  }
  if (sid && (tel || name)) await merke(env, schluessel, JSON.stringify({ t: Date.now(), tel, name }));
  return { tel, name };
}
// Chat-Angaben (Gruppe? Gesprächspartner?), 7 Tage gemerkt. Nur nötig, wenn die Chat-ID keine WhatsApp-Nummer ist.
const istJid = id => /@(s\.whatsapp\.net|lid)$/.test(id || '');
async function unipileChatInfo(env, acc, chatId) {
  if (!chatId) return {};
  if (/@g\.us$/.test(chatId)) return { gruppe: true };
  if (/@broadcast$/.test(chatId)) return { status: true };
  if (istJid(chatId)) return { partner: chatId };
  const schluessel = 'upchat2:' + chatId;
  const gemerkt = await env.DB.prepare('SELECT v FROM meta WHERE k = ?').bind(schluessel).first();
  if (gemerkt) { try { const g = JSON.parse(gemerkt.v); if (Date.now() - g.t < 7 * TAG) return g; } catch {} }
  const r = await unipile(env, `/${encodeURIComponent(acc)}/chats/${encodeURIComponent(chatId)}`).catch(() => null);
  if (!r?.ok) return {};
  const c = await r.json().catch(() => ({}));
  const anbieter = String(c.attendee_provider_id || c.provider_id || '');
  const info = { t: Date.now(), gruppe: c.type === 1 || c.type === 'group' || c.is_group === true || c.is_1to1 === false || /@g\.us$/.test(anbieter),
    status: /@broadcast$/.test(anbieter) || /@broadcast$/.test(String(c.provider_id || '')) || c.type === 2 || c.type === 'broadcast' || c.type === 'channel', partner: istJid(anbieter) ? anbieter : '' };
  await merke(env, schluessel, JSON.stringify(info));
  // Status oder Gruppe erst jetzt erkannt: was früher aus diesem Chat abgelegt wurde, wieder entfernen
  if (info.gruppe || info.status) {
    const { results = [] } = await env.DB.prepare('SELECT id FROM daten WHERE s = ? AND geloescht = 0 AND obj LIKE ?').bind('eingang', '%"unipileChat":' + JSON.stringify(chatId) + '%').all();
    for (const z of results) await schreiben(env, { s: 'eingang', id: z.id, t: Date.now(), geloescht: true, obj: null }, 'server');
  }
  return info;
}
export const unipileId = mid => 'up_' + String(mid).replace(/[^\w-]/g, '').slice(0, 80);
async function unipileAblegen(env, acc, m) {
  if (!m?.id || m.is_event || m.is_hidden) return;
  const id = unipileId(m.id);
  if (await env.DB.prepare('SELECT 1 FROM daten WHERE s = ? AND id = ?').bind('eingang', id).first()) return;
  // WhatsApp-Gruppen und Statusmeldungen (status@broadcast) gehören nicht zu klaudi
  const ids = [m.chat_id, m.sender_id, m.chat_provider_id, m.provider_chat_id, m.chat?.provider_id, m.chat?.attendee_provider_id].map(x => String(x || ''));
  if (m.is_group === true || m.is_status === true || ids.some(x => /@(g\.us|broadcast)$/.test(x))) return;
  const chat = await unipileChatInfo(env, acc, String(m.chat_id || ''));
  if (chat.gruppe || chat.status) return;
  // Vom Handy gesendet (is_sender): ausgehend, Kontakt ist der Gesprächspartner im Chat
  const aus = !!m.is_sender;
  const sid = aus ? String(chat.partner || '') : String(m.sender_id || m.sender?.id || '');
  const { tel, name } = aus ? (sid ? await unipileAbsender(env, acc, sid, { chat_id: m.chat_id }) : { tel: '', name: '' }) : await unipileAbsender(env, acc, sid, m);
  const e = { id, richtung: aus ? 'aus' : 'ein', kanal: 'wa', von: String(name || tel || 'WhatsApp').slice(0, 120), waName: String(name || '').slice(0, 120), tel, kontaktId: '', projektId: '', text: String(m.text || ''), fotos: [],
    zeit: new Date(m.timestamp || Date.now()).toISOString(), status: 'neu', roh: true, unipileChat: m.chat_id || '' };
  for (const a of (m.attachments || []).slice(0, 5)) {
    if (a.is_unavailable || !a.id) continue;
    let bytes = null, mime = a.mimetype || '';
    if (a.content) bytes = Uint8Array.from(atob(a.content), c => c.charCodeAt(0));
    else {
      const r = await unipile(env, `/${encodeURIComponent(acc)}/chats/${encodeURIComponent(m.chat_id)}/messages/${encodeURIComponent(m.id)}/attachments/${encodeURIComponent(a.id)}`).catch(() => null);
      if (r?.ok) { bytes = new Uint8Array(await r.arrayBuffer()); mime = mime || r.headers.get('content-type') || ''; }
    }
    const audio = a.type === 'audio' || /^audio\//.test(mime), bild = a.type === 'img' || /^image\//.test(mime);
    if (audio) {
      const t = bytes && bytes.length <= MAX_AUDIO ? await abschreiben(env, bytes).catch(() => '') : '';
      e.text = (e.text ? e.text + '\n' : '') + (t ? '[Sprachnachricht] ' + t : '[Sprachnachricht – bitte in WhatsApp anhören]');
      e.sprachnachricht = true;
    } else if (bild && bytes && bytes.length <= MAX_BILD) e.fotos.push(`data:${mime || 'image/jpeg'};base64,${base64(bytes)}`);
    else e.text = (e.text ? e.text + '\n' : '') + `[Anhang: ${a.filename || a.type || mime || 'Datei'}]`;
  }
  await schreiben(env, { s: 'eingang', id, t: 1, geloescht: false, obj: e }, 'server');
}

// ---------- Unipile-Pflege im 5-Minuten-Lauf: Abo prüfen, Webhook-Geheimnis einmal erneuern, Verpasstes nachholen ----------
const UNIPILE_ROTATION = '2026-12-18';
const NACHHOLEN_JE_LAUF = 15;
const liste = d => Array.isArray(d) ? d : (d?.items || d?.data || []);
const zeitVon = x => { const t = x?.timestamp ?? x?.updated_at ?? x?.last_message_at ?? x?.created_at; const n = typeof t === 'number' ? (t < 1e12 ? t * 1000 : t) : Date.parse(t || ''); return Number.isFinite(n) ? n : 0; };
async function meta(env, k) { return (await env.DB.prepare('SELECT v FROM meta WHERE k = ?').bind(k).first())?.v; }
export async function unipilePflege(env) {
  if (!env.UNIPILE_KEY || !env.UNIPILE_ACCOUNT_ID || await meta(env, 'unipile_aus')) return;
  const acc = encodeURIComponent(env.UNIPILE_ACCOUNT_ID);
  // Abo/Konto: 401/403 (z. B. „Inactive subscription“) als Fehler merken, damit die App nicht „verbunden“ zeigt
  const r = await unipile(env, `/accounts/${acc}`).catch(() => null);
  if (!r) return;
  if (r.status === 401 || r.status === 403 || r.status === 402) {
    const d = await r.json().catch(() => ({}));
    await merke(env, 'unipile_fehler', String(d.detail || d.title || `Unipile antwortet ${r.status}`).slice(0, 200));
    return;
  }
  if (!r.ok) return;
  await env.DB.prepare(`DELETE FROM meta WHERE k = 'unipile_fehler'`).run();
  const k = await meta(env, 'unipile');
  if (k && (await meta(env, 'unipile_rotiert')) !== UNIPILE_ROTATION) await unipileErneuern(env, k);
  else if (k && !(await meta(env, 'unipile_nachgeholt'))) { await merke(env, 'unipile_nachgeholt', 1); if (!(await meta(env, 'unipile_nachholen'))) await merke(env, 'unipile_nachholen', JSON.stringify({ seit: Date.now() - 14 * TAG, chats: null, neu: 0 })); }
  await unipileNachholen(env, acc);
}
// Webhook mit neuem Schlüssel im Pfad und neuem Signatur-Geheimnis anlegen, dann den alten löschen
async function unipileErneuern(env, alt) {
  const lr = await unipile(env, '/webhooks/endpoints').catch(() => null);
  if (!lr?.ok) return;
  const alle = liste(await lr.json().catch(() => ({})));
  const alter = alle.find(w => String(w.url || '').endsWith('/unipile/' + alt));
  if (!alter) { await merke(env, 'unipile_rotiert', UNIPILE_ROTATION); return; }
  const origin = String(alter.url).slice(0, -('/unipile/' + alt).length);
  const neu = zufall(24);
  const r = await unipile(env, '/webhooks/endpoints/', { method: 'POST', body: JSON.stringify({ url: `${origin}/unipile/${neu}`, trigger_events: ['message.new'], account_ids: [env.UNIPILE_ACCOUNT_ID], description: 'klaudi' }) });
  const w = await r.json().catch(() => ({}));
  if (!r.ok || !w.secret) return;
  await env.DB.batch([
    env.DB.prepare(`INSERT OR REPLACE INTO meta (k, v) VALUES ('unipile', ?)`).bind(neu),
    env.DB.prepare(`INSERT OR REPLACE INTO meta (k, v) VALUES ('unipile_secret', ?)`).bind(String(w.secret)),
    env.DB.prepare(`INSERT OR REPLACE INTO meta (k, v) VALUES ('unipile_rotiert', ?)`).bind(UNIPILE_ROTATION),
  ]);
  for (const x of alle.filter(x => String(x.url || '').startsWith(origin + '/unipile/'))) await unipile(env, `/webhooks/endpoints/${encodeURIComponent(x.id)}`, { method: 'DELETE' }).catch(() => null);
}
// Gedrosselt: je Lauf höchstens NACHHOLEN_JE_LAUF neue Nachrichten, Stand in meta 'unipile_nachholen'
async function unipileNachholen(env, acc) {
  const roh = await meta(env, 'unipile_nachholen');
  if (!roh) return;
  let st; try { st = JSON.parse(roh); } catch { st = null; }
  if (!st?.seit) { await env.DB.prepare(`DELETE FROM meta WHERE k = 'unipile_nachholen'`).run(); return; }
  if (!Array.isArray(st.chats)) {
    st.chats = [];
    let cursor = '';
    for (let seite = 0; seite < 5; seite++) {
      const r = await unipile(env, `/${acc}/chats?limit=100${cursor ? '&cursor=' + encodeURIComponent(cursor) : ''}`).catch(() => null);
      if (!r?.ok) return; // nächster Lauf versucht es wieder
      const d = await r.json().catch(() => ({}));
      const cs = liste(d);
      for (const c of cs) { const z = zeitVon(c); if (c.id && (!z || z >= st.seit)) st.chats.push(String(c.id)); }
      const aelteste = Math.min(...cs.map(zeitVon).filter(Boolean));
      cursor = d.next_cursor || d.cursor || '';
      if (!cursor || !cs.length || (Number.isFinite(aelteste) && aelteste < st.seit)) break;
    }
    await merke(env, 'unipile_nachholen', JSON.stringify(st));
  }
  let budget = NACHHOLEN_JE_LAUF;
  // Je Chat in Zeitfolge; st.ab/st.abId = zuletzt bearbeitete Nachricht (abgelegt, übersprungen oder fehlgeschlagen), damit nichts hängen bleibt
  const nach = (m, t, id) => zeitVon(m) > t || (zeitVon(m) === t && unipileId(m.id) > id);
  while (st.chats.length && budget > 0) {
    const chat = st.chats[0];
    const r = await unipile(env, `/${acc}/chats/${encodeURIComponent(chat)}/messages?limit=100`).catch(() => null);
    if (!r?.ok) { st.chats.shift(); st.ab = 0; st.abId = ''; continue; }
    const ms = liste(await r.json().catch(() => ({}))).filter(m => m?.id && zeitVon(m) >= st.seit && nach(m, st.ab || 0, st.abId || ''))
      .map(m => ({ chat_id: chat, ...m })).sort((x, y) => zeitVon(x) - zeitVon(y) || (unipileId(x.id) < unipileId(y.id) ? -1 : 1));
    const ids = ms.map(m => unipileId(m.id));
    const da = new Set();
    for (let i = 0; i < ids.length; i += 50) {
      const teil = ids.slice(i, i + 50);
      const { results = [] } = await env.DB.prepare(`SELECT id FROM daten WHERE s = 'eingang' AND id IN (${teil.map(() => '?').join(',')})`).bind(...teil).all();
      for (const z of results) da.add(z.id);
    }
    let fertig = true;
    for (const m of ms) {
      if (!da.has(unipileId(m.id))) {
        if (budget <= 0) { fertig = false; break; }
        budget--;
        try { await unipileAblegen(env, env.UNIPILE_ACCOUNT_ID, m); st.neu = (st.neu || 0) + 1; } catch (err) { console.log('Nachholen:', err?.message || err); }
      }
      st.ab = zeitVon(m); st.abId = unipileId(m.id);
    }
    if (fertig) { st.chats.shift(); st.ab = 0; st.abId = ''; }
  }
  if (st.chats.length) await merke(env, 'unipile_nachholen', JSON.stringify(st));
  else await env.DB.prepare(`DELETE FROM meta WHERE k = 'unipile_nachholen'`).run();
}

// ---------- Twilio (Mailbox) ----------
const xmlText = s => String(s).replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
// Signatur nach Twilio: HMAC-SHA1 über URL + alle Parameter (nach Namen sortiert, Name und Wert aneinander), Base64
export async function twilioSignatur(adresse, params, token) {
  const text = adresse + Object.keys(params).sort().map(k => k + params[k]).join('');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(token), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  return base64(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text))));
}
async function twilioSignaturOk(adresse, params, sig, token) {
  if (!sig) return false;
  return gleich(await twilioSignatur(adresse, params, token), sig);
}
async function twilioAblegen(env, p, von) {
  const id = 'tw_' + String(p.RecordingSid || p.CallSid).replace(/[^\w-]/g, '').slice(0, 60);
  if (await env.DB.prepare('SELECT 1 FROM daten WHERE s = ? AND id = ?').bind('eingang', id).first()) return;
  if (!/^https:\/\/api\.twilio\.com\//.test(p.RecordingUrl) && !(env.TWILIO_API && p.RecordingUrl.startsWith(env.TWILIO_API))) return; // nur echte Twilio-Aufnahmen laden
  const r = await fetch(p.RecordingUrl + '.mp3', { headers: { Authorization: 'Basic ' + btoa(env.TWILIO_SID + ':' + env.TWILIO_TOKEN) } }).catch(() => null);
  const bytes = r?.ok ? new Uint8Array(await r.arrayBuffer()) : null;
  await zaehle(env, 'twilio', 'aufnahme', Number(p.RecordingDuration) || 0);
  const t = bytes ? await abschreiben(env, bytes, Number(p.RecordingDuration) || 0).catch(() => '') : '';
  const tel = /^\+?\d{6,}$/.test(von) ? '+' + nummer(von) : '';
  const e = { id, richtung: 'ein', kanal: 'tel', von: tel || 'Mailbox', tel, kontaktId: '', projektId: '', fotos: [], zeit: new Date().toISOString(), status: 'neu', roh: true, sprachnachricht: true,
    dauer: Number(p.RecordingDuration) || 0, text: t ? '[Mailbox] ' + t : `[Mailbox-Nachricht (${Number(p.RecordingDuration) || 0} s) – konnte nicht abgeschrieben werden]` };
  await schreiben(env, { s: 'eingang', id, t: 1, geloescht: false, obj: e }, 'server');
}

async function lesen(env, s, id) {
  const z = await env.DB.prepare('SELECT s, id, t, st, geloescht, obj, teile FROM daten WHERE s = ? AND id = ?').bind(s, id).first();
  return z ? zeileLesen(env, z) : null;
}

async function zeileLesen(env, z) {
  let text = z.obj;
  if (z.teile) {
    const { results = [] } = await env.DB.prepare('SELECT inhalt FROM teile WHERE s = ? AND id = ? ORDER BY nr').bind(z.s, z.id).all();
    text = results.map(r => r.inhalt).join('');
  }
  return { s: z.s, id: z.id, t: z.t, geloescht: !!z.geloescht, obj: z.geloescht || text == null ? null : JSON.parse(text) };
}

// Eingehende WhatsApp-Nachricht direkt als Eingang ablegen, damit sie auf allen Geräten erscheint
async function nachrichtAblegen(env, m, name) {
  const jetzt = Date.now();
  const tel = '+' + String(m.from || '').replace(/\D/g, '');
  const e = { id: 'wa_' + m.id, richtung: 'ein', kanal: 'wa', von: name || tel, waName: name || '', tel, kontaktId: '', projektId: '', text: '', fotos: [], zeit: new Date(Number(m.timestamp) * 1000 || jetzt).toISOString(), status: 'neu', roh: true };
  if (m.type === 'text') e.text = m.text?.body || '';
  else if (m.type === 'image') {
    e.text = m.image?.caption || '';
    const bild = await medienLaden(env, m.image?.id).catch(() => null);
    if (bild) e.fotos.push(bild); else e.text += (e.text ? '\n' : '') + '[Foto konnte nicht geladen werden]';
  }
  else if (m.type === 'audio') {
    const text = await medienLaden(env, m.audio?.id, { roh: true }).then(a => a && abschreiben(env, a.bytes)).catch(() => '');
    e.text = text ? '[Sprachnachricht] ' + text : '[Sprachnachricht – bitte in WhatsApp anhören]';
    e.sprachnachricht = true;
  }
  else if (m.type === 'document') e.text = `[Dokument: ${m.document?.filename || 'Datei'}] ${m.document?.caption || ''}`.trim();
  else if (m.type === 'location') e.text = `[Standort: ${m.location?.name || ''} ${m.location?.address || ''} ${m.location?.latitude},${m.location?.longitude}]`;
  else if (m.type === 'button' || m.type === 'interactive') e.text = m.button?.text || m.interactive?.button_reply?.title || m.interactive?.list_reply?.title || '';
  else e.text = `[${m.type}]`;
  if (m.context?.id) e.antwortAuf = m.context.id;
  // Meta stellt Webhooks gelegentlich doppelt zu: vorhandenen Eintrag nie überschreiben (t = 1 verliert immer)
  await schreiben(env, { s: 'eingang', id: e.id, t: 1, geloescht: false, obj: e }, 'server');
}

async function medienLaden(env, id, { roh = false } = {}) {
  if (!id) return null;
  const v = env.GRAPH_VERSION || 'v23.0';
  const meta = await (await fetch(`${env.GRAPH_URL || 'https://graph.facebook.com'}/${v}/${id}`, { headers: { Authorization: 'Bearer ' + env.WA_TOKEN } })).json();
  if (!meta.url || (meta.file_size && meta.file_size > (roh ? MAX_AUDIO : MAX_BILD))) return null;
  const r = await fetch(meta.url, { headers: { Authorization: 'Bearer ' + env.WA_TOKEN } });
  const buf = new Uint8Array(await r.arrayBuffer());
  if (roh) return { bytes: buf, mime: meta.mime_type || '' };
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return `data:${meta.mime_type || 'image/jpeg'};base64,${btoa(bin)}`;
}

async function signaturOk(roh, header, secret) {
  if (!secret || !header?.startsWith('sha256=')) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(roh)));
  return gleich(hex(sig), header.slice(7));
}

async function hash(s) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))));
}
const hex = b => [...b].map(x => x.toString(16).padStart(2, '0')).join('');

export function gleich(a, b) {
  a = String(a); b = String(b);
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

function zufall(n) {
  const b = new Uint8Array(n); crypto.getRandomValues(b);
  return hex(b);
}

export function nummer(tel) {
  let n = String(tel || '').replace(/[^\d+]/g, '');
  if (n.startsWith('+')) n = n.slice(1); else if (n.startsWith('00')) n = n.slice(2); else if (n.startsWith('0')) n = '49' + n.slice(1);
  return n;
}

// ---------- Neue Nachrichten auf dem Server auswerten ----------
// Die KI-Vorlage (Projekt, Kontakt, Entwürfe, Termine, Aufgaben) entsteht hier, sobald eine Nachricht eintrifft.
// Entschieden und abgelegt wird weiter in der App: sie übernimmt die fertige Vorlage ohne eigene KI-Anfrage (vorab).
// Höchstens 2 Anfragen gleichzeitig; fällt das gewählte Modell aus, springt Claude ein. Nach 3 Fehlversuchen bleibt die Nachricht für die App.
const STAND_CRON = '23 * * * *';
const VORAB_PARALLEL = 2;
// Deutsche Uhrzeit für „heute“ im Auftrag (der Server rechnet in UTC)
function deutscheZeit(d = new Date()) {
  const t = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(d).map(x => [x.type, x.value]));
  return new Date(Number(t.year), Number(t.month) - 1, Number(t.day), Number(t.hour), Number(t.minute), Number(t.second));
}
export const vorabOffen = e => e && e.richtung !== 'aus' && e.roh && (e.status || 'neu') === 'neu' && !e.vorab && !e.vorlage && e.kanal !== 'memo';
export async function vorauswerten(env, { max = 30, sperre = true } = {}) {
  const da = kiDa(env);
  if (env.VORAB === '0' || !Object.values(da).some(Boolean)) return { ausgewertet: 0 };
  await schema(env);
  // Zwei 5-Minuten-Läufe nie übereinander (ein abgebrochener Lauf gibt nach 4 Minuten frei).
  // Der kurze Lauf nach einem Webhook braucht diese Sperre nicht: jede Nachricht ist ohnehin einzeln gesperrt (nahme).
  const jetzt = Date.now();
  if (sperre) {
    const r = await env.DB.prepare(`INSERT INTO meta (k, v) VALUES ('vorab_lauf', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v WHERE CAST(meta.v AS INTEGER) < ?`).bind(String(jetzt), jetzt - 4 * 60 * 1000).run();
    if (!r.meta.changes) return { ausgewertet: 0, laeuft: true };
  }
  try {
    // Kandidaten: alles noch Rohe (Mails werden mit t = 1 abgelegt, deshalb nicht nach t filtern); Verlauf: die letzten 500 Einträge
    const lies = async sql => (await Promise.all(((await env.DB.prepare(sql).all()).results || []).map(z => zeileLesen(env, z).then(e => e.obj).catch(() => null)))).filter(Boolean);
    const offen = (await lies(`SELECT s, id, t, st, geloescht, obj, teile FROM daten WHERE s = 'eingang' AND geloescht = 0 AND (teile > 0 OR obj LIKE '%"roh":true%')`))
      .filter(vorabOffen).sort((a, b) => b.zeit.localeCompare(a.zeit));
    if (!offen.length) return { ausgewertet: 0 };
    const [projekte, kontakte, aufgaben, termine, profil] = [await alleObj(env, 'projekte'), await alleObj(env, 'kontakte'), await alleObj(env, 'aufgaben'), await alleObj(env, 'termine'), (await lesen(env, 'einstellungen', 'profil'))?.obj || {}];
    const verlauf = await lies(`SELECT s, id, t, st, geloescht, obj, teile FROM daten WHERE s = 'eingang' AND geloescht = 0 AND teile = 0 ORDER BY st DESC LIMIT 500`);
    const daten = { projekte, kontakte, aufgaben, termine, eingang: verlauf };
    const fehlerStand = Object.fromEntries(((await env.DB.prepare(`SELECT k, v FROM meta WHERE k LIKE 'vorab_fehler:%'`).all()).results || []).map(z => [z.k.slice(13), Number(z.v) || 0]));
    const liste = offen.filter(e => (fehlerStand[e.id] || 0) < 3 && !istGesperrt(e, profil.gesperrt) && !istGesperrt(e, profil.ausgeblendet)).slice(0, max);
    const ersatz = anbieterVon(modellFuer(profil)) === 'claude' ? modellFuer(profil) : STANDARD_MODELL;
    let n = 0;
    const eins = async e => {
      // Nur auswerten, was kein Gerät gerade selbst auswertet (gleiche Sperre wie /api/nehmen)
      const t = Date.now();
      const nahme = await env.DB.prepare('INSERT INTO nahme (id, von, t) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET von = excluded.von, t = excluded.t WHERE nahme.von = excluded.von OR nahme.t < ?')
        .bind(e.id, 'server', t, t - 10 * 60 * 1000).run();
      if (!nahme.meta.changes) return;
      try {
        const regel = regelZuordnung(e, daten);
        const mit = { ...e, regel, kontaktId: e.kontaktId || regel.kontaktId || '' };
        const a = ordnenAnfrage(profil, daten, mit, { jetzt: deutscheZeit() });
        let modell = modellFuer(profil, 'ordnen');
        if (!da[anbieterVon(modell)]) modell = ersatz;
        const frag = m => kiAnfrage(env, { modell: m, max_tokens: 16000, system: a.system, messages: a.messages, schema: a.schema, effort: a.effort });
        let d;
        try { d = await frag(modell); }
        catch (err) { if (anbieterVon(modell) === 'claude' || !da.claude) throw err; console.log('Vorauswerten', e.id, modell, err.message.slice(0, 160), '→ Claude'); modell = ersatz; d = await frag(modell); }
        if (d.stop !== 'ok') throw new Error('Antwort ' + d.stop);
        const vorlage = ordnenNachbereiten(jsonAus(d.text), daten, mit);
        // Neueste Fassung lesen: wurde die Nachricht inzwischen auf einem Gerät bearbeitet, nichts überschreiben
        const aktuell = (await lesen(env, 'eingang', e.id))?.obj;
        if (!vorabOffen(aktuell)) return;
        await schreiben(env, { s: 'eingang', id: e.id, t: Date.now(), obj: { ...aktuell, vorlage, vorab: d.modell || modell, vorabZeit: new Date().toISOString() } }, 'server');
        await env.DB.prepare(`DELETE FROM meta WHERE k = ?`).bind('vorab_fehler:' + e.id).run();
        n++;
      } catch (err) {
        console.log('Vorauswerten', e.id, err?.message?.slice(0, 200) || err);
        await env.DB.prepare(`INSERT INTO meta (k, v) VALUES (?, '1') ON CONFLICT(k) DO UPDATE SET v = CAST(CAST(meta.v AS INTEGER) + 1 AS TEXT)`).bind('vorab_fehler:' + e.id).run();
      } finally {
        // Sperre wieder freigeben: die App übernimmt die Vorlage
        await env.DB.prepare(`DELETE FROM nahme WHERE id = ? AND von = 'server'`).bind(e.id).run();
      }
    };
    for (let i = 0; i < liste.length; i += VORAB_PARALLEL) await Promise.all(liste.slice(i, i + VORAB_PARALLEL).map(eins));
    return { ausgewertet: n };
  } finally {
    if (sperre) await env.DB.prepare(`DELETE FROM meta WHERE k = 'vorab_lauf'`).run();
  }
}

// ---------- Projektstand im Hintergrund ----------
async function alleObj(env, s, ab = 0) {
  const { results = [] } = await env.DB.prepare('SELECT s, id, t, st, geloescht, obj, teile FROM daten WHERE s = ? AND geloescht = 0 AND t > ?').bind(s, ab).all();
  return (await Promise.all(results.map(z => zeileLesen(env, z).then(e => e.obj).catch(() => null)))).filter(Boolean);
}
export async function standLauf(env, { max = 10 } = {}) {
  if (!Object.values(kiDa(env)).some(Boolean)) return { aktualisiert: 0 };
  await schema(env);
  const projekte = (await alleObj(env, 'projekte')).filter(p => p.status !== 'abgeschlossen');
  if (!projekte.length) return { aktualisiert: 0 };
  // Nur Einträge laden, die seit dem ältesten Stand geschrieben wurden (ohne Stand: alle)
  const aeltester = projekte.some(p => !p.stand?.bis) ? 0 : Math.min(...projekte.map(p => Date.parse(p.stand.bis) || 0)) - TAG;
  const eingang = await alleObj(env, 'eingang', Math.max(0, aeltester));
  const faellig = projekte.filter(p => standEintraege(p, eingang).length).slice(0, max);
  if (!faellig.length) return { aktualisiert: 0 };
  const [kontakte, aufgaben, termine, profil] = [await alleObj(env, 'kontakte'), await alleObj(env, 'aufgaben'), await alleObj(env, 'termine'), (await lesen(env, 'einstellungen', 'profil'))?.obj || {}];
  let n = 0;
  for (const p of faellig) {
    const eintraege = standEintraege(p, eingang);
    const { system, user } = standAnfrage(p, { eintraege, kontakte, aufgaben, termine, einst: profil });
    // Modell aus den Einstellungen (Aufgabe „Projektstand“); fehlt dessen Schlüssel, nimmt der Server Claude
    let modell = modellFuer(profil, 'stand');
    if (!kiDa(env)[anbieterVon(modell)]) modell = anbieterVon(modellFuer(profil)) === 'claude' ? modellFuer(profil) : 'claude-opus-5-5';
    let d;
    try { d = await kiAnfrage(env, { modell, max_tokens: 8000, system, messages: [{ role: 'user', content: user }], schema: STAND_SCHEMA, effort: 'low' }); }
    catch (err) { console.log('Stand', p.id, err.status || '', err.message.slice(0, 200)); continue; }
    if (d.stop !== 'ok') continue;
    let antwort; try { antwort = jsonAus(d.text); } catch { continue; }
    // Neueste Fassung des Projekts nehmen, nur den Stand ersetzen
    const aktuell = (await lesen(env, 'projekte', p.id))?.obj; if (!aktuell) continue;
    const neu = standAnwenden(aktuell, antwort, { eintraege, alleIds: eingang.filter(e => e.projektId === p.id).map(e => e.id), neueId: () => 's' + zufall(5) });
    if (await schreiben(env, { s: 'projekte', id: p.id, t: Date.now(), obj: { ...aktuell, stand: neu.stand } }, 'server') !== false) n++;
  }
  return { aktualisiert: n };
}

// ---------- Verbrauch mitschreiben (für die Kostenübersicht) ----------
// Monat nach deutscher Zeit, z.B. „2026-11“
export function monatJetzt(d = new Date()) {
  const t = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit' }).formatToParts(d);
  return `${t.find(x => x.type === 'year').value}-${t.find(x => x.type === 'month').value}`;
}
// Zählt menge (Tokens, Sekunden …) und n (Anzahl Vorgänge) auf. Fehler hier dürfen nie den eigentlichen Ablauf stören.
async function zaehle(env, dienst, art, menge = 0, n = 1) {
  try {
    await schema(env);
    await env.DB.prepare('INSERT INTO verbrauch (monat, dienst, art, menge, n) VALUES (?, ?, ?, ?, ?) ON CONFLICT(monat, dienst, art) DO UPDATE SET menge = menge + excluded.menge, n = n + excluded.n')
      .bind(monatJetzt(), dienst, String(art).slice(0, 80), Number(menge) || 0, n).run();
    await env.DB.prepare(`INSERT OR IGNORE INTO meta (k, v) VALUES ('verbrauch_seit', ?)`).bind(String(Date.now())).run();
  } catch (err) { console.log('Verbrauch:', err?.message || err); }
}
// Claude-Antwort auswerten: Tokens je Modell. Bei einem Ersatzmodell (Fallback) zählt jede Runde mit ihrem eigenen Modell.
export function claudeVerbrauch(d) {
  const u = d?.usage; if (!u) return [];
  const runden = Array.isArray(u.iterations) && u.iterations.length && u.iterations.every(i => typeof i?.input_tokens === 'number') ? u.iterations.map(i => ({ ...i, model: i.model || d.model })) : [{ ...u, model: d.model }];
  return runden.map(i => ({ modell: String(i.model || 'unbekannt').slice(0, 60), ein: i.input_tokens || 0, aus: i.output_tokens || 0, cs: i.cache_creation_input_tokens || 0, cl: i.cache_read_input_tokens || 0,
    web: i.server_tool_use?.web_search_requests ?? u.server_tool_use?.web_search_requests ?? 0 }));
}
async function claudeZaehlen(env, d) {
  for (const [i, r] of claudeVerbrauch(d).entries()) {
    await zaehle(env, 'claude', r.modell + ':ein', r.ein, 1);
    await zaehle(env, 'claude', r.modell + ':aus', r.aus, 0);
    if (r.cs) await zaehle(env, 'claude', r.modell + ':cs', r.cs, 0);
    if (r.cl) await zaehle(env, 'claude', r.modell + ':cl', r.cl, 0);
    if (r.web && i === 0) await zaehle(env, 'claude', r.modell + ':web', r.web, 0);
  }
}
// Twilio rechnet selbst ab: Summen des Monats je Kategorie (US-Dollar), direkt aus dem Twilio-Konto
async function twilioAbrechnung(env, monat) {
  const [j, m] = monat.split('-').map(Number);
  const letzter = new Date(Date.UTC(j, m, 0)).getUTCDate();
  const r = await twilioApi(env, `Accounts/${env.TWILIO_SID}/Usage/Records.json?StartDate=${monat}-01&EndDate=${monat}-${String(letzter).padStart(2, '0')}&PageSize=1000`).catch(() => null);
  if (!r?.ok) return { fehler: r ? `Twilio antwortet mit ${r.status}` : 'Twilio nicht erreichbar' };
  const d = await r.json().catch(() => ({}));
  const posten = (d.usage_records || []).map(x => ({ kategorie: String(x.category || ''), text: String(x.description || x.category || ''), preis: Number(x.price) || 0, menge: Number(x.usage) || 0, einheit: String(x.usage_unit || ''), waehrung: String(x.price_unit || 'usd').toUpperCase() }));
  const summe = posten.find(x => x.kategorie === 'totalprice');
  return { summe: summe ? summe.preis : null, waehrung: summe?.waehrung || posten[0]?.waehrung || 'USD', posten: posten.filter(x => x.kategorie !== 'totalprice' && x.preis > 0) };
}

// ---------- KI-Anbieter ----------
export function kiDa(env) { return { claude: !!env.ANTHROPIC_API_KEY, openai: !!env.OPENAI_API_KEY, kimi: !!env.MOONSHOT_API_KEY }; }
const KI_SCHLUESSEL = { claude: 'ANTHROPIC_API_KEY', openai: 'OPENAI_API_KEY', kimi: 'MOONSHOT_API_KEY' };
const kiUrl = (env, a) => a === 'openai' ? (env.OPENAI_URL || ANBIETER.openai.url) : (env.MOONSHOT_URL || ANBIETER.kimi.url);
function kiFehler(text, status = 502) { const e = new Error(text); e.status = status; return e; }

// Eine Anfrage im Anthropic-Format an den passenden Anbieter. Ergebnis: { text, stop: 'ok'|'max_tokens'|'refusal', modell }
// Zählt den Verbrauch je Anbieter und Modell für die Kostenübersicht.
export async function kiAnfrage(env, { modell, system = '', messages, schema = null, effort = 'low', max_tokens = 16000 }) {
  const a = anbieterVon(modell), name = ANBIETER[a].name;
  const key = env[KI_SCHLUESSEL[a]];
  if (!key) throw kiFehler(`Für ${name} ist auf dem Server kein Schlüssel hinterlegt (${KI_SCHLUESSEL[a]}).`, 400);
  max_tokens = Math.min(Math.max(Number(max_tokens) || 16000, 256), 32000);
  if (a === 'claude') {
    const r = await fetch((env.ANTHROPIC_URL || 'https://api.anthropic.com') + '/v1/messages', { method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: modell, max_tokens, system, messages, output_config: { effort: effort || 'low', ...(schema ? { format: { type: 'json_schema', schema } } : {}) } }) });
    const t = await r.text();
    if (!r.ok) throw kiFehler(kiFehlerText(name, r.status, t), r.status);
    const d = JSON.parse(t);
    await claudeZaehlen(env, d).catch(() => {});
    return { text: (d.content || []).filter(b => b.type === 'text').map(b => b.text).join(''), stop: d.stop_reason === 'refusal' ? 'refusal' : d.stop_reason === 'max_tokens' ? 'max_tokens' : 'ok', modell: d.model || modell };
  }
  const schicken = streng => fetch(kiUrl(env, a) + '/chat/completions', { method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'content-type': 'application/json' },
    body: JSON.stringify(zuChat({ modell, system, messages, schema, effort, max_tokens }, { streng })) });
  let r = await schicken(true), t = await r.text();
  // Manche Modelle kennen json_schema oder reasoning_effort nicht: einmal einfacher fragen
  if (r.status === 400 && /response_format|json_schema|reasoning|unsupported|not supported/i.test(t)) { r = await schicken(false); t = await r.text(); }
  if (!r.ok) throw kiFehler(kiFehlerText(name, r.status, t), r.status);
  const x = ausChat(JSON.parse(t), modell);
  const v = x.verbrauch;
  await zaehle(env, a, v.modell + ':ein', v.ein, 1);
  await zaehle(env, a, v.modell + ':aus', v.aus, 0);
  if (v.cl) await zaehle(env, a, v.modell + ':cl', v.cl, 0);
  return { text: x.text, stop: x.stop, modell: v.modell };
}

function kiFehlerText(name, status, roh) {
  let m = ''; try { const j = JSON.parse(roh); m = j.error?.message || j.error?.type || j.message || ''; } catch { m = String(roh || '').slice(0, 200); }
  if (status === 401) return `${name}: Schlüssel ungültig. Bitte das Secret auf dem Server prüfen.`;
  if (status === 402) return `${name}: Kein Guthaben mehr. Bitte beim Anbieter aufladen.`;
  if (status === 403) return `${name}: Keine Berechtigung für dieses Modell.${m ? ' ' + m : ''}`;
  if (status === 404) return `${name}: Dieses Modell gibt es nicht (mehr). Bitte in den Einstellungen ein anderes wählen.${m ? ' ' + m : ''}`;
  if (status === 429) return `${name}: Zu viele Anfragen oder Guthaben aufgebraucht. ${m}`.trim();
  return `${name}-Fehler (${status})${m ? ': ' + m : ''}`;
}

// Welche Modelle es bei den eingerichteten Anbietern wirklich gibt (kostet nichts)
async function kiModelle(env) {
  const da = kiDa(env), aus = { da };
  for (const a of ['openai', 'kimi']) {
    if (!da[a]) continue;
    try {
      const r = await fetch(kiUrl(env, a) + '/models', { headers: { Authorization: 'Bearer ' + env[KI_SCHLUESSEL[a]] } });
      if (!r.ok) { aus[a] = { fehler: kiFehlerText(ANBIETER[a].name, r.status, await r.text()) }; continue; }
      aus[a] = { modelle: chatModelle(a, (await r.json()).data || []) };
    } catch (err) { aus[a] = { fehler: err.message }; }
  }
  return aus;
}
