// TVI Bestandsaufnahme: Abnahme-Portal (kompakte Fassung).
//
// Für das Team: je Kapitel eine kurze Zusammenfassung zum Abnicken, dazu wenige Ablauf- und Fachfragen,
// Screenshots nur zum Anschauen. Für Max (#a=…): Auswertung aller Antworten und die vollständigen Details je Seite.
//
// Inhalt und Bilder liegen verschlüsselt (AES-256-GCM) neben dieser Datei. Der Schlüssel steht nur im Link (#k=…).
// Rückmeldungen gehen über RPC-Funktionen an Supabase (siehe supabase/schema.sql). Der Zugangswert dafür wird aus dem
// Schlüssel abgeleitet, der Schlüssel selbst verlässt den Browser nie.
//
// Ziele der Rückmeldungen: "kapitel:<id>" (Zusammenfassung), "frage:<id>" (Antwort), "allgemein".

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
  auswertungFilter: "fragen",
};

// ------------------------------------------------------------------ Hilfen

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (z) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[z]);
const $ = (sel, wurzel = document) => wurzel.querySelector(sel);
const $$ = (sel, wurzel = document) => [...wurzel.querySelectorAll(sel)];
const warte = (ms) => new Promise((r) => setTimeout(r, ms));
const kuerzen = (t, n) => (t.length > n ? t.slice(0, n - 1).replace(/\s+\S*$/, "") + " …" : t);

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
const gehe = (werte) => { location.hash = linkZu(werte).slice(1); };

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

const istBeantwortet = (ziel) => !!(zustand.rueck.get(ziel)?.kommentar?.trim() || zustand.sprach.get(ziel)?.length);
const bewertungVon = (ziel) => zustand.rueck.get(ziel)?.bewertung || null;
const fragenVon = (kapitelId) => zustand.inhalt.fragen.filter((f) => f.kapitel === kapitelId);

function fortschritt() {
  const fragen = zustand.inhalt.fragen;
  return {
    fragen: fragen.length,
    beantwortet: fragen.filter((f) => istBeantwortet(`frage:${f.id}`)).length,
    kapitel: zustand.inhalt.kapitel.length,
    bewertet: zustand.inhalt.kapitel.filter((k) => bewertungVon(`kapitel:${k.id}`)).length,
  };
}

function kapitelFortschritt(k) {
  const fr = fragenVon(k.id);
  const gesamt = 1 + fr.length;
  const erledigt = (bewertungVon(`kapitel:${k.id}`) ? 1 : 0) + fr.filter((f) => istBeantwortet(`frage:${f.id}`)).length;
  return { gesamt, erledigt };
}

function fortschrittAnzeigen() {
  const f = fortschritt();
  const anteil = Math.round(((f.beantwortet + f.bewertet) / (f.fragen + f.kapitel)) * 100);
  const kopf = $("#kopf-fortschritt");
  if (kopf) {
    kopf.innerHTML = `<div class="fortschritt-balken" title="${anteil} % erledigt"><i style="width:${anteil}%"></i></div>
      <span class="text">Kapitel ${f.bewertet}/${f.kapitel} · Fragen ${f.beantwortet}/${f.fragen}</span>`;
  }
  for (const k of zustand.inhalt.kapitel) {
    const el = $(`[data-nav-kapitel="${k.id}"] .zaehler`);
    if (!el) continue;
    const fk = kapitelFortschritt(k);
    el.textContent = `${fk.erledigt}/${fk.gesamt}`;
    el.closest(".nav-eintrag").classList.toggle("fertig", fk.erledigt === fk.gesamt);
  }
  const fragenZaehler = $("[data-nav-fragen] .zaehler");
  if (fragenZaehler) fragenZaehler.textContent = `${f.beantwortet}/${f.fragen}`;
  for (const el of $$("[data-hl-status]")) {
    const k = zustand.inhalt.kapitel.find((x) => x.id === el.dataset.hlStatus);
    if (k) el.textContent = handyStatusText(k);
  }
}

function urteilAnzeigen(ziel) {
  const b = bewertungVon(ziel);
  for (const block of $$(`.urteil[data-ziel="${CSS.escape(ziel)}"]`)) {
    for (const knopf of $$(".urteil-knopf", block)) knopf.setAttribute("aria-pressed", String(knopf.dataset.wert === b));
  }
  for (const chip of $$(`[data-status-von="${CSS.escape(ziel)}"]`)) {
    chip.className = `status-chip ${b || ""}`;
    chip.textContent = b ? BEWERTUNG[b] : "offen";
  }
}

// ------------------------------------------------------------------ Grundgerüst

