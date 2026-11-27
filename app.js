// TVI Bestandsaufnahme: Abnahme-Portal.
//
// Inhalt und Bilder liegen verschlüsselt (AES-256-GCM) neben dieser Datei. Der Schlüssel steht nur im Link (#k=…).
// Rückmeldungen gehen über RPC-Funktionen an Supabase (siehe supabase/schema.sql). Der Zugangswert dafür wird aus dem
// Schlüssel abgeleitet, der Schlüssel selbst verlässt den Browser nie. Mit #a=… (Max) öffnet sich zusätzlich die Auswertung.

const KONFIG = JSON.parse(document.getElementById("konfig").textContent);
const APP = document.getElementById("app");

const zustand = {
  roh: null, // Inhaltsschlüssel als Text (aus dem Link)
  schluessel: null, // CryptoKey
  zugang: null, // abgeleiteter Zugangswert für die Datenbank
  admin: null, // Auswertungsschlüssel (nur Max)
  inhalt: null,
  person: null, // { id, name }
  rueck: new Map(), // ziel -> { bewertung, kommentar }
  sprach: new Map(), // ziel -> [{ id, dauer, mime, erstellt_am }]
  ausstehend: new Map(), // ziel -> { bewertung, kommentar } noch nicht gespeichert
  auswertung: null, // { personen, rueckmeldungen, sprachnachrichten }
  ansicht: { s: "start" },
  fragenFilter: "offen",
  auswertungFilter: "widerspruch",
};

// ------------------------------------------------------------------ Hilfen

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (z) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[z]);
const $ = (sel, wurzel = document) => wurzel.querySelector(sel);
const $$ = (sel, wurzel = document) => [...wurzel.querySelectorAll(sel)];
const warte = (ms) => new Promise((r) => setTimeout(r, ms));

const b64urlZuBytes = (s) => {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const bin = atob(b64);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};
const bytesZuB64url = (bytes) => {
  let bin = "";
  for (const b of new Uint8Array(bytes)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const bytesZuB64 = (bytes) => {
  const u = new Uint8Array(bytes);
  let ergebnis = "";
  const stueck = 3 * 16384;
  for (let i = 0; i < u.length; i += stueck) {
    let bin = "";
    const teil = u.subarray(i, i + stueck);
    for (let j = 0; j < teil.length; j++) bin += String.fromCharCode(teil[j]);
    ergebnis += btoa(bin);
  }
  return ergebnis;
};
const b64ZuBlob = (b64, mime) => {
  const bin = atob(b64);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return new Blob([u], { type: mime });
};
const dauerText = (s) => {
  const t = Math.max(0, Math.round(s || 0));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
};
const datumText = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" }) + " " + d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
};
const ROLLEN = { admin: "Geschäftsführung", financier: "Finanzierer", kam: "KAM", va: "Vertriebsassistenz", partner: "Makler", customer: "Kunde", user: "ohne Rolle" };
const BEWERTUNG = { stimmt: "Stimmt", teilweise: "Teilweise", falsch: "Stimmt nicht" };

const ICON = {
  suche: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  menue: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  mikro: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>',
  play: '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>',
  pause: '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>',
  laden: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M12 3a9 9 0 1 0 9 9" stroke-linecap="round"><animateTransform attributeName="transform" type="rotate" from="0 12 12" to="360 12 12" dur="0.9s" repeatCount="indefinite"/></path></svg>',
  x: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  haken: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 5 5 9-10"/></svg>',
  welle: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M4 12c2.5-4 5.5-4 8 0s5.5 4 8 0"/></svg>',
  warnung: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4 2.5 20h19z"/><path d="M12 10v4M12 17.5v.5"/></svg>',
  frage: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7M12 17v.5"/></svg>',
  lupe: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5M11 8v6M8 11h6"/></svg>',
  links: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 5-7 7 7 7"/></svg>',
  rechts: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 5 7 7-7 7"/></svg>',
  start: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M4 11 12 4l8 7v9h-5v-6H9v6H4z"/></svg>',
  liste: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 6h11M9 12h11M9 18h11M4 6h.5M4 12h.5M4 18h.5"/></svg>',
  ziel: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 21V4h11l-2 4 2 4H5"/></svg>',
  grafik: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
};

// ------------------------------------------------------------------ Link und Schlüssel

const hashWerte = () => Object.fromEntries(new URLSearchParams(location.hash.slice(1)));
const linkZu = (werte) => {
  const p = new URLSearchParams();
  if (zustand.roh) p.set("k", zustand.roh);
  if (zustand.admin) p.set("a", zustand.admin);
  for (const [k, v] of Object.entries(werte)) if (v !== undefined && v !== null && v !== "") p.set(k, v);
  return "#" + p.toString();
};
const gehe = (werte, { ersetzen = false } = {}) => {
  const ziel = linkZu(werte);
  if (ersetzen) history.replaceState(null, "", ziel);
  else location.hash = ziel.slice(1);
  if (ersetzen) zeigeAnsicht();
};

async function schluesselEinrichten() {
  const h = hashWerte();
  zustand.roh = h.k || localStorage.getItem("tvi-k");
  zustand.admin = h.a || localStorage.getItem("tvi-a") || null;
  if (!zustand.roh) return false;
  localStorage.setItem("tvi-k", zustand.roh);
  if (zustand.admin) localStorage.setItem("tvi-a", zustand.admin);
  zustand.schluessel = await crypto.subtle.importKey("raw", b64urlZuBytes(zustand.roh), "AES-GCM", false, ["decrypt"]);
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("tvi-zugang:" + zustand.roh));
  zustand.zugang = bytesZuB64url(hash);
  return true;
}

async function entschluesseln(puffer) {
  const iv = puffer.slice(0, 12);
  return crypto.subtle.decrypt({ name: "AES-GCM", iv }, zustand.schluessel, puffer.slice(12));
}

async function inhaltLaden() {
  const antwort = await fetch(`d/${KONFIG.inhalt}.bin`, { cache: "no-cache" });
  if (!antwort.ok) throw new Error("Inhalt nicht gefunden");
  const klar = await entschluesseln(await antwort.arrayBuffer());
  return JSON.parse(new TextDecoder().decode(klar));
}

const bildCache = new Map();
function bildUrl(id) {
  if (!bildCache.has(id)) {
    bildCache.set(id, (async () => {
      const antwort = await fetch(`d/${id}.bin`);
      if (!antwort.ok) throw new Error("Bild fehlt");
      const klar = await entschluesseln(await antwort.arrayBuffer());
      return URL.createObjectURL(new Blob([klar], { type: "image/webp" }));
    })());
  }
  return bildCache.get(id);
}

const bildBeobachter = new IntersectionObserver((eintraege) => {
  for (const e of eintraege) {
    if (!e.isIntersecting) continue;
    bildBeobachter.unobserve(e.target);
    ladeBild(e.target);
  }
}, { rootMargin: "800px 0px" });

async function ladeBild(img) {
  try {
    img.src = await bildUrl(img.dataset.bild);
    img.closest(".bild-platz-huelle")?.classList.add("geladen");
  } catch {
    img.alt = "Bild konnte nicht geladen werden";
  }
}

function bilderBeobachten(wurzel = document) {
  for (const img of $$("img[data-bild]:not([src])", wurzel)) bildBeobachter.observe(img);
}

// ------------------------------------------------------------------ Datenbank

