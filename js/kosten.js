// Kostenübersicht: Der Server zählt den Verbrauch (Tokens, Sekunden, Anrufe), hier wird er mit Preisen bewertet.
// Preise pflegen: in dieser Datei (Standard) oder in der App unter Einstellungen → Kosten (Dollarkurs, KugelAudio, Fixkosten).
// Alle Preise ohne Gewähr; „annahme: true“ heißt: nicht aus einer Rechnung, sondern geschätzt oder aus der Preisliste.

import { modellName as kiModellName } from './anbieter.js';

export const PREISE_STAND = '30.11.2026';

// Claude: US-Dollar je 1 Mio. Tokens (Anthropic-Preisliste). cs = Cache schreiben (5 Min.), cl = Cache lesen.
export const CLAUDE_PREISE = {
  'claude-fable-5-2': { ein: 8, aus: 40, cl: 0.20 },
  'claude-fable-5-1': { ein: 10, aus: 50 },
  'claude-fable-5': { ein: 10, aus: 50 },
  'claude-opus-5-5': { ein: 4, aus: 20, cl: 0.20 },
  'claude-opus-5': { ein: 5, aus: 25 },
  'claude-opus-4-8': { ein: 5, aus: 25 },
  'claude-opus-4-7': { ein: 5, aus: 25 },
  'claude-opus-4-6': { ein: 5, aus: 25 },
  'claude-sonnet-5-5': { ein: 2, aus: 10, cl: 0.10 },
  'claude-sonnet-5': { ein: 2, aus: 10 },
  'claude-sonnet-4-6': { ein: 3, aus: 15 },
  'claude-haiku-5-5': { ein: 0.10, aus: 0.50 },
  'claude-haiku-4-5': { ein: 1, aus: 5 },
};
// ChatGPT und Kimi: US-Dollar je 1 Mio. Tokens, cl = Eingabe aus dem Cache.
// Quelle: Preisvergleichsseiten (benchlm.ai, costgoat.com), Stand Ende November 2026, nicht die Rechnung: in der App als „ca.“ markiert.
export const KI_PREISE = {
  openai: {
    'gpt-6.2-astra': { ein: 8, aus: 40, cl: 0.40 },
    'gpt-6.2-sol': { ein: 2, aus: 10, cl: 0.10 },
    'gpt-6.1-terra': { ein: 1, aus: 5, cl: 0.05 },
    'gpt-6.1-sol': { ein: 2, aus: 10, cl: 0.10 },
    'gpt-6-astra': { ein: 10, aus: 50, cl: 1 },
    'gpt-6-sol': { ein: 2, aus: 10, cl: 0.20 },
    'gpt-6-luna': { ein: 0.10, aus: 0.50, cl: 0.01 },
    'gpt-5.6-sol': { ein: 4, aus: 20, cl: 0.40 },
    'gpt-5.6-terra': { ein: 2, aus: 12, cl: 0.20 },
    'gpt-5.6-luna': { ein: 0.20, aus: 1.20, cl: 0.02 },
    'gpt-5.5': { ein: 5, aus: 30, cl: 0.50 },
    'gpt-5.4': { ein: 2.50, aus: 15, cl: 0.25 },
    'gpt-5.4-mini': { ein: 0.75, aus: 4.50, cl: 0.075 },
    'gpt-5.4-nano': { ein: 0.20, aus: 1.25, cl: 0.02 },
    'gpt-4o-mini': { ein: 0.15, aus: 0.60, cl: 0.075 },
  },
  kimi: {
    'kimi-k3': { ein: 3, aus: 15, cl: 0.30 },
    'kimi-k3.1-pro': { ein: 2, aus: 10 },
    'kimi-k2.6': { ein: 0.95, aus: 4, cl: 0.16 },
    'kimi-k2.7-code': { ein: 0.95, aus: 4, cl: 0.19 },
  },
};
// Für unbekannte Modelle: lieber zu hoch als zu niedrig schätzen
const KI_ERSATZ = { openai: 'gpt-6.2-astra', kimi: 'kimi-k3' };

export const CLAUDE_WEBSUCHE_USD = 0.01; // je Suche (10 $ je 1.000)

