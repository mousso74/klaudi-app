// KI-Anbieter: Claude (Anthropic), ChatGPT (OpenAI), Kimi (Moonshot).
// Wird von der App und vom Server benutzt. Kein Schlüssel in dieser Datei: die liegen nur als Secrets auf dem Server.
// Die Anfragen der App sind im Anthropic-Format (system, messages, output_config). Für OpenAI und Kimi
// übersetzt diese Datei sie ins Chat-Completions-Format und die Antwort zurück.

export const STANDARD_MODELL = 'claude-opus-5-5';

export const ANBIETER = {
  claude: { name: 'Claude', firma: 'Anthropic', secret: 'ANTHROPIC_API_KEY' },
  openai: { name: 'ChatGPT', firma: 'OpenAI', secret: 'OPENAI_API_KEY', url: 'https://api.openai.com/v1' },
  kimi: { name: 'Kimi', firma: 'Moonshot', secret: 'MOONSHOT_API_KEY', url: 'https://api.moonshot.ai/v1' },
};

// Auswahl in den Einstellungen. stufe: stark = für Entwürfe und schwierige Zuordnung, guenstig = für Routine.
// Modell-IDs von OpenAI und Kimi ändern sich oft: der Server prüft beim Deploy, welche es wirklich gibt (/api/ki/modelle).
export const MODELLE = [
  { id: 'claude-opus-5-5', anbieter: 'claude', name: 'Claude Opus 5.5', stufe: 'stark' },
  { id: 'claude-sonnet-5-5', anbieter: 'claude', name: 'Claude Sonnet 5.5', stufe: 'mittel' },
  { id: 'claude-haiku-5-5', anbieter: 'claude', name: 'Claude Haiku 5.5', stufe: 'guenstig' },
  { id: 'gpt-6.2-astra', anbieter: 'openai', name: 'GPT-6.2 Astra', stufe: 'stark' },
  { id: 'gpt-6.2-sol', anbieter: 'openai', name: 'GPT-6.2 Sol', stufe: 'mittel' },
  { id: 'gpt-6-luna', anbieter: 'openai', name: 'GPT-6 Luna', stufe: 'guenstig' },
  { id: 'gpt-4o-mini', anbieter: 'openai', name: 'GPT-4o mini', stufe: 'guenstig' },
  { id: 'kimi-k3', anbieter: 'kimi', name: 'Kimi K3', stufe: 'stark' },
  { id: 'kimi-k3.1-pro', anbieter: 'kimi', name: 'Kimi K3.1 Pro', stufe: 'mittel' },
];

// Aufgaben, für die man ein eigenes Modell wählen kann
export const AUFGABEN = {
  ordnen: { name: 'Eingänge einordnen', text: 'Zuordnen, Termine, Aufgaben und Antwortentwürfe zu jeder neuen Nachricht' },
  sprechen: { name: 'Fragen und Diktate', text: 'Was du per Sprache fragst oder diktierst' },
  ueberarbeiten: { name: 'Entwürfe überarbeiten', text: 'Wenn du einen Entwurf mit einer Anweisung änderst' },
  stand: { name: 'Projektstand', text: 'Fortschreiben des Projektstands, auch stündlich im Hintergrund' },
};

export function anbieterVon(modell) {
  const m = String(modell || '').toLowerCase();
  if (/^(gpt|chatgpt|o\d)/.test(m)) return 'openai';
  if (/^(kimi|moonshot)/.test(m)) return 'kimi';
  return 'claude';
}

export function modellFuer(einst = {}, aufgabe = '') {
  return (aufgabe && einst.modelle?.[aufgabe]) || einst.modell || STANDARD_MODELL;
}

// Lesbarer Name, auch für Modelle außerhalb der Liste (z.B. „gpt-6.1-terra“ → „GPT-6.1 Terra“)
export function modellName(id) {
  const k = MODELLE.find(m => m.id === id); if (k) return k.name;
  const s = String(id || '');
  if (/^claude-/.test(s)) return 'Claude ' + s.replace(/^claude-/, '').replace(/-(\d+)-(\d+)$/, ' $1.$2').replace(/-(\d+)$/, ' $1').replace(/^\w/, c => c.toUpperCase());
  if (/^gpt-/i.test(s)) return 'GPT-' + s.slice(4).replace(/-(\w)/g, (_, c) => ' ' + c.toUpperCase());
  if (/^kimi-/i.test(s)) return 'Kimi ' + s.slice(5).replace(/^\w/, c => c.toUpperCase()).replace(/-(\w)/g, (_, c) => ' ' + c.toUpperCase());
  return s;
}