async function rpc(name, daten) {
  const antwort = await fetch(`${KONFIG.supabase}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: { apikey: KONFIG.schluessel, "Content-Type": "application/json" },
    body: JSON.stringify(daten),
  });
  const text = await antwort.text();
  const json = text ? JSON.parse(text) : null;
  if (!antwort.ok) throw new Error(json?.message || `Fehler ${antwort.status}`);
  return json;
}

function personLaden() {
  try {
    const p = JSON.parse(localStorage.getItem("tvi-person") || "null");
    if (p?.id && p?.name) zustand.person = p;
  } catch {
    zustand.person = null;
  }
}

async function personAnlegen(name) {
  const id = zustand.person?.id || crypto.randomUUID();
  await rpc("tvi_anmelden", { p_zugang: zustand.zugang, p_person: id, p_name: name });
  zustand.person = { id, name };
  localStorage.setItem("tvi-person", JSON.stringify(zustand.person));
}

async function meineDatenLaden() {
  if (!zustand.person) return;
  const daten = await rpc("tvi_meine_daten", { p_zugang: zustand.zugang, p_person: zustand.person.id });
  zustand.rueck.clear();
  for (const r of daten.rueckmeldungen) zustand.rueck.set(r.ziel, { bewertung: r.bewertung, kommentar: r.kommentar || "" });
  zustand.sprach.clear();
  for (const s of daten.sprachnachrichten) {
    if (!zustand.sprach.has(s.ziel)) zustand.sprach.set(s.ziel, []);
    zustand.sprach.get(s.ziel).push(s);
  }
  // Nicht gespeicherte Änderungen vom letzten Besuch haben Vorrang.
  for (const [ziel, wert] of zustand.ausstehend) zustand.rueck.set(ziel, wert);
}

function ausstehendLaden() {
  try {
    const roh = JSON.parse(localStorage.getItem("tvi-ausstehend") || "{}");
    for (const [ziel, wert] of Object.entries(roh)) zustand.ausstehend.set(ziel, wert);
  } catch {
    zustand.ausstehend.clear();
  }
}
function ausstehendSichern() {
  localStorage.setItem("tvi-ausstehend", JSON.stringify(Object.fromEntries(zustand.ausstehend)));
}

let speicherTimer = null;
let speichertGerade = false;
function speichernPlanen(verzoegerung = 900) {
  clearTimeout(speicherTimer);
  speicherTimer = setTimeout(speichern, verzoegerung);
  zeigeSpeicherstatus("wartet");
}

async function speichern() {
  if (speichertGerade || !zustand.person) return;
  speichertGerade = true;
  zeigeSpeicherstatus("speichert");
  let fehler = false;
  for (const [ziel, wert] of [...zustand.ausstehend]) {
    try {
      await rpc("tvi_rueckmeldung_speichern", {
        p_zugang: zustand.zugang, p_person: zustand.person.id, p_ziel: ziel,
        p_bewertung: wert.bewertung || null, p_kommentar: wert.kommentar || "",
      });
      if (zustand.ausstehend.get(ziel) === wert) zustand.ausstehend.delete(ziel);
    } catch (e) {
      fehler = true;
      if (/unbekannte Person/.test(e.message)) await personAnlegen(zustand.person.name).catch(() => {});
    }
  }
  ausstehendSichern();
  speichertGerade = false;
  if (fehler) {
    zeigeSpeicherstatus("fehler");
    clearTimeout(speicherTimer);
    speicherTimer = setTimeout(speichern, 8000);
  } else if (zustand.ausstehend.size) {
    speichernPlanen(300);
  } else {
    zeigeSpeicherstatus("ok");
  }
}

function setzeRueck(ziel, aenderung) {
  const alt = zustand.rueck.get(ziel) || { bewertung: null, kommentar: "" };
  const neu = { ...alt, ...aenderung };
  zustand.rueck.set(ziel, neu);
  zustand.ausstehend.set(ziel, neu);
  ausstehendSichern();
}

function zeigeSpeicherstatus(art) {
  const el = $("#speicherstatus");
  if (!el) return;
  el.classList.toggle("fehler", art === "fehler");
  el.innerHTML = {
    wartet: `${ICON.laden}<span>Ungespeichert</span>`,
    speichert: `${ICON.laden}<span>Speichert …</span>`,
    ok: `${ICON.haken}<span>Alles gespeichert</span>`,
    fehler: `${ICON.warnung}<span>Nicht gespeichert, neuer Versuch …</span>`,
  }[art] || "";
}

window.addEventListener("beforeunload", (e) => {
  if (zustand.ausstehend.size || aufnahme) {
    e.preventDefault();
    e.returnValue = "";
  }
});

// ------------------------------------------------------------------ Fortschritt

function punktIds() {
  return Object.keys(zustand.inhalt.punkte);
}
function fragenZiele() {
  const liste = [];
  for (const p of Object.values(zustand.inhalt.punkte)) for (const f of p.fragen) liste.push(`${p.id}#${f.id}`);
  return liste;
}
const istBeantwortet = (ziel) => !!(zustand.rueck.get(ziel)?.kommentar?.trim() || zustand.sprach.get(ziel)?.length);
const bewertungVon = (ziel) => zustand.rueck.get(ziel)?.bewertung || null;

function fortschritt(kapitelId = null) {
  const ids = kapitelId ? zustand.inhalt.kapitel.find((k) => k.id === kapitelId).punkte : punktIds();
  const bewertet = ids.filter((id) => bewertungVon(id)).length;
  let fragen = 0, beantwortet = 0;
  for (const id of ids) for (const f of zustand.inhalt.punkte[id].fragen) {
    fragen++;
    if (istBeantwortet(`${id}#${f.id}`)) beantwortet++;
  }
  return { gesamt: ids.length, bewertet, fragen, beantwortet };
}

function fortschrittAnzeigen() {
  const f = fortschritt();
  const prozent = Math.round((f.bewertet / f.gesamt) * 100);
  const kopf = $("#kopf-fortschritt");
  if (kopf) {
    kopf.innerHTML = `<div class="fortschritt-balken" title="${f.bewertet} von ${f.gesamt} Punkten bewertet"><i style="width:${prozent}%"></i></div>
      <span class="text">Punkte ${f.bewertet}/${f.gesamt} · Fragen ${f.beantwortet}/${f.fragen}</span>`;
  }
  for (const k of zustand.inhalt.kapitel) {
    const el = $(`[data-nav-kapitel="${k.id}"] .zaehler`);
    if (!el) continue;
    const fk = fortschritt(k.id);
    el.textContent = `${fk.bewertet}/${fk.gesamt}`;
    el.closest(".nav-eintrag").classList.toggle("fertig", fk.bewertet === fk.gesamt);
  }
  const fragenZaehler = $("[data-nav-fragen] .zaehler");
  if (fragenZaehler) fragenZaehler.textContent = `${f.beantwortet}/${f.fragen}`;
}

function punktStatusAnzeigen(id) {
  const b = bewertungVon(id);
  const karte = document.getElementById(`p-${id}`);
  if (karte) {
    const chip = $(".status-chip", karte);
    chip.className = `status-chip ${b || ""}`;
    chip.textContent = b ? BEWERTUNG[b] : "offen";
    for (const knopf of $$(".urteil-knopf", karte)) knopf.setAttribute("aria-pressed", String(knopf.dataset.wert === b));
  }
  const inhaltsChip = $(`.inhalts-chip[data-punkt="${id}"]`);
  if (inhaltsChip) inhaltsChip.className = `inhalts-chip ${b || ""}`;
}

// ------------------------------------------------------------------ Grundgerüst

function rahmenZeichnen() {
  const inhalt = zustand.inhalt;
  APP.innerHTML = `
    <header class="kopf">
      <button class="kopf-menue" data-aktion="menue" aria-label="Menü">${ICON.menue}</button>
      <a class="marke" href="${linkZu({ s: "start" })}">
        <span class="marke-zeichen">T</span>
        <span class="marke-text"><strong>TVI · Bestandsaufnahme</strong><span>Stand ${esc(inhalt.stand)} · zum Abnehmen</span></span>
      </a>
      <div class="kopf-mitte">${sucheHtml("suche-kopf")}</div>
      <div class="kopf-rechts">
        <span class="speicher-status" id="speicherstatus"></span>
        <div class="fortschritt-kopf" id="kopf-fortschritt"></div>
        <button class="person-chip" data-aktion="name-aendern" title="Name ändern">
          <span class="kreis">${esc((zustand.person?.name || "?").slice(0, 1).toUpperCase())}</span>
          <span class="name">${esc(zustand.person?.name || "Name eintragen")}</span>
        </button>
      </div>
    </header>
    <div class="rahmen">
      <nav class="seitenleiste" aria-label="Kapitel">
        ${sucheHtml("suche-seite")}
        ${zustand.admin ? `<a class="nav-eintrag" data-nav="auswertung" href="${linkZu({ s: "auswertung" })}">${ICON.grafik}<span class="titel">Auswertung (nur Max)</span></a>` : ""}
        <a class="nav-eintrag" data-nav="start" href="${linkZu({ s: "start" })}">${ICON.start}<span class="titel">Start</span></a>
        <a class="nav-eintrag" data-nav="fragen" data-nav-fragen href="${linkZu({ s: "fragen" })}">${ICON.frage}<span class="titel">Alle meine Fragen</span><span class="zaehler"></span></a>
        <h2>Kapitel</h2>
        ${inhalt.kapitel.map((k) => `
          <a class="nav-eintrag" data-nav="k:${k.id}" data-nav-kapitel="${k.id}" href="${linkZu({ s: `k:${k.id}` })}">
            <span class="nr">${k.nr}</span><span class="titel">${esc(k.titel)}</span><span class="zaehler"></span>
          </a>`).join("")}
        <h2>Zum Schluss</h2>
        <a class="nav-eintrag" data-nav="abschluss" href="${linkZu({ s: "abschluss" })}">${ICON.ziel}<span class="titel">Allgemeine Anmerkungen</span></a>
      </nav>
      <div class="schleier" data-aktion="menue-zu"></div>
      <main class="hauptbereich" id="haupt" tabindex="-1"></main>
    </div>`;
  fortschrittAnzeigen();
  zeigeSpeicherstatus(zustand.ausstehend.size ? "wartet" : "ok");
}

const sucheHtml = (id) => `
  <label class="suche"><span class="unsichtbar">Suche</span>${ICON.suche}
    <input id="${id}" type="search" data-suche placeholder="Seite, Funktion oder Begriff suchen" autocomplete="off" value="${esc(zustand.ansicht.q || "")}">
  </label>`;

function navMarkieren() {
  const s = zustand.ansicht.s;
  for (const el of $$(".nav-eintrag")) el.classList.toggle("aktiv", el.dataset.nav === s);
  document.body.classList.remove("menue-offen");
}

// ------------------------------------------------------------------ Ansichten

function zeigeAnsicht() {
  const h = hashWerte();
  zustand.ansicht = { s: h.s || "start", p: h.p || null, q: h.q || "" };
  if (zustand.ansicht.s === "auswertung" && !zustand.admin) zustand.ansicht.s = "start";
  const haupt = $("#haupt");
  if (!haupt) return;
  const s = zustand.ansicht.s;
  if (s === "start") haupt.innerHTML = startHtml();
  else if (s === "fragen") haupt.innerHTML = fragenHtml();
  else if (s === "abschluss") haupt.innerHTML = abschlussHtml();
  else if (s === "suche") haupt.innerHTML = sucheErgebnisHtml(zustand.ansicht.q);
  else if (s === "auswertung") { haupt.innerHTML = `<div class="inhalt-breite"><div class="vollbild-hinweis" style="min-height:40vh"><div class="lade-punkt"></div><p>Auswertung wird geladen …</p></div></div>`; auswertungZeigen(); }
  else if (s.startsWith("k:")) haupt.innerHTML = kapitelHtml(s.slice(2));
  else haupt.innerHTML = startHtml();
  navMarkieren();
  bilderBeobachten(haupt);
  if (s !== "suche") for (const f of $$("[data-suche]")) f.value = "";
  if (zustand.ansicht.p) {
    const ziel = document.getElementById(`p-${zustand.ansicht.p}`);
    if (ziel) {
      ziel.classList.add("markiert");
      requestAnimationFrame(() => ziel.scrollIntoView({ block: "start" }));
      setTimeout(() => ziel.classList.remove("markiert"), 2400);
    }
  } else if (s !== "suche") {
    window.scrollTo(0, 0);
  }
  if (s.startsWith("k:")) localStorage.setItem("tvi-zuletzt", s);
}

function nameFormHtml(knopfText = "Los geht's") {
  return `
    <form class="name-form" data-form="name">
      <label for="name-eingabe">Wie heißt du?</label>
      <div class="name-zeile">
        <input id="name-eingabe" name="name" required maxlength="80" placeholder="Vorname" value="${esc(zustand.person?.name || "")}" autocomplete="given-name">
        <button class="knopf" type="submit">${esc(knopfText)}</button>
      </div>
      <p class="hinweis-klein">Damit ich eure Antworten auseinanderhalten kann. Jeder von euch geht die Seite einzeln durch.</p>
    </form>`;
}

function startHtml() {
  const z = zustand.inhalt.zahlen;
  const zuletzt = localStorage.getItem("tvi-zuletzt");
  const zuletztKapitel = zuletzt && zustand.inhalt.kapitel.find((k) => `k:${k.id}` === zuletzt);
  const erstes = zustand.inhalt.kapitel[0];
  return `<div class="inhalt-breite">
    <section class="start-held">
      <span class="oberzeile">TVI · Bestandsaufnahme vom ${esc(zustand.inhalt.stand)}</span>
      <h1>Eure App, Seite für Seite. <em>Habe ich alles richtig verstanden?</em></h1>
      <p>Moin! Ich habe mir eure TVI-App komplett angeschaut: jede Seite, jede Funktion und den Code dahinter. Hier steht alles so, wie ich es verstanden habe. Bevor wir TVI sauber neu aufbauen, brauche ich euren Blick drauf: Was stimmt, was ist anders gemeint, was fehlt?</p>
      <div class="kennzahlen">
        <div class="kennzahl"><strong>${z.kapitel}</strong><span>Kapitel</span></div>
        <div class="kennzahl"><strong>${z.punkte}</strong><span>Punkte zum Abnehmen</span></div>
        <div class="kennzahl"><strong>${z.fragen}</strong><span>Fragen von mir</span></div>
        <div class="kennzahl"><strong>${z.bilder}</strong><span>Screenshots aus eurer App</span></div>
      </div>
    </section>
    <div class="start-raster">
      <section class="karte">
        <h2>So geht's</h2>
        <ol class="schritte">
          <li><span>Trag unten kurz deinen Namen ein.</span></li>
          <li><span>Geh die Kapitel der Reihe nach durch. Jeder Punkt hat Screenshots und Stichpunkte.</span></li>
          <li><span>Sag mir bei jedem Punkt: <strong>Stimmt</strong>, <strong>Teilweise</strong> oder <strong>Stimmt nicht</strong>.</span></li>
          <li><span>Wenn etwas nicht stimmt oder fehlt: kurz schreiben oder eine <strong>Sprachnachricht</strong> aufnehmen.</span></li>
          <li><span>Meine Fragen stehen direkt beim jeweiligen Punkt. Unter „Alle meine Fragen“ findest du sie gesammelt.</span></li>
          <li><span>Alles speichert automatisch. Du kannst jederzeit aufhören und später über denselben Link weitermachen, am besten im selben Browser.</span></li>
        </ol>
        <div style="margin-top:18px">
          ${zustand.person
            ? `<div class="name-zeile"><a class="knopf" href="${linkZu({ s: zuletztKapitel ? zuletzt : `k:${erstes.id}` })}">${zuletztKapitel ? `Weiter bei Kapitel ${zuletztKapitel.nr}` : "Los geht's"} ${ICON.rechts}</a>
               <a class="knopf zweit" href="${linkZu({ s: "fragen" })}">Nur meine Fragen ansehen</a></div>
               <p class="hinweis-klein">Angemeldet als ${esc(zustand.person.name)}. <button class="textknopf" data-aktion="name-aendern">Name ändern</button></p>`
            : nameFormHtml()}
        </div>
      </section>
      <section class="karte">
        <h2>Der Weg eines Falls <em>im Überblick</em></h2>
        ${ablaufGrafik()}
        <p class="hinweis-klein">Die Screenshots zeigen eure Vorschau mit Testdaten, angemeldet als Geschäftsführer. Der Inhalt dieser Seite ist verschlüsselt und nur mit eurem Link lesbar. Bitte den Link nicht weitergeben.</p>
      </section>
    </div>
    <h2 style="font-family:var(--serif);font-weight:400;font-size:30px;margin:30px 0 4px">Alle Kapitel</h2>
    <div class="kapitel-kacheln">
      ${zustand.inhalt.kapitel.map((k) => {
        const f = fortschritt(k.id);
        return `<a class="kapitel-kachel" href="${linkZu({ s: `k:${k.id}` })}">
          <span class="nr">Kapitel ${k.nr} · ${f.gesamt} Punkte</span>
          <strong>${esc(k.titel)}</strong>
          <span>${esc(k.kurz)}</span>
          <div class="mini-balken"><i style="width:${Math.round((f.bewertet / f.gesamt) * 100)}%"></i></div>
        </a>`;
      }).join("")}
    </div>
  </div>`;
}

function ablaufGrafik() {
  const schritte = [
    ["Makler", "leitet Kunden über"], ["Kunde", "stimmt zu, gibt Daten"], ["Leadshop, Zuweisung", "Finanzierer übernimmt"],
    ["Erstkontakt, Termin", "SLA läuft"], ["Beratung, Unterlagen", "KI prüft Dokumente"], ["Finanzierung, Bank", "Export, Zusage"],
    ["Abschluss", "Provisionsfall entsteht"], ["Provision, DATEV", "VA prüft, GF gibt frei"], ["Aftersales", "Präsent, Bewertung"],
  ];
  const breite = 200, hoehe = 66, abstand = 22, proZeile = 3;
  const kaesten = schritte.map(([titel, text], i) => {
    const zeile = Math.floor(i / proZeile), spalte = i % proZeile;
    const x = 10 + spalte * (breite + abstand), y = 10 + zeile * (hoehe + 34);
    const pfeil = spalte < proZeile - 1 && i < schritte.length - 1
      ? `<path d="M${x + breite + 3} ${y + hoehe / 2}h${abstand - 7}" stroke="#0E8F79" stroke-width="2" marker-end="url(#spitze)"/>`
      : i < schritte.length - 1
        ? `<path d="M${x + breite / 2} ${y + hoehe + 3}v10H${10 + breite / 2}v14" fill="none" stroke="#0E8F79" stroke-width="2" marker-end="url(#spitze)" stroke-dasharray="4 3"/>`
        : "";
    return `<g><rect x="${x}" y="${y}" width="${breite}" height="${hoehe}" rx="12" fill="${i === 0 || i === 1 ? "#DDF5EE" : "#FFFFFF"}" stroke="#CBD3D0"/>
      <text x="${x + 12}" y="${y + 26}" font-size="13" font-weight="650" fill="#0C1614">${i + 1}. ${esc(titel)}</text>
      <text x="${x + 12}" y="${y + 46}" font-size="12" fill="#5C6764">${esc(text)}</text></g>${pfeil}`;
  });
  const zeilen = Math.ceil(schritte.length / proZeile);
  const h = 10 + zeilen * (hoehe + 34);
  return `<svg class="ablauf-grafik" viewBox="0 0 ${20 + proZeile * breite + (proZeile - 1) * abstand} ${h}" role="img" aria-label="Ablauf eines Falls">
    <defs><marker id="spitze" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 10 5 0 10z" fill="#0E8F79"/></marker></defs>
    ${kaesten.join("")}
  </svg>
  <p class="hinweis-klein">Daneben: KAM betreut die Makler, die Vertriebsassistenz unterstützt, die Geschäftsführung steuert alles. Details in Kapitel 3 „Der Weg eines Falls“.</p>`;
}

function kapitelHtml(kapitelId) {
  const inhalt = zustand.inhalt;
  const k = inhalt.kapitel.find((x) => x.id === kapitelId);
  if (!k) return startHtml();
  const index = inhalt.kapitel.indexOf(k);
  const vorher = inhalt.kapitel[index - 1], nachher = inhalt.kapitel[index + 1];
  const f = fortschritt(k.id);
  return `<div class="inhalt-breite">
    <header class="kapitel-kopf">
      <span class="oberzeile">Kapitel ${k.nr} von ${inhalt.kapitel.length} · ${f.gesamt} Punkte · ${f.fragen} Fragen</span>
      <h1>${esc(k.titel)}</h1>
      <p>${esc(k.kurz)}</p>
    </header>
    <nav class="inhaltsleiste" aria-label="Punkte in diesem Kapitel">
      ${k.punkte.map((id) => {
        const p = inhalt.punkte[id];
        return `<a class="inhalts-chip ${bewertungVon(id) || ""}" data-punkt="${id}" href="${linkZu({ s: `k:${k.id}`, p: id })}"><b>${p.nr}</b><span>${esc(p.titel)}</span></a>`;
      }).join("")}
    </nav>
    ${k.punkte.map((id) => punktHtml(inhalt.punkte[id])).join("")}
    <section class="kapitel-ende">
      <h3>Fehlt in diesem Kapitel etwas?</h3>
      <p style="margin:0;color:var(--tinte-2)">Eine Funktion, eine Seite oder eine Regel, die ich nicht erwähnt habe? Oder etwas, das ihr ganz anders plant?</p>
      ${eingabeHtml(`kapitel:${k.id}`, "Was fehlt oder ist anders geplant?")}
    </section>
    <div class="naechstes">
      ${vorher ? `<a class="knopf zweit" href="${linkZu({ s: `k:${vorher.id}` })}">${ICON.links} ${esc(vorher.titel)}</a>` : "<span></span>"}
      ${nachher ? `<a class="knopf" href="${linkZu({ s: `k:${nachher.id}` })}">Weiter: ${esc(nachher.titel)} ${ICON.rechts}</a>` : `<a class="knopf" href="${linkZu({ s: "abschluss" })}">Zum Schluss ${ICON.rechts}</a>`}
    </div>
  </div>`;
}

function liste(titel, eintraege, klasse = "") {
  if (!eintraege?.length) return "";
  const icon = klasse === "auffaellig" ? ICON.warnung : "";
  return `<section class="block ${klasse}"><h4>${icon}${esc(titel)}</h4><ul>${eintraege.map((e) => `<li>${esc(e)}</li>`).join("")}</ul></section>`;
}

function punktHtml(p) {
  const b = bewertungVon(p.id);
  const rollen = p.rollen.map((r) => `<span class="meta-chip">${esc(ROLLEN[r] || r)}</span>`).join("");
  const verweise = p.verknuepft.map((id) => zustand.inhalt.punkte[id]).filter(Boolean)
    .map((v) => `<a class="verweis" href="${linkZu({ s: `k:${v.kapitel}`, p: v.id })}">${esc(v.nr)} ${esc(v.titel)}</a>`).join("");
  const technik = (p.menue || p.daten.length || p.quellen.length) ? `
    <details class="technik"><summary>Technische Details</summary>
      ${p.menue ? `<p style="margin:8px 0 4px"><strong>Weg im Menü:</strong> ${esc(p.menue)}</p>` : ""}
      ${p.daten.length ? `<p style="margin:8px 0 2px"><strong>Daten:</strong></p><ul>${p.daten.map((d) => `<li>${esc(d)}</li>`).join("")}</ul>` : ""}
      ${p.quellen.length ? `<p style="margin:8px 0 2px"><strong>Code:</strong></p><ul>${p.quellen.map((q) => `<li><code>${esc(q)}</code></li>`).join("")}</ul>` : ""}
    </details>` : "";
  return `<article class="punkt" id="p-${p.id}" data-punkt-id="${p.id}">
    <div class="punkt-kopf">
      <span class="punkt-nr">${esc(p.nr)}</span>
      <div class="punkt-titel">
        <h3>${esc(p.titel)}</h3>
        <div class="meta">${p.pfad ? `<span class="meta-chip pfad">${esc(p.pfad)}</span>` : ""}${rollen}</div>
      </div>
      <span class="status-chip ${b || ""}">${b ? BEWERTUNG[b] : "offen"}</span>
    </div>
    <div class="punkt-inhalt ${p.bilder.length ? "" : "ohne-bild"}">
      ${p.bilder.length ? `<div class="bildspalte"><div class="klebend">${bilderHtml(p)}</div></div>` : ""}
      <div class="textspalte">
        ${p.kurz ? `<p class="kurz">${esc(p.kurz)}</p>` : ""}
        ${liste("Was man hier sieht und tun kann", p.funktionen)}
        ${liste("So funktioniert es", p.logik)}
        ${liste("Aufgefallen", p.auffaellig, "auffaellig")}
        ${technik}
        ${verweise ? `<div class="verweise">Hängt zusammen mit: ${verweise}</div>` : ""}
      </div>
    </div>
    ${p.fragen.length ? `<div class="fragen-block"><h4>${ICON.frage} Meine Fragen an euch</h4>
      ${p.fragen.map((f) => frageHtml(p, f)).join("")}</div>` : ""}
    <div class="urteil" data-ziel="${p.id}">
      <p class="urteil-frage">Habe ich das richtig verstanden?</p>
      <div class="urteil-knoepfe" role="group" aria-label="Bewertung">
        <button class="urteil-knopf stimmt" data-aktion="urteil" data-wert="stimmt" aria-pressed="${b === "stimmt"}">${ICON.haken} Stimmt</button>
        <button class="urteil-knopf teilweise" data-aktion="urteil" data-wert="teilweise" aria-pressed="${b === "teilweise"}">${ICON.welle} Teilweise</button>
        <button class="urteil-knopf falsch" data-aktion="urteil" data-wert="falsch" aria-pressed="${b === "falsch"}">${ICON.x} Stimmt nicht</button>
      </div>
      ${eingabeHtml(p.id, "Was ist anders, was fehlt? (freiwillig)", { zugeklappt: !zustand.rueck.get(p.id)?.kommentar && !zustand.sprach.get(p.id)?.length && b !== "teilweise" && b !== "falsch" })}
    </div>
    ${zustand.auswertung ? antwortenAndererHtml(p) : ""}
  </article>`;
}

function bilderHtml(p) {
  const erstes = p.bilder[0];
  return `<button class="bild-rahmen" data-aktion="grossbild" data-punkt="${p.id}" data-index="0" aria-label="Bild groß ansehen">
      <img data-bild="${erstes.v}" alt="${esc(erstes.t)}" loading="lazy" decoding="async">
      <span class="lupe">${ICON.lupe} Groß ansehen</span>
    </button>
    <div class="bild-unterschrift"><span data-bildtitel>${esc(erstes.t)}</span><span>${p.bilder.length > 1 ? `${p.bilder.length} Bilder` : ""}</span></div>
    ${p.bilder.length > 1 ? `<div class="vorschaubilder">${p.bilder.map((b, i) => `
      <button class="vorschaubild ${i === 0 ? "aktiv" : ""}" data-aktion="bild-wechseln" data-punkt="${p.id}" data-index="${i}" title="${esc(b.t)}">
        <img data-bild="${b.v}" alt="${esc(b.t)}" loading="lazy" decoding="async">
      </button>`).join("")}</div>` : ""}`;
}

function frageHtml(p, f, { herkunft = false } = {}) {
  const ziel = `${p.id}#${f.id}`;
  return `<div class="frage ${istBeantwortet(ziel) ? "beantwortet" : ""}" data-frage="${esc(ziel)}">
    <p>${esc(f.text)}</p>
    ${herkunft ? `<div class="herkunft">zu <a href="${linkZu({ s: `k:${p.kapitel}`, p: p.id })}">${esc(p.nr)} ${esc(p.titel)}</a></div>` : ""}
    ${eingabeHtml(ziel, "Eure Antwort", { kurz: true })}
  </div>`;
}

function eingabeHtml(ziel, platzhalter, { zugeklappt = false, kurz = false } = {}) {
  const wert = zustand.rueck.get(ziel)?.kommentar || "";
  return `<div class="eingabe-block" data-ziel="${esc(ziel)}">
    ${zugeklappt
      ? `<button class="textknopf" data-aktion="kommentar-auf">+ Kommentar schreiben</button>`
      : `<textarea class="eingabe" data-eingabe="${esc(ziel)}" rows="${kurz ? 2 : 3}" placeholder="${esc(platzhalter)}">${esc(wert)}</textarea>`}
    <div class="zeile-unter">
      <span class="sprach-bereich" data-sprach="${esc(ziel)}">${sprachKnopfHtml()}</span>
      <span class="aufnahmen" data-aufnahmen="${esc(ziel)}">${aufnahmenHtml(ziel)}</span>
    </div>
  </div>`;
}

const sprachKnopfHtml = () => `<button class="sprach-knopf" data-aktion="aufnehmen">${ICON.mikro} Sprachnachricht</button>`;

function aufnahmenHtml(ziel) {
  return (zustand.sprach.get(ziel) || []).map((s) => `
    <span class="aufnahme" data-sprach-id="${s.id}">
      <button data-aktion="abspielen" data-quelle="eigen" data-id="${s.id}" aria-label="Abspielen">${ICON.play}</button>
      <span>${dauerText(s.dauer)} · ${datumText(s.erstellt_am)}</span>
      <button class="loeschen" data-aktion="sprach-loeschen" data-id="${s.id}" data-ziel="${esc(ziel)}" aria-label="Löschen">${ICON.x}</button>
    </span>`).join("");
}

function fragenHtml() {
  const filter = zustand.fragenFilter;
  const gruppen = zustand.inhalt.kapitel.map((k) => {
    const fragen = [];
    for (const id of k.punkte) {
      const p = zustand.inhalt.punkte[id];
      for (const f of p.fragen) {
        const ziel = `${p.id}#${f.id}`;
        const ok = istBeantwortet(ziel);
        if (filter === "offen" && ok) continue;
        if (filter === "beantwortet" && !ok) continue;
        fragen.push(frageHtml(p, f, { herkunft: true }));
      }
    }
    return fragen.length ? `<h2 style="font-family:var(--serif);font-weight:400;font-size:28px;margin:26px 0 10px">${k.nr}. ${esc(k.titel)}</h2>${fragen.join("")}` : "";
  }).join("");
  const f = fortschritt();
  return `<div class="inhalt-breite" style="max-width:920px">
    <header class="kapitel-kopf">
      <span class="oberzeile">${f.beantwortet} von ${f.fragen} Fragen beantwortet</span>
      <h1>Alle meine Fragen</h1>
      <p>Hier stehen alle Fragen aus allen Kapiteln. Was du hier beantwortest, steht auch beim jeweiligen Punkt. Wenn du etwas nicht weißt, lass die Frage einfach offen.</p>
    </header>
    <div class="filterleiste">
      ${["offen", "beantwortet", "alle"].map((w) => `<button class="filter-knopf ${filter === w ? "aktiv" : ""}" data-aktion="fragen-filter" data-wert="${w}">${{ offen: "Noch offen", beantwortet: "Beantwortet", alle: "Alle" }[w]}</button>`).join("")}
    </div>
    ${gruppen || `<div class="leer">Hier ist nichts mehr offen.</div>`}
  </div>`;
}

function abschlussHtml() {
  const f = fortschritt();
  const offen = zustand.inhalt.kapitel.map((k) => ({ k, f: fortschritt(k.id) })).filter((x) => x.f.bewertet < x.f.gesamt);
  return `<div class="inhalt-breite" style="max-width:920px">
    <header class="kapitel-kopf">
      <span class="oberzeile">Zum Schluss</span>
      <h1>Danke! Fehlt noch etwas?</h1>
      <p>Alles, was in keinem Punkt vorkam: Ideen, Prioritäten, Dinge, die euch an TVI heute stören, oder was im Neubau unbedingt anders werden soll.</p>
    </header>
    <section class="kapitel-ende">${eingabeHtml("allgemein", "Allgemeine Anmerkungen")}</section>
    <section class="karte" style="margin-top:20px">
      <h2>Dein Stand</h2>
      <p style="margin:0 0 10px">${f.bewertet} von ${f.gesamt} Punkten bewertet, ${f.beantwortet} von ${f.fragen} Fragen beantwortet.</p>
      ${offen.length ? `<p style="margin:0 0 8px;color:var(--grau)">Noch offene Punkte gibt es in:</p>
        <div class="kapitel-kacheln" style="margin-top:0">${offen.map(({ k, f: fk }) => `<a class="kapitel-kachel" href="${linkZu({ s: `k:${k.id}` })}"><span class="nr">Kapitel ${k.nr}</span><strong>${esc(k.titel)}</strong><span>${fk.gesamt - fk.bewertet} Punkte offen</span></a>`).join("")}</div>`
        : `<p style="margin:0;color:var(--gruen);font-weight:650">Alle Punkte sind bewertet. Stark, danke dir!</p>`}
    </section>
  </div>`;
}

function sucheErgebnisHtml(q) {
  const begriff = q.trim().toLowerCase();
  const treffer = [];
  if (begriff.length >= 2) {
    for (const k of zustand.inhalt.kapitel) for (const id of k.punkte) {
      const p = zustand.inhalt.punkte[id];
      const texte = [p.titel, p.kurz, p.pfad || "", ...p.funktionen, ...p.logik, ...p.auffaellig, ...p.fragen.map((f) => f.text)];
      const fund = texte.find((t) => t.toLowerCase().includes(begriff));
      if (fund) treffer.push({ p, k, fund });
    }
  }
  const markiere = (t) => {
    const i = t.toLowerCase().indexOf(begriff);
    if (i < 0) return esc(t);
    const start = Math.max(0, i - 60);
    return (start > 0 ? "… " : "") + esc(t.slice(start, i)) + `<mark>${esc(t.slice(i, i + begriff.length))}</mark>` + esc(t.slice(i + begriff.length, i + begriff.length + 80)) + (i + begriff.length + 80 < t.length ? " …" : "");
  };
  return `<div class="inhalt-breite" style="max-width:920px">
    <header class="kapitel-kopf"><span class="oberzeile">Suche</span><h1>„${esc(q)}“</h1><p>${treffer.length} Treffer</p></header>
    <div class="treffer">${treffer.slice(0, 200).map(({ p, k, fund }) => `
      <a class="treffer-zeile" href="${linkZu({ s: `k:${k.id}`, p: p.id })}"><span class="nr">${esc(p.nr)}</span>
        <span><strong>${esc(p.titel)}</strong><small>${esc(k.titel)} · ${markiere(fund)}</small></span></a>`).join("") || `<div class="leer">Nichts gefunden.</div>`}
    </div>
  </div>`;
}

// ------------------------------------------------------------------ Antworten aller (nur Auswertung)

function personName(id) {
  return zustand.auswertung?.personen.find((p) => p.id === id)?.name || "Unbekannt";
}

function antwortenFuer(ziel) {
  const a = zustand.auswertung;
  if (!a) return { rueck: [], sprach: [] };
  return { rueck: a.rueckmeldungen.filter((r) => r.ziel === ziel), sprach: a.sprachnachrichten.filter((s) => s.ziel === ziel) };
}

function antwortZeilenHtml(ziel) {
  const { rueck, sprach } = antwortenFuer(ziel);
  const personen = new Set([...rueck.map((r) => r.person_id), ...sprach.map((s) => s.person_id)]);
  return [...personen].map((pid) => {
    const r = rueck.find((x) => x.person_id === pid);
    const s = sprach.filter((x) => x.person_id === pid);
    return `<div class="antwort-zeile">
      <div class="kopfzeile"><strong>${esc(personName(pid))}</strong>
        ${r?.bewertung ? `<span class="status-chip ${r.bewertung}">${BEWERTUNG[r.bewertung]}</span>` : ""}
        ${r?.geaendert_am ? `<span style="color:var(--grau);font-size:12px">${datumText(r.geaendert_am)}</span>` : ""}</div>
      ${r?.kommentar ? `<div class="text">${esc(r.kommentar)}</div>` : ""}
      ${s.length ? `<div class="aufnahmen">${s.map((x) => `<span class="aufnahme"><button data-aktion="abspielen" data-quelle="admin" data-id="${x.id}" aria-label="Abspielen">${ICON.play}</button><span>${dauerText(x.dauer)} · ${datumText(x.erstellt_am)}</span></span>`).join("")}</div>` : ""}
    </div>`;
  }).join("");
}

function antwortenAndererHtml(p) {
  const ziele = [p.id, ...p.fragen.map((f) => `${p.id}#${f.id}`)];
  const bloecke = ziele.map((ziel) => {
    const zeilen = antwortZeilenHtml(ziel);
    if (!zeilen) return "";
    const frage = ziel.includes("#") ? p.fragen.find((f) => `${p.id}#${f.id}` === ziel)?.text : null;
    return `${frage ? `<div style="font-size:13px;color:var(--grau);font-weight:600">Frage: ${esc(frage)}</div>` : ""}${zeilen}`;
  }).filter(Boolean);
  if (!bloecke.length) return "";
  return `<div class="antworten-andere"><h5>Antworten des Teams</h5>${bloecke.join("")}</div>`;
}

// ------------------------------------------------------------------ Auswertung

async function auswertungLaden() {
  zustand.auswertung = await rpc("tvi_auswertung", { p_admin: zustand.admin });
}

async function auswertungZeigen() {
  const haupt = $("#haupt");
  try {
    await auswertungLaden();
  } catch (e) {
    haupt.innerHTML = `<div class="inhalt-breite"><div class="leer">Auswertung konnte nicht geladen werden: ${esc(e.message)}</div></div>`;
    return;
  }
  if (zustand.ansicht.s !== "auswertung") return;
  haupt.innerHTML = auswertungHtml();
}

function auswertungHtml() {
  const a = zustand.auswertung;
  const inhalt = zustand.inhalt;
  const gesamt = Object.keys(inhalt.punkte).length;
  const fragenGesamt = inhalt.zahlen.fragen;
  const widersprueche = a.rueckmeldungen.filter((r) => r.bewertung === "teilweise" || r.bewertung === "falsch");
  const antworten = a.rueckmeldungen.filter((r) => r.ziel.includes("#") && r.kommentar);
  const kommentare = a.rueckmeldungen.filter((r) => r.kommentar);
  const personenZeilen = a.personen.map((pe) => {
    const r = a.rueckmeldungen.filter((x) => x.person_id === pe.id);
    const bew = r.filter((x) => x.bewertung && !x.ziel.includes("#") && !x.ziel.includes(":") && x.ziel !== "allgemein");
    const zaehl = (w) => bew.filter((x) => x.bewertung === w).length;
    const fr = r.filter((x) => x.ziel.includes("#") && x.kommentar).length;
    const sp = a.sprachnachrichten.filter((x) => x.person_id === pe.id).length;
    return `<tr><td><strong>${esc(pe.name)}</strong></td><td class="zahl">${bew.length}/${gesamt}</td><td class="zahl">${zaehl("stimmt")}</td><td class="zahl">${zaehl("teilweise")}</td><td class="zahl">${zaehl("falsch")}</td><td class="zahl">${fr}/${fragenGesamt}</td><td class="zahl">${sp}</td><td>${datumText(pe.zuletzt_aktiv)}</td></tr>`;
  }).join("");

  const filter = zustand.auswertungFilter;
  const relevanteZiele = new Set();
  const nimm = (ziel) => relevanteZiele.add(ziel);
  if (filter === "widerspruch") widersprueche.forEach((r) => nimm(r.ziel));
  if (filter === "antworten") antworten.forEach((r) => nimm(r.ziel));
  if (filter === "kommentare") kommentare.forEach((r) => nimm(r.ziel));
  if (filter === "sprach") a.sprachnachrichten.forEach((s) => nimm(s.ziel));
  if (filter === "alle") { a.rueckmeldungen.forEach((r) => nimm(r.ziel)); a.sprachnachrichten.forEach((s) => nimm(s.ziel)); }

  const eintragHtml = (ziel) => {
    const [pid, fid] = ziel.split("#");
    const p = inhalt.punkte[pid];
    let kopf;
    if (p) {
      const frage = fid ? p.fragen.find((f) => f.id === fid) : null;
      kopf = `<div class="eintrag-kopf"><span class="punkt-nr">${esc(p.nr)}</span><a href="${linkZu({ s: `k:${p.kapitel}`, p: p.id })}">${esc(p.titel)}</a></div>
        ${frage ? `<div class="frage-text">Frage: ${esc(frage.text)}</div>` : ""}`;
    } else if (ziel.startsWith("kapitel:")) {
      const k = inhalt.kapitel.find((x) => x.id === ziel.slice(8));
      kopf = `<div class="eintrag-kopf"><strong>Fehlt im Kapitel ${esc(k?.nr)}: ${esc(k?.titel)}</strong></div>`;
    } else {
      kopf = `<div class="eintrag-kopf"><strong>Allgemeine Anmerkungen</strong></div>`;
    }
    return `<div class="auswertung-eintrag">${kopf}${antwortZeilenHtml(ziel)}</div>`;
  };

  const kapitelVon = (ziel) => {
    if (ziel === "allgemein") return "allgemein";
    if (ziel.startsWith("kapitel:")) return ziel.slice(8);
    return inhalt.punkte[ziel.split("#")[0]]?.kapitel || "allgemein";
  };
  const reihenfolge = (ziel) => {
    const p = inhalt.punkte[ziel.split("#")[0]];
    if (!p) return [999, 0];
    const [k, n] = p.nr.split(".").map(Number);
    return [k, n + (ziel.includes("#") ? 0.5 : 0)];
  };
  const sortiert = [...relevanteZiele].sort((x, y) => {
    const [a1, a2] = reihenfolge(x), [b1, b2] = reihenfolge(y);
    return a1 - b1 || a2 - b2;
  });
  const gruppen = [...inhalt.kapitel.map((k) => ({ id: k.id, titel: `${k.nr}. ${k.titel}` })), { id: "allgemein", titel: "Allgemein" }]
    .map((g) => {
      const ziele = sortiert.filter((z) => kapitelVon(z) === g.id);
      return ziele.length ? `<section class="auswertung-gruppe"><h2>${esc(g.titel)}</h2>${ziele.map(eintragHtml).join("")}</section>` : "";
    }).join("");

  return `<div class="inhalt-breite">
    <header class="kapitel-kopf">
      <span class="oberzeile">Nur für Max</span>
      <h1>Auswertung</h1>
      <p>Alle Rückmeldungen des Teams, live aus der Datenbank. Klick auf einen Punkt öffnet ihn mit allen Antworten im Zusammenhang.</p>
    </header>
    <div class="auswertung-kennzahlen">
      <div class="karte"><strong>${a.personen.length}</strong><span>Personen</span></div>
      <div class="karte"><strong>${new Set(a.rueckmeldungen.filter((r) => r.bewertung).map((r) => r.ziel)).size}/${gesamt}</strong><span>Punkte mit Bewertung</span></div>
      <div class="karte"><strong>${widersprueche.length}</strong><span>Teilweise oder Stimmt nicht</span></div>
      <div class="karte"><strong>${antworten.length}</strong><span>Antworten auf Fragen</span></div>
      <div class="karte"><strong>${kommentare.length}</strong><span>Texte gesamt</span></div>
      <div class="karte"><strong>${a.sprachnachrichten.length}</strong><span>Sprachnachrichten</span></div>
    </div>
    ${a.personen.length ? `<table class="tabelle"><thead><tr><th>Person</th><th>Bewertet</th><th>Stimmt</th><th>Teilweise</th><th>Stimmt nicht</th><th>Fragen</th><th>Sprachn.</th><th>Zuletzt aktiv</th></tr></thead><tbody>${personenZeilen}</tbody></table>` : `<div class="leer">Noch hat niemand den Link geöffnet und seinen Namen eingetragen.</div>`}
    <div class="filterleiste" style="margin-top:22px">
      ${[["widerspruch", "Widersprüche"], ["antworten", "Antworten auf Fragen"], ["kommentare", "Alle Texte"], ["sprach", "Sprachnachrichten"], ["alle", "Alles"]]
        .map(([w, t]) => `<button class="filter-knopf ${filter === w ? "aktiv" : ""}" data-aktion="auswertung-filter" data-wert="${w}">${t}</button>`).join("")}
      <span style="flex:1"></span>
      <button class="knopf klein zweit" data-aktion="auswertung-neu">Neu laden</button>
      <button class="knopf klein zweit" data-aktion="export-json">Export JSON</button>
      <button class="knopf klein zweit" data-aktion="export-csv">Export CSV</button>
    </div>
    ${gruppen || `<div class="leer">Für diesen Filter gibt es noch nichts.</div>`}
  </div>`;
}

function exportieren(art) {
  const a = zustand.auswertung;
  const inhalt = zustand.inhalt;
  const zeilen = a.rueckmeldungen.map((r) => {
    const [pid, fid] = r.ziel.split("#");
    const p = inhalt.punkte[pid];
    return {
      person: personName(r.person_id), ziel: r.ziel, nr: p?.nr || "", punkt: p?.titel || r.ziel,
      frage: fid ? p?.fragen.find((f) => f.id === fid)?.text || "" : "", bewertung: r.bewertung || "", kommentar: r.kommentar || "", geaendert: r.geaendert_am,
    };
  });
  let blob, name;
  if (art === "json") {
    blob = new Blob([JSON.stringify({ exportiert: new Date().toISOString(), personen: a.personen, rueckmeldungen: zeilen, sprachnachrichten: a.sprachnachrichten }, null, 2)], { type: "application/json" });
    name = "tvi-rueckmeldungen.json";
  } else {
    const kopf = ["person", "nr", "punkt", "frage", "bewertung", "kommentar", "geaendert", "ziel"];
    const csv = [kopf.join(";"), ...zeilen.map((z) => kopf.map((k) => `"${String(z[k] ?? "").replace(/"/g, '""')}"`).join(";"))].join("\n");
    blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
    name = "tvi-rueckmeldungen.csv";
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 2000);
}

// ------------------------------------------------------------------ Sprachnachrichten

let aufnahme = null;
const MAX_SEKUNDEN = 600;

function mimeWahl() {
  const kandidaten = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/ogg;codecs=opus"];
  return kandidaten.find((m) => window.MediaRecorder?.isTypeSupported?.(m)) || "";
}

async function aufnahmeStarten(ziel, bereich) {
  if (aufnahme) { meldung("Es läuft schon eine Aufnahme."); return; }
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    meldung("Dieser Browser kann keine Sprachnachrichten aufnehmen. Bitte Chrome, Safari oder Edge nutzen.");
    return;
  }
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch {
    meldung("Kein Zugriff aufs Mikrofon. Bitte im Browser erlauben und nochmal versuchen.");
    return;
  }
  const mime = mimeWahl();
  const recorder = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 48000 } : undefined);
  const teile = [];
  recorder.addEventListener("dataavailable", (e) => e.data.size && teile.push(e.data));
  aufnahme = { ziel, bereich, stream, recorder, teile, start: Date.now(), abgebrochen: false, timer: null };
  recorder.addEventListener("stop", () => aufnahmeFertig());
  recorder.start(1000);
  bereich.innerHTML = `<span class="aufnahme-laeuft"><span class="punkt-rot"></span><span data-uhr>0:00</span>
    <button class="stopp" data-aktion="aufnahme-stopp">Fertig</button><button class="abbrechen" data-aktion="aufnahme-abbrechen">Verwerfen</button></span>`;
  aufnahme.timer = setInterval(() => {
    const sek = (Date.now() - aufnahme.start) / 1000;
    const uhr = $("[data-uhr]", bereich);
    if (uhr) uhr.textContent = dauerText(sek);
    if (sek >= MAX_SEKUNDEN) aufnahmeStoppen(false);
  }, 500);
}