export const STANDARD = {
  usdEur: 0.86,                 // Annahme: Dollarkurs
  kugelEurMin: 0.05,            // Annahme (Armin): KugelAudio ca. 5 ct je Audiominute
  whisperUsdMin: 0.00051,       // Cloudflare Workers AI, Whisper large v3 turbo, je Audiominute (Gratiskontingent nicht abgezogen)
  // Nur falls Twilio die echte Abrechnung nicht liefert:
  twilioMinUsd: 0.01,           // Annahme: eingehender Anruf je Minute
  twilioAufnahmeUsdMin: 0.0025, // Aufnahme je Minute
  twilioNummerUsd: 1.15,        // Annahme: deutsche Ortsnummer je Monat
  twilioAnsageSek: 15,          // Ansage vor der Aufnahme, wird bei der Schätzung mitgezählt
  fix: [                        // Fixkosten je Monat in Euro
    { id: 'unipile', name: 'Unipile (WhatsApp)', eur: 49, annahme: true },
    { id: 'cloudflare', name: 'Cloudflare Workers', eur: 0, annahme: true },
    { id: 'kugel', name: 'KugelAudio Grundgebühr', eur: 0, annahme: true },
  ],
};

export const DIENSTE = { claude: 'Claude (KI)', openai: 'ChatGPT (OpenAI)', kimi: 'Kimi (Moonshot)', kugel: 'KugelAudio (Vorlesen)', twilio: 'Twilio (Mailbox 089)', unipile: 'Unipile (WhatsApp)', whatsapp: 'WhatsApp Cloud API', cloudflare: 'Cloudflare (Abschreiben)' };

// Einstellungen des Nutzers über den Standard legen
export function kostenEinstellungen(eigene = {}) {
  const e = eigene || {};
  const zahl = (v, s) => Number.isFinite(Number(v)) && v !== '' && v !== null && v !== undefined ? Number(v) : s;
  const fix = STANDARD.fix.map(f => { const x = (e.fix || []).find(y => y.id === f.id); return x ? { ...f, eur: zahl(x.eur, f.eur), annahme: false } : f; })
    .concat((e.fix || []).filter(x => x.id && !STANDARD.fix.some(f => f.id === x.id)).map(x => ({ id: x.id, name: String(x.name || x.id), eur: zahl(x.eur, 0), annahme: false })));
  return { ...STANDARD, usdEur: zahl(e.usdEur, STANDARD.usdEur), kugelEurMin: zahl(e.kugelEurMin, STANDARD.kugelEurMin), fix,
    eigenerKurs: e.usdEur !== undefined && e.usdEur !== '', eigeneKugel: e.kugelEurMin !== undefined && e.kugelEurMin !== '' };
}

// Preis für ein Modell: genauer Name, sonst längster passender Anfang (z.B. „claude-opus-5-5-…“), sonst Opus 5.5 als Annahme
export function claudePreis(modell) {
  const m = String(modell || '');
  const key = CLAUDE_PREISE[m] ? m : Object.keys(CLAUDE_PREISE).filter(k => m.startsWith(k + '-') || m.startsWith(k + '@')).sort((a, b) => b.length - a.length)[0];
  const p = CLAUDE_PREISE[key] || CLAUDE_PREISE['claude-opus-5-5'];
  return { ein: p.ein, aus: p.aus, cs: p.cs ?? p.ein * 1.25, cl: p.cl ?? p.ein * 0.1, bekannt: !!key };
}

// Preis für ChatGPT- und Kimi-Modelle: genauer Name, sonst längster passender Anfang (z.B. „gpt-6.2-sol-2026-10-01“)
export function kiPreis(dienst, modell) {
  if (dienst === 'claude') return claudePreis(modell);
  const liste = KI_PREISE[dienst] || {}, m = String(modell || '');
  const key = liste[m] ? m : Object.keys(liste).filter(k => m.startsWith(k + '-')).sort((a, b) => b.length - a.length)[0];
  const p = liste[key] || liste[KI_ERSATZ[dienst]] || { ein: 0, aus: 0 };
  return { ein: p.ein, aus: p.aus, cs: p.ein, cl: p.cl ?? p.ein, bekannt: !!key, listenpreis: true };
}

const zahlDe = (n, st = 0) => Number(n || 0).toLocaleString('de-DE', { minimumFractionDigits: st, maximumFractionDigits: st });
export const euro = n => (Math.abs(n) > 0 && Math.abs(n) < 0.01 ? '< 0,01' : Number(n || 0).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })) + ' €';
const anz = (n, eins, mehr) => `${zahlDe(n)} ${n === 1 ? eins : mehr}`;
const tokens = n => n >= 1e6 ? zahlDe(n / 1e6, 2) + ' Mio.' : n >= 1e4 ? zahlDe(n / 1e3, 0) + ' Tsd.' : zahlDe(n, 0);
const minuten = s => s < 60 ? zahlDe(s, 0) + ' s' : zahlDe(s / 60, 1) + ' Min.';
const modellName = m => kiModellName(m).replace(/^Claude /, '');