function rahmenZeichnen() {
  const inhalt = zustand.inhalt;
  APP.innerHTML = `
    <header class="kopf">
      <button class="kopf-menue" data-aktion="menue" aria-label="Menü">${ICON.menue}</button>
      <a class="marke" href="${linkZu({ s: "start" })}">
        <span class="marke-zeichen">T</span>
        <span class="marke-text"><strong>TVI · Bestandsaufnahme</strong><span>Stand ${esc(inhalt.stand)}</span></span>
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
        <a class="nav-eintrag" data-nav="fragen" data-nav-fragen href="${linkZu({ s: "fragen" })}">${ICON.frage}<span class="titel">Alle Fragen auf einen Blick</span><span class="zaehler"></span></a>
        <h2>Kapitel</h2>
        ${inhalt.kapitel.map((k) => `
          <a class="nav-eintrag" data-nav="k:${k.id}" data-nav-kapitel="${k.id}" href="${linkZu({ s: `k:${k.id}` })}">
            <span class="nr">${k.nr}</span><span class="titel">${esc(k.titel)}</span><span class="zaehler"></span>
          </a>`).join("")}
        <h2>Zum Schluss</h2>
        <a class="nav-eintrag" data-nav="abschluss" href="${linkZu({ s: "abschluss" })}">${ICON.ziel}<span class="titel">Sonst noch was?</span></a>
      </nav>
      <div class="schleier" data-aktion="menue-zu"></div>
      <main class="hauptbereich" id="haupt" tabindex="-1"></main>
    </div>`;
  fortschrittAnzeigen();
  zeigeSpeicherstatus(zustand.ausstehend.size ? "wartet" : "ok");
}

const sucheHtml = (id) => `
  <label class="suche"><span class="unsichtbar">Suche</span>${ICON.suche}
    <input id="${id}" type="search" data-suche placeholder="Suchen" autocomplete="off" value="${esc(zustand.ansicht.q || "")}">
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
  const ziel = zustand.ansicht.p && document.getElementById(zustand.ansicht.p);
  if (ziel) {
    if (ziel.tagName === "DETAILS") ziel.open = true;
    ziel.classList.add("markiert");
    requestAnimationFrame(() => ziel.scrollIntoView({ block: "start" }));
    setTimeout(() => ziel.classList.remove("markiert"), 2400);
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
      <p class="hinweis-klein">Damit ich eure Antworten auseinanderhalten kann. Jeder geht die Seite für sich durch.</p>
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
      <h1>Euer Entwurf, so wie ich ihn <em>verstanden habe.</em></h1>
      <p>Moin! Ich habe mir euren TVI-Entwurf komplett angeschaut, jede Seite und den Code dahinter. Bevor wir neu aufbauen, brauche ich euren kurzen Blick drauf: Habe ich die Abläufe richtig verstanden, und wie ist es bei ein paar Punkten fachlich gemeint?</p>
      <div class="kennzahlen">
        <div class="kennzahl"><strong>${z.kapitel}</strong><span>kurze Zusammen&shy;fassungen</span></div>
        <div class="kennzahl"><strong>${z.fragen}</strong><span>Fragen von mir</span></div>
        <div class="kennzahl"><strong>ca.&nbsp;1&nbsp;Std.</strong><span>Zeitaufwand</span></div>
      </div>
    </section>
    <div class="start-raster">
      <section class="karte">
        <h2>So geht's</h2>
        <ol class="schritte">
          <li><span>Trag unten kurz deinen Namen ein.</span></li>
          <li><span>Geh die ${z.kapitel} Kapitel durch. Jedes hat eine kurze Zusammenfassung: Sag mir <strong>Stimmt</strong>, <strong>Teilweise</strong> oder <strong>Stimmt nicht</strong>.</span></li>
          <li><span>Beantworte meine Fragen dazu. Gern per <strong>Sprachnachricht</strong>, das geht am schnellsten.</span></li>
          <li><span>Die Screenshots sind nur zum Anschauen, da musst du nichts bewerten.</span></li>
          <li><span>Alles speichert automatisch. Du kannst jederzeit aufhören und später über denselben Link weitermachen, am besten im selben Browser.</span></li>
        </ol>
        <div style="margin-top:18px">
          ${zustand.person
            ? `<div class="name-zeile"><a class="knopf" href="${linkZu({ s: zuletztKapitel ? zuletzt : `k:${erstes.id}` })}">${zuletztKapitel ? `Weiter bei Kapitel ${zuletztKapitel.nr}` : "Los geht's"} ${ICON.rechts}</a>
               <a class="knopf zweit" href="${linkZu({ s: "fragen" })}">Alle Fragen auf einen Blick</a></div>
               <p class="hinweis-klein">Angemeldet als ${esc(zustand.person.name)}. <button class="textknopf" data-aktion="name-aendern">Name ändern</button></p>`
            : nameFormHtml()}
        </div>
      </section>
      <section class="karte">
        <h2>Der Weg eines Falls <em>im Überblick</em></h2>
        ${ablaufGrafik()}
        <p class="hinweis-klein">Die Screenshots zeigen euren Entwurf mit Testdaten. Diese Seite ist verschlüsselt und nur mit eurem Link lesbar. Bitte den Link nicht weitergeben.</p>
      </section>
    </div>
    <h2 style="font-family:var(--serif);font-weight:400;font-size:30px;margin:30px 0 4px">Die Kapitel</h2>
    <div class="kapitel-kacheln">
      ${zustand.inhalt.kapitel.map((k) => {
        const f = kapitelFortschritt(k);
        const anzahl = fragenVon(k.id).length;
        return `<a class="kapitel-kachel" href="${linkZu({ s: `k:${k.id}` })}">
          <span class="nr">Kapitel ${k.nr}${anzahl ? ` · ${anzahl} ${anzahl === 1 ? "Frage" : "Fragen"}` : ""}</span>
          <strong>${esc(k.titel)}</strong>
          <span>${esc(k.kurz)}</span>
          <div class="mini-balken"><i style="width:${Math.round((f.erledigt / f.gesamt) * 100)}%"></i></div>
        </a>`;
      }).join("")}
    </div>
  </div>`;
}

