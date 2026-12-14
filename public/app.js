// Oberfläche des Angebots-Assistenten (läuft im Browser)

const $ = (id) => document.getElementById(id);
const eur = (x) => (x == null ? "–" : x.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €");
const datumDE = (iso) => (iso ? iso.split("-").reverse().join(".") : "–");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const zustand = { tab: "beispiel", beispiel: null, datei: null, anfrage: null, kalkulation: null, modus: null, artikel: [] };

const BEISPIEL_INFO = {
  "anfrage-1-beispiel-anlagenbau.pdf": ["Beispiel Anlagenbau GmbH", "Saubere Anfrage, 4 Positionen"],
  "anfrage-2-testmann-foerdertechnik.pdf": ["Testmann Fördertechnik", "Fließtext, Sonderteil, unklare Menge"],
  "anfrage-3-nordlicht-automation.pdf": ["Nordlicht Automation", "Eilauftrag, Material weicht ab"],
};

function setzeSchritt(n) {
  document.querySelectorAll("#ablauf li").forEach((li) => {
    const s = Number(li.dataset.schritt);
    li.classList.toggle("aktiv", s === n);
    li.classList.toggle("fertig", s < n);
  });
}

async function api(url, optionen) {
  const r = await fetch(url, optionen);
  const daten = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(daten.fehler ?? `Fehler ${r.status}`);
  return daten;
}

// ---------- Start ----------
async function init() {
  const [status, beispiele, artikel] = await Promise.all([api("/api/status"), api("/api/beispiele"), api("/api/artikel")]);
  zustand.artikel = artikel;
  $("firma").textContent = `${status.firma} · Demo mit erfundener Beispielfirma`;
  zeigeModus(status.ki_zugang ? "live" : "offline");

  $("beispiele").innerHTML = beispiele
    .map((f) => {
      const [titel, info] = BEISPIEL_INFO[f] ?? [f, ""];
      return `<button class="beispiel" data-datei="${esc(f)}"><span><b>${esc(titel)}</b><small>${esc(info)}</small></span><a href="/beispiele/${encodeURIComponent(f)}" target="_blank">PDF ansehen</a></button>`;
    })
    .join("");
  document.querySelectorAll(".beispiel").forEach((b) =>
    b.addEventListener("click", (e) => {
      if (e.target.tagName === "A") return;
      document.querySelectorAll(".beispiel").forEach((x) => x.classList.remove("gewaehlt"));
      b.classList.add("gewaehlt");
      zustand.beispiel = b.dataset.datei;
    }),
  );
  setzeSchritt(1);
}

function zeigeModus(modus) {
  const m = $("modus");
  m.className = `modus ${modus}`;
  m.textContent = modus === "live" ? "● Live: Claude-API" : "● Offline-Demo (ohne KI)";
}

// ---------- Eingabe ----------
document.querySelectorAll(".tab").forEach((t) =>
  t.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((x) => x.classList.toggle("aktiv", x === t));
    document.querySelectorAll(".tab-inhalt").forEach((x) => x.classList.toggle("versteckt", x.dataset.inhalt !== t.dataset.tab));
    zustand.tab = t.dataset.tab;
  }),
);

const drop = $("drop");
$("datei").addEventListener("change", (e) => waehleDatei(e.target.files[0]));
drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("ueber"); });
drop.addEventListener("dragleave", () => drop.classList.remove("ueber"));
drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("ueber"); waehleDatei(e.dataTransfer.files[0]); });
function waehleDatei(f) {
  if (!f) return;
  zustand.datei = f;
  $("drop-text").textContent = `📄 ${f.name}`;
}