// verbrauch: [{dienst, art, menge, n}] vom Server; twilio: echte Abrechnung oder null; eigene: Einstellungen des Nutzers
// Ergebnis: { dienste: [{ id, name, eur, quelle, posten: [{ text, menge, eur, annahme }] }], summe, laufend, fix, hinweise }
export function kostenRechnen({ verbrauch = [], twilio = null, dienste: aktiv = {} } = {}, eigene = {}) {
  const k = kostenEinstellungen(eigene), usd = x => x * k.usdEur;
  const v = (d, a) => verbrauch.find(x => x.dienst === d && x.art === a) || { menge: 0, n: 0 };
  const hinweise = [];
  const dienste = [];

  // KI je Anbieter und Modell (Claude, ChatGPT, Kimi)
  for (const dienst of ['claude', 'openai', 'kimi']) {
    const modelle = [...new Set(verbrauch.filter(x => x.dienst === dienst).map(x => x.art.split(':')[0]))].sort();
    if (!modelle.length && !aktiv[dienst]) continue;
    const posten = [];
    for (const m of modelle) {
      const p = kiPreis(dienst, m), g = a => v(dienst, m + ':' + a).menge;
      const ein = g('ein'), aus = g('aus'), cs = g('cs'), cl = g('cl'), web = g('web'), n = v(dienst, m + ':ein').n;
      const eur = usd((ein * p.ein + aus * p.aus + cs * p.cs + cl * p.cl) / 1e6 + web * CLAUDE_WEBSUCHE_USD);
      posten.push({ text: `${modellName(m)}: ${anz(n, 'Anfrage', 'Anfragen')}`, menge: `${tokens(ein + cs + cl)} Tokens rein, ${tokens(aus)} raus${cl ? ` (davon ${tokens(cl)} aus dem Cache)` : ''}${web ? `, ${zahlDe(web)} Websuchen` : ''}`, eur, annahme: !p.bekannt || !!p.listenpreis });
      if (!p.bekannt) hinweise.push(`Für das Modell „${m}“ ist kein Preis hinterlegt, gerechnet wie ${dienst === 'claude' ? 'Opus 5.5' : modellName(KI_ERSATZ[dienst])}.`);
    }
    dienste.push({ id: dienst, name: DIENSTE[dienst], quelle: 'gemessen', posten, eur: posten.reduce((s, x) => s + x.eur, 0) });
  }

  // KugelAudio
  const kg = v('kugel', 'sekunden');
  if (kg.n || aktiv.kugel) dienste.push({ id: 'kugel', name: DIENSTE.kugel, quelle: 'gemessen', eur: kg.menge / 60 * k.kugelEurMin,
    posten: [{ text: `${zahlDe(kg.n)}× vorgelesen`, menge: `${minuten(kg.menge)} Audio, ${zahlDe(v('kugel', 'zeichen').menge)} Zeichen`, eur: kg.menge / 60 * k.kugelEurMin, annahme: !k.eigeneKugel }] });

  // Twilio: echte Abrechnung, sonst Schätzung aus gezählten Anrufen
  const an = v('twilio', 'anruf'), au = v('twilio', 'aufnahme');
  if (twilio && !twilio.fehler && twilio.summe !== null && twilio.summe !== undefined) {
    const faktor = String(twilio.waehrung).toUpperCase() === 'EUR' ? 1 : k.usdEur;
    // Twilio liefert Ober- und Unterkategorien (calls, calls-inbound, calls-inbound-local): nur die feinste zeigen
    const alle = twilio.posten || [];
    const posten = alle.filter(x => !alle.some(y => y !== x && y.kategorie.startsWith(x.kategorie + '-')))
      .map(x => ({ text: x.text, menge: x.menge ? `${zahlDe(x.menge, x.menge % 1 ? 1 : 0)} ${x.einheit}` : '', eur: x.preis * faktor, annahme: false }));
    posten.unshift({ text: `${anz(an.n, 'Anruf', 'Anrufe')} auf der Mailbox`, menge: au.menge ? minuten(au.menge) + ' aufgenommen' : '', eur: null });
    dienste.push({ id: 'twilio', name: DIENSTE.twilio, quelle: 'laut Twilio', eur: twilio.summe * faktor, posten });
  } else if (an.n || au.n || aktiv.twilio) {
    const min = (au.menge + an.n * k.twilioAnsageSek) / 60;
    if (twilio?.fehler) hinweise.push(`Twilio-Abrechnung nicht abrufbar (${twilio.fehler}), Twilio ist geschätzt.`);
    dienste.push({ id: 'twilio', name: DIENSTE.twilio, quelle: 'geschätzt', eur: usd(min * k.twilioMinUsd + au.menge / 60 * k.twilioAufnahmeUsdMin + k.twilioNummerUsd), posten: [
      { text: anz(an.n, 'Anruf', 'Anrufe'), menge: minuten(min * 60), eur: usd(min * k.twilioMinUsd), annahme: true },
      { text: 'Aufnahmen', menge: minuten(au.menge), eur: usd(au.menge / 60 * k.twilioAufnahmeUsdMin), annahme: true },
      { text: 'Rufnummer 089', menge: '1 Monat', eur: usd(k.twilioNummerUsd), annahme: true }] });
  }

  // Unipile und WhatsApp Cloud API: Nachrichten kosten einzeln nichts, nur zur Übersicht
  const ue = v('unipile', 'nachricht'), ug = v('unipile', 'gesendet');
  if (ue.n || ug.n || aktiv.unipile) dienste.push({ id: 'unipile', name: DIENSTE.unipile, quelle: 'Pauschale', eur: 0,
    posten: [{ text: `${anz(ue.n, 'Nachricht', 'Nachrichten')} empfangen, ${zahlDe(ug.n)} gesendet`, menge: 'in der Monatspauschale', eur: 0 }] });
  const wa = v('whatsapp', 'gesendet');
  if (wa.n) dienste.push({ id: 'whatsapp', name: DIENSTE.whatsapp, quelle: 'gemessen', eur: 0, posten: [{ text: `${anz(wa.n, 'Antwort', 'Antworten')} gesendet`, menge: 'im 24-Stunden-Fenster kostenlos', eur: 0 }] });

  // Abschreiben (Sprachnachrichten, Mailbox) über Cloudflare Workers AI
  const ab = v('cloudflare', 'abschreiben');
  if (ab.n || aktiv.abschreiben) dienste.push({ id: 'cloudflare', name: DIENSTE.cloudflare, quelle: 'gemessen', eur: usd(ab.menge / 60 * k.whisperUsdMin),
    posten: [{ text: `${anz(ab.n, 'Aufnahme', 'Aufnahmen')} abgeschrieben`, menge: 'ca. ' + minuten(ab.menge), eur: usd(ab.menge / 60 * k.whisperUsdMin), annahme: true }] });

  const fix = k.fix.filter(f => (f.eur > 0 || !f.annahme) && !(f.annahme && aktiv[f.id] === false)).map(f => ({ ...f }));
  const laufend = dienste.reduce((s, d) => s + (d.eur || 0), 0);
  const fixSumme = fix.reduce((s, f) => s + f.eur, 0);
  return { dienste, fix, laufend, fixSumme, summe: laufend + fixSumme, usdEur: k.usdEur, hinweise };
}

// Für „Als Datei sichern“: Semikolon-CSV (öffnet sich in Excel/Numbers mit deutschen Zahlen)
export function kostenCsv(monat, r) {
  const z = n => n === null || n === undefined ? '' : Number(n).toFixed(4).replace('.', ',');
  const q = s => '"' + String(s ?? '').replace(/"/g, '""') + '"';
  const zeilen = [['Monat', 'Dienst', 'Posten', 'Menge', 'Euro', 'Quelle'].join(';')];
  for (const d of r.dienste) for (const p of d.posten) zeilen.push([monat, q(d.name), q(p.text), q(p.menge), z(p.eur), q(p.annahme ? d.quelle + ' (Annahme)' : d.quelle)].join(';'));
  for (const f of r.fix) zeilen.push([monat, q(f.name), q('Fixkosten'), q('1 Monat'), z(f.eur), q(f.annahme ? 'Annahme' : 'eigene Angabe')].join(';'));
  zeilen.push([monat, q('Summe'), '', '', z(r.summe), q(`Dollarkurs ${String(r.usdEur).replace('.', ',')}`)].join(';'));
  return '﻿' + zeilen.join('\r\n') + '\r\n';
}