function aufnahmeStoppen(abbrechen) {
  if (!aufnahme) return;
  aufnahme.abgebrochen = abbrechen;
  clearInterval(aufnahme.timer);
  if (aufnahme.recorder.state !== "inactive") aufnahme.recorder.stop();
}

async function aufnahmeFertig() {
  const a = aufnahme;
  aufnahme = null;
  a.stream.getTracks().forEach((t) => t.stop());
  const dauer = (Date.now() - a.start) / 1000;
  const bereich = document.querySelector(`[data-sprach="${CSS.escape(a.ziel)}"]`) || a.bereich;
  if (a.abgebrochen || dauer < 0.8 || !a.teile.length) {
    bereich.innerHTML = sprachKnopfHtml();
    return;
  }
  const mime = (a.recorder.mimeType || a.teile[0].type || "audio/webm").split(";")[0];
  const blob = new Blob(a.teile, { type: mime });
  bereich.innerHTML = `<span class="speicher-status">${ICON.laden} Sprachnachricht wird gespeichert …</span>`;
  try {
    await sprachnachrichtHochladen(a.ziel, blob, mime, dauer, (prozent) => {
      bereich.innerHTML = `<span class="speicher-status">${ICON.laden} Wird gespeichert … ${prozent} %</span>`;
    });
    bereich.innerHTML = sprachKnopfHtml();
    aufnahmenAktualisieren(a.ziel);
    meldung("Sprachnachricht gespeichert.");
  } catch (e) {
    bereich.innerHTML = `${sprachKnopfHtml()} <span class="fehlermeldung">Nicht gespeichert: ${esc(e.message)}</span>`;
    zwischenspeicherFuerNotfall(a.ziel, blob);
  }
}

