import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kostenRechnen, kostenCsv, kostenEinstellungen, claudePreis, kiPreis, euro, STANDARD } from '../js/kosten.js';

const fast = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg || ''} ${a} ≠ ${b}`);

test('Claude-Preise: genaue Modelle, Varianten, unbekannte Modelle', () => {
  assert.deepEqual(claudePreis('claude-opus-5-5'), { ein: 4, aus: 20, cs: 5, cl: 0.2, bekannt: true });
  assert.equal(claudePreis('claude-sonnet-5-5').cl, 0.1);
  assert.equal(claudePreis('claude-opus-4-8').cl, 0.5, 'ohne eigenen Cache-Preis: 10 % vom Eingang');
  assert.equal(claudePreis('claude-opus-5').ein, 5, 'Opus 5 nicht mit Opus 5.5 verwechseln');
  assert.equal(claudePreis('claude-haiku-5-5').aus, 0.5);
  const u = claudePreis('claude-irgendwas-9');
  assert.equal(u.bekannt, false); assert.equal(u.ein, 4);
});

test('Kosten rechnen: Claude, KugelAudio, Abschreiben, Fixkosten, Summe', () => {
  const r = kostenRechnen({ verbrauch: [
    { dienst: 'claude', art: 'claude-opus-5-5:ein', menge: 2e6, n: 120 },
    { dienst: 'claude', art: 'claude-opus-5-5:aus', menge: 3e5, n: 0 },
    { dienst: 'claude', art: 'claude-opus-5-5:cl', menge: 1e6, n: 0 },
    { dienst: 'claude', art: 'claude-opus-5-5:cs', menge: 1e5, n: 0 },
    { dienst: 'claude', art: 'claude-opus-5-5:web', menge: 3, n: 0 },
    { dienst: 'claude', art: 'claude-haiku-5-5:ein', menge: 1e6, n: 4 },
    { dienst: 'claude', art: 'claude-haiku-5-5:aus', menge: 1e6, n: 0 },
    { dienst: 'kugel', art: 'sekunden', menge: 600, n: 20 },
    { dienst: 'kugel', art: 'zeichen', menge: 9000, n: 0 },
    { dienst: 'cloudflare', art: 'abschreiben', menge: 120, n: 2 },
  ], dienste: { unipile: true } }, {});
  const c = r.dienste.find(d => d.id === 'claude');
  // Opus 5.5: 2 Mio. × 4 + 0,3 Mio. × 20 + 1 Mio. × 0,20 + 0,1 Mio. × 5 = 14,70 $ + 3 Suchen × 0,01 $ = 14,73 $
  fast(c.posten.find(p => /Opus 5.5/.test(p.text)).eur, 14.73 * 0.86);
  fast(c.posten.find(p => /Haiku 5.5/.test(p.text)).eur, 0.6 * 0.86);
  assert.match(c.posten[1].text, /Opus 5.5: 120 Anfragen/);
  assert.match(c.posten[1].menge, /3,10 Mio\. Tokens rein, 300 Tsd\. raus \(davon 1,00 Mio\. aus dem Cache\), 3 Websuchen/);
  const k = r.dienste.find(d => d.id === 'kugel');
  fast(k.eur, 0.5); assert.equal(k.posten[0].annahme, true); assert.match(k.posten[0].menge, /10,0 Min\. Audio/);
  fast(r.dienste.find(d => d.id === 'cloudflare').eur, 2 * 0.00051 * 0.86);
  assert.deepEqual(r.fix.map(f => [f.id, f.eur]), [['unipile', 49]]);
  fast(r.summe, r.laufend + 49);
  assert.deepEqual(r.hinweise, []);
});

test('Twilio: echte Abrechnung schlägt Schätzung, nur feinste Kategorien, Fehler → Schätzung mit Hinweis', () => {
  const verbrauch = [{ dienst: 'twilio', art: 'anruf', menge: 0, n: 3 }, { dienst: 'twilio', art: 'aufnahme', menge: 90, n: 3 }];
  const twilio = { summe: 2.5, waehrung: 'USD', posten: [
    { kategorie: 'calls', text: 'Voice Minutes', preis: 1, menge: 4, einheit: 'minutes' },
    { kategorie: 'calls-inbound', text: 'Inbound Voice Minutes', preis: 1, menge: 4, einheit: 'minutes' },
    { kategorie: 'phonenumbers', text: 'Phone Numbers', preis: 1.5, menge: 1, einheit: 'numbers' }] };
  let t = kostenRechnen({ verbrauch, twilio }).dienste.find(d => d.id === 'twilio');
  assert.equal(t.quelle, 'laut Twilio'); fast(t.eur, 2.5 * 0.86);
  assert.deepEqual(t.posten.map(p => p.text), ['3 Anrufe auf der Mailbox', 'Inbound Voice Minutes', 'Phone Numbers']);
  t = kostenRechnen({ verbrauch, twilio: { ...twilio, waehrung: 'EUR' } }).dienste.find(d => d.id === 'twilio');
  fast(t.eur, 2.5, 'Euro-Konto wird nicht umgerechnet');
  const r = kostenRechnen({ verbrauch, twilio: { fehler: 'Twilio antwortet mit 500' } });
  t = r.dienste.find(d => d.id === 'twilio');
  assert.equal(t.quelle, 'geschätzt');
  // (90 s Aufnahme + 3 × 15 s Ansage) = 2,25 Min. × 0,01 $ + 1,5 Min. × 0,0025 $ + 1,15 $ Nummer
  fast(t.eur, (2.25 * 0.01 + 1.5 * 0.0025 + 1.15) * 0.86);
  assert.match(r.hinweise[0], /Twilio-Abrechnung nicht abrufbar/);
});

test('Eigene Preise: Dollarkurs, KugelAudio, Fixkosten ändern und ergänzen; inaktive Dienste ohne Annahme-Fixkosten', () => {
  const e = kostenEinstellungen({ usdEur: 0.9, kugelEurMin: 0.08, fix: [{ id: 'unipile', eur: 55 }, { id: 'fx1', name: 'Domain', eur: 2 }] });
  assert.equal(e.usdEur, 0.9); assert.equal(e.kugelEurMin, 0.08); assert.equal(e.eigeneKugel, true);
  assert.deepEqual(e.fix.map(f => [f.id, f.eur, f.annahme]), [['unipile', 55, false], ['cloudflare', 0, true], ['kugel', 0, true], ['fx1', 2, false]]);
  assert.equal(kostenEinstellungen({}).usdEur, STANDARD.usdEur);
  assert.equal(kostenEinstellungen(undefined).fix.length, STANDARD.fix.length);
  const r = kostenRechnen({ verbrauch: [{ dienst: 'kugel', art: 'sekunden', menge: 60, n: 1 }], dienste: { unipile: false } }, { kugelEurMin: 0.08, fix: [{ id: 'fx1', name: 'Domain', eur: 2 }] });
  fast(r.dienste[0].eur, 0.08); assert.equal(r.dienste[0].posten[0].annahme, false);
  assert.deepEqual(r.fix.map(f => f.id), ['fx1'], 'Unipile ist nicht eingerichtet → keine angenommene Pauschale');
  fast(r.summe, 2.08);
});

test('Datei (CSV) und Euro-Format', () => {
  const r = kostenRechnen({ verbrauch: [{ dienst: 'kugel', art: 'sekunden', menge: 600, n: 2 }], dienste: { unipile: true } });
  const csv = kostenCsv('2026-11', r);
  assert.ok(csv.startsWith('﻿Monat;Dienst;Posten;Menge;Euro;Quelle\r\n'));
  assert.match(csv, /2026-11;"KugelAudio \(Vorlesen\)";"2× vorgelesen";"10,0 Min\. Audio, 0 Zeichen";0,5000;"gemessen \(Annahme\)"/);
  assert.match(csv, /2026-11;"Unipile \(WhatsApp\)";"Fixkosten";"1 Monat";49,0000;"Annahme"/);
  assert.match(csv, /"Summe";;;49,5000;"Dollarkurs 0,86"/);
  assert.equal(euro(12.5).replace(/\s/g, ' '), '12,50 €');
  assert.equal(euro(0.004).replace(/\s/g, ' '), '< 0,01 €');
  assert.equal(euro(0).replace(/\s/g, ' '), '0,00 €');
});

test('ChatGPT und Kimi: eigene Dienste, Listenpreis als „ca.“, Cache, unbekannte Modelle teuer geschätzt', () => {
  assert.deepEqual(kiPreis('openai', 'gpt-6.2-sol'), { ein: 2, aus: 10, cs: 2, cl: 0.1, bekannt: true, listenpreis: true });
  assert.equal(kiPreis('openai', 'gpt-6.2-sol-2026-11-01').bekannt, true, 'Datums-Variante');
  assert.equal(kiPreis('openai', 'gpt-6').bekannt, false);
  assert.equal(kiPreis('openai', 'gpt-99').ein, 8, 'unbekannt → wie Astra');
  assert.equal(kiPreis('kimi', 'kimi-k2.6').aus, 4);
  assert.equal(kiPreis('claude', 'claude-haiku-5-5').ein, 0.1, 'Claude über dieselbe Funktion');
  const r = kostenRechnen({ verbrauch: [
    { dienst: 'openai', art: 'gpt-6.2-sol:ein', menge: 1e6, n: 10 },
    { dienst: 'openai', art: 'gpt-6.2-sol:aus', menge: 1e5, n: 0 },
    { dienst: 'openai', art: 'gpt-6.2-sol:cl', menge: 1e6, n: 0 },
    { dienst: 'kimi', art: 'kimi-k3:ein', menge: 1e6, n: 2 },
    { dienst: 'kimi', art: 'kimi-k3:aus', menge: 1e6, n: 0 },
    { dienst: 'kimi', art: 'kimi-k9:ein', menge: 1e6, n: 1 },
  ], dienste: { claude: true, openai: true, kimi: true } }, {});
  const o = r.dienste.find(d => d.id === 'openai'), k = r.dienste.find(d => d.id === 'kimi');
  assert.equal(o.name, 'ChatGPT (OpenAI)'); assert.equal(k.name, 'Kimi (Moonshot)');
  // 1 Mio. × 2 + 0,1 Mio. × 10 + 1 Mio. × 0,10 = 3,10 $
  fast(o.eur, 3.1 * 0.86);
  assert.match(o.posten[0].text, /GPT-6.2 Sol: 10 Anfragen/); assert.equal(o.posten[0].annahme, true);
  fast(k.posten.find(p => /K3:/.test(p.text)).eur, 18 * 0.86);
  assert.equal(r.dienste.find(d => d.id === 'claude').posten.length, 0, 'Claude aktiv, aber ohne Verbrauch');
  assert.ok(r.hinweise.some(h => /kimi-k9.*wie Kimi K3/.test(h)));
  assert.ok(!r.dienste.some(d => d.id === 'openai' && d.posten.length === 0));
  // nicht eingerichtet und nichts verbraucht: kein Eintrag
  assert.ok(!kostenRechnen({ verbrauch: [], dienste: { claude: true } }, {}).dienste.some(d => d.id === 'openai'));
});