function ablaufGrafik() {
  const schritte = [
    ["Makler", "leitet Kunden über"], ["Kunde", "stimmt zu, gibt Daten"], ["Leadshop, Zuweisung", "Finanzierer übernimmt"],
    ["Erstkontakt, Termin", "Reaktionsfrist läuft"], ["Beratung, Unterlagen", "KI liest Dokumente aus"], ["Finanzierung, Bank", "Einreichung, Zusage"],
    ["Abschluss", "Provisionsfall entsteht"], ["Provision, Buchhaltung", "VA prüft, GF gibt frei"], ["Aftersales", "Präsent, Bewertung"],
  ];
  return `<ol class="ablauf-liste">${schritte.map(([titel, text], i) => `<li class="${i < 2 ? "hell" : ""}"><b>${esc(titel)}</b><span>${esc(text)}</span></li>`).join("")}</ol>
  <p class="hinweis-klein">Daneben: KAM betreut die Makler, die Vertriebsassistenz unterstützt, die Geschäftsführung steuert alles.</p>`;
}

// Galerie eines Kapitels: jedes Bild einmal, in der Reihenfolge der Seiten.
function galerieVon(k) {
  const gesehen = new Set();
  const liste = [];
  for (const id of k.punkte) {
    const p = zustand.inhalt.punkte[id];
    for (const b of p.bilder) {
      if (gesehen.has(b.f)) continue;
      gesehen.add(b.f);
      const technisch = b.t.startsWith("Seite ") || b.t === "Ganze Seite";
      liste.push({ v: b.v, f: b.f, titel: technisch ? p.titel : b.t, text: technisch || p.bilder[0] === b ? p.kurz : "", punkt: p.id });
    }
  }
  return liste;
}

function kapitelHtml(kapitelId) {
  const inhalt = zustand.inhalt;
  const k = inhalt.kapitel.find((x) => x.id === kapitelId);
  if (!k) return startHtml();
  const index = inhalt.kapitel.indexOf(k);
  const vorher = inhalt.kapitel[index - 1], nachher = inhalt.kapitel[index + 1];
  const fragen = fragenVon(k.id);
  const galerie = galerieVon(k);
  const gezeigt = new Set();
  return `<div class="inhalt-breite">
    <header class="kapitel-kopf">
      <span class="oberzeile">Kapitel ${k.nr} von ${inhalt.kapitel.length}${fragen.length ? ` · ${fragen.length} ${fragen.length === 1 ? "Frage" : "Fragen"}` : ""}</span>
      <h1>${esc(k.titel)}</h1>
      <p>${esc(k.kurz)}</p>
    </header>
    <section class="zusammenfassung">
      <div class="zusammenfassung-kopf"><h2>So habe ich es verstanden</h2><span class="status-chip ${bewertungVon(`kapitel:${k.id}`) || ""}" data-status-von="kapitel:${k.id}">${BEWERTUNG[bewertungVon(`kapitel:${k.id}`)] || "offen"}</span></div>
      <ul>${k.zusammenfassung.map((z) => `<li>${esc(z)}</li>`).join("")}</ul>
      ${urteilHtml(`kapitel:${k.id}`, "Stimmt das so?")}
      ${zustand.auswertung ? antwortenAndererHtml([`kapitel:${k.id}`]) : ""}
    </section>
    ${fragen.length ? `<section class="kapitel-fragen"><h2 class="abschnitt-titel">${ICON.frage} Meine Fragen dazu</h2>${fragen.map((f) => frageHtml(f)).join("")}</section>` : ""}
    ${galerie.length ? `<section class="galerie-block">
      <h2 class="abschnitt-titel">Die Seiten im Überblick</h2>
      <p class="hinweis-klein galerie-hinweis">Nur zum Anschauen, hier müsst ihr nichts bewerten. <span class="nur-gross">Ein Klick vergrößert.</span><span class="nur-handy">Zur Seite wischen, Tippen vergrößert.</span></p>
      <div class="galerie">${galerie.map((g, i) => {
        const anker = gezeigt.has(g.punkt) ? "" : ` id="${g.punkt}"`;
        gezeigt.add(g.punkt);
        return `<button class="galerie-karte"${anker} data-aktion="galerie" data-kapitel="${k.id}" data-index="${i}">
          <span class="galerie-bild"><img data-bild="${g.v}" alt="${esc(g.titel)}" loading="lazy" decoding="async"></span>
          <span class="galerie-titel">${esc(g.titel)}</span>
          ${g.text ? `<span class="galerie-text">${esc(kuerzen(g.text, 130))}</span>` : ""}
        </button>`;
      }).join("")}</div>
    </section>` : ""}
    ${zustand.admin ? detailsHtml(k) : ""}
    <div class="naechstes">
      ${vorher ? `<a class="knopf zweit" href="${linkZu({ s: `k:${vorher.id}` })}">${ICON.links} ${esc(vorher.titel)}</a>` : "<span></span>"}
      ${nachher ? `<a class="knopf" href="${linkZu({ s: `k:${nachher.id}` })}">Weiter: ${esc(nachher.titel)} ${ICON.rechts}</a>` : `<a class="knopf" href="${linkZu({ s: "abschluss" })}">Zum Schluss ${ICON.rechts}</a>`}
    </div>
    <nav class="handy-leiste" aria-label="Kapitel wechseln">
      ${vorher ? `<a class="hl-knopf" href="${linkZu({ s: `k:${vorher.id}` })}" aria-label="Vorheriges Kapitel">${ICON.links}</a>` : `<a class="hl-knopf" href="${linkZu({ s: "start" })}" aria-label="Start">${ICON.start}</a>`}
      <span class="hl-mitte"><strong>Kapitel ${k.nr} von ${inhalt.kapitel.length}</strong><span data-hl-status="${k.id}">${handyStatusText(k)}</span></span>
      <a class="hl-knopf hl-weiter" href="${linkZu({ s: nachher ? `k:${nachher.id}` : "abschluss" })}">${nachher ? "Weiter" : "Zum Schluss"} ${ICON.rechts}</a>
    </nav>
  </div>`;
}