function zwischenspeicherFuerNotfall(ziel, blob) {
  // Letzter Ausweg: Datei herunterladen, damit nichts verloren geht.
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `sprachnachricht-${ziel.replace(/[^a-z0-9-]/gi, "_")}.${blob.type.includes("mp4") ? "m4a" : "webm"}`;
  link.textContent = "Aufnahme sichern";
  link.className = "textknopf";
  document.querySelector(`[data-sprach="${CSS.escape(ziel)}"]`)?.append(" ", link);
}

async function sprachnachrichtHochladen(ziel, blob, mime, dauer, fortschrittMelden) {
  if (!zustand.person) throw new Error("Bitte zuerst Namen eintragen");
  const b64 = bytesZuB64(await blob.arrayBuffer());
  const { id } = await rpc("tvi_sprachnachricht_beginnen", { p_zugang: zustand.zugang, p_person: zustand.person.id, p_ziel: ziel, p_mime: mime, p_dauer: dauer });
  const groesse = 1024 * 1024; // durch 4 teilbar
  const anzahl = Math.max(1, Math.ceil(b64.length / groesse));
  for (let i = 0; i < anzahl; i++) {
    const teil = b64.slice(i * groesse, (i + 1) * groesse);
    let versuch = 0;
    for (;;) {
      try {
        await rpc("tvi_sprachnachricht_teil", { p_zugang: zustand.zugang, p_person: zustand.person.id, p_id: id, p_teil: teil, p_ende: i === anzahl - 1 });
        break;
      } catch (e) {
        if (++versuch >= 3) throw e;
        await warte(1500 * versuch);
      }
    }
    fortschrittMelden(Math.round(((i + 1) / anzahl) * 100));
  }
  if (!zustand.sprach.has(ziel)) zustand.sprach.set(ziel, []);
  zustand.sprach.get(ziel).push({ id, ziel, mime, dauer, erstellt_am: new Date().toISOString() });
  audioCache.set(`eigen:${id}`, Promise.resolve(URL.createObjectURL(blob)));
}

