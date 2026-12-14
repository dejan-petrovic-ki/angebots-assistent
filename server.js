// Webserver des Angebots-Assistenten.
// Start: npm start  →  http://localhost:3000

import express from "express";
import multer from "multer";
import { existsSync, readFileSync, readdirSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { analysiereAnfrage, schreibeAntwortMail, beschreibeFehler, istAuthFehler } from "./src/ki.js";
import { kalkuliere, holeArtikelstamm, holeFirma } from "./src/kalkulation.js";
import { erzeugeAngebotPdf } from "./src/angebot-pdf.js";

const hier = path.dirname(fileURLToPath(import.meta.url));
const BEISPIELE = path.join(hier, "beispiele");
const AUSGABE = path.join(hier, "ausgabe");
mkdirSync(AUSGABE, { recursive: true });

const app = express();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });
app.use(express.json({ limit: "5mb" }));
app.use(express.static(path.join(hier, "public")));
app.use("/beispiele", express.static(BEISPIELE));
app.use("/ausgabe", express.static(AUSGABE));

// Ist ein Zugang zur Claude-API eingerichtet?
function kiZugangVorhanden() {
  return Boolean(
    process.env.ANTHROPIC_API_KEY ||
      process.env.ANTHROPIC_AUTH_TOKEN ||
      existsSync(path.join(homedir(), ".config", "anthropic")),
  );
}

// Offline-Ergebnis für eine Beispieldatei (nur für die Demo ohne API-Zugang)
function offlineErgebnis(beispiel) {
  const datei = path.join(BEISPIELE, "offline", beispiel.replace(/\.pdf$/, ".json"));
  return existsSync(datei) ? JSON.parse(readFileSync(datei, "utf8")) : null;
}

app.get("/api/status", (_req, res) => {
  res.json({ ki_zugang: kiZugangVorhanden(), firma: holeFirma().name });
});

app.get("/api/beispiele", (_req, res) => {
  res.json(readdirSync(BEISPIELE).filter((f) => f.endsWith(".pdf")).sort());
});

app.get("/api/artikel", (_req, res) => res.json(holeArtikelstamm()));

// Schritt 1: Anfrage lesen (KI) + Schritt 2: kalkulieren (Code)
app.post("/api/analysieren", upload.single("datei"), async (req, res) => {
  const start = Date.now();
  let pdf = req.file?.buffer;
  const text = req.body?.text?.trim();
  const beispiel = req.body?.beispiel ? path.basename(req.body.beispiel) : null;
  if (beispiel) pdf = readFileSync(path.join(BEISPIELE, beispiel));
  if (!pdf && !text) return res.status(400).json({ fehler: "Bitte eine PDF-Datei hochladen oder Text einfügen." });

  let anfrage;
  let modus = "live";
  try {
    if (!kiZugangVorhanden()) throw Object.assign(new Error("Kein API-Zugang eingerichtet"), { offline: true });
    anfrage = await analysiereAnfrage({ pdf, text });
  } catch (fehler) {
    const offline = beispiel && (fehler.offline || istAuthFehler(fehler)) ? offlineErgebnis(beispiel) : null;
    if (!offline) {
      console.error(fehler);
      return res.status(500).json({ fehler: fehler.offline ? "Kein API-Zugang eingerichtet – siehe README." : beschreibeFehler(fehler) });
    }
    anfrage = offline;
    modus = "offline";
  }

  res.json({ modus, dauer_ms: Date.now() - start, anfrage, kalkulation: kalkuliere(anfrage) });
});

// Neu rechnen, nachdem ein Mitarbeiter etwas geändert hat (Artikel, Menge)
app.post("/api/kalkulieren", (req, res) => {
  res.json(kalkuliere(req.body.anfrage));
});

// Schritt 3: Angebot (PDF) + Antwort-E-Mail
app.post("/api/angebot", async (req, res) => {
  const { anfrage, modus } = req.body;
  const kalkulation = kalkuliere(anfrage);
  const jetzt = new Date();
  const angebotNr = `AN-${jetzt.getFullYear()}-${String(jetzt.getTime()).slice(-5)}`;
  const datei = `${angebotNr}.pdf`;

  try {
    await erzeugeAngebotPdf({ pfad: path.join(AUSGABE, datei), angebotNr, anfrage, kalkulation, datum: jetzt });
  } catch (fehler) {
    console.error(fehler);
    return res.status(500).json({ fehler: "PDF konnte nicht erstellt werden." });
  }

  let mail;
  let mailHinweis = null;
  if (modus === "offline" || !kiZugangVorhanden()) {
    mail = standardMail(anfrage, kalkulation, angebotNr);
    mailHinweis = "Offline-Modus: Standardtext statt KI-Entwurf.";
  } else {
    try {
      mail = await schreibeAntwortMail(anfrage, kalkulation, angebotNr);
    } catch (fehler) {
      console.error(fehler);
      mail = standardMail(anfrage, kalkulation, angebotNr);
      mailHinweis = `KI-Entwurf nicht möglich (${beschreibeFehler(fehler)}) – Standardtext verwendet.`;
    }
  }

  res.json({ angebot_nr: angebotNr, pdf_url: `/ausgabe/${datei}`, mail, mail_hinweis: mailHinweis, kalkulation });
});

function standardMail(anfrage, kalkulation, angebotNr) {
  const f = holeFirma();
  const anrede = anfrage.kunde.ansprechpartner ? `Guten Tag ${anfrage.kunde.ansprechpartner},` : "Sehr geehrte Damen und Herren,";
  const offen = anfrage.unklarheiten.length ? `\n\nFolgende Punkte möchten wir noch mit Ihnen klären:\n- ${anfrage.unklarheiten.join("\n- ")}` : "";
  return `${anrede}\n\nvielen Dank für Ihre Anfrage. Anbei erhalten Sie unser Angebot ${angebotNr}, gültig bis ${kalkulation.gueltig_bis.split("-").reverse().join(".")}.${offen}\n\nMit freundlichen Grüßen\n${f.ansprechpartner}\n${f.name}\n${f.telefon}`;
}

const PORT = Number(process.env.PORT ?? 3000);
app.listen(PORT, () => {
  console.log(`\nAngebots-Assistent läuft: http://localhost:${PORT}`);
  console.log(kiZugangVorhanden() ? "KI-Zugang gefunden – Live-Modus." : "Kein KI-Zugang gefunden – nur Offline-Demo mit Beispieldateien (siehe README).");
});