function handyStatusText(k) {
  const f = kapitelFortschritt(k);
  return f.erledigt === f.gesamt ? "erledigt" : `${f.erledigt} von ${f.gesamt} erledigt`;
}

function urteilHtml(ziel, frage) {
  const b = bewertungVon(ziel);
  const hatText = !!zustand.rueck.get(ziel)?.kommentar || !!zustand.sprach.get(ziel)?.length;
  return `<div class="urteil" data-ziel="${esc(ziel)}">
    <p class="urteil-frage">${esc(frage)}</p>
    <div class="urteil-knoepfe" role="group" aria-label="Bewertung">
      <button class="urteil-knopf stimmt" data-aktion="urteil" data-wert="stimmt" aria-pressed="${b === "stimmt"}">${ICON.haken} Stimmt</button>
      <button class="urteil-knopf teilweise" data-aktion="urteil" data-wert="teilweise" aria-pressed="${b === "teilweise"}">${ICON.welle} Teilweise</button>
      <button class="urteil-knopf falsch" data-aktion="urteil" data-wert="falsch" aria-pressed="${b === "falsch"}">${ICON.x} Stimmt nicht</button>
    </div>
    ${eingabeHtml(ziel, "Was ist anders oder fehlt? (freiwillig)", { zugeklappt: !hatText && b !== "teilweise" && b !== "falsch" })}
  </div>`;
}