$("analysieren").addEventListener("click", async () => {
  const form = new FormData();
  if (zustand.tab === "beispiel" && zustand.beispiel) form.append("beispiel", zustand.beispiel);
  else if (zustand.tab === "upload" && zustand.datei) form.append("datei", zustand.datei);
  else if (zustand.tab === "text" && $("text").value.trim()) form.append("text", $("text").value);
  else return zeigeFehler("Bitte zuerst eine Beispiel-Anfrage wählen, eine PDF hochladen oder Text einfügen.");

  zeigeFehler(null);
  $("ergebnis").classList.add("versteckt");
  $("pruefung").classList.add("versteckt");
  $("analysieren").disabled = true;
  $("lade").classList.remove("versteckt");
  setzeSchritt(1);
  const start = Date.now();
  const texte = ["Claude liest die Anfrage …", "Positionen werden erkannt …", "Artikel werden zugeordnet …", "Fast fertig …"];
  const timer = setInterval(() => {
    const s = Math.floor((Date.now() - start) / 1000);
    $("lade-text").textContent = `${texte[Math.min(Math.floor(s / 6), texte.length - 1)]} (${s} s)`;
    setzeSchritt(s < 6 ? 1 : 2);
  }, 500);

  try {
    const r = await api("/api/analysieren", { method: "POST", body: form });
    zustand.anfrage = r.anfrage;
    zustand.kalkulation = r.kalkulation;
    zustand.modus = r.modus;
    zeigeModus(r.modus);
    const u = r.anfrage._verbrauch;
    $("meta").textContent =
      r.modus === "offline"
        ? "Offline-Demo: gespeichertes Beispielergebnis, keine KI-Abfrage. Für echte Ergebnisse API-Zugang einrichten (siehe README)."
        : `Analyse in ${(r.dauer_ms / 1000).toFixed(1)} s` + (u ? ` · ${u.input_tokens.toLocaleString("de-DE")} Eingabe- / ${u.output_tokens.toLocaleString("de-DE")} Ausgabe-Tokens` : "");
    zeigePruefung();
  } catch (e) {
    zeigeFehler(e.message);
    setzeSchritt(1);
  } finally {
    clearInterval(timer);
    $("analysieren").disabled = false;
    $("lade").classList.add("versteckt");
  }
});

function zeigeFehler(text) {
  $("fehler").textContent = text ?? "";
  $("fehler").classList.toggle("versteckt", !text);
}

// ---------- Prüfung ----------
function zeigePruefung() {
  const { anfrage } = zustand;
  const k = anfrage.kunde;
  $("kunde").innerHTML = `<b>${esc(k.firma)}</b>
    ${k.ansprechpartner ? `<div>${esc(k.ansprechpartner)}</div>` : ""}
    ${k.adresse ? `<div>${esc(k.adresse)}</div>` : ""}
    ${k.email ? `<div>${esc(k.email)}</div>` : ""}
    ${k.telefon ? `<div>${esc(k.telefon)}</div>` : ""}
    <div class="klein" style="margin-top:8px">Anfrage: ${esc(anfrage.anfrage_referenz ?? "–")} · ${datumDE(anfrage.anfrage_datum)}</div>`;
  $("zusammenfassung").textContent = anfrage.zusammenfassung;
  $("unklarheiten").innerHTML = anfrage.unklarheiten.map((u) => `<li>${esc(u)}</li>`).join("");
  $("unklarheiten-box").classList.toggle("versteckt", !anfrage.unklarheiten.length);
  zeichneTabelle();
  $("pruefung").classList.remove("versteckt");
  $("pruefung").scrollIntoView({ behavior: "smooth", block: "start" });
}

const STATUS_TEXT = { ok: "✓ OK", geprueft: "✓ Geprüft", pruefen: "⚠ Prüfen", manuell: "✕ Manuell" };

