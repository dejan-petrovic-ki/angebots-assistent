// KI-Teil: Claude liest die Kundenanfrage und ordnet die Positionen dem Artikelstamm zu.
// Claude rechnet hier NICHTS aus – Preise und Termine kommen aus kalkulation.js.

import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { holeArtikelstamm, holeFirma } from "./kalkulation.js";

const MODELL = "claude-opus-5-5";

// Falls Claude eine Anfrage aus Sicherheitsgründen ablehnt, versucht die API es
// automatisch mit einem Ersatzmodell (serverseitiger Fallback).
const FALLBACK = { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" };

let client;
function claude() {
  // Liest den Zugang automatisch: ANTHROPIC_API_KEY (.env) oder "ant auth login"
  client ??= new Anthropic();
  return client;
}

// So soll das Ergebnis aussehen. Claude MUSS genau dieses Format liefern (Structured Outputs).
const AnfrageSchema = z.object({
  kunde: z.object({
    firma: z.string(),
    ansprechpartner: z.string().nullable(),
    email: z.string().nullable(),
    telefon: z.string().nullable(),
    adresse: z.string().nullable(),
  }),
  anfrage_referenz: z.string().nullable().describe("Anfragenummer oder Betreff des Kunden"),
  anfrage_datum: z.string().nullable().describe("Datum der Anfrage, YYYY-MM-DD"),
  positionen: z.array(
    z.object({
      pos: z.number().describe("Positionsnummer 1, 2, 3 …"),
      beschreibung_kunde: z.string().describe("Was der Kunde haben möchte, in seinen Worten (gekürzt)"),
      menge: z.number().nullable().describe("Stückzahl; null, wenn nicht eindeutig angegeben"),
      einheit: z.string(),
      material_kunde: z.string().nullable(),
      abmessungen_kunde: z.string().nullable(),
      artikel_nr_kunde: z.string().nullable().describe("Artikelnummer, falls der Kunde eine nennt"),
      zuordnung_artikel_nr: z.string().nullable().describe("Passende artikel_nr aus dem Artikelstamm oder null"),
      zuordnung_sicherheit: z.enum(["hoch", "mittel", "niedrig"]),
      zuordnung_begruendung: z.string(),
      material_abweichung: z.boolean().describe("true, wenn das gewünschte Material nicht exakt dem Artikel entspricht"),
      wunschtermin: z.string().nullable().describe("Spätester Liefertermin als YYYY-MM-DD"),
      wunschtermin_original: z.string().nullable().describe("Termin so, wie der Kunde ihn schreibt"),
    }),
  ),
  unklarheiten: z.array(z.string()).describe("Punkte, die mit dem Kunden geklärt werden müssen"),
  zusammenfassung: z.string().describe("1–2 Sätze: Was will der Kunde?"),
});

function systemPrompt() {
  const artikel = holeArtikelstamm().map(({ artikel_nr, bezeichnung, material, abmessungen }) => ({
    artikel_nr,
    bezeichnung,
    material,
    abmessungen,
  }));
  return `Du bist Vertriebsassistent bei ${holeFirma().name}, einem Hersteller von Dreh- und Frästeilen.
Du liest Kundenanfragen und bereitest sie für ein Angebot vor.

Regeln:
- Erfasse jede angefragte Position einzeln, auch wenn sie im Fließtext steht.
- Ordne jede Position dem passenden Artikel aus dem Artikelstamm zu. Vergleiche Abmessungen und Material genau.
- "Hoch" nur, wenn Abmessungen und Material eindeutig passen oder der Kunde die Artikelnummer nennt.
  Passen Abmessungen, aber das Material weicht ab (z. B. 1.4301 statt 1.4305): höchstens "mittel" und material_abweichung = true.
- Gibt es keinen passenden Artikel (z. B. Sonderteil nach Zeichnung), setze zuordnung_artikel_nr = null.
- Erfinde keine Mengen. Wenn die Menge unklar ist (z. B. "ca.", Jahresbedarf, Rahmenauftrag), setze menge = null und nenne es bei den Unklarheiten.
- Rechne Termine wie "KW 3" in ein Datum um (Freitag der Woche). Heute ist ${new Date().toISOString().slice(0, 10)}.
- Nenne keine Preise. Die Kalkulation übernimmt ein anderes System.

Artikelstamm:
${JSON.stringify(artikel)}`;
}

/**
 * Liest eine Anfrage (PDF oder Text) und gibt strukturierte Daten zurück.
 */
export async function analysiereAnfrage({ pdf, text }) {
  const inhalt = [];
  if (pdf) {
    inhalt.push({
      type: "document",
      source: { type: "base64", media_type: "application/pdf", data: pdf.toString("base64") },
    });
  }
  inhalt.push({
    type: "text",
    text: text
      ? `Hier ist die Kundenanfrage:\n\n${text}\n\nBitte erfasse die Anfrage.`
      : "Bitte erfasse die Kundenanfrage im angehängten Dokument.",
  });

  const antwort = await claude().beta.messages.parse({
    model: MODELL,
    max_tokens: 16000,
    output_config: { effort: "medium", format: betaZodOutputFormat(AnfrageSchema) },
    system: systemPrompt(),
    messages: [{ role: "user", content: inhalt }],
    ...FALLBACK,
  });

  if (antwort.stop_reason === "refusal") {
    throw new Error("Claude hat die Anfrage abgelehnt.");
  }
  if (!antwort.parsed_output) {
    throw new Error(`Die KI-Antwort konnte nicht gelesen werden (stop_reason: ${antwort.stop_reason}).`);
  }
  return { ...antwort.parsed_output, _verbrauch: antwort.usage };
}

/**
 * Schreibt einen kurzen Antwort-E-Mail-Entwurf zum Angebot.
 */
export async function schreibeAntwortMail(anfrage, kalkulation, angebotNr) {
  const firma = holeFirma();
  const daten = {
    kunde: anfrage.kunde,
    anfrage_referenz: anfrage.anfrage_referenz,
    angebot_nr: angebotNr,
    gueltig_bis: kalkulation.gueltig_bis,
    summe_netto_eur: kalkulation.summen.netto,
    angebotene_positionen: kalkulation.positionen
      .filter((p) => p.gesamt !== null)
      .map((p) => ({ pos: p.pos, artikel: p.artikel.bezeichnung, menge: p.menge, liefertermin: p.liefertermin, hinweise: p.hinweise })),
    nicht_angeboten: kalkulation.positionen
      .filter((p) => p.gesamt === null)
      .map((p) => ({ pos: p.pos, beschreibung: p.beschreibung_kunde, grund: p.hinweise })),
    offene_fragen: anfrage.unklarheiten,
  };

  const antwort = await claude().beta.messages.create({
    model: MODELL,
    max_tokens: 4000,
    output_config: { effort: "low" },
    system: `Du schreibst E-Mails für den Vertrieb von ${firma.name}. Stil: freundlich, sachlich, kurz, Sie-Form.
Nur Fakten aus den Daten verwenden, keine Preise oder Termine erfinden. Keine Betreffzeile, nur der E-Mail-Text.
Unterschrift: "${firma.ansprechpartner}\n${firma.name}\n${firma.telefon}".`,
    messages: [
      {
        role: "user",
        content: `Schreibe die Antwort-E-Mail zum beigefügten Angebot. Erwähne kurz Liefertermine, offene Fragen und Positionen, die separat angeboten werden.\n\n${JSON.stringify(daten, null, 2)}`,
      },
    ],
    ...FALLBACK,
  });

  if (antwort.stop_reason === "refusal") throw new Error("Claude hat die E-Mail abgelehnt.");
  return antwort.content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();
}

export function istAuthFehler(fehler) {
  return fehler instanceof Anthropic.AuthenticationError || /api key|credentials|authentication/i.test(String(fehler?.message));
}

export function beschreibeFehler(fehler) {
  if (fehler instanceof Anthropic.AuthenticationError) return "API-Zugang ungültig – bitte API-Schlüssel prüfen.";
  if (fehler instanceof Anthropic.PermissionDeniedError) return "Kein Zugriff auf das Modell mit diesem API-Schlüssel.";
  if (fehler instanceof Anthropic.RateLimitError) return "Zu viele Anfragen – bitte kurz warten.";
  if (fehler instanceof Anthropic.BadRequestError) return `Ungültige Anfrage an die KI: ${fehler.message}`;
  if (fehler instanceof Anthropic.APIConnectionError) return "Keine Verbindung zur KI – Internet prüfen.";
  if (fehler instanceof Anthropic.APIError) return `KI-Fehler ${fehler.status}: ${fehler.message}`;
  return fehler?.message ?? String(fehler);
}
