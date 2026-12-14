# KI-Angebots-Assistent

**Von der Kundenanfrage zum fertigen Angebot in rund 20 Sekunden.**

Im Vertrieb von Industrieunternehmen kommen jeden Tag Anfragen per PDF oder E-Mail an. Bisher liest jemand jede Anfrage, sucht die passenden Artikel im ERP, prüft Preise und Lieferzeiten und tippt alles ab. Dieser Assistent übernimmt die Routine und lässt die Entscheidungen beim Menschen:

1. **Die KI liest** die Anfrage, erkennt die Positionen und ordnet sie dem Artikelstamm zu.
2. **Der Code rechnet** Preise, Staffeln, Zuschläge und Liefertermine nach festen Regeln.
3. **Ein Mitarbeiter prüft** alles, was unsicher ist, und gibt es frei.
4. **Das Ergebnis** ist ein fertiges Angebot als PDF und ein Entwurf für die Antwort-E-Mail.

> Die Firma „Muster Präzisionstechnik GmbH“, ihre Artikel und die Kunden in den Beispielanfragen sind erfunden.

![Eingabe: Beispielanfrage auswählen oder PDF hochladen](docs/1-eingabe.png)

---

## Beispiel: Eilanfrage mit Haken

Ein Kunde hat einen Maschinenstillstand und braucht drei Teile in einer Woche. Der Assistent erkennt dabei:

- Das gewünschte **Material weicht ab** (1.4301 statt 1.4305). Der Artikel wird nur mit Sicherheit „mittel“ zugeordnet und muss freigegeben werden.
- Bei 25 Stück greift der **Mindermengenzuschlag**.
- Für die Flansche ist der **Wunschtermin nicht haltbar**, weil nur ein Teil am Lager ist. Der Assistent nennt den frühestmöglichen Termin.

![Prüfung: markierte Positionen müssen freigegeben werden](docs/2-pruefung.png)

Erst wenn alle markierten Positionen freigegeben sind, lässt sich das Angebot erstellen:

<img src="docs/3-angebot.png" alt="Fertiges Angebot als PDF" width="600">

---

## Aufbau

| Schritt | Wer | Was passiert | Datei |
|---|---|---|---|
| 1. Anfrage lesen | **KI** | Claude liest PDF oder Text und erkennt Kunde, Positionen, Mengen, Material, Maße und Termine | `src/ki.js` |
| 2. Artikel zuordnen | **KI** | Claude vergleicht jede Position mit dem Artikelstamm und bewertet die Sicherheit (hoch / mittel / niedrig) mit Begründung | `src/ki.js` |
| 3. Preise & Termine | **Code** | Staffelpreise, Mindermengenzuschlag, Lagerbestand oder Fertigungszeit, Vergleich mit dem Wunschtermin | `src/kalkulation.js` |
| 4. Prüfen & freigeben | **Mensch** | Unsichere Positionen werden markiert. Ein Mitarbeiter kann Artikel oder Menge ändern und gibt jede markierte Position frei. | Oberfläche |
| 5. Angebot & E-Mail | **Code + KI** | Das PDF wird per Code erzeugt, Claude schreibt den Entwurf der Antwort-E-Mail | `src/angebot-pdf.js`, `src/ki.js` |

### Warum so?

- **Die KI liest, der Code rechnet.** Sprachmodelle sind stark im Verstehen von unstrukturiertem Text, aber nicht im verlässlichen Rechnen. Deshalb kommen alle Preise und Termine aus dem Artikelstamm und festen Regeln. Jede Zahl im Angebot ist nachvollziehbar.
- **Festes Ausgabeformat (Structured Outputs).** Claude muss genau das vorgegebene JSON-Schema liefern (`AnfrageSchema` in `src/ki.js`, definiert mit Zod). Damit kann kein Freitext falsch weiterverarbeitet werden.
- **Mensch im Prozess.** Abweichendes Material, unsichere Zuordnungen und nicht haltbare Termine werden nie automatisch angeboten. Sonderteile nach Zeichnung und unklare Mengen landen als offene Fragen in der E-Mail.
- **Fehlerbehandlung.** Ungültiger Schlüssel, Netzwerkfehler und Überlastung führen zu verständlichen Meldungen statt zu Abstürzen.
- **Daten getrennt vom Code.** Artikelstamm und Firmendaten liegen in `daten/`. Im echten Betrieb würden sie über eine Schnittstelle aus dem ERP-System kommen, und das fertige Angebot ginge dorthin zurück.

---

## Ausprobieren

**Voraussetzung:** [Node.js](https://nodejs.org) ab Version 20.

```bash
npm install
npm start
```

Danach im Browser **http://localhost:3000** öffnen.

**Ohne API-Schlüssel** läuft die App im Offline-Modus: Die drei Beispielanfragen funktionieren mit gespeicherten Ergebnissen, sodass man den ganzen Ablauf ohne Kosten sehen kann.

**Mit echter KI:** Auf [console.anthropic.com](https://console.anthropic.com) einen API-Schlüssel erstellen, die Datei `.env.example` nach `.env` kopieren und den Schlüssel dort eintragen. Dann lassen sich auch eigene PDFs und Texte analysieren. Eine Analyse kostet wenige Cent.

---

## Projektstruktur

```
server.js               Webserver und Schnittstellen (/api/...)
src/ki.js               Alles, was mit Claude zu tun hat (Prompt, Schema, Aufrufe)
src/kalkulation.js      Preise, Termine, Prüfregeln (ohne KI)
src/angebot-pdf.js      Angebot als PDF
daten/                  Artikelstamm und Firmendaten (Beispiel)
beispiele/              Drei Musteranfragen als PDF
beispiele/offline/      Gespeicherte Ergebnisse für den Offline-Modus
public/                 Oberfläche (HTML, CSS, JavaScript)
docs/                   Screenshots für diese Seite
```

**Technik:** Node.js, Express, Claude API (Anthropic SDK) mit Structured Outputs, Zod, PDFKit. Entwickelt mit Unterstützung von Claude Code.

---

## Mögliche nächste Schritte

- Anbindung an ein echtes ERP-System (Artikel, Preise, Lagerbestand per Schnittstelle)
- E-Mail-Postfach automatisch abholen statt manuell hochladen
- Technische Zeichnungen auslesen
- Rahmenverträge und Abrufaufträge abbilden
- Auswertung: Bearbeitungszeit und Angebotsquote

Für den Echtbetrieb wären außerdem Datenschutz (Auftragsverarbeitungsvertrag, Speicherdauer) und ein Hosting in der EU zu klären.

---

Ein Projekt von **Dejan Petrovic**.