function aufnahmenAktualisieren(ziel) {
  for (const el of $$(`[data-aufnahmen="${CSS.escape(ziel)}"]`)) el.innerHTML = aufnahmenHtml(ziel);
  const frage = document.querySelector(`[data-frage="${CSS.escape(ziel)}"]`);
  if (frage) frage.classList.toggle("beantwortet", istBeantwortet(ziel));
  fortschrittAnzeigen();
}

const audioCache = new Map();
const spieler = new Audio();
let spielerKnopf = null;
spieler.addEventListener("ended", () => { if (spielerKnopf) spielerKnopf.innerHTML = ICON.play; spielerKnopf = null; });

async function abspielen(knopf) {
  const { quelle, id } = knopf.dataset;
  if (spielerKnopf === knopf && !spieler.paused) {
    spieler.pause();
    knopf.innerHTML = ICON.play;
    spielerKnopf = null;
    return;
  }
  if (spielerKnopf) spielerKnopf.innerHTML = ICON.play;
  spielerKnopf = knopf;
  knopf.innerHTML = ICON.laden;
  const schluessel = `${quelle}:${id}`;
  if (!audioCache.has(schluessel)) {
    audioCache.set(schluessel, (async () => {
      const daten = quelle === "admin"
        ? await rpc("tvi_auswertung_audio", { p_admin: zustand.admin, p_id: id })
        : await rpc("tvi_sprachnachricht_laden", { p_zugang: zustand.zugang, p_person: zustand.person.id, p_id: id });
      return URL.createObjectURL(b64ZuBlob(daten.audio, daten.mime));
    })());
  }
  try {
    spieler.src = await audioCache.get(schluessel);
    await spieler.play();
    if (spielerKnopf === knopf) knopf.innerHTML = ICON.pause;
  } catch {
    audioCache.delete(schluessel);
    knopf.innerHTML = ICON.play;
    spielerKnopf = null;
    meldung("Abspielen hat nicht geklappt. Dieser Browser kann das Format eventuell nicht abspielen.");
  }
}

