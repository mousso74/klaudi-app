// klaudi-Server: verbindet die WhatsApp Business Cloud API mit der klaudi-App.
// Läuft als Cloudflare Worker. Nachrichten werden 30 Tage in KV gepuffert, bis die App sie abholt.
//
// Secrets (wrangler secret put …):
//   WA_TOKEN       Dauerhaftes Zugriffstoken (System-User) der Meta-App
//   WA_PHONE_ID    Phone-Number-ID der WhatsApp-Nummer
//   APP_SECRET     App-Geheimnis der Meta-App (prüft die Signatur der Webhooks)
//   VERIFY_TOKEN   Frei gewählter Text, identisch in Meta bei „Webhook verifizieren“
//   APP_TOKEN      Frei gewählter langer Zufallswert, identisch in klaudi → Einstellungen → Zugangsschlüssel
// Variablen (wrangler.toml): GRAPH_VERSION, APP_ORIGIN

const TTL = 60 * 60 * 24 * 30;
const MAX_BILD = 4 * 1024 * 1024;

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const cors = {
      'Access-Control-Allow-Origin': env.APP_ORIGIN || '*',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Vary': 'Origin'
    };
    const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', ...cors } });

    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });

    // --- Meta-Webhook ---
    if (url.pathname === '/webhook' && req.method === 'GET') {
      if (url.searchParams.get('hub.mode') === 'subscribe' && url.searchParams.get('hub.verify_token') === env.VERIFY_TOKEN) {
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
        for (const m of v.messages || []) await speichereNachricht(env, m, namen[m.from]);
      }
      return new Response('ok'); // Meta erwartet schnell 200
    }

    // --- API für die App ---
    if (url.pathname.startsWith('/api/')) {
      if (!env.APP_TOKEN || req.headers.get('Authorization') !== 'Bearer ' + env.APP_TOKEN) return json({ fehler: 'Nicht berechtigt' }, 401);

      if (url.pathname === '/api/eingang' && req.method === 'GET') {
        const seit = Number(url.searchParams.get('seit') || 0);
        const nachrichten = [];
        let cursor;
        do {
          const liste = await env.KLAUDI.list({ prefix: 'm:', cursor });
          for (const k of liste.keys) {
            const ts = Number(k.name.split(':')[1]);
            if (ts > seit) { const n = await env.KLAUDI.get(k.name, 'json'); if (n) nachrichten.push(n); }
          }
          cursor = liste.list_complete ? null : liste.cursor;
        } while (cursor);
        nachrichten.sort((a, b) => a.empfangen - b.empfangen);
        const stand = nachrichten.length ? nachrichten[nachrichten.length - 1].empfangen : seit;
        return json({ nachrichten, stand });
      }

      if (url.pathname === '/api/senden' && req.method === 'POST') {
        const { an, text } = await req.json();
        const to = nummer(an);
        if (!to || !text) return json({ fehler: 'Empfänger oder Text fehlt' }, 400);
        const r = await fetch(`https://graph.facebook.com/${env.GRAPH_VERSION || 'v23.0'}/${env.WA_PHONE_ID}/messages`, {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + env.WA_TOKEN, 'Content-Type': 'application/json' },
          body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'text', text: { preview_url: false, body: text } })
        });
        const antwort = await r.json().catch(() => ({}));
        if (!r.ok) {
          // 131047 = 24-Stunden-Fenster abgelaufen → nur noch mit freigegebener Vorlage möglich
          const code = antwort?.error?.code;
          return json({ fehler: code === 131047 ? 'Das 24-Stunden-Fenster ist abgelaufen. Bitte normal über WhatsApp schreiben.' : (antwort?.error?.message || 'Senden fehlgeschlagen'), code }, 502);
        }
        return json({ ok: true, id: antwort.messages?.[0]?.id });
      }

      if (url.pathname === '/api/status') return json({ ok: true, version: 1 });
    }

    return new Response('klaudi-Server läuft.', { headers: cors });
  }
};

async function speichereNachricht(env, m, name) {
  const empfangen = Date.now();
  const n = { id: m.id, von: m.from, name: name || '', zeit: Number(m.timestamp) * 1000 || empfangen, empfangen, kanal: 'wa', text: '', fotos: [] };
  if (m.type === 'text') n.text = m.text?.body || '';
  else if (m.type === 'image') {
    n.text = m.image?.caption || '';
    const bild = await medienLaden(env, m.image?.id).catch(() => null);
    if (bild) n.fotos.push(bild); else n.text += (n.text ? '\n' : '') + '[Foto konnte nicht geladen werden]';
  }
  else if (m.type === 'audio') n.text = '[Sprachnachricht – bitte in WhatsApp anhören]';
  else if (m.type === 'document') n.text = `[Dokument: ${m.document?.filename || 'Datei'}] ${m.document?.caption || ''}`.trim();
  else if (m.type === 'location') n.text = `[Standort: ${m.location?.name || ''} ${m.location?.address || ''} ${m.location?.latitude},${m.location?.longitude}]`;
  else if (m.type === 'button' || m.type === 'interactive') n.text = m.button?.text || m.interactive?.button_reply?.title || m.interactive?.list_reply?.title || '';
  else n.text = `[${m.type}]`;
  if (m.context?.id) n.antwortAuf = m.context.id;
  await env.KLAUDI.put(`m:${String(empfangen).padStart(14, '0')}:${m.id}`, JSON.stringify(n), { expirationTtl: TTL });
}

async function medienLaden(env, id) {
  if (!id) return null;
  const v = env.GRAPH_VERSION || 'v23.0';
  const meta = await (await fetch(`https://graph.facebook.com/${v}/${id}`, { headers: { Authorization: 'Bearer ' + env.WA_TOKEN } })).json();
  if (!meta.url || (meta.file_size && meta.file_size > MAX_BILD)) return null;
  const r = await fetch(meta.url, { headers: { Authorization: 'Bearer ' + env.WA_TOKEN } });
  const buf = new Uint8Array(await r.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return `data:${meta.mime_type || 'image/jpeg'};base64,${btoa(bin)}`;
}

async function signaturOk(roh, header, secret) {
  if (!secret || !header?.startsWith('sha256=')) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(roh)));
  const hex = [...sig].map(b => b.toString(16).padStart(2, '0')).join('');
  const erwartet = header.slice(7);
  if (hex.length !== erwartet.length) return false;
  let diff = 0;
  for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ erwartet.charCodeAt(i);
  return diff === 0;
}

function nummer(tel) {
  let n = String(tel || '').replace(/[^\d+]/g, '');
  if (n.startsWith('+')) n = n.slice(1); else if (n.startsWith('00')) n = n.slice(2); else if (n.startsWith('0')) n = '49' + n.slice(1);
  return n;
}