function frageHtml(f, { herkunft = false } = {}) {
  const ziel = `frage:${f.id}`;
  const k = zustand.inhalt.kapitel.find((x) => x.id === f.kapitel);
  return `<article class="frage-karte ${istBeantwortet(ziel) ? "beantwortet" : ""}" id="frage-${f.id}" data-frage="${ziel}">
    <div class="frage-inhalt">
      <span class="frage-nr">Frage ${f.nr}${herkunft ? ` · <a href="${linkZu({ s: `k:${k.id}` })}">${esc(k.titel)}</a>` : ""}</span>
      <h3>${esc(f.text)}</h3>
      <p class="kontext">${esc(f.kontext)}</p>
      ${eingabeHtml(ziel, "Eure Antwort", { kurz: true })}
      ${zustand.auswertung ? antwortenAndererHtml([ziel]) : ""}
    </div>
    ${f.bild ? `<button class="frage-bild" data-aktion="bild-einzeln" data-f="${f.bild.f}" data-t="${esc(f.bild.t)}" aria-label="Bild groß ansehen">
      <img data-bild="${f.bild.v}" alt="${esc(f.bild.t)}" loading="lazy" decoding="async"><span class="lupe">${ICON.lupe}</span></button>` : ""}
  </article>`;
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

// Vollständige Details je Seite: nur in Max' Ansicht.
function detailsHtml(k) {
  const liste = (titel, eintraege, klasse = "") => eintraege?.length
    ? `<section class="block ${klasse}"><h4>${klasse === "auffaellig" ? ICON.warnung : ""}${esc(titel)}</h4><ul>${eintraege.map((e) => `<li>${esc(e)}</li>`).join("")}</ul></section>` : "";
  return `<section class="details-admin">
    <h2 class="abschnitt-titel">Alle Details (nur für dich, ${k.punkte.length} Seiten und Funktionen)</h2>
    ${k.punkte.map((id) => {
      const p = zustand.inhalt.punkte[id];
      return `<details class="detail" id="d-${p.id}"><summary><span class="punkt-nr">${esc(p.nr)}</span> ${esc(p.titel)}${p.auffaellig.length ? ` <span class="detail-hinweis">${ICON.warnung} ${p.auffaellig.length}</span>` : ""}</summary>
        <div class="detail-inhalt">
          ${p.kurz ? `<p class="kurz">${esc(p.kurz)}</p>` : ""}
          ${liste("Was man sieht und tun kann", p.funktionen)}
          ${liste("So funktioniert es", p.logik)}
          ${liste("Aufgefallen", p.auffaellig, "auffaellig")}
          ${p.pfad || p.quellen.length ? `<p class="technik">${p.pfad ? `Seite <code>${esc(p.pfad)}</code>` : ""}${p.quellen.length ? ` · Code: ${p.quellen.map((q) => `<code>${esc(q)}</code>`).join(", ")}` : ""}</p>` : ""}
        </div>
      </details>`;
    }).join("")}
  </section>`;
}

function fragenHtml() {
  const filter = zustand.fragenFilter;
  const gruppen = zustand.inhalt.kapitel.map((k) => {
    const fragen = fragenVon(k.id).filter((f) => {
      const ok = istBeantwortet(`frage:${f.id}`);
      return filter === "alle" || (filter === "offen" ? !ok : ok);
    });
    return fragen.length ? `<h2 class="gruppen-titel">${k.nr}. ${esc(k.titel)}</h2>${fragen.map((f) => frageHtml(f)).join("")}` : "";
  }).join("");
  const f = fortschritt();
  return `<div class="inhalt-breite" style="max-width:1080px">
    <header class="kapitel-kopf">
      <span class="oberzeile">${f.beantwortet} von ${f.fragen} Fragen beantwortet</span>
      <h1>Alle Fragen auf einen Blick</h1>
      <p>Dieselben Fragen stehen auch in den Kapiteln. Wenn ihr etwas nicht wisst, lasst die Frage einfach offen.</p>
    </header>
    <div class="filterleiste">
      ${["offen", "beantwortet", "alle"].map((w) => `<button class="filter-knopf ${filter === w ? "aktiv" : ""}" data-aktion="fragen-filter" data-wert="${w}">${{ offen: "Noch offen", beantwortet: "Beantwortet", alle: "Alle" }[w]}</button>`).join("")}
    </div>
    ${gruppen || `<div class="leer">Hier ist nichts mehr offen.</div>`}
  </div>`;
}

function abschlussHtml() {
  const f = fortschritt();
  const offen = zustand.inhalt.kapitel.filter((k) => { const x = kapitelFortschritt(k); return x.erledigt < x.gesamt; });
  return `<div class="inhalt-breite" style="max-width:920px">
    <header class="kapitel-kopf">
      <span class="oberzeile">Zum Schluss</span>
      <h1>Danke! Sonst noch was?</h1>
      <p>Alles, was in keinem Kapitel vorkam oder euch beim Durchgehen eingefallen ist.</p>
    </header>
    <section class="kapitel-ende">${eingabeHtml("allgemein", "Allgemeine Anmerkungen")}</section>
    <section class="karte" style="margin-top:20px">
      <h2>Dein Stand</h2>
      <p style="margin:0 0 10px">${f.bewertet} von ${f.kapitel} Kapiteln bewertet, ${f.beantwortet} von ${f.fragen} Fragen beantwortet.</p>
      ${offen.length ? `<p style="margin:0 0 8px;color:var(--grau)">Noch offen:</p>
        <div class="kapitel-kacheln" style="margin-top:0">${offen.map((k) => { const x = kapitelFortschritt(k); return `<a class="kapitel-kachel" href="${linkZu({ s: `k:${k.id}` })}"><span class="nr">Kapitel ${k.nr}</span><strong>${esc(k.titel)}</strong><span>${x.gesamt - x.erledigt} offen</span></a>`; }).join("")}</div>`
        : `<p style="margin:0;color:var(--gruen);font-weight:650">Alles erledigt. Danke dir!</p>`}
    </section>
  </div>`;
}

function sucheErgebnisHtml(q) {
  const begriff = q.trim().toLowerCase();
  const treffer = [];
  const inhalt = zustand.inhalt;
  if (begriff.length >= 2) {
    for (const f of inhalt.fragen) {
      const fund = [f.text, f.kontext].find((t) => t.toLowerCase().includes(begriff));
      if (fund) treffer.push({ nr: `F${f.nr}`, titel: f.text, wo: "Frage", fund, link: linkZu({ s: `k:${f.kapitel}`, p: `frage-${f.id}` }) });
    }
    for (const k of inhalt.kapitel) {
      const fund = [k.titel, ...k.zusammenfassung].find((t) => t.toLowerCase().includes(begriff));
      if (fund) treffer.push({ nr: String(k.nr), titel: k.titel, wo: "Zusammenfassung", fund, link: linkZu({ s: `k:${k.id}` }) });
      for (const id of k.punkte) {
        const p = inhalt.punkte[id];
        const texte = zustand.admin ? [p.titel, p.kurz, ...p.funktionen, ...p.logik, ...p.auffaellig] : [p.titel, p.kurz];
        const fundP = texte.find((t) => t.toLowerCase().includes(begriff));
        if (fundP) treffer.push({ nr: p.nr, titel: p.titel, wo: k.titel, fund: fundP, link: linkZu({ s: `k:${k.id}`, p: zustand.admin ? `d-${p.id}` : p.id }) });
      }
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
    <div class="treffer">${treffer.slice(0, 150).map((t) => `
      <a class="treffer-zeile" href="${t.link}"><span class="nr">${esc(t.nr)}</span>
        <span><strong>${esc(kuerzen(t.titel, 120))}</strong><small>${esc(t.wo)} · ${markiere(t.fund)}</small></span></a>`).join("") || `<div class="leer">Nichts gefunden.</div>`}
    </div>
  </div>`;
}

// ------------------------------------------------------------------ Antworten aller (nur Auswertung)

function personName(id) {
  return zustand.auswertung?.personen.find((p) => p.id === id)?.name || "Unbekannt";
}

function antwortZeilenHtml(ziel) {
  const a = zustand.auswertung;
  if (!a) return "";
  const rueck = a.rueckmeldungen.filter((r) => r.ziel === ziel);
  const sprach = a.sprachnachrichten.filter((s) => s.ziel === ziel);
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

function antwortenAndererHtml(ziele) {
  const zeilen = ziele.map(antwortZeilenHtml).join("");
  return zeilen ? `<div class="antworten-andere"><h5>Antworten des Teams</h5>${zeilen}</div>` : "";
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
  const zFragen = inhalt.fragen.length, zKapitel = inhalt.kapitel.length;
  const istFrage = (z) => z.startsWith("frage:");
  const istKapitel = (z) => z.startsWith("kapitel:");
  const antworten = a.rueckmeldungen.filter((r) => istFrage(r.ziel) && r.kommentar);
  const kapitelUrteile = a.rueckmeldungen.filter((r) => istKapitel(r.ziel) && r.bewertung);
  const widersprueche = kapitelUrteile.filter((r) => r.bewertung !== "stimmt");
  const personenZeilen = a.personen.map((pe) => {
    const r = a.rueckmeldungen.filter((x) => x.person_id === pe.id);
    const sp = a.sprachnachrichten.filter((x) => x.person_id === pe.id);
    const fr = new Set([...r.filter((x) => istFrage(x.ziel) && x.kommentar).map((x) => x.ziel), ...sp.filter((x) => istFrage(x.ziel)).map((x) => x.ziel)]).size;
    const ku = r.filter((x) => istKapitel(x.ziel) && x.bewertung);
    const zaehl = (w) => ku.filter((x) => x.bewertung === w).length;
    return `<tr><td><strong>${esc(pe.name)}</strong></td><td class="zahl">${fr}/${zFragen}</td><td class="zahl">${ku.length}/${zKapitel}</td><td class="zahl">${zaehl("stimmt")}</td><td class="zahl">${zaehl("teilweise")}</td><td class="zahl">${zaehl("falsch")}</td><td class="zahl">${sp.length}</td><td>${datumText(pe.zuletzt_aktiv)}</td></tr>`;
  }).join("");

  const filter = zustand.auswertungFilter;
  let abschnitte = "";
  if (filter === "fragen") {
    abschnitte = inhalt.fragen.map((f) => {
      const zeilen = antwortZeilenHtml(`frage:${f.id}`);
      return `<div class="auswertung-eintrag"><div class="eintrag-kopf"><span class="punkt-nr">F${f.nr}</span><a href="${linkZu({ s: `k:${f.kapitel}`, p: `frage-${f.id}` })}">${esc(f.text)}</a></div>
        ${zeilen || `<div class="frage-text">Noch keine Antwort.</div>`}</div>`;
    }).join("");
  } else if (filter === "kapitel") {
    abschnitte = inhalt.kapitel.map((k) => {
      const zeilen = antwortZeilenHtml(`kapitel:${k.id}`);
      return `<div class="auswertung-eintrag"><div class="eintrag-kopf"><span class="punkt-nr">${k.nr}</span><a href="${linkZu({ s: `k:${k.id}` })}">${esc(k.titel)}</a></div>
        ${zeilen || `<div class="frage-text">Noch keine Rückmeldung.</div>`}</div>`;
    }).join("");
  } else {
    const allgemein = antwortZeilenHtml("allgemein");
    abschnitte = allgemein ? `<div class="auswertung-eintrag"><div class="eintrag-kopf"><strong>Sonst noch was?</strong></div>${allgemein}</div>` : `<div class="leer">Noch keine allgemeinen Anmerkungen.</div>`;
  }

  return `<div class="inhalt-breite" style="max-width:1080px">
    <header class="kapitel-kopf">
      <span class="oberzeile">Nur für Max</span>
      <h1>Auswertung</h1>
      <p>Alle Rückmeldungen des Teams, live aus der Datenbank. Ein Klick auf eine Frage oder ein Kapitel öffnet es im Zusammenhang.</p>
    </header>
    <div class="auswertung-kennzahlen">
      <div class="karte"><strong>${a.personen.length}</strong><span>Personen</span></div>
      <div class="karte"><strong>${new Set(antworten.map((r) => r.ziel)).size}/${zFragen}</strong><span>Fragen mit Antwort</span></div>
      <div class="karte"><strong>${new Set(kapitelUrteile.map((r) => r.ziel)).size}/${zKapitel}</strong><span>Kapitel bewertet</span></div>
      <div class="karte"><strong>${widersprueche.length}</strong><span>Kapitel „Teilweise“ oder „Stimmt nicht“</span></div>
      <div class="karte"><strong>${a.sprachnachrichten.length}</strong><span>Sprachnachrichten</span></div>
    </div>
    ${a.personen.length ? `<div class="tabelle-rahmen"><table class="tabelle"><thead><tr><th>Person</th><th>Fragen</th><th>Kapitel</th><th>Stimmt</th><th>Teilweise</th><th>Stimmt nicht</th><th>Sprachn.</th><th>Zuletzt aktiv</th></tr></thead><tbody>${personenZeilen}</tbody></table></div>` : `<div class="leer">Noch hat niemand den Link geöffnet und seinen Namen eingetragen.</div>`}
    <div class="filterleiste" style="margin-top:22px">
      ${[["fragen", "Antworten auf Fragen"], ["kapitel", "Kapitel-Rückmeldungen"], ["allgemein", "Sonst noch was"]]
        .map(([w, t]) => `<button class="filter-knopf ${filter === w ? "aktiv" : ""}" data-aktion="auswertung-filter" data-wert="${w}">${t}</button>`).join("")}
      <span style="flex:1"></span>
      <button class="knopf klein zweit" data-aktion="auswertung-neu">Neu laden</button>
      <button class="knopf klein zweit" data-aktion="export-csv">Export Excel (CSV)</button>
      <button class="knopf klein zweit" data-aktion="export-json">Export JSON</button>
    </div>
    ${abschnitte}
  </div>`;
}

function exportieren(art) {
  const a = zustand.auswertung;
  const inhalt = zustand.inhalt;
  const beschreibe = (ziel) => {
    if (ziel.startsWith("frage:")) { const f = inhalt.fragen.find((x) => `frage:${x.id}` === ziel); return { art: "Frage", nr: f ? `F${f.nr}` : "", text: f?.text || ziel }; }
    if (ziel.startsWith("kapitel:")) { const k = inhalt.kapitel.find((x) => `kapitel:${x.id}` === ziel); return { art: "Kapitel", nr: k ? String(k.nr) : "", text: k?.titel || ziel }; }
    return { art: "Allgemein", nr: "", text: "Sonst noch was" };
  };
  const zeilen = a.rueckmeldungen.map((r) => ({ person: personName(r.person_id), ...beschreibe(r.ziel), bewertung: r.bewertung ? BEWERTUNG[r.bewertung] : "", kommentar: r.kommentar || "", geaendert: r.geaendert_am }));
  let blob, name;
  if (art === "json") {
    blob = new Blob([JSON.stringify({ exportiert: new Date().toISOString(), personen: a.personen, rueckmeldungen: zeilen, sprachnachrichten: a.sprachnachrichten.map((s) => ({ ...s, person: personName(s.person_id), ...beschreibe(s.ziel) })) }, null, 2)], { type: "application/json" });
    name = "tvi-rueckmeldungen.json";
  } else {
    const kopf = ["person", "art", "nr", "text", "bewertung", "kommentar", "geaendert"];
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
    notfallDatei(a.ziel, blob);
  }
}

function notfallDatei(ziel, blob) {
  // Letzter Ausweg: Datei anbieten, damit nichts verloren geht.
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
  for (const frage of $$(`[data-frage="${CSS.escape(ziel)}"]`)) frage.classList.toggle("beantwortet", istBeantwortet(ziel));
  fortschrittAnzeigen();
}

const audioCache = new Map();
const spieler = new Audio();
let spielerKnopf = null;
let stilleQuelle = null;
spieler.addEventListener("ended", () => {
  if (spieler.src === stilleQuelle) return;
  if (spielerKnopf) spielerKnopf.innerHTML = ICON.play;
  spielerKnopf = null;
});

// Ein Zehntel Sekunde Stille (WAV): Safari auf dem iPhone spielt nur ab, was direkt nach einem Tippen startet.
// Einmal stumm angespielt, darf dasselbe Element danach auch nach dem Laden über das Netz abspielen.
function stilleUrl() {
  const n = 800, puffer = new ArrayBuffer(44 + n), v = new DataView(puffer);
  const kennung = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  kennung(0, "RIFF"); v.setUint32(4, 36 + n, true); kennung(8, "WAVE"); kennung(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true);
  v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); kennung(36, "data"); v.setUint32(40, n, true);
  for (let i = 0; i < n; i++) v.setUint8(44 + i, 128);
  return URL.createObjectURL(new Blob([puffer], { type: "audio/wav" }));
}

async function abspielen(knopf) {
  const { quelle, id } = knopf.dataset;
  if (spielerKnopf === knopf && !spieler.paused) {
    spieler.pause();
    knopf.innerHTML = ICON.play;
    spielerKnopf = null;
    return;
  }
  if (!stilleQuelle) {
    stilleQuelle = stilleUrl();
    spieler.src = stilleQuelle;
    spieler.play().catch(() => {});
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

function grossbildOeffnen(liste, index) {
  if (!liste.length) return;
  grossbild = { liste, index: Number(index) || 0, original: false };
  const el = document.createElement("div");
  el.className = "grossbild";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-modal", "true");
  el.innerHTML = `<div class="grossbild-kopf">
      <span class="titel" data-gb-titel></span>
      <span class="grossbild-knoepfe">
        ${liste.length > 1 ? `<button data-aktion="gb-zurueck" aria-label="Vorheriges Bild">${ICON.links}</button><button data-aktion="gb-weiter" aria-label="Nächstes Bild">${ICON.rechts}</button>` : ""}
        <button data-aktion="gb-zoom" aria-label="Originalgröße">${ICON.lupe}<span class="gb-text">Originalgröße</span></button>
        <button data-aktion="gb-zu" aria-label="Schließen">${ICON.x}<span class="gb-text">Schließen</span></button>
      </span>
    </div>
    <div class="grossbild-flaeche" data-gb-flaeche><img alt="" data-gb-bild></div>`;
  document.body.append(el);
  document.body.style.overflow = "hidden";
  // Auf dem Handy: seitlich wischen blättert, solange nicht in Originalgröße gezoomt ist.
  const flaeche = $("[data-gb-flaeche]", el);
  let beginn = null;
  flaeche.addEventListener("touchstart", (e) => { beginn = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; }, { passive: true });
  flaeche.addEventListener("touchend", (e) => {
    if (!beginn || !grossbild || grossbild.original || grossbild.liste.length < 2) return;
    const dx = e.changedTouches[0].clientX - beginn.x, dy = e.changedTouches[0].clientY - beginn.y;
    if (Math.abs(dx) > 60 && Math.abs(dx) > 1.5 * Math.abs(dy)) grossbildBlaettern(dx < 0 ? 1 : -1);
    beginn = null;
  }, { passive: true });
  grossbildBild();
}

async function grossbildBild() {
  if (!grossbild) return;
  const b = grossbild.liste[grossbild.index];
  $("[data-gb-titel]").textContent = `${b.titel}${grossbild.liste.length > 1 ? ` (${grossbild.index + 1}/${grossbild.liste.length})` : ""}`;
  const img = $("[data-gb-bild]");
  img.removeAttribute("src");
  $("[data-gb-flaeche]").scrollTo(0, 0);
  img.src = await bildUrl(b.f);
}

function grossbildBlaettern(schritt) {
  const n = grossbild.liste.length;
  grossbild.index = (grossbild.index + schritt + n) % n;
  grossbildBild();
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
    el.className = "grossbild namensdialog";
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

function kommentarAufklappen(block) {
  const ziel = block.dataset.ziel;
  const knopf = $("[data-aktion='kommentar-auf']", block);
  if (!knopf) return;
  const feld = document.createElement("textarea");
  feld.className = "eingabe";
  feld.rows = 3;
  feld.dataset.eingabe = ziel;
  feld.placeholder = "Was ist anders oder fehlt? (freiwillig)";
  knopf.replaceWith(feld);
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
    const block = el.closest(".urteil");
    const ziel = block.dataset.ziel;
    const neu = bewertungVon(ziel) === el.dataset.wert ? null : el.dataset.wert;
    setzeRueck(ziel, { bewertung: neu });
    urteilAnzeigen(ziel);
    fortschrittAnzeigen();
    speichernPlanen(150);
    if (neu === "teilweise" || neu === "falsch") {
      const eingabe = $(".eingabe-block", block);
      kommentarAufklappen(eingabe);
      $("textarea", eingabe)?.focus();
    }
    return;
  }
  if (aktion === "kommentar-auf") { const block = el.closest(".eingabe-block"); kommentarAufklappen(block); $("textarea", block)?.focus(); return; }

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

  if (aktion === "galerie") {
    const k = zustand.inhalt.kapitel.find((x) => x.id === el.dataset.kapitel);
    grossbildOeffnen(galerieVon(k), el.dataset.index);
    return;
  }
  if (aktion === "bild-einzeln") { grossbildOeffnen([{ f: el.dataset.f, titel: el.dataset.t }], 0); return; }
  if (aktion === "gb-zu") { grossbildSchliessen(); return; }
  if (aktion === "gb-weiter") { grossbildBlaettern(1); return; }
  if (aktion === "gb-zurueck") { grossbildBlaettern(-1); return; }
  if (aktion === "gb-zoom") {
    grossbild.original = !grossbild.original;
    $("[data-gb-flaeche]").classList.toggle("original", grossbild.original);
    const text = grossbild.original ? "Einpassen" : "Originalgröße";
    $(".gb-text", el).textContent = text;
    el.setAttribute("aria-label", text);
    el.classList.toggle("aktiv", grossbild.original);
    return;
  }

  if (aktion === "fragen-filter") { zustand.fragenFilter = el.dataset.wert; zeigeAnsicht(); return; }
  if (aktion === "auswertung-filter") { zustand.auswertungFilter = el.dataset.wert; $("#haupt").innerHTML = auswertungHtml(); return; }
  if (aktion === "auswertung-neu") { zeigeAnsicht(); return; }
  if (aktion === "export-json") { exportieren("json"); return; }
  if (aktion === "export-csv") { exportieren("csv"); return; }
});

document.addEventListener("input", async (e) => {
  const feld = e.target;
  if (feld.matches("[data-eingabe]")) {
    if (!zustand.person && !(await personSicherstellen())) return;
    const ziel = feld.dataset.eingabe;
    setzeRueck(ziel, { kommentar: feld.value });
    for (const frage of $$(`[data-frage="${CSS.escape(ziel)}"]`)) frage.classList.toggle("beantwortet", istBeantwortet(ziel));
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
  if (e.target.matches("textarea, input")) document.body.classList.remove("tippt");
  if (e.target.matches("[data-eingabe]") && zustand.ausstehend.size) speichernPlanen(50);
});

// Auf dem Handy liegt die Tastatur über der unteren Leiste: beim Tippen ausblenden.
document.addEventListener("focusin", (e) => {
  if (e.target.matches("textarea, input")) document.body.classList.add("tippt");
});

// Wer zu WhatsApp & Co. wechselt, soll nichts verlieren: sofort speichern.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden" && zustand.ausstehend.size) {
    clearTimeout(speicherTimer);
    speichern();
  }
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
  if (e.key === "ArrowRight" && grossbild.liste.length > 1) grossbildBlaettern(1);
  if (e.key === "ArrowLeft" && grossbild.liste.length > 1) grossbildBlaettern(-1);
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
  if (zustand.admin) auswertungLaden().then(() => { if (/^k:|^fragen$/.test(zustand.ansicht.s)) zeigeAnsicht(); }).catch(() => {});
  if (!hashWerte().s) history.replaceState(null, "", linkZu({ s: "start" }));
  rahmenZeichnen();
  zeigeAnsicht();
  if (zustand.ausstehend.size) speichernPlanen(500);
}

start();
