// KI-Anbieter: Übersetzung Anthropic-Format ↔ Chat Completions, Modellwahl je Aufgabe
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anbieterVon, modellFuer, zuChat, ausChat, jsonAus, chatModelle, modellName, mitErsatzmodell, MODELLE, STANDARD_MODELL } from '../js/anbieter.js';

const SCHEMA = { type: 'object', additionalProperties: false, required: ['a'], properties: { a: { type: 'string' } } };

test('Anbieter am Modellnamen erkennen', () => {
  assert.equal(anbieterVon('claude-haiku-5-5'), 'claude');
  assert.equal(anbieterVon('gpt-6.2-sol'), 'openai');
  assert.equal(anbieterVon('o4-mini'), 'openai');
  assert.equal(anbieterVon('kimi-k3'), 'kimi');
  assert.equal(anbieterVon('moonshot-v1-128k'), 'kimi');
  assert.equal(anbieterVon(''), 'claude');
  assert.ok(MODELLE.every(m => anbieterVon(m.id) === m.anbieter), 'Liste passt zur Erkennung');
});

test('Modell je Aufgabe: Aufgabe vor Standard vor Opus 5.5', () => {
  assert.equal(modellFuer({}, 'ordnen'), STANDARD_MODELL);
  assert.equal(modellFuer({ modell: 'claude-sonnet-5-5' }, 'ordnen'), 'claude-sonnet-5-5');
  assert.equal(modellFuer({ modell: 'claude-sonnet-5-5', modelle: { stand: 'claude-haiku-5-5', ordnen: '' } }, 'stand'), 'claude-haiku-5-5');
  assert.equal(modellFuer({ modell: 'claude-sonnet-5-5', modelle: { stand: 'claude-haiku-5-5', ordnen: '' } }, 'ordnen'), 'claude-sonnet-5-5');
});

test('OpenAI: json_schema streng, reasoning_effort, Bilder als data-URL, System vorne', () => {
  const b = zuChat({ modell: 'gpt-6.2-sol', system: 'Du bist klaudi.', schema: SCHEMA, effort: 'low', max_tokens: 9000,
    messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'QUJD' } }, { type: 'text', text: 'Was ist das?' }] }] });
  assert.equal(b.model, 'gpt-6.2-sol');
  assert.deepEqual(b.messages[0], { role: 'system', content: 'Du bist klaudi.' });
  assert.deepEqual(b.messages[1].content[0], { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,QUJD' } });
  assert.deepEqual(b.messages[1].content[1], { type: 'text', text: 'Was ist das?' });
  assert.equal(b.max_completion_tokens, 9000); assert.equal(b.max_tokens, undefined);
  assert.equal(b.reasoning_effort, 'low');
  assert.deepEqual(b.response_format, { type: 'json_schema', json_schema: { name: 'antwort', strict: true, schema: SCHEMA } });
  // zweiter Versuch: einfach
  const e = zuChat({ modell: 'gpt-6.2-sol', system: 'S', schema: SCHEMA, effort: 'low', messages: [{ role: 'user', content: 'x' }] }, { streng: false });
  assert.deepEqual(e.response_format, { type: 'json_object' }); assert.equal(e.reasoning_effort, undefined);
  assert.match(e.messages[0].content, /JSON-Schema/); assert.match(e.messages[0].content, /"required":\["a"\]/);
  // reiner Text bleibt String, ohne Schema kein response_format
  const t = zuChat({ modell: 'gpt-6-luna', messages: [{ role: 'user', content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }] }] });
  assert.equal(t.messages.length, 1); assert.equal(t.messages[0].content, 'a\n\nb'); assert.equal(t.response_format, undefined);
});

test('Kimi: json_object und Schema im System-Text, max_tokens', () => {
  const b = zuChat({ modell: 'kimi-k3', system: 'Du bist klaudi.', schema: SCHEMA, effort: 'high', messages: [{ role: 'user', content: 'hi' }] });
  assert.deepEqual(b.response_format, { type: 'json_object' });
  assert.equal(b.max_tokens, 16000); assert.equal(b.reasoning_effort, undefined);
  assert.match(b.messages[0].content, /^Du bist klaudi\.[\s\S]*JSON-Schema/);
});

test('Antwort zurück: Text, Stopp-Grund, Tokens mit Cache', () => {
  const x = ausChat({ model: 'gpt-6.2-sol-2026-11-01', choices: [{ finish_reason: 'stop', message: { content: '{"a":"b"}' } }], usage: { prompt_tokens: 1000, completion_tokens: 50, prompt_tokens_details: { cached_tokens: 600 } } });
  assert.equal(x.text, '{"a":"b"}'); assert.equal(x.stop, 'ok');
  assert.deepEqual(x.verbrauch, { modell: 'gpt-6.2-sol-2026-11-01', ein: 400, aus: 50, cl: 600 });
  assert.equal(ausChat({ choices: [{ finish_reason: 'length', message: { content: '{' } }] }).stop, 'max_tokens');
  assert.equal(ausChat({ choices: [{ finish_reason: 'stop', message: { content: null, refusal: 'Nein' } }] }).stop, 'refusal');
  assert.equal(ausChat({ model: 'kimi-k3', choices: [{ message: { content: 'x' } }], usage: { prompt_tokens: 10, completion_tokens: 2, cached_tokens: 4 } }).verbrauch.cl, 4);
});

test('JSON auch aus Markdown-Zaun oder mit Text drumherum', () => {
  assert.deepEqual(jsonAus('{"a":1}'), { a: 1 });
  assert.deepEqual(jsonAus('```json\n{"a":2}\n```'), { a: 2 });
  assert.deepEqual(jsonAus('Hier: {"a":3} fertig'), { a: 3 });
  assert.throws(() => jsonAus('kein json'), /keine lesbare Antwort/);
});

test('Modell-Listen der Anbieter auf Chat-Modelle eingrenzen, Namen', () => {
  assert.deepEqual(chatModelle('openai', [{ id: 'gpt-6.2-sol' }, { id: 'gpt-realtime-2' }, { id: 'text-embedding-3-large' }, { id: 'gpt-5.5-pro' }, { id: 'gpt-6-luna' }]), ['gpt-6-luna', 'gpt-6.2-sol']);
  assert.deepEqual(chatModelle('kimi', [{ id: 'kimi-k3' }, { id: 'moonshot-v1-embedding' }]), ['kimi-k3']);
  assert.equal(modellName('gpt-6.1-terra'), 'GPT-6.1 Terra');
  assert.equal(modellName('kimi-k2.7-code'), 'Kimi K2.7 Code');
  assert.equal(modellName('claude-opus-5'), 'Claude Opus 5');
  assert.equal(modellName('claude-haiku-5-5'), 'Claude Haiku 5.5');
  assert.equal(mitErsatzmodell('claude-opus-5-5'), true);
  assert.equal(mitErsatzmodell('claude-sonnet-5-5'), true);
  assert.equal(mitErsatzmodell('claude-haiku-5-5'), false);
});