function zeichneTabelle() {
  const { kalkulation } = zustand;
  const optionen = (gewaehlt) =>
    `<option value="">— kein Standardartikel —</option>` +
    zustand.artikel
      .map((a) => `<option value="${a.artikel_nr}" ${a.artikel_nr === gewaehlt ? "selected" : ""}>${a.artikel_nr} · ${esc(a.bezeichnung)}</option>`)
      .join("");

  $("positionen").innerHTML = kalkulation.positionen
    .map((p, i) => `
    <tr class="${p.status}">
      <td>${p.pos}</td>
      <td class="wunsch">
        <b>${esc(p.beschreibung_kunde)}</b>
        ${p.material_kunde ? `<small>Material: ${esc(p.material_kunde)}</small>` : ""}
        ${p.abmessungen_kunde ? `<small>Maße: ${esc(p.abmessungen_kunde)}</small>` : ""}
        ${p.wunschtermin_original ? `<small>Wunschtermin: ${esc(p.wunschtermin_original)}</small>` : ""}
      </td>
      <td>
        <select data-i="${i}" data-feld="artikel">${optionen(p.zuordnung_artikel_nr)}</select>
        <span class="sicher ${p.zuordnung_sicherheit}">Sicherheit: ${p.zuordnung_sicherheit}</span>
        <span class="begr">${esc(p.zuordnung_begruendung)}</span>
      </td>
      <td class="r"><input type="number" min="1" step="1" data-i="${i}" data-feld="menge" value="${p.menge ?? ""}" placeholder="?"></td>
      <td class="r">${eur(p.stueckpreis)}${p.staffel_ab > 1 ? `<div class="klein">Staffel ab ${p.staffel_ab}</div>` : ""}</td>
      <td class="r"><b>${eur(p.gesamt)}</b></td>
      <td>${datumDE(p.liefertermin)}${p.lieferart ? `<div class="klein">${esc(p.lieferart)}</div>` : ""}</td>
      <td>
        <span class="status ${p.status}">${STATUS_TEXT[p.status]}</span>
        ${p.hinweise.length ? `<ul class="hinweise">${p.hinweise.map((h) => `<li>${esc(h)}</li>`).join("")}</ul>` : ""}
        ${p.status === "pruefen" || p.status === "geprueft" ? `<label class="freigabe"><input type="checkbox" data-i="${i}" data-feld="geprueft" ${p.geprueft ? "checked" : ""}> geprüft &amp; freigeben</label>` : ""}
      </td>
    </tr>`)
    .join("");

  const s = kalkulation.summen;
  $("summen").innerHTML = `
    <tr><td colspan="5" class="r">Summe netto</td><td class="r">${eur(s.netto)}</td><td colspan="2"></td></tr>
    <tr><td colspan="5" class="r">zzgl. ${s.mwst_prozent} % MwSt.</td><td class="r">${eur(s.mwst)}</td><td colspan="2"></td></tr>
    <tr class="brutto"><td colspan="5" class="r">Gesamt</td><td class="r">${eur(s.brutto)}</td><td colspan="2"></td></tr>`;

  document.querySelectorAll("#positionen [data-feld]").forEach((el) => el.addEventListener("change", aendern));

  const offen = kalkulation.positionen.filter((p) => p.status === "pruefen").length;
  const manuell = kalkulation.positionen.filter((p) => p.status === "manuell").length;
  const angebotsfaehig = kalkulation.positionen.some((p) => p.gesamt !== null);
  $("angebot").disabled = offen > 0 || !angebotsfaehig;
  $("angebot-info").textContent =
    offen > 0
      ? `Noch ${offen} Position${offen > 1 ? "en" : ""} prüfen und freigeben.`
      : manuell > 0
        ? `${manuell} Position${manuell > 1 ? "en werden" : " wird"} nicht automatisch angeboten (im Angebot als „separat folgend“).`
        : "Alles geprüft – bereit für das Angebot.";
  setzeSchritt(offen > 0 ? 4 : 4);
}

// Mitarbeiter ändert etwas → neu rechnen (Code, keine KI)
async function aendern(e) {
  const i = Number(e.target.dataset.i);
  const p = zustand.anfrage.positionen[i];
  const feld = e.target.dataset.feld;
  if (feld === "artikel") {
    p.zuordnung_artikel_nr = e.target.value || null;
    p.zuordnung_sicherheit = "hoch";
    p.zuordnung_begruendung = "Vom Mitarbeiter manuell gewählt.";
    p.material_abweichung = false;
    p.geprueft = true;
  } else if (feld === "menge") {
    p.menge = e.target.value ? Number(e.target.value) : null;
  } else if (feld === "geprueft") {
    p.geprueft = e.target.checked;
  }
  zustand.kalkulation = await api("/api/kalkulieren", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ anfrage: zustand.anfrage }),
  });
  zeichneTabelle();
}

// ---------- Angebot ----------
$("angebot").addEventListener("click", async () => {
  $("angebot").disabled = true;
  $("lade2").classList.remove("versteckt");
  setzeSchritt(5);
  try {
    const r = await api("/api/angebot", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ anfrage: zustand.anfrage, modus: zustand.modus }),
    });
    $("angebot-nr").textContent = r.angebot_nr;
    $("pdf").src = r.pdf_url;
    $("pdf-link").href = r.pdf_url;
    $("mail").value = r.mail;
    $("mail-hinweis").textContent = r.mail_hinweis ?? "";
    $("mail-hinweis").classList.toggle("versteckt", !r.mail_hinweis);
    $("ergebnis").classList.remove("versteckt");
    $("ergebnis").scrollIntoView({ behavior: "smooth", block: "start" });
    document.querySelectorAll("#ablauf li").forEach((li) => li.classList.add("fertig"));
  } catch (e) {
    alert(e.message);
  } finally {
    $("angebot").disabled = false;
    $("lade2").classList.add("versteckt");
  }
});

$("kopieren").addEventListener("click", async () => {
  await navigator.clipboard.writeText($("mail").value);
  $("kopieren").textContent = "✓ Kopiert";
  setTimeout(() => ($("kopieren").textContent = "E-Mail kopieren"), 1500);
});

init().catch((e) => zeigeFehler(`Start fehlgeschlagen: ${e.message}`));