async function sprachLoeschen(id, ziel) {
  if (!confirm("Diese Sprachnachricht löschen?")) return;
  try {
    await rpc("tvi_sprachnachricht_loeschen", { p_zugang: zustand.zugang, p_person: zustand.person.id, p_id: id });
    zustand.sprach.set(ziel, (zustand.sprach.get(ziel) || []).filter((s) => s.id !== id));
    aufnahmenAktualisieren(ziel);
  } catch (e) {
    meldung(`Löschen hat nicht geklappt: ${e.message}`);
  }
}

// ------------------------------------------------------------------ Großansicht

let grossbild = null;

async function grossbildOeffnen(punktId, index) {
  const p = zustand.inhalt.punkte[punktId];
  if (!p?.bilder.length) return;
  grossbild = { p, index: Number(index) || 0, original: false };
  const el = document.createElement("div");
  el.className = "grossbild";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-modal", "true");
  el.innerHTML = `<div class="grossbild-kopf">
      <span class="titel" data-gb-titel></span>
      ${p.bilder.length > 1 ? `<button data-aktion="gb-zurueck" aria-label="Vorheriges Bild">${ICON.links}</button><button data-aktion="gb-weiter" aria-label="Nächstes Bild">${ICON.rechts}</button>` : ""}
      <button data-aktion="gb-zoom" data-gb-zoom>Originalgröße</button>
      <button data-aktion="gb-zu" aria-label="Schließen">${ICON.x} Schließen</button>
    </div>
    <div class="grossbild-flaeche" data-gb-flaeche><img alt="" data-gb-bild></div>`;
  document.body.append(el);
  document.body.style.overflow = "hidden";
  grossbildBild();
}

