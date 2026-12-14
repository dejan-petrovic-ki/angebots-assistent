// Kalkulation: Preise, Liefertermine und Prüfhinweise.
// Bewusst OHNE KI – hier wird nur gerechnet. So kann die KI keine Preise "erfinden",
// und jedes Ergebnis ist nachvollziehbar.

import { readFileSync } from "node:fs";

const artikelstamm = JSON.parse(readFileSync(new URL("../daten/artikelstamm.json", import.meta.url), "utf8"));
const firma = JSON.parse(readFileSync(new URL("../daten/firma.json", import.meta.url), "utf8"));

export function holeArtikelstamm() {
  return artikelstamm;
}

export function holeFirma() {
  return firma;
}

export function findeArtikel(artikelNr) {
  if (!artikelNr) return null;
  return artikelstamm.find((a) => a.artikel_nr === artikelNr) ?? null;
}

// Staffelpreis: der günstigste Preis, dessen Mindestmenge erreicht ist
function staffelpreis(artikel, menge) {
  const passende = artikel.staffelpreise.filter((s) => menge >= s.ab);
  return passende.length ? passende[passende.length - 1] : artikel.staffelpreise[0];
}

// Arbeitstage addieren (Mo–Fr; Feiertage werden in der Demo nicht berücksichtigt)
function plusArbeitstage(start, tage) {
  const d = new Date(start);
  let rest = tage;
  while (rest > 0) {
    d.setDate(d.getDate() + 1);
    const wt = d.getDay();
    if (wt !== 0 && wt !== 6) rest--;
  }
  return d;
}

function isoDatum(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const t = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${t}`;
}

const runde = (x) => Math.round(x * 100) / 100;
const eur = (x) => x.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
const datumDE = (d) => d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });

/**
 * Berechnet alle Positionen.
 * @param {object} anfrage  Ergebnis der KI-Analyse (siehe ki.js)
 * @param {object} heute    Datum, ab dem gerechnet wird
 */
export function kalkuliere(anfrage, heute = new Date()) {
  const positionen = anfrage.positionen.map((p) => {
    const hinweise = [];
    let status = "ok";
    const pruefen = (text) => {
      hinweise.push(text);
      if (status === "ok") status = "pruefen";
    };

    const artikel = findeArtikel(p.zuordnung_artikel_nr);

    // 1) Zuordnung prüfen
    if (p.zuordnung_artikel_nr && !artikel) {
      hinweise.push(`Vorgeschlagene Artikelnummer ${p.zuordnung_artikel_nr} existiert nicht im Artikelstamm.`);
    }
    if (!artikel) {
      hinweise.push("Kein passender Standardartikel – Sonderanfertigung, bitte manuell kalkulieren.");
      return { ...p, artikel: null, status: "manuell", hinweise, stueckpreis: null, gesamt: null, liefertermin: null };
    }
    if (p.zuordnung_sicherheit !== "hoch") {
      pruefen(`Zuordnung nur mit Sicherheit "${p.zuordnung_sicherheit}": ${p.zuordnung_begruendung}`);
    }

    // 2) Menge prüfen
    const menge = Number(p.menge);
    if (!p.menge || !Number.isFinite(menge) || menge <= 0) {
      hinweise.push("Keine eindeutige Menge angegeben – bitte beim Kunden nachfragen.");
      return { ...p, artikel, status: "manuell", hinweise, stueckpreis: null, gesamt: null, liefertermin: null };
    }

    // 3) Preis nach Staffel
    const staffel = staffelpreis(artikel, menge);
    const naechsteStaffel = artikel.staffelpreise.find((s) => s.ab > menge);
    const zuschlag = menge < firma.mindermenge_stueck ? firma.mindermengenzuschlag_eur : 0;
    if (zuschlag) hinweise.push(`Mindermengenzuschlag ${eur(zuschlag)} (unter ${firma.mindermenge_stueck} Stück).`);
    if (naechsteStaffel && naechsteStaffel.ab - menge <= naechsteStaffel.ab * 0.1) {
      hinweise.push(`Tipp: Ab ${naechsteStaffel.ab} Stück gilt ${eur(naechsteStaffel.preis)}/Stück – fast erreicht.`);
    }

    // 4) Liefertermin: ab Lager oder Fertigung
    const abLager = artikel.lagerbestand >= menge;
    const arbeitstage = (abLager ? 0 : artikel.fertigung_arbeitstage) + firma.versand_tage;
    const liefertermin = plusArbeitstage(heute, arbeitstage);
    if (!abLager && artikel.lagerbestand > 0) {
      hinweise.push(`Nur ${artikel.lagerbestand} Stück am Lager – Teillieferung möglich, Rest aus Fertigung.`);
    }

    // 5) Wunschtermin des Kunden vergleichen
    if (p.wunschtermin) {
      const wunsch = new Date(p.wunschtermin + "T12:00:00");
      if (!Number.isNaN(wunsch.getTime()) && liefertermin > wunsch) {
        pruefen(`Wunschtermin ${p.wunschtermin_original ?? p.wunschtermin} ist nicht haltbar (frühestens ${datumDE(liefertermin)}).`);
      }
    }

    // 6) Material: Kunde nennt etwas anderes als der Artikel hat?
    if (p.material_abweichung) {
      pruefen(`Material abweichend: Kunde "${p.material_kunde}", Artikel "${artikel.material}".`);
    }

    // 7) Ein Mitarbeiter hat die Position geprüft und freigegeben
    if (status === "pruefen" && p.geprueft) status = "geprueft";

    return {
      ...p,
      menge,
      artikel,
      status,
      hinweise,
      stueckpreis: staffel.preis,
      staffel_ab: staffel.ab,
      zuschlag,
      gesamt: runde(menge * staffel.preis + zuschlag),
      lieferart: abLager ? "ab Lager" : `Fertigung (${artikel.fertigung_arbeitstage} AT)`,
      liefertermin: isoDatum(liefertermin),
    };
  });

  const angebotene = positionen.filter((p) => p.gesamt !== null);
  const netto = runde(angebotene.reduce((s, p) => s + p.gesamt, 0));
  const mwst = runde((netto * firma.mwst_prozent) / 100);
  return {
    positionen,
    summen: { netto, mwst, brutto: runde(netto + mwst), mwst_prozent: firma.mwst_prozent },
    gueltig_bis: isoDatum(new Date(heute.getTime() + firma.angebot_gueltig_tage * 86400000)),
  };
}
