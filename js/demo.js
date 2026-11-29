// Beispieldaten aus der Präsentation (Planer-Fassung), zum Ausprobieren.
import { isoTag } from './hilfen.js';

export function demoDaten() {
  const tag = n => isoTag(new Date(Date.now() + n * 864e5));
  const jetzt = Date.now();
  const k = [
    { id: 'dk1', name: 'Familie Lenz', rolle: 'Bauherr', tel: '', email: '' },
    { id: 'dk2', name: 'Estrichbau Brandl', firma: 'Estrichbau Brandl', rolle: 'Gewerk', gewerk: 'Estrich', email: '' },
    { id: 'dk3', name: 'Fliesen Kaya', firma: 'Fliesen Kaya', rolle: 'Gewerk', gewerk: 'Fliesen', tel: '' },
    { id: 'dk4', name: 'Malerei Wirth', firma: 'Malerei Wirth', rolle: 'Gewerk', gewerk: 'Maler', tel: '' },
    { id: 'dk5', name: 'Elektro Sommer', firma: 'Elektro Sommer', rolle: 'Gewerk', gewerk: 'Elektro', tel: '' }
  ];
  const p = [{
    id: 'dp1', name: 'Lindenweg 4 Lenz', adresse: 'Lindenweg 4', status: 'läuft', notiz: 'Rohbau fertig · Ausbau läuft', demo: true,
    beteiligte: [{ kontaktId: 'dk1', rolle: 'Bauherr' }, { kontaktId: 'dk2', rolle: 'Estrich' }, { kontaktId: 'dk3', rolle: 'Fliesen' }, { kontaktId: 'dk4', rolle: 'Maler' }, { kontaktId: 'dk5', rolle: 'Elektro' }],
    vermerke: [], erstellt: new Date(jetzt - 30 * 864e5).toISOString()
  }];
  const t = [
    { id: 'dt1', projektId: 'dp1', kontaktId: 'dk2', titel: 'Estrich einbauen', datum: tag(1), uhrzeit: '7:00'.padStart(5, '0'), dauerMin: 480, notiz: '' },
    { id: 'dt2', projektId: 'dp1', kontaktId: 'dk3', titel: 'Fliesen Bad OG', datum: tag(5), uhrzeit: '07:30', dauerMin: 480, notiz: '' },
    { id: 'dt3', projektId: 'dp1', kontaktId: 'dk5', titel: 'Feininstallation', datum: tag(3), uhrzeit: '07:30', dauerMin: 480, notiz: '' }
  ];
  const e = [
    { id: 'de1', kanal: 'mail', von: 'Estrichbau Brandl', kontaktId: 'dk2', projektId: '', zeit: new Date(jetzt - 2 * 36e5).toISOString(), status: 'neu', richtung: 'ein',
      text: 'Guten Morgen, wegen eines Lieferengpasses beim Material können wir am Lindenweg erst am Donnerstag einbauen statt wie geplant. Wir bitten um Verständnis. Gruß Brandl' },
    { id: 'de2', kanal: 'wa', von: 'Familie Lenz', kontaktId: 'dk1', projektId: '', zeit: new Date(jetzt - 5 * 36e5).toISOString(), status: 'neu', richtung: 'ein',
      text: 'Hallo, im Treppenhaus ist ein Riss im Putz, ca. 40 cm lang. Ist das schlimm? Und wann kommt eigentlich der Elektriker?' },
    { id: 'de3', kanal: 'tel', von: 'Malerei Wirth', kontaktId: 'dk4', projektId: '', zeit: new Date(jetzt - 7 * 36e5).toISOString(), status: 'neu', richtung: 'ein',
      text: 'Ja hallo, Wirth hier, wir bräuchten bis Freitag die Farbfreigabe für den Lindenweg, sonst wird es mit dem Material knapp. Danke.' }
  ];
  return { kontakte: k, projekte: p, termine: t, eingang: e, aufgaben: [] };
}