// Claude-Modelle ohne serverseitiges Ersatzmodell bei Ablehnung (Haiku)
export const mitErsatzmodell = modell => /^claude-(fable|opus-5|sonnet-5-5)/.test(String(modell));

const JSON_HINWEIS = schema => `\n\nAntworte ausschließlich mit einem einzigen JSON-Objekt, ohne Text davor oder danach und ohne Markdown. Es muss genau diesem JSON-Schema entsprechen (alle Felder angeben, leere Strings oder leere Listen, wenn nichts passt):\n${JSON.stringify(schema)}`;

// Anthropic-Inhalt (String oder Blöcke) → Chat-Completions-Inhalt
function inhalt(c) {
  if (typeof c === 'string') return c;
  const teile = (c || []).map(b => {
    if (b.type === 'text') return { type: 'text', text: b.text };
    if (b.type === 'image' && b.source?.type === 'base64') return { type: 'image_url', image_url: { url: `data:${b.source.media_type};base64,${b.source.data}` } };
    if (b.type === 'image' && b.source?.type === 'url') return { type: 'image_url', image_url: { url: b.source.url } };
    return null;
  }).filter(Boolean);
  return teile.every(t => t.type === 'text') ? teile.map(t => t.text).join('\n\n') : teile;
}

// Anfrage im Anthropic-Format → Body für /chat/completions.
// streng = false: ohne json_schema und ohne reasoning_effort (zweiter Versuch, wenn ein Modell das nicht kann)
export function zuChat({ modell, system = '', messages = [], schema = null, effort = '', max_tokens = 16000 }, { streng = true } = {}) {
  const anbieter = anbieterVon(modell);
  const sysText = Array.isArray(system) ? system.map(b => b.text || '').join('\n\n') : String(system || '');
  const schemaImText = schema && (anbieter === 'kimi' || !streng);
  const nachrichten = [];
  if (sysText || schemaImText) nachrichten.push({ role: 'system', content: sysText + (schemaImText ? JSON_HINWEIS(schema) : '') });
  for (const m of messages) nachrichten.push({ role: m.role, content: inhalt(m.content) });
  const body = { model: modell, messages: nachrichten };
  if (anbieter === 'openai') {
    body.max_completion_tokens = max_tokens;
    if (streng && ['low', 'medium', 'high'].includes(effort)) body.reasoning_effort = effort;
    if (schema) body.response_format = streng ? { type: 'json_schema', json_schema: { name: 'antwort', strict: true, schema } } : { type: 'json_object' };
  } else {
    body.max_tokens = max_tokens;
    if (schema) body.response_format = { type: 'json_object' };
  }
  return body;
}

// Antwort von /chat/completions → { text, stop, verbrauch: { modell, ein, aus, cl } }
export function ausChat(d, modell = '') {
  const c = d?.choices?.[0] || {}, msg = c.message || {};
  let text = typeof msg.content === 'string' ? msg.content : Array.isArray(msg.content) ? msg.content.map(t => t.text || '').join('') : '';
  const stop = msg.refusal ? 'refusal' : c.finish_reason === 'length' ? 'max_tokens' : c.finish_reason === 'content_filter' ? 'refusal' : 'ok';
  const u = d?.usage || {};
  const cl = u.prompt_tokens_details?.cached_tokens ?? u.cached_tokens ?? 0;
  return { text, stop, verbrauch: { modell: String(d?.model || modell || 'unbekannt').slice(0, 60), ein: Math.max(0, (u.prompt_tokens || 0) - cl), aus: u.completion_tokens || 0, cl } };
}

// JSON aus einer Antwort holen, auch wenn ein Modell ```json …``` oder Text drumherum schreibt
export function jsonAus(text) {
  const t = String(text || '').trim();
  try { return JSON.parse(t); } catch {}
  const zaun = /```(?:json)?\s*([\s\S]*?)```/.exec(t);
  if (zaun) { try { return JSON.parse(zaun[1]); } catch {} }
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch {} }
  throw new Error('Die KI hat keine lesbare Antwort geliefert. Bitte nochmal versuchen oder ein anderes Modell wählen.');
}

// Liste der Modelle eines Anbieters (GET /models) auf Chat-Modelle eingrenzen
export function chatModelle(anbieter, liste = []) {
  const ids = liste.map(m => String(m?.id || m)).filter(Boolean);
  if (anbieter === 'openai') return ids.filter(id => /^(gpt|o\d|chatgpt)/.test(id) && !/(audio|realtime|image|tts|transcribe|embedding|search|moderation|instruct|codex|-pro\b)/.test(id)).sort();
  if (anbieter === 'kimi') return ids.filter(id => /^(kimi|moonshot)/.test(id) && !/(vision-preview|embedding)/.test(id)).sort();
  return ids.sort();
}