async function grossbildBild() {
  if (!grossbild) return;
  const b = grossbild.p.bilder[grossbild.index];
  $("[data-gb-titel]").textContent = `${grossbild.p.nr} ${grossbild.p.titel} · ${b.t}${grossbild.p.bilder.length > 1 ? ` (${grossbild.index + 1}/${grossbild.p.bilder.length})` : ""}`;
  const img = $("[data-gb-bild]");
  img.removeAttribute("src");
  $("[data-gb-flaeche]").scrollTo(0, 0);
  img.src = await bildUrl(b.f);
}

function grossbildSchliessen() {
  $(".grossbild")?.remove();
  document.body.style.overflow = "";
  grossbild = null;
}

// ------------------------------------------------------------------ Meldungen, Namensdialog

let meldungTimer = null;
function meldung(text) {
  let el = $(".toast");
  if (!el) {
    el = document.createElement("div");
    el.className = "toast";
    el.setAttribute("role", "status");
    document.body.append(el);
  }
  el.textContent = text;
  clearTimeout(meldungTimer);
  meldungTimer = setTimeout(() => el.remove(), 4200);
}

function nameDialog() {
  return new Promise((fertig) => {
    const el = document.createElement("div");
    el.className = "grossbild";
    el.style.placeItems = "center";
    el.style.display = "grid";
    el.innerHTML = `<div class="karte" style="max-width:440px;width:calc(100vw - 32px);color:var(--tinte)">
      <h2>Kurz noch dein Name</h2>
      ${nameFormHtml("Speichern")}
      <button class="textknopf" data-aktion="name-abbrechen" style="margin-top:6px">Abbrechen</button>
    </div>`;
    document.body.append(el);
    $("input", el).focus();
    el.addEventListener("submit", async (e) => {
      e.preventDefault();
      const name = new FormData(e.target).get("name").trim();
      if (!name) return;
      try {
        await personAnlegen(name);
        el.remove();
        kopfPersonAktualisieren();
        fertig(true);
      } catch (err) {
        meldung(`Das hat nicht geklappt: ${err.message}`);
      }
    });
    el.addEventListener("click", (e) => {
      if (e.target.closest("[data-aktion='name-abbrechen']")) { el.remove(); fertig(false); }
    });
  });
}

