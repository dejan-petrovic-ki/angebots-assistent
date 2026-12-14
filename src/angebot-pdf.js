// Erzeugt das Angebot als PDF (ohne KI – reine Formatierung der Kalkulation).

import PDFDocument from "pdfkit";
import { createWriteStream } from "node:fs";
import { holeFirma } from "./kalkulation.js";

const eur = (x) => x.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
const datumDE = (iso) => (iso ? iso.split("-").reverse().join(".") : "–");

const NAVY = "#1c2841";
const GOLD = "#b8892e";
const GRAU = "#6b7280";

export function erzeugeAngebotPdf({ pfad, angebotNr, anfrage, kalkulation, datum = new Date() }) {
  const firma = holeFirma();
  const doc = new PDFDocument({ size: "A4", margin: 50, info: { Title: `Angebot ${angebotNr}`, Author: firma.name } });
  const fertig = new Promise((resolve, reject) => {
    const stream = createWriteStream(pfad);
    stream.on("finish", resolve);
    stream.on("error", reject);
    doc.pipe(stream);
  });

  const L = 50;
  const R = 545;

  // Kopf
  doc.rect(0, 0, 595, 8).fill(GOLD);
  doc.fillColor(NAVY).font("Helvetica-Bold").fontSize(16).text(firma.name, L, 36);
  doc.font("Helvetica").fontSize(8.5).fillColor(GRAU)
    .text(`${firma.strasse} · ${firma.ort} · ${firma.telefon} · ${firma.email}`, L, 56);

  // Empfänger
  const k = anfrage.kunde;
  doc.fontSize(7).fillColor(GRAU).text(`${firma.name} · ${firma.strasse} · ${firma.ort}`, L, 100);
  doc.fontSize(10).fillColor("#111").font("Helvetica-Bold").text(k.firma, L, 114);
  doc.font("Helvetica");
  if (k.ansprechpartner) doc.text(k.ansprechpartner);
  if (k.adresse) doc.text(k.adresse);

  // Angebotsdaten rechts
  const infoX = 360;
  let infoY = 114;
  const zeile = (label, wert) => {
    const breite = R - infoX - 85;
    doc.fontSize(8.5).fillColor(GRAU).text(label, infoX, infoY, { width: 80 });
    doc.fillColor("#111").text(wert, infoX + 85, infoY, { width: breite, align: "right" });
    infoY += Math.max(14, doc.heightOfString(wert, { width: breite }) + 4);
  };
  zeile("Angebot-Nr.", angebotNr);
  zeile("Datum", datum.toLocaleDateString("de-DE"));
  zeile("Ihre Anfrage", anfrage.anfrage_referenz ?? "–");
  zeile("Gültig bis", datumDE(kalkulation.gueltig_bis));

  // Titel
  doc.fillColor(NAVY).font("Helvetica-Bold").fontSize(15).text(`Angebot ${angebotNr}`, L, Math.max(210, infoY + 24));
  doc.font("Helvetica").fontSize(9.5).fillColor("#111")
    .text(`Sehr geehrte Damen und Herren,\nvielen Dank für Ihre Anfrage. Gerne bieten wir Ihnen wie folgt an:`, L, doc.y + 6, { width: R - L });

  // Tabelle
  const spalten = [
    { t: "Pos", x: L, w: 26 },
    { t: "Artikel", x: L + 28, w: 200 },
    { t: "Menge", x: L + 232, w: 50, a: "right" },
    { t: "Einzelpreis", x: L + 286, w: 62, a: "right" },
    { t: "Gesamt", x: L + 352, w: 70, a: "right" },
    { t: "Liefertermin", x: L + 426, w: 69, a: "right" },
  ];
  let y = doc.y + 16;
  doc.rect(L, y - 5, R - L, 18).fill(NAVY);
  doc.fillColor("#fff").font("Helvetica-Bold").fontSize(8.5);
  spalten.forEach((s) => doc.text(s.t, s.x + 2, y, { width: s.w - 4, align: s.a ?? "left" }));
  y += 20;

  const angeboten = kalkulation.positionen.filter((p) => p.gesamt !== null);
  angeboten.forEach((p, i) => {
    const a = p.artikel;
    const textBreite = spalten[1].w - 4;
    const unterzeile = `Art.-Nr. ${a.artikel_nr} · ${a.material}${p.zuschlag ? ` · inkl. Mindermengenzuschlag ${eur(p.zuschlag)}` : ""}`;
    doc.font("Helvetica-Bold").fontSize(8.8);
    const h1 = doc.heightOfString(a.bezeichnung, { width: textBreite });
    doc.font("Helvetica").fontSize(7.5);
    const h2 = doc.heightOfString(unterzeile, { width: textBreite });
    const h = Math.max(h1 + h2 + 8, 26);
    if (y + h > 740) {
      doc.addPage();
      y = 60;
    }
    if (i % 2 === 0) doc.rect(L, y - 4, R - L, h).fill("#f3f5f9");
    doc.fillColor("#111").font("Helvetica").fontSize(8.8);
    doc.text(String(i + 1), spalten[0].x + 2, y, { width: spalten[0].w - 4 });
    doc.font("Helvetica-Bold").text(a.bezeichnung, spalten[1].x + 2, y, { width: textBreite });
    doc.font("Helvetica").fontSize(7.5).fillColor(GRAU).text(unterzeile, spalten[1].x + 2, y + h1 + 1, { width: textBreite });
    doc.fontSize(8.8).fillColor("#111");
    doc.text(`${p.menge.toLocaleString("de-DE")} Stk`, spalten[2].x, y, { width: spalten[2].w - 2, align: "right" });
    doc.text(eur(p.stueckpreis), spalten[3].x, y, { width: spalten[3].w - 2, align: "right" });
    doc.font("Helvetica-Bold").text(eur(p.gesamt), spalten[4].x, y, { width: spalten[4].w - 2, align: "right" });
    doc.font("Helvetica").text(datumDE(p.liefertermin), spalten[5].x, y, { width: spalten[5].w - 2, align: "right" });
    doc.fontSize(7).fillColor(GRAU).text(p.lieferart, spalten[5].x, y + 11, { width: spalten[5].w - 2, align: "right" });
    y += h + 2;
  });

  // Summen
  y += 6;
  doc.moveTo(L + 286, y).lineTo(R, y).strokeColor("#d0d5df").stroke();
  y += 8;
  const summe = (label, wert, fett) => {
    doc.font(fett ? "Helvetica-Bold" : "Helvetica").fontSize(fett ? 10 : 9).fillColor(fett ? NAVY : "#111");
    doc.text(label, L + 286, y, { width: 120 });
    doc.text(wert, L + 400, y, { width: R - L - 402, align: "right" });
    y += fett ? 18 : 14;
  };
  summe("Summe netto", eur(kalkulation.summen.netto));
  summe(`zzgl. ${kalkulation.summen.mwst_prozent} % MwSt.`, eur(kalkulation.summen.mwst));
  summe("Gesamtbetrag", eur(kalkulation.summen.brutto), true);

  // Nicht angebotene Positionen
  const offen = kalkulation.positionen.filter((p) => p.gesamt === null);
  y += 10;
  if (offen.length) {
    if (y > 680) { doc.addPage(); y = 60; }
    doc.font("Helvetica-Bold").fontSize(9).fillColor(NAVY).text("Separat folgend", L, y);
    y += 14;
    doc.font("Helvetica").fontSize(8.5).fillColor("#111");
    offen.forEach((p) => {
      const t = `Ihre Pos. ${p.pos}: ${p.beschreibung_kunde} – wird nach Klärung separat angeboten.`;
      doc.text(t, L, y, { width: R - L });
      y += doc.heightOfString(t, { width: R - L }) + 3;
    });
    y += 8;
  }

  // Bedingungen
  if (y > 690) { doc.addPage(); y = 60; }
  doc.font("Helvetica-Bold").fontSize(9).fillColor(NAVY).text("Konditionen", L, y);
  doc.font("Helvetica").fontSize(8.5).fillColor("#111")
    .text(`Zahlung: ${firma.zahlungsbedingungen}\nLieferung: ${firma.lieferbedingungen}\nLiefertermine unter Vorbehalt der Verfügbarkeit bei Auftragseingang.`, L, y + 13, { width: R - L });

  doc.fontSize(9).text(`Wir freuen uns auf Ihren Auftrag.\n\nMit freundlichen Grüßen\n${firma.ansprechpartner}\n${firma.name}`, L, doc.y + 14);

  // Fußzeile
  doc.page.margins.bottom = 0; // sonst erzeugt Text unten am Rand eine neue Seite
  doc.fontSize(7).fillColor(GRAU).text(
    `Demo – erstellt mit dem KI-Angebots-Assistenten · ${firma.name} ist eine erfundene Beispielfirma`,
    L, 800, { width: R - L, align: "center", lineBreak: false },
  );

  doc.end();
  return fertig;
}