function kopfPersonAktualisieren() {
  const chip = $(".person-chip");
  if (chip) chip.innerHTML = `<span class="kreis">${esc(zustand.person.name.slice(0, 1).toUpperCase())}</span><span class="name">${esc(zustand.person.name)}</span>`;
}

async function personSicherstellen() {
  if (zustand.person) return true;
  return nameDialog();
}

// ------------------------------------------------------------------ Ereignisse

document.addEventListener("click", async (e) => {
  const el = e.target.closest("[data-aktion]");
  if (!el) return;
  const aktion = el.dataset.aktion;

  if (aktion === "menue") { document.body.classList.toggle("menue-offen"); return; }
  if (aktion === "menue-zu") { document.body.classList.remove("menue-offen"); return; }
  if (aktion === "name-aendern") { await nameDialog(); if (zustand.ansicht.s === "start") zeigeAnsicht(); return; }

  if (aktion === "urteil") {
    if (!(await personSicherstellen())) return;
    const karte = el.closest(".punkt");
    const id = karte.dataset.punktId;
    const neu = bewertungVon(id) === el.dataset.wert ? null : el.dataset.wert;
    setzeRueck(id, { bewertung: neu });
    punktStatusAnzeigen(id);
    fortschrittAnzeigen();
    speichernPlanen(150);
    if (neu === "teilweise" || neu === "falsch") {
      const block = $(".urteil .eingabe-block", karte);
      if ($("[data-aktion='kommentar-auf']", block)) kommentarAufklappen(block);
      $("textarea", block)?.focus();
    }
    return;
  }
  if (aktion === "kommentar-auf") { kommentarAufklappen(el.closest(".eingabe-block")); $("textarea", el.closest(".eingabe-block"))?.focus(); return; }

  if (aktion === "aufnehmen") {
    if (!(await personSicherstellen())) return;
    const bereich = el.closest("[data-sprach]");
    aufnahmeStarten(bereich.dataset.sprach, bereich);
    return;
  }
  if (aktion === "aufnahme-stopp") { aufnahmeStoppen(false); return; }
  if (aktion === "aufnahme-abbrechen") { aufnahmeStoppen(true); return; }
  if (aktion === "abspielen") { abspielen(el); return; }
  if (aktion === "sprach-loeschen") { sprachLoeschen(el.dataset.id, el.dataset.ziel); return; }

  if (aktion === "grossbild") { grossbildOeffnen(el.dataset.punkt, el.dataset.index); return; }
  if (aktion === "bild-wechseln") {
    const p = zustand.inhalt.punkte[el.dataset.punkt];
    const b = p.bilder[Number(el.dataset.index)];
    const karte = el.closest(".punkt");
    const rahmen = $(".bild-rahmen", karte);
    rahmen.dataset.index = el.dataset.index;
    const img = $("img", rahmen);
    img.alt = b.t;
    img.src = await bildUrl(b.v);
    $("[data-bildtitel]", karte).textContent = b.t;
    for (const v of $$(".vorschaubild", karte)) v.classList.toggle("aktiv", v === el);
    return;
  }
  if (aktion === "gb-zu") { grossbildSchliessen(); return; }
  if (aktion === "gb-weiter" || aktion === "gb-zurueck") {
    const n = grossbild.p.bilder.length;
    grossbild.index = (grossbild.index + (aktion === "gb-weiter" ? 1 : n - 1)) % n;
    grossbildBild();
    return;
  }
  if (aktion === "gb-zoom") {
    grossbild.original = !grossbild.original;
    $("[data-gb-flaeche]").classList.toggle("original", grossbild.original);
    el.textContent = grossbild.original ? "Einpassen" : "Originalgröße";
    return;
  }

  if (aktion === "fragen-filter") { zustand.fragenFilter = el.dataset.wert; zeigeAnsicht(); return; }
  if (aktion === "auswertung-filter") { zustand.auswertungFilter = el.dataset.wert; $("#haupt").innerHTML = auswertungHtml(); return; }
  if (aktion === "auswertung-neu") { zeigeAnsicht(); return; }
  if (aktion === "export-json") { exportieren("json"); return; }
  if (aktion === "export-csv") { exportieren("csv"); return; }
});

function kommentarAufklappen(block) {
  const ziel = block.dataset.ziel;
  const knopf = $("[data-aktion='kommentar-auf']", block);
  if (!knopf) return;
  const feld = document.createElement("textarea");
  feld.className = "eingabe";
  feld.rows = 3;
  feld.dataset.eingabe = ziel;
  feld.placeholder = "Was ist anders, was fehlt? (freiwillig)";
  knopf.replaceWith(feld);
}

document.addEventListener("input", async (e) => {
  const feld = e.target;
  if (feld.matches("[data-eingabe]")) {
    if (!zustand.person && !(await personSicherstellen())) return;
    const ziel = feld.dataset.eingabe;
    setzeRueck(ziel, { kommentar: feld.value });
    const frage = feld.closest("[data-frage]");
    if (frage) frage.classList.toggle("beantwortet", istBeantwortet(ziel));
    speichernPlanen();
    fortschrittAnzeigen();
    return;
  }
  if (feld.matches("[data-suche]")) {
    clearTimeout(feld._timer);
    feld._timer = setTimeout(() => {
      const q = feld.value.trim();
      if (q.length >= 2) {
        history.replaceState(null, "", linkZu({ s: "suche", q }));
        zustand.ansicht = { s: "suche", q };
        $("#haupt").innerHTML = sucheErgebnisHtml(q);
        navMarkieren();
      }
    }, 250);
  }
});

document.addEventListener("focusout", (e) => {
  if (e.target.matches("[data-eingabe]") && zustand.ausstehend.size) speichernPlanen(50);
});

document.addEventListener("submit", async (e) => {
  if (e.target.matches("[data-form='name']") && !e.target.closest(".grossbild")) {
    e.preventDefault();
    const name = new FormData(e.target).get("name").trim();
    if (!name) return;
    try {
      await personAnlegen(name);
      await meineDatenLaden();
      kopfPersonAktualisieren();
      fortschrittAnzeigen();
      gehe({ s: `k:${zustand.inhalt.kapitel[0].id}` });
    } catch (err) {
      meldung(`Das hat nicht geklappt: ${err.message}`);
    }
  }
});

document.addEventListener("keydown", (e) => {
  if (!grossbild) return;
  if (e.key === "Escape") grossbildSchliessen();
  if (e.key === "ArrowRight" && grossbild.p.bilder.length > 1) { grossbild.index = (grossbild.index + 1) % grossbild.p.bilder.length; grossbildBild(); }
  if (e.key === "ArrowLeft" && grossbild.p.bilder.length > 1) { grossbild.index = (grossbild.index + grossbild.p.bilder.length - 1) % grossbild.p.bilder.length; grossbildBild(); }
});

window.addEventListener("hashchange", () => {
  const h = hashWerte();
  if (h.k && h.k !== zustand.roh) { location.reload(); return; }
  zeigeAnsicht();
});

// ------------------------------------------------------------------ Start

async function start() {
  if (!window.crypto?.subtle) {
    APP.innerHTML = `<div class="vollbild-hinweis"><h1>Browser zu alt</h1><p>Bitte öffne den Link in einem aktuellen Chrome, Safari, Edge oder Firefox.</p></div>`;
    return;
  }
  const hatSchluessel = await schluesselEinrichten().catch(() => false);
  if (!hatSchluessel) {
    APP.innerHTML = `<div class="vollbild-hinweis"><h1>Link unvollständig</h1><p>Diese Seite braucht den vollständigen Link aus meiner Nachricht. Bitte öffne ihn nochmal direkt aus der Nachricht.</p></div>`;
    return;
  }
  try {
    zustand.inhalt = await inhaltLaden();
  } catch {
    localStorage.removeItem("tvi-k");
    APP.innerHTML = `<div class="vollbild-hinweis"><h1>Inhalt nicht lesbar</h1><p>Der Link passt nicht zu dieser Seite. Bitte öffne ihn nochmal direkt aus meiner Nachricht.</p></div>`;
    return;
  }
  ausstehendLaden();
  personLaden();
  try {
    await meineDatenLaden();
  } catch {
    meldung("Deine bisherigen Antworten konnten gerade nicht geladen werden. Neue Antworten werden trotzdem gespeichert.");
  }
  if (zustand.admin) auswertungLaden().then(() => { if (zustand.ansicht.s.startsWith("k:")) zeigeAnsicht(); }).catch(() => {});
  // Schlüssel bleibt im Link, damit Lesezeichen funktionieren.
  if (!hashWerte().s) history.replaceState(null, "", linkZu({ s: "start" }));
  rahmenZeichnen();
  zeigeAnsicht();
  if (zustand.ausstehend.size) speichernPlanen(500);
}

start();
