import { ADMIN_EMAILS } from "./config.js";
import { DEMO, getBackend } from "./backend.js";
import { CATS, POSITIONS, SKILLS, teamAvg, computeStats, makeTeams, addKeeperOrder, lineup, noteOf, KIT_COLORS, colorTeams, freshRatings, RATINGS_SINCE } from "./balance.js";
import { wallNow, nextSlot, nextChange, pastSlots, MAX_PLAYERS, MATCH_MS, MOTM_MS, kickoffOf } from "./schedule.js";
import { loadDua } from "./dua.js";
import { t as T, toggleLang, getLang, dateLocale, has } from "./i18n.js";

const errorText = (e) => (has(e?.code) ? T(e.code) : e?.message || T("err_generic"));

const root = document.querySelector("#app");
const dialog = document.querySelector("#rate");
// vidé à la fermeture, sauf si une autre fenêtre vient d'être ouverte juste après
dialog.addEventListener("close", () => { if (!dialog.open) dialog.innerHTML = ""; });
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (n) => (n == null ? "–" : n.toFixed(1).replace(".", ","));
const today = () => new Date().toISOString().slice(0, 10);
const frDate = (d) => new Date(d + "T12:00:00").toLocaleDateString(dateLocale(), { weekday: "long", day: "numeric", month: "long", year: "numeric" });

const state = {
  me: undefined, // undefined = chargement, null = déconnecté
  users: [], ratings: [], allRatings: [], matches: [], emails: [],
  myDoc: undefined, // ma fiche : undefined = chargement, null = pas encore de fiche
  pending: [], // inscriptions à valider (vues par l'admin)
  usersLoaded: false, registering: false,
  tab: "players", authMode: "login", authError: "", busy: false,
  form: { first: "", last: "", email: "" },
  search: { players: "", picks: "" }, editMatch: null, pwRequests: [],
  votes: [], voteDate: null, matchMode: "vote", playersMode: "cards",
  rate: null, // panneau de notation desktop : { uid, gk, def, mid, att }
  draft: null, // { date, selected:Set, teams:{a,b}|null, variant }
};
let be, unsubs = [];

/* ---------- calculs ---------- */

const stats = () => computeStats(state.users, state.ratings);

const isAdmin = () =>
  !!state.me &&
  (ADMIN_EMAILS.map((e) => e.toLowerCase()).includes((state.me.email || "").toLowerCase()) ||
    (DEMO && be.firstUid() === state.me.uid));
// accès à l'application : l'admin, et les joueurs qu'il a validés (les anciens comptes le sont)
const allowed = () => !!state.me && (isAdmin() || (!!state.myDoc && !state.myDoc.pending));

// nom actuel du joueur (un match garde le nom du jour où il a été créé)
const nameOf = (p) => state.users.find((u) => u.id === p.uid)?.name || p.name;
const pwReq = (uid) => state.pwRequests.find((r) => r.id === uid);
const myRating = (uid) => state.ratings.find((r) => r.rater === state.me.uid && r.target === uid);
const kitsOf = (uid) => (state.users.find((u) => u.id === uid)?.kits || []).filter((c) => KIT_COLORS[c]);
const dot = (c) => `<i class="kitdot" style="--c:${KIT_COLORS[c]}" aria-hidden="true"></i>`;

// Photo de profil : une petite image rangée dans la fiche du joueur. Chacun écrit sa fiche :
// on n'affiche donc que ce format précis, jamais une adresse ou du texte libre.
const PHOTO_MAX = 40000;
const safePhoto = (s) => (typeof s === "string" && s.length <= PHOTO_MAX && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(s) ? s : "");
const photoOf = (uid) => safePhoto(state.users.find((u) => u.id === uid)?.photo);
const picture = (src) => (src ? `<img src="${src}" alt="" decoding="async">` : FIGURE); // sinon la silhouette
const avatar = (uid) => `<i class="avatar" aria-hidden="true">${picture(photoOf(uid))}</i>`;
// ancienne appli Android : elle n'ouvre pas la galerie (la nouvelle se signale par « T3AZILA/ »)
const oldApk = () => /; wv\)/.test(navigator.userAgent) && !navigator.userAgent.includes("T3AZILA/");
const APK_URL = "https://github.com/ERMohamed/portfolio/releases/download/apk/T3AZILA.apk";

// Recadre en carré (un peu vers le haut pour un portrait, afin de garder le visage) et réduit à 240 px
async function shrinkPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 240;
    const g = canvas.getContext("2d");
    g.fillStyle = "#fff";
    g.fillRect(0, 0, 240, 240);
    g.imageSmoothingQuality = "high";
    g.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) * 0.2, side, side, 0, 0, 240, 240);
    for (const quality of [0.85, 0.75, 0.6, 0.45]) {
      const data = canvas.toDataURL("image/jpeg", quality);
      if (safePhoto(data)) return data;
    }
    throw new Error("photo");
  } finally { URL.revokeObjectURL(url); }
}
const LOCK = `<svg class="lock" viewBox="0 0 16 16" aria-hidden="true"><path fill-rule="evenodd" d="M4 7V5a4 4 0 0 1 8 0v2h1v8H3V7zm2 0h4V5a2 2 0 0 0-4 0z"/></svg>`;

// Les inscrits d'un match (vote ouvert ou match en cours) ne peuvent pas être re-notés avant la fin du match
function lockedPlayers() {
  const wall = wallNow(), ids = new Set();
  if (wall >= nextSlot(wall).open) {
    const known = new Set(state.users.map((u) => u.id));
    for (const v of state.votes.filter((v) => known.has(v.uid)).sort(voteOrder).slice(0, MAX_PLAYERS)) ids.add(v.uid);
  }
  for (const slot of pastSlots(wall, 1)) {
    if (wall >= slot.kickoff + MATCH_MS) continue;
    const m = state.matches.find((x) => x.id === `vote-${slot.date}` && !x.deleted);
    if (m && !hasScore(m)) for (const p of [...m.teamA.players, ...m.teamB.players]) ids.add(p.uid);
  }
  return ids;
}

function rateButton(uid, locked) {
  if (locked.has(uid)) return `<button class="nb ghost locked" data-action="rate" data-uid="${uid}" aria-disabled="true">${LOCK}${T("locked_btn")}</button>`;
  const mine = myRating(uid);
  return `<button class="nb ${mine ? "ghost" : ""}" data-action="rate" data-uid="${uid}">${mine ? T("edit") : T("rate")}</button>`;
}

/* ---------- rendu ---------- */

const LOGO = `<div class="logo" dir="ltr">T<span>3</span>AZILA</div>`;
const LANG_BTN = () => `<button type="button" class="link lang" data-action="lang" lang="${getLang() === "ar" ? "fr" : "ar"}">${T("other_lang")}</button>`;

let holdUntil = 0, queued = null; // voir liveRender

function render() {
  clearTimeout(queued); queued = null; // l'écran va être à jour : un redessin en attente devient inutile
  if (state.me === undefined) { root.innerHTML = `<p class="loading">${T("loading")}</p>`; return; }
  const act = document.activeElement?.dataset?.search, pos = document.activeElement?.selectionStart;
  root.innerHTML = state.me ? appView() : authView();
  updateTotal();
  applySearch();
  if (act) { const i = root.querySelector(`[data-search="${act}"]`); if (i) { i.focus(); try { i.setSelectionRange(pos, pos); } catch {} } }
}

// Les données arrivent en direct (votes, notes…). Sur ordinateur, redessiner pendant qu'on appuie sur un
// bouton ferait perdre le clic : on attend que le bouton soit relâché.
function liveRender() {
  clearTimeout(queued); queued = null;
  const wait = holdUntil - Date.now();
  if (wait > 0) queued = setTimeout(liveRender, wait); else render();
}
const release = () => { holdUntil = Date.now() + 80; if (queued) liveRender(); };
document.addEventListener("pointerdown", () => { holdUntil = Date.now() + 1500; }, true);
document.addEventListener("pointerup", release, true);
document.addEventListener("pointercancel", release, true);

const searchBox = (key) => `<div class="field search"><input type="search" data-search="${key}" placeholder="${T("search_ph")}" aria-label="${T("search_ph")}" value="${esc(state.search[key])}"></div>`;

// Filtre les lignes sans tout redessiner, pour ne pas perdre le curseur pendant la saisie
function applySearch() {
  for (const key of ["players", "picks"]) {
    const box = root.querySelector(`[data-list="${key}"]`);
    if (!box) continue;
    const q = state.search[key].trim().toLowerCase();
    let shown = 0;
    box.querySelectorAll("[data-name]").forEach((el) => { el.hidden = !!q && !el.dataset.name.includes(q); if (!el.hidden) shown++; });
    const none = root.querySelector(`[data-none="${key}"]`);
    if (none) none.hidden = shown > 0;
  }
}

const demoBanner = () =>
  `<p class="demo">${T("demo")}</p>`;

const nameFields = (first, last) => `
  <div class="field"><label for="prenom">${T("first_label")}</label><input id="prenom" name="first" required maxlength="19" autocomplete="given-name" placeholder="${T("first_ph")}" value="${esc(first)}"></div>
  <div class="field"><label for="nom">${T("last_label")}</label><input id="nom" name="last" required maxlength="20" autocomplete="family-name" placeholder="${T("last_ph")}" value="${esc(last)}"></div>`;

// Invocation affichée sur l'écran de connexion : chargée une fois par ouverture, puis posée sans redessiner le formulaire
let dua = null;
const duaCard = () => `<aside class="dua" lang="ar" dir="rtl" ${dua ? "" : "hidden"}><p class="dua-text">${esc(dua?.text)}</p><p class="dua-ref">${esc(dua?.ref)}</p></aside>`;
loadDua().then((d) => {
  dua = d;
  const el = document.querySelector(".dua");
  if (!el) return;
  el.querySelector(".dua-text").textContent = d.text;
  el.querySelector(".dua-ref").textContent = d.ref;
  el.hidden = false;
});

function authView() {
  const reg = state.authMode === "register";
  return `
  <main class="auth">
    <div class="auth-in">
      <div class="auth-top">${LOGO}${LANG_BTN()}</div>
      <h1>${reg ? T("register_title") : T("login_title")}</h1>
      ${DEMO ? demoBanner() : ""}
      <form data-form="auth" novalidate>
        ${state.authError ? `<div class="alert" role="alert">${esc(state.authError)}</div>` : ""}
        ${reg ? `<div class="two">${nameFields(state.form.first, state.form.last)}</div>` : ""}
        <div class="field"><label for="email">${T("email")}</label><input id="email" name="email" type="email" required autocomplete="email" placeholder="toi@exemple.ma" value="${esc(state.form.email)}"></div>
        <div class="field"><label for="mdp">${T("password")}</label><input id="mdp" name="password" type="password" required minlength="6" autocomplete="${reg ? "new-password" : "current-password"}" placeholder="${reg ? T("pw_ph_new") : T("pw_ph")}">
          ${!reg && !DEMO ? `<button type="button" class="link forgot" data-action="reset">${T("forgot")}</button>` : ""}
        </div>
        <button class="btn primary" ${state.busy ? "disabled" : ""}>${reg ? T("create_btn") : T("login_btn")}</button>
        ${reg ? `<p class="note">${T("register_note")}</p>` : ""}
      </form>
      ${duaCard()}
      <p class="switch">${reg ? T("have_account") : T("no_account")}
        <button type="button" class="link" data-action="auth-mode">${reg ? T("login_btn") : T("signup")}</button></p>
    </div>
  </main>`;
}

// Un joueur sans prénom + nom (inscription incomplète, ancien compte) doit les saisir avant de continuer
const needsName = (me) => {
  const name = (me?.name || "").trim();
  return !name.includes(" ") || name === (state.me.email || "").split("@")[0];
};

function gateView() {
  return `
  <main class="auth">
    <div class="auth-in">
      <div class="auth-top">${LOGO}${LANG_BTN()}</div>
      <div class="title"><h1>${T("gate_title")}</h1><p class="sub">${T("gate_sub")}</p></div>
      <form data-form="profile" novalidate>
        <div class="two">${nameFields(state.form.first, state.form.last)}</div>
        <button class="btn primary">${T("save")}</button>
      </form>
      <p class="switch"><button type="button" class="link" data-action="logout">${T("logout")}</button></p>
    </div>
  </main>`;
}

// Inscription envoyée : rien d'autre tant que l'admin n'a pas validé (l'écran s'ouvre ensuite tout seul)
function pendingView() {
  return `
  <main class="auth">
    <div class="auth-in">
      <div class="auth-top">${LOGO}${LANG_BTN()}</div>
      <div class="title"><h1>${T("pending_title")}</h1><p class="sub">${T("pending_sub")}</p></div>
      <div class="pending-id"><strong>${esc(state.myDoc.name)}</strong><span dir="ltr">${esc(state.me.email)}</span></div>
      ${duaCard()}
      <p class="switch"><button type="button" class="link" data-action="logout">${T("logout")}</button></p>
    </div>
  </main>`;
}

// Nouvelles inscriptions : l'admin les valide ou les refuse, depuis n'importe quel onglet
function approvals() {
  if (!isAdmin() || !state.pending.length) return "";
  return `
  <section class="approvals">
    <h2 class="h3">${T("approve_title")} <em class="live">${state.pending.length}</em></h2>
    <ul>${[...state.pending].sort((a, b) => a.createdAt - b.createdAt).map((u) => `
      <li>
        <p><strong>${esc(u.name)}</strong><span dir="ltr">${esc(state.emails.find((e) => e.id === u.id)?.email || "")}</span></p>
        <button class="nb" data-action="approve" data-uid="${u.id}">${T("approve")}</button>
        <button class="link danger" data-action="refuse" data-uid="${u.id}">${T("refuse")}</button>
      </li>`).join("")}
    </ul>
  </section>`;
}

function appView() {
  const loading = `<p class="loading">${T("loading")}</p>`;
  if (state.myDoc === undefined || state.registering) return loading;
  if (!isAdmin()) {
    if (!state.myDoc) return gateView(); // compte sans fiche : prénom et nom, puis validation
    if (state.myDoc.pending) return pendingView();
  }
  if (!state.usersLoaded) return loading;
  const st = stats();
  const me = st.get(state.me.uid);
  if (needsName(me)) return gateView();
  const tabs = [["players", T("nav_players"), T("nav_players")], ["match", T("nav_match"), T("nav_new_match")], ["history", T("nav_history"), T("nav_history")]];
  const view = state.tab === "players" ? playersView(st) : state.tab === "match" ? matchView(st) : historyView();
  // pendant le vote, le nombre d'inscrits se voit en direct depuis n'importe quel onglet
  const live = wallNow() >= nextSlot(wallNow()).open ? state.votes.filter((v) => st.has(v.uid)).length : null;
  return `
  <header class="top">
    ${LOGO}
    <nav class="nav" aria-label="Navigation principale">
      ${tabs.map(([id, short, long]) => `<button data-action="tab" data-tab="${id}" ${state.tab === id ? `aria-current="page"` : ""}><span class="m">${short}</span><span class="d">${long}</span>${id === "match" && live ? `<em class="live">${live}</em>` : ""}</button>`).join("")}
    </nav>
    <div class="who"><button class="link myname" data-action="edit-name" title="${T("edit_name")}" aria-label="${T("edit_name")}">${avatar(state.me.uid)}<span class="n d">${esc(me?.name || state.me.email)}${isAdmin() ? ` · ${T("admin")}` : ""}</span></button>${LANG_BTN()}<button class="link" data-action="logout">${T("logout")}</button></div>
  </header>
  ${DEMO ? demoBanner() : ""}
  <main class="page ${state.tab}">${approvals()}${motmBanner()}${view}</main>`;
}

// Bilan de chaque joueur, recalculé à partir des matchs dont l'admin a saisi le résultat
const hasScore = (m) => typeof m.scoreA === "number" && typeof m.scoreB === "number";
const recent = (a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt);
const playersOf = (m) => [...m.teamA.players, ...m.teamB.players];

// Homme du match : voté par les joueurs du match (jamais pour soi), dès qu'il est fini et pendant 48 h.
// Le vote se ferme avant si tous ont voté. L'admin peut trancher (m.motm), par exemple en cas d'égalité.
function motmState(m) {
  const wall = wallNow(), kick = kickoffOf(m.date);
  const over = hasScore(m) || (m.id.startsWith("vote-") ? wall >= kick + MATCH_MS : m.date < today());
  const ids = new Set(playersOf(m).map((p) => p.uid));
  const voters = state.users.filter((u) => ids.has(u.id));
  const count = new Map();
  let votes = 0;
  for (const u of voters) {
    const pick = u.motmVotes?.[m.id];
    if (!over || !ids.has(pick) || pick === u.id) continue;
    votes++;
    count.set(pick, (count.get(pick) || 0) + 1);
  }
  const top = Math.max(0, ...count.values());
  const leaders = [...count].filter(([, n]) => n === top).map(([uid]) => uid);
  const closed = over && (wall >= kick + MOTM_MS || (voters.length > 0 && votes === voters.length));
  const open = over && !closed && !m.motm;
  const me = voters.find((u) => u.id === state.me?.uid);
  return { open, top, votes, leaders, total: voters.length, canVote: open && !!me, mine: me?.motmVotes?.[m.id], winners: m.motm ? [m.motm] : closed ? leaders : [] };
}

const motmNames = (m, uids) => playersOf(m).filter((p) => uids.includes(p.uid)).map((p) => esc(nameOf(p))).join(", ");

// Ligne « homme du match » d'un match de l'historique
function motmLine(m) {
  const s = motmState(m);
  let line = "";
  if (s.winners.length) {
    const detail = m.motm ? "" : ` <span class="soft">(${T("motm_voices", { n: s.top })}${s.winners.length > 1 ? ` · ${T("motm_tie")}` : ""})</span>`;
    line = `★ ${T("motm")} : <strong>${motmNames(m, s.winners)}</strong>${detail}`;
  } else if (s.open) {
    // tant qu'on n'a pas voté, on ne voit pas qui est en tête (pour ne pas être influencé)
    const show = s.leaders.length && !(s.canVote && !s.mine);
    line = `★ ${show ? `${T("motm_lead")} : <strong>${motmNames(m, s.leaders)}</strong>` : T("motm_open")} <span class="soft">· ${T("motm_progress", { n: s.votes, total: s.total })}</span>`;
  }
  if (s.canVote) line += `<button class="link" data-action="motm-open" data-id="${m.id}">${T(s.mine ? "motm_change" : "motm_vote_btn")}</button>`;
  return line ? `<span class="motm">${line}</span>` : "";
}

// Rappel visible sur tous les onglets : un match que j'ai joué attend mon vote
function motmBanner() {
  const m = state.matches.filter((x) => !x.deleted).sort(recent).find((x) => { const s = motmState(x); return s.canVote && !s.mine; });
  return m ? `
  <section class="motm-call">
    <p><strong>★ ${T("motm_call")}</strong><span>${esc(frDate(m.date))}</span></p>
    <button class="nb" data-action="motm-open" data-id="${m.id}">${T("motm_vote_btn")}</button>
  </section>` : "";
}
function records() {
  const map = new Map();
  const get = (uid) => map.get(uid) || map.set(uid, { played: 0, won: 0, draw: 0, lost: 0, motm: 0 }).get(uid);
  for (const m of state.matches) {
    if (m.deleted) continue;
    for (const uid of motmState(m).winners) get(uid).motm++;
    if (!hasScore(m)) continue;
    for (const [team, mine, other] of [[m.teamA, m.scoreA, m.scoreB], [m.teamB, m.scoreB, m.scoreA]])
      for (const p of team.players) { const r = get(p.uid); r.played++; if (mine > other) r.won++; else if (mine < other) r.lost++; else r.draw++; }
  }
  return map;
}
const recLine = (uid) => {
  const r = records().get(uid) || { played: 0, won: 0, draw: 0, lost: 0 };
  return `<div class="pc-rec">${["played", "won", "draw", "lost"].map((k) => `<div class="${k}"><b>${r[k]}</b><span>${T("rec_" + k)}</span></div>`).join("")}</div>${r.motm ? `<div class="pc-motm">★ ${T("motm_count", { n: r.motm })}</div>` : ""}`;
};

// total des points d'un joueur : somme de ses 7 moyennes
const totalOf = (p) => (p.count ? CATS.reduce((t, c) => t + (p[c] ?? 0), 0) : null);
const bestPos = (p) => (p.count ? [...POSITIONS].sort((a, b) => (p[b] ?? 0) - (p[a] ?? 0))[0] : null);

// Contenu d'une carte de joueur (petite dans la grille, grande dans la fenêtre)
// Sur la carte, les notes sont sur 100 (6,5 / 10 s'affiche 65)
const cardNote = (v) => (v == null ? "–" : String(Math.round(v * 10)));
const shortLabel = (k) => T(k + "_s").replace(/\.$/, "");
// drapeau du Maroc et lignes d'un terrain, dessinés pour la carte
const FLAG = `<svg class="gc-flag" viewBox="0 0 30 20" aria-hidden="true"><rect width="30" height="20" fill="#C1272D"/><path d="M15 4.2 18.64 15.42 9.1 8.48H20.9L11.36 15.42Z" fill="none" stroke="#006233" stroke-width="1.2" stroke-linejoin="round"/></svg>`;
const PITCH = `<svg class="gc-pitch" viewBox="0 0 300 220" preserveAspectRatio="xMidYMin slice" aria-hidden="true"><circle cx="196" cy="112" r="80"/><circle cx="196" cy="112" r="3"/><path d="M0 112H300M196 0V32M14 112V40H74"/></svg>`;

// Carte de joueur : écusson doré
function cardBody(p) {
  const best = bestPos(p);
  const row = (cats) => `<div class="gc-row">${cats.map((c) => `<div><b>${cardNote(p[c])}</b><span>${shortLabel(c)}</span></div>`).join("")}</div>`;
  const total = p.count ? CATS.reduce((t, c) => t + Math.round((p[c] ?? 0) * 10), 0) : "–";
  return `
    <div class="gc"><div class="gc-mid"><div class="gc-in">
      ${PITCH}
      <div class="pc-top">
        <div class="pc-score"><b>${cardNote(p.overall)}</b><span>${best ? shortLabel(best) : "–"}</span>${FLAG}<i class="gc-crest" aria-hidden="true">T3</i></div>
        <div class="pc-figure">${picture(photoOf(p.uid))}</div>
      </div>
      <div class="pc-name ${p.name.length > 22 ? "long" : ""}">${esc(p.name)}</div>
      <div class="pc-stats">${row(POSITIONS)}${row(SKILLS)}</div>
      <div class="pc-total">${T("total")} <b>${total}</b> ${T("pts")}</div>
      ${recLine(p.uid)}
    </div></div></div>`;
}

function cardsGrid(list, locked) {
  return `
  <ul class="cards" data-list="players">
    ${list.map((p) => {
      const self = p.uid === state.me.uid;
      return `
      <li class="pcard mini ${self ? "self" : ""}" data-name="${esc(p.name.toLowerCase())}">
        <button class="pc-open" data-action="card" data-uid="${p.uid}" aria-label="${T("see_card")} : ${esc(p.name)}">${cardBody(p)}</button>
        ${self ? `<span class="pc-me">${T("me_cap")}</span>` : rateButton(p.uid, locked)}
      </li>`;
    }).join("")}
  </ul>`;
}

function playersView(st) {
  const list = [...st.values()].sort((a, b) => (b.overall ?? -1) - (a.overall ?? -1) || a.name.localeCompare(b.name));
  const others = list.filter((p) => p.uid !== state.me.uid);
  const done = others.filter((p) => myRating(p.uid)).length;
  let rank = 0;
  const locked = lockedPlayers();
  const panel = ratePanel(list, locked);
  return `
  <div class="players-layout">
  <div class="players-main">
  <div class="title">
    <h1>${T("players")}</h1>
    <p class="sub">${T("players_sub")}${others.length ? ` · ${T("progress", { n: done, total: others.length })}` : ""}</p>
  </div>
  ${others.length ? "" : `<p class="sub">${T("first_player")}</p>`}
  ${others.some((p) => locked.has(p.uid)) ? `<p class="lockinfo">${LOCK}<span>${T("locked_info")}</span></p>` : ""}
  ${searchBox("players")}
  <p class="sub" data-none="players" hidden>${T("no_result")}</p>
  <div class="seg">${["cards", "list"].map((m) => `<button data-action="players-mode" data-mode="${m}" aria-pressed="${state.playersMode === m}">${T("view_" + m)}</button>`).join("")}</div>
  ${state.playersMode === "cards" ? cardsGrid(list, locked) : `
  <ul class="list players" data-list="players">
    <li class="prow phead" aria-hidden="true"><span>#</span><span>${T("col_player")}</span><span class="num">${T("col_global")}</span>${CATS.map((c) => `<span class="num cell" title="${T(c)}">${T(c + "_s")}</span>`).join("")}<span class="num cell">${T("col_count")}</span><span></span></li>
    ${list.map((p) => {
      const self = p.uid === state.me.uid;
      const none = !p.count;
      return `
      <li class="prow ${self ? "self" : ""} ${state.rate?.uid === p.uid ? "sel" : ""}" data-name="${esc(p.name.toLowerCase())}">
        <span class="rank">${none ? "–" : ++rank}</span>
        <span class="name">${avatar(p.uid)}<span><button class="link pname" data-action="card" data-uid="${p.uid}" title="${T("see_card")}">${esc(p.name)}</button>${self ? ` <em class="me">· ${T("me")}</em>` : ""}${none ? ` <em class="d">· ${T("not_rated")}</em>` : ""}</span></span>
        <span class="global num">${fmt(p.overall)}${none ? "" : `<small>${fmt(totalOf(p))} ${T("pts")}</small>`}</span>
        ${CATS.map((c) => `<span class="cell num">${fmt(p[c])}</span>`).join("")}
        <span class="cell num soft">${p.count}</span>
        <span class="act">${self
          ? `<span class="moi m">${T("me_cap")}</span><span class="moi d">${T("cant_self")}</span>`
          : rateButton(p.uid, locked)}</span>
        <span class="detail">${none ? T("not_rated_cap") : `${CATS.map((c) => `${T(c + "_s")} ${fmt(p[c])}`).join(" · ")} · ${T("count", { n: p.count })}`}${self ? ` · ${T("cant_self_low")}` : ""}</span>
        ${isAdmin() && pwReq(p.uid) ? `<span class="detail pw ${pwReq(p.uid).error ? "bad" : ""}">${T(pwReq(p.uid).error ? "pw_failed" : "pw_pending")}</span>` : ""}
        ${isAdmin() ? `<span class="adm">
          <button class="link" data-action="adm-info" data-uid="${p.uid}">${T("adm_info")}</button>
          <button class="link" data-action="adm-edit" data-uid="${p.uid}">${T("adm_edit")}</button>
          ${self ? "" : `<button class="link" data-action="reset-user" data-uid="${p.uid}">${T("reset_user")}</button>
          <button class="link danger" data-action="adm-delete" data-uid="${p.uid}">${T("adm_delete")}</button>`}
        </span>` : ""}
      </li>`;
    }).join("")}
  </ul>`}
  </div>
  ${panel}
  </div>`;
}

// total des points (somme des notes globales) et moyenne d'une équipe
const dec = (n, d) => n.toFixed(d).replace(".", ",");
const teamNums = (players) => `<div class="avg"><span>${T("total")} <strong>${dec(players.reduce((s, p) => s + p.overall, 0), 1)}</strong></span><span>${T("avg")} <strong>${dec(teamAvg(players), 2)}</strong></span></div>`;

// noms des joueurs dans l'ordre de passage au but
const gkNames = (team) => (team.gkOrder || []).map((uid) => team.players.find((p) => p.uid === uid)).filter(Boolean).map(nameOf);

// Terrain avec les joueurs placés par poste (attaque en haut, gardien en bas)
// silhouette anonyme pour les cartes de joueurs
const FIGURE = `<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="21" r="12.5"/><path d="M6 64c0-15 11-26 26-26s26 11 26 26z"/></svg>`;
const SHIRT = `<svg viewBox="0 0 40 36" aria-hidden="true"><path d="M13 2 L3 8 L7 16 L11 14 V34 H29 V14 L33 16 L37 8 L27 2 C25 6 15 6 13 2 Z"/></svg>`;
const ROW_Y = { att: 14, mid: 37, def: 60, gk: 84 };
function pitch(team, side) {
  const rows = lineup(team);
  const hex = KIT_COLORS[team.color];
  const line = ["black", "blue", "green"].includes(team.color) ? "rgba(255,255,255,.8)" : "rgba(0,0,0,.35)";
  return `
  <div class="pitch ${side} ${hex ? "kitted" : ""}" ${hex ? `style="--kit:${hex};--kit-line:${line}"` : ""} role="img" aria-label="${T("lineup")}">
    <svg class="lines" viewBox="0 0 100 120" preserveAspectRatio="none" aria-hidden="true">
      <rect x="2" y="2" width="96" height="116"/><path d="M36 2 A14 12 0 0 0 64 2"/>
      <rect x="24" y="96" width="52" height="22"/><rect x="38" y="109" width="24" height="9"/><path d="M40 96 A10 8 0 0 1 60 96"/>
    </svg>
    ${Object.entries(rows).map(([role, list]) => list.map((p, i) => `
    <div class="pl ${role}" style="top:${ROW_Y[role]}%;left:${((i + 1) / (list.length + 1)) * 100}%">
      ${SHIRT}<span class="pl-name">${esc(nameOf(p))}</span><span class="pl-role">${T(role + "_s")}</span>
    </div>`).join("")).join("")}
  </div>`;
}

function teamCard(title, team, side = "a") {
  const keeper = [...team.players].sort((a, b) => b.gk - a.gk)[0];
  return `
  <section class="team">
    <div class="team-head"><h2>${title}</h2>${teamNums(team.players)}</div>
    ${KIT_COLORS[team.color] ? `<div class="kitline">${dot(team.color)}<span>${T("kit_label")} : <strong>${T("kit_" + team.color)}</strong></span><span class="soft">${T("kit_has", { n: team.players.filter((p) => kitsOf(p.uid).includes(team.color)).length, total: team.players.length })}</span></div>` : ""}
    <ul>${team.players.map((p, i) => `<li style="--i:${i}"><span>${esc(nameOf(p))}</span><span class="soft">${fmt(p.overall)}</span></li>`).join("")}</ul>
    ${pitch(team, side)}
    ${team.gkOrder
      ? `<div class="keeper"><strong>${T("gk_order")}</strong><ol class="gko">${gkNames(team).map((n, i) => `<li><span class="rank">${i + 1}</span>${esc(n)}</li>`).join("")}</ol></div>`
      : `<div class="keeper">${T("keeper")} <strong>${esc(nameOf(keeper))}</strong></div>`}
  </section>`;
}

function historyView() {
  const list = state.matches.filter((m) => !m.deleted).sort(recent);
  // un match supprimé est seulement masqué : l'admin peut le remettre avec ses équipes et son résultat
  const removed = isAdmin() ? state.matches.filter((m) => m.deleted).sort(recent) : [];
  const trash = removed.length ? `
  <section class="trash">
    <h2>${T("deleted_matches")}</h2>
    ${removed.map((m) => `<div class="trow"><span>${esc(frDate(m.date))}${hasScore(m) ? ` <bdi dir="ltr">(${m.scoreA} – ${m.scoreB})</bdi>` : ""}</span><button class="link" data-action="restore-match" data-id="${m.id}">${T("restore")}</button></div>`).join("")}
  </section>` : "";
  if (!list.length) return `
    <div class="title"><h1>${T("history")}</h1></div>
    <div class="empty"><h2>${T("no_match")}</h2><p>${T("no_match_text")}</p></div>${trash}`;
  const names = (t) => t.players.map((p) => esc(nameOf(p))).join(", ");
  const kitTag = (t) => (KIT_COLORS[t.color] ? `<span class="kittag">${dot(t.color)}${T("kit_" + t.color)}</span>` : "");
  const upcoming = (m) => !hasScore(m) && (m.id.startsWith("vote-") ? m.id === `vote-${nextSlot(wallNow()).date}` : m.date >= today());
  const won = (m, k) => (hasScore(m) && m["score" + k] > m["score" + (k === "A" ? "B" : "A")] ? "win" : "");
  const wonTag = (m, k) => (won(m, k) ? ` <em class="wtag">${T("winner")}</em>` : "");
  const gkLine = (t) => (t.gkOrder ? `<span class="gkline">${T("gk_short")} ${gkNames(t).map(esc).join(getLang() === "ar" ? " ← " : " → ")}</span>` : "");
  return `
  <div class="title"><h1>${T("history")}</h1></div>
  <div class="list hist">
    <div class="hrow hhead" aria-hidden="true"><span>${T("col_date")}</span><span>${T("team_a")}</span><span>${T("team_b")}</span><span></span></div>
    ${list.map((m) => {
      // match pas encore joué : les couleurs suivent les tenues cochées aujourd'hui
      const kit = upcoming(m) ? colorTeams(m, stats()) : m;
      return `
    <article class="hrow">
      <h2>${esc(frDate(m.date))}${hasScore(m) ? `<span class="score" dir="ltr">${m.scoreA} – ${m.scoreB}</span>` : `<span class="score none">${T("result_none")}</span>`}${motmLine(m)}</h2>
      <p class="${won(m, "A")}"><strong>${T("team_a")}</strong>${wonTag(m, "A")} <span class="soft">· ${fmt(m.teamA.avg)}</span><br>${kitTag(kit.teamA)}${names(m.teamA)}${gkLine(m.teamA)}</p>
      <p class="${won(m, "B")}"><strong>${T("team_b")}</strong>${wonTag(m, "B")} <span class="soft">· ${fmt(m.teamB.avg)}</span><br>${kitTag(kit.teamB)}${names(m.teamB)}${gkLine(m.teamB)}</p>
      <span class="hact">${isAdmin() ? `${upcoming(m) ? `<button class="link" data-action="unsave" data-id="${m.id}">${T("unsave")}</button>` : ""}<button class="link" data-action="score-match" data-id="${m.id}">${T("result")}</button><button class="link" data-action="edit-match" data-id="${m.id}">${T("modify")}</button><button class="link danger" data-action="del-match" data-id="${m.id}">${T("delete")}</button>` : ""}</span>
    </article>`; }).join("")}
  </div>${trash}`;
}

const wallDate = (ms) => new Date(ms).toLocaleDateString(dateLocale(), { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const wallHour = (ms) => new Date(ms).getUTCHours();

// Ordre d'arrivée fixé par l'heure du serveur ; un vote pas encore confirmé passe après les confirmés
const voteOrder = (a, b) => !!a.pending - !!b.pending || a.at - b.at || a.uid.localeCompare(b.uid);

// Les tenues se choisissent une fois dans le profil : ici, seulement un rappel tant que rien n'est coché
function kitsNudge() {
  return kitsOf(state.me.uid).length ? "" : `
  <section class="nudge">
    <p>${T("kits_missing")}</p>
    <button type="button" class="link" data-action="edit-name">${T("profile_open")}</button>
  </section>`;
}

// Vote du prochain match : les 10 premiers inscrits jouent, les suivants attendent
function voteView(st) {
  const wall = wallNow();
  const slot = nextSlot(wall);
  const head = `<div class="title"><h1>${T("next_match")}</h1><p class="sub date">${T("at_hour", { date: wallDate(slot.kickoff), hour: wallHour(slot.kickoff) })}</p></div>`;
  if (wall < slot.open) return `${head}
    <div class="empty small"><h2>${T("vote_closed_title")}</h2><p>${T("vote_opens", { date: wallDate(slot.open), hour: wallHour(slot.open) })}</p></div>${kitsNudge()}`;
  const voters = state.votes.filter((v) => st.has(v.uid)).sort(voteOrder);
  const ins = voters.slice(0, MAX_PLAYERS), wait = voters.slice(MAX_PLAYERS);
  const mine = voters.findIndex((v) => v.uid === state.me.uid);
  const full = ins.length === MAX_PLAYERS;
  const teams = ins.length >= 2 ? makeTeams(ins.map((v) => v.uid), st, 0, false) : null;
  // petite animation quand la composition des équipes vient de changer
  const sig = teams ? [teams.teamA, teams.teamB].map((t) => t.players.map((p) => p.uid).join(",")).join("|") : "";
  if (state.teamSig !== undefined && sig !== state.teamSig) state.teamAnimUntil = Date.now() + 900;
  state.teamSig = sig;
  const anim = Date.now() < (state.teamAnimUntil || 0) ? "changed" : "";
  const savedMatch = state.matches.find((m) => m.id === `vote-${slot.date}` && !m.deleted);
  const saved = !!savedMatch;
  // les inscrits ne sont plus ceux du match enregistré (désistement, remplacement) : l'admin doit le savoir
  const insIds = new Set(ins.map((v) => v.uid));
  const savedIds = saved ? [...savedMatch.teamA.players, ...savedMatch.teamB.players].map((p) => p.uid) : [];
  const stale = saved && (savedIds.length !== ins.length || savedIds.some((id) => !insIds.has(id)));
  // une fois enregistré, on affiche le match enregistré (équipes figées + ordre des gardiens), tant qu'il est à jour
  const shown = full && saved && !stale ? colorTeams(savedMatch, st) : teams;
  const row = (v, i) => `<li><span class="rank">${i + 1}</span>${avatar(v.uid)}<span class="vname">${esc(st.get(v.uid).name)}${v.uid === state.me.uid ? ` <em class="me">· ${T("me")}</em>` : ""}</span><span class="vnote">${fmt(st.get(v.uid).overall)}</span>${isAdmin() && v.uid !== state.me.uid ? `<button class="link danger" data-action="vote-remove" data-uid="${v.uid}">${T("remove")}</button>` : ""}</li>`;
  return `${head}
  <div class="vote-layout">
    <section class="vote-main">
      <div class="count" aria-live="polite"><span dir="ltr">${ins.length} / ${MAX_PLAYERS}</span> ${T("vote_count")}</div>
      <div class="cta">
        ${mine < 0 ? `<button class="btn primary" data-action="vote" ${state.busy ? "disabled" : ""}>${T("i_play")}</button>`
                   : `<button class="btn ghost" data-action="unvote" ${state.busy ? "disabled" : ""}>${T("i_quit")}</button>`}
        <p class="hint">${mine < 0 ? T("my_out") : voters[mine].pending ? T("my_sending") : mine < MAX_PLAYERS ? T("my_in", { n: mine + 1 }) : T("my_wait", { n: mine - MAX_PLAYERS + 1 })}</p>
      </div>
      ${kitsNudge()}
      <h2 class="h3">${T("registered")}</h2>
      ${ins.length ? `<ol class="list vlist">${ins.map(row).join("")}</ol>` : `<p class="sub">${T("my_out")}</p>`}
      <h2 class="h3">${T("waiting")}</h2>
      ${wait.length ? `<ol class="list vlist">${wait.map(row).join("")}</ol>` : `<p class="sub">${T("waiting_empty")}</p>`}
    </section>
    <section class="proposal">
      <div class="title"><h2 class="h3">${T("teams_live")}</h2><p class="sub">${full ? T("teams_live_sub") : teams ? T("teams_temp", { n: MAX_PLAYERS - ins.length }) : T("teams_wait")}</p></div>
      ${shown ? `<div class="teams ${anim}">${teamCard(T("team_a"), shown.teamA)}${teamCard(T("team_b"), shown.teamB, "b")}</div>` : ""}
      ${saved && !stale ? `<p class="sub">${T("saved_history")}</p>` : ""}
      ${stale && isAdmin() ? `<p class="alert" role="alert">${T("saved_stale")}</p>` : ""}
      ${isAdmin() && (full || saved) ? `<div class="cta row">
        ${full && (!saved || stale) ? `<button class="btn primary" data-action="vote-save" data-date="${slot.date}">${T("save_history")}</button>` : ""}
        ${saved ? `<button class="btn ghost" data-action="unsave" data-id="${savedMatch.id}">${T("unsave")}</button>` : ""}
      </div>` : ""}
    </section>
  </div>`;
}

function matchView(st) {
  if (!isAdmin()) return voteView(st);
  const modes = `<div class="seg">${["vote", "manual"].map((m) => `<button data-action="match-mode" data-mode="${m}" aria-pressed="${state.matchMode === m}">${T("mode_" + m)}</button>`).join("")}</div>`;
  return modes + (state.matchMode === "vote" ? voteView(st) : manualView(st));
}

function manualView(st) {
  if (!state.draft) state.draft = { date: today(), selected: new Set(), teams: null, variant: 0 };
  const d = state.draft;
  const list = [...st.values()].sort((a, b) => (b.overall ?? -1) - (a.overall ?? -1) || a.name.localeCompare(b.name));
  const n = d.selected.size, left = 10 - n;
  if (d.teams) d.teams = colorTeams(d.teams, st);
  return `
  <div class="match-layout ${d.teams ? "has-teams" : ""}">
    <section class="select">
      <div class="title"><h1>${T("new_match")}</h1><p class="sub">${T("new_match_sub")}</p></div>
      <div class="field"><label for="date">${T("match_date")}</label><input id="date" type="date" data-field="date" value="${d.date}"></div>
      <div class="count" aria-live="polite"><span dir="ltr">${n} / 10</span> ${T("selected")}</div>
      ${list.length < 10 ? `<p class="sub">${T("need10", { n: list.length })}</p>` : ""}
      ${searchBox("picks")}
      <div class="list picks" data-list="picks">
        ${list.map((p) => {
          const on = d.selected.has(p.uid);
          return `<label data-name="${esc(p.name.toLowerCase())}"><input type="checkbox" data-pick="${p.uid}" ${on ? "checked" : ""} ${!on && n >= 10 ? "disabled" : ""}><span>${esc(p.name)}</span><span class="soft">${p.overall == null ? T("not_rated_cap") : fmt(p.overall)}</span></label>`;
        }).join("")}
      </div>
      <div class="cta">
        <button class="btn primary" data-action="make-teams" ${n === 10 ? "" : "disabled"}>${T("make_teams")}</button>
        ${n === 10 ? "" : `<p class="hint">${T("left", { n: left })}</p>`}
      </div>
    </section>
    ${d.teams ? `
    <section class="proposal">
      <div class="title"><h1>${T("proposed")}</h1><p class="sub date">${esc(frDate(d.date))}</p></div>
      <div class="teams">${teamCard(T("team_a"), d.teams.teamA)}${teamCard(T("team_b"), d.teams.teamB, "b")}</div>
      <div class="cta row">
        <button class="btn primary" data-action="save-match" ${state.busy ? "disabled" : ""}>${T("save_match")}</button>
        <button class="btn ghost" data-action="reshuffle">${T("reshuffle")}</button>
        <button class="link back" data-action="draft-back">${T("change_players")}</button>
      </div>
    </section>` : ""}
  </div>`;
}

/* ---------- actions ---------- */

function toast(text) {
  const t = document.querySelector("#toast");
  t.textContent = text;
  t.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove("show"), 3500);
}

function buildTeams() {
  state.draft.teams = makeTeams([...state.draft.selected], stats(), state.draft.variant);
}

// ouvre la fenêtre, ou la laisse ouverte si on vient d'y changer de contenu (carte → détails, par exemple)
const showDialog = () => { if (!dialog.open) dialog.showModal(); };
const desktop = () => matchMedia("(min-width: 900px)").matches;

function rateForm(uid, values, tag) {
  const user = state.users.find((u) => u.id === uid);
  return `
  <form method="dialog" data-form="rate" data-uid="${uid}">
    <div class="title"><${tag} class="rate-title">${T("rate_title", { name: esc(user.name) })}</${tag}><p class="sub">${T("rate_sub")}</p></div>
    <div class="sliders">
    ${[["grp_pos", POSITIONS], ["grp_skill", SKILLS]].map(([title, cats]) => `
      <p class="grp">${T(title)}</p>
      ${cats.map((c) => `
      <div class="slider">
        <div><label for="note-${tag}-${c}">${T(c)}</label>
          <span class="stepper" dir="ltr"><button type="button" data-action="note-step" data-d="-0.1" aria-label="${T(c)} ${T("note_less")}">−</button><output>${fmt(values[c])}</output><button type="button" data-action="note-step" data-d="0.1" aria-label="${T(c)} ${T("note_more")}">+</button></span></div>
        <input id="note-${tag}-${c}" class="rg" type="range" name="${c}" min="1" max="10" step="0.1" value="${values[c]}">
      </div>`).join("")}`).join("")}
    </div>
    <div class="total" aria-live="polite"><div>${T("global")}</div><div class="big" dir="ltr"><b data-total></b><span> /10</span></div></div>
    <div class="sheet-actions">
      <button type="button" class="btn ghost" data-action="close-rate">${T("cancel")}</button>
      <button class="btn primary" value="ok">${T("validate")}</button>
    </div>
  </form>`;
}

const savedNotes = (uid) => {
  const mine = myRating(uid);
  return Object.fromEntries(CATS.map((c) => [c, noteOf(mine, c) ?? 5]));
};

// Desktop : le joueur affiché dans le panneau de droite (par défaut le premier pas encore noté)
function ratePanel(list, locked) {
  const others = list.filter((p) => p.uid !== state.me.uid);
  if (!others.length) return "";
  const blocked = `<aside class="rate-panel"><p class="lockinfo">${LOCK}<span>${T("rate_locked")}</span></p></aside>`;
  // auto = joueur proposé par l'application : revu quand les données arrivent, tant qu'on n'a rien touché
  const free = others.filter((p) => !locked.has(p.uid));
  let cur = state.rate && others.find((p) => p.uid === state.rate.uid);
  if (cur && state.rate.auto && (locked.has(cur.uid) || (myRating(cur.uid) && free.some((p) => !myRating(p.uid))))) cur = null;
  if (!cur) cur = free.find((p) => !myRating(p.uid)) || free[0];
  if (!cur) { state.rate = null; return blocked; }
  if (state.rate?.uid !== cur.uid || state.rate.auto) state.rate = { uid: cur.uid, ...savedNotes(cur.uid), auto: true };
  if (locked.has(cur.uid)) return blocked;
  return `<aside class="rate-panel">${rateForm(state.rate.uid, state.rate, "h2")}</aside>`;
}

function openRate(uid) {
  if (!state.users.some((u) => u.id === uid) || uid === state.me.uid) return;
  if (lockedPlayers().has(uid)) { toast(T("rate_locked")); return "norender"; }
  if (desktop()) { state.rate = { uid, ...savedNotes(uid) }; return; }
  dialog.innerHTML = rateForm(uid, savedNotes(uid), "h1");
  updateTotal();
  showDialog();
  return "norender";
}

function drawMatchEdit() {
  const e = state.editMatch;
  const col = (key, title, sel) => `
    <div class="team"><div class="team-head"><h2>${title}</h2>${teamNums(e[key])}</div>
      ${e[key].map((p, i) => `<button type="button" class="swap ${sel === i ? "on" : ""}" data-action="swap-pick" data-team="${key}" data-i="${i}" aria-pressed="${sel === i}"><span>${esc(nameOf(p))}</span><span class="soft">${fmt(p.overall)}</span></button>`).join("")}
    </div>`;
  dialog.innerHTML = `
  <form method="dialog" data-form="match" data-id="${e.id}">
    <h1 class="rate-title">${T("edit_match")}</h1>
    <div class="field"><label for="edate">${T("match_date")}</label><input id="edate" type="date" name="date" value="${e.date}"></div>
    <p class="sub">${T("swap_hint")}</p>
    <div class="teams">${col("a", T("team_a"), e.pa)}${col("b", T("team_b"), e.pb)}</div>
    <div class="sheet-actions">
      <button type="button" class="btn ghost" data-action="close-rate">${T("cancel")}</button>
      <button class="btn primary" value="ok">${T("save")}</button>
    </div>
  </form>`;
}

function updateTotal() {
  document.querySelectorAll("form[data-form=rate]").forEach((form) => {
    const inputs = [...form.querySelectorAll("input[type=range]")];
    inputs.forEach((i) => {
      i.closest(".slider").querySelector("output").textContent = fmt(+i.value);
      const pct = Math.round(((i.value - 1) / 9) * 100) + "%";
      i.style.background = `linear-gradient(to ${getLang() === "ar" ? "left" : "right"}, var(--lime) ${pct}, var(--line) ${pct})`;
    });
    form.querySelector("[data-total]").textContent = fmt(inputs.reduce((t, i) => t + +i.value, 0) / inputs.length);
  });
}

const ACTIONS = {
  "auth-mode": () => { state.authMode = state.authMode === "login" ? "register" : "login"; state.authError = ""; },
  async reset() {
    const email = root.querySelector("input[name=email]").value.trim();
    if (!email) return toast(T("reset_need_email"));
    await be.resetPassword(email);
    toast(T("reset_sent_self"));
  },
  "reset-user"(el) {
    const uid = el.dataset.uid;
    const user = state.users.find((u) => u.id === uid);
    if (!user || !isAdmin()) return;
    dialog.innerHTML = `
    <form method="dialog" data-form="pw" data-uid="${uid}">
      <h1 class="rate-title">${T("pw_title", { name: esc(user.name) })}</h1>
      <div class="field"><label for="newpw">${T("pw_label")}</label><input id="newpw" name="password" type="text" required minlength="6" autocomplete="off" autocapitalize="off" spellcheck="false" dir="ltr"></div>
      <p class="sub">${T("pw_hint")}</p>
      <div class="sheet-actions">
        <button type="button" class="btn ghost" data-action="close-rate">${T("cancel")}</button>
        <button class="btn primary" value="ok">${T("save")}</button>
      </div>
    </form>`;
    showDialog();
    return "norender";
  },
  lang: () => toggleLang(),
  // Carte du joueur : note globale, meilleur poste et les 7 notes
  card(el) {
    const p = stats().get(el.dataset.uid);
    if (!p) return;
    const best = bestPos(p);
    const self = p.uid === state.me.uid;
    const locked = !self && lockedPlayers().has(p.uid);
    dialog.innerHTML = `
    <form method="dialog" class="cardbox">
      <div class="pcard">
        ${cardBody(p)}
        <div class="pc-foot">${p.count ? T("count", { n: p.count }) : T("not_rated_cap")}${best ? ` · ${T("card_best")} : ${T(best)}` : ""}</div>
      </div>
      ${isAdmin() ? `<div class="adm card-adm">
        <button type="button" class="link" data-action="adm-info" data-uid="${p.uid}">${T("adm_info")}</button>
        <button type="button" class="link" data-action="adm-edit" data-uid="${p.uid}">${T("adm_edit")}</button>
        ${self ? "" : `<button type="button" class="link" data-action="reset-user" data-uid="${p.uid}">${T("reset_user")}</button>
        <button type="button" class="link danger" data-action="adm-delete" data-uid="${p.uid}">${T("adm_delete")}</button>`}
      </div>` : ""}
      ${locked ? `<p class="lockinfo">${LOCK}<span>${T("rate_locked")}</span></p>` : ""}
      <div class="sheet-actions">
        <button type="button" class="btn ghost ${self || locked ? "wide" : ""}" data-action="close-rate">${T("close")}</button>
        ${self || locked ? "" : `<button type="button" class="btn primary" data-action="card-rate" data-uid="${p.uid}">${myRating(p.uid) ? T("edit") : T("rate")}</button>`}
      </div>
    </form>`;
    showDialog();
    return "norender";
  },
  "card-rate"(el) { dialog.close(); return openRate(el.dataset.uid); },
  // Fiche d'un joueur pour l'admin : identité, email et détail des notes que les autres lui ont données
  "adm-info"(el) {
    const uid = el.dataset.uid;
    const p = stats().get(uid);
    if (!p || !isAdmin()) return;
    const email = state.emails.find((e) => e.id === uid)?.email;
    const got = state.ratings.filter((r) => r.target === uid && r.rater !== uid)
      .map((r) => {
        const v = CATS.map((c) => noteOf(r, c)).filter((x) => typeof x === "number");
        const cells = CATS.map((c) => { const n = noteOf(r, c); return [c, n == null || Number.isInteger(n) ? n : fmt(n)]; });
        return { ...Object.fromEntries(cells), from: state.users.find((u) => u.id === r.rater)?.name || "?", overall: v.reduce((t, x) => t + x, 0) / v.length };
      })
      .sort((a, b) => a.from.localeCompare(b.from));
    const line = (label, v, cls = "") => `<div class="irow ${cls}"><span>${label}</span>${CATS.map((c) => `<span class="num">${v[c] ?? "–"}</span>`).join("")}<span class="num b">${v.overall}</span></div>`;
    dialog.innerHTML = `
    <form method="dialog" class="info">
      <h1 class="rate-title">${esc(p.name)}</h1>
      <p class="sub">${T("info_email")} : <span dir="ltr" class="${email ? "ink" : ""}">${email ? esc(email) : T("info_email_unknown")}</span></p>
      ${kitsOf(uid).length ? `<p class="sub">${T("kits_label")} : ${kitsOf(uid).map((c) => `<span class="kittag inline">${dot(c)}${T("kit_" + c)}</span>`).join(" ")}</p>` : ""}
      <h2 class="h3">${T("info_received")} <span class="soft">(${got.length})</span></h2>
      ${got.length ? `<div class="itable">
        ${line(T("info_from"), { ...Object.fromEntries(CATS.map((c) => [c, T(c + "_s")])), overall: T("col_global") }, "ihead")}
        ${got.map((r) => line(esc(r.from), { ...r, overall: fmt(r.overall) })).join("")}
        ${line(T("info_avg"), { ...Object.fromEntries(CATS.map((c) => [c, fmt(p[c])])), overall: fmt(p.overall) }, "ifoot")}
      </div>` : `<p class="sub">${T("info_none")}</p>`}
      <div class="sheet-actions"><button type="button" class="btn ghost wide" data-action="close-rate">${T("close")}</button></div>
    </form>`;
    showDialog();
    return "norender";
  },
  "edit-name": () => ACTIONS["adm-edit"]({ dataset: { uid: state.me.uid } }),
  "adm-edit"(el) {
    const uid = el.dataset.uid;
    if (uid !== state.me.uid && !isAdmin()) return;
    const name = state.users.find((u) => u.id === uid)?.name || "";
    const i = name.indexOf(" ");
    dialog.innerHTML = `
    <form method="dialog" data-form="profile" data-uid="${uid}">
      <h1 class="rate-title">${uid === state.me.uid ? T("edit_name") : T("adm_edit_title")}</h1>
      <div class="photo-edit">
        <div class="pc-figure" data-preview>${picture(photoOf(uid))}</div>
        <div class="photo-actions">
          <label class="nb"><span data-photo-label>${T(photoOf(uid) ? "photo_change" : "photo_add")}</span><input type="file" accept="image/*" data-field="photo"></label>
          <button type="button" class="link danger" data-action="photo-remove" ${photoOf(uid) ? "" : "hidden"}>${T("photo_remove")}</button>
          <p class="note">${T("photo_hint")}</p>
          ${oldApk() ? `<p class="note">${T("photo_apk")} <a href="${APK_URL}">${T("apk_link")}</a></p>` : ""}
        </div>
        <input type="hidden" name="photo">
      </div>
      ${nameFields(i < 0 ? name : name.slice(0, i), i < 0 ? "" : name.slice(i + 1))}
      <input type="hidden" name="haskits" value="1">
      <fieldset class="kits"><legend>${uid === state.me.uid ? T("kits_title") : T("kits_label")}</legend>
        <p class="note">${T("kits_hint")}</p>
        <div class="kitrow">${Object.keys(KIT_COLORS).map((c) => `<label class="kit"><input type="checkbox" name="kits" value="${c}" ${kitsOf(uid).includes(c) ? "checked" : ""}>${dot(c)}${T("kit_" + c)}</label>`).join("")}</div>
      </fieldset>
      <div class="sheet-actions">
        <button type="button" class="btn ghost" data-action="close-rate">${T("cancel")}</button>
        <button class="btn primary" value="ok">${T("save")}</button>
      </div>
    </form>`;
    showDialog();
    return "norender";
  },
  "photo-remove"() {
    setPhoto(dialog.querySelector("form"), "");
    return "norender";
  },
  async approve(el) {
    if (!isAdmin()) return;
    await be.approvePlayer(el.dataset.uid);
    toast(T("approved_msg"));
  },
  async refuse(el) {
    if (!isAdmin()) return;
    if (!el.dataset.sure) { el.dataset.sure = "1"; el.textContent = T("refuse_confirm"); return "norender"; }
    const uid = el.dataset.uid;
    await be.deletePlayer(uid, state.allRatings.filter((r) => r.rater === uid || r.target === uid).map((r) => r.id));
    toast(T("refused_msg"));
  },
  logout: () => be.logout(),
  tab: (el) => { state.tab = el.dataset.tab; },
  rate: (el) => openRate(el.dataset.uid),
  "close-rate": () => {
    if (dialog.open) dialog.close();
    else if (state.rate) state.rate = { uid: state.rate.uid, ...savedNotes(state.rate.uid) };
  },
  "match-mode": (el) => { state.matchMode = el.dataset.mode; },
  "players-mode": (el) => { state.playersMode = el.dataset.mode; },
  // − et + : réglage d'une note au dixième
  "note-step"(el) {
    const input = el.closest(".slider").querySelector("input");
    input.value = Math.round((+input.value + +el.dataset.d) * 10) / 10;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    return "norender";
  },
  "motm-open"(el) {
    const m = state.matches.find((x) => x.id === el.dataset.id);
    if (!m) return;
    const s = motmState(m);
    if (!s.canVote) return toast(T("motm_closed"));
    const option = (p) => `<label><input type="radio" name="pick" value="${p.uid}" ${s.mine === p.uid ? "checked" : ""}>${avatar(p.uid)}<span>${esc(nameOf(p))}</span></label>`;
    dialog.innerHTML = `
    <form method="dialog" data-form="motm" data-id="${m.id}">
      <div class="title"><h1 class="rate-title">${T("motm")}</h1><p class="sub date">${esc(frDate(m.date))}</p><p class="sub">${T("motm_sub")}</p></div>
      <div class="list picks">${playersOf(m).filter((p) => p.uid !== state.me.uid).map(option).join("")}</div>
      <div class="sheet-actions">
        <button type="button" class="btn ghost" data-action="close-rate">${T("cancel")}</button>
        <button class="btn primary" value="ok">${T("motm_vote_btn")}</button>
      </div>
    </form>`;
    showDialog();
    return "norender";
  },
  async vote() {
    try { await be.vote(state.voteDate, state.me.uid); }
    catch (e) { if (e?.code !== "permission-denied") throw e; toast(T("vote_refused")); }
  },
  unvote: () => be.unvote(state.voteDate, state.me.uid),
  "vote-remove": (el) => isAdmin() && be.unvote(state.voteDate, el.dataset.uid),
  async "vote-save"(el) {
    const date = el.dataset.date;
    const ins = state.votes.filter((v) => stats().has(v.uid)).sort(voteOrder).slice(0, MAX_PLAYERS);
    if (!isAdmin() || ins.length < MAX_PLAYERS) return;
    await be.saveMatchAs(`vote-${date}`, { date, createdAt: Date.now(), ...addKeeperOrder(makeTeams(ins.map((v) => v.uid), stats(), 0, false)) });
    toast(T("match_saved"));
  },
  "draft-back": () => { state.draft.teams = null; },
  // Annule l'enregistrement d'un match pas encore joué : il redevient actif et modifiable
  async unsave(el) {
    const m = state.matches.find((x) => x.id === el.dataset.id);
    if (!m || !isAdmin()) return;
    if (m.id.startsWith("vote-")) {
      // effacé pour de bon (et non masqué) : il sera de nouveau enregistré tout seul à l'heure du match
      await be.deleteMatch(m.id);
      state.matchMode = "vote";
    } else {
      // match manuel : on le reprend en brouillon ; l'ancien reste dans les « Matchs supprimés »
      const known = new Set(state.users.map((u) => u.id));
      const selected = new Set([...m.teamA.players, ...m.teamB.players].map((p) => p.uid).filter((id) => known.has(id)));
      const open = ({ gkOrder, ...team }) => team; // l'ordre des gardiens sera tiré au nouvel enregistrement
      state.draft = { date: m.date, selected, teams: selected.size === 10 ? { teamA: open(m.teamA), teamB: open(m.teamB) } : null, variant: 0 };
      await be.updateMatch(m.id, { deleted: true });
      state.matchMode = "manual";
    }
    state.tab = "match";
    toast(T("unsaved"));
  },
  "make-teams": () => { state.draft.variant = 0; buildTeams(); },
  reshuffle: () => { state.draft.variant++; buildTeams(); },
  async "save-match"() {
    const { date, teams } = state.draft;
    await be.saveMatch({ date, createdAt: Date.now(), ...addKeeperOrder(teams) });
    state.draft = null;
    state.tab = "history";
    toast(T("match_saved"));
  },
  async "adm-delete"(el) {
    const uid = el.dataset.uid;
    if (!isAdmin() || uid === state.me.uid) return;
    if (!el.dataset.sure) { el.dataset.sure = "1"; el.textContent = T("delete_confirm"); return "norender"; }
    const ids = state.allRatings.filter((r) => r.rater === uid || r.target === uid).map((r) => r.id);
    await be.deletePlayer(uid, ids);
    if (dialog.open) dialog.close();
    toast(T("player_deleted"));
  },
  // Résultat d'un match : saisi par l'admin, il alimente le bilan de chaque joueur
  "score-match"(el) {
    const m = state.matches.find((x) => x.id === el.dataset.id);
    if (!m || !isAdmin()) return;
    const field = (k, label) => `<div class="field"><label for="sc${k}">${label}</label><input id="sc${k}" name="score${k}" type="number" inputmode="numeric" min="0" max="99" step="1" value="${hasScore(m) ? m["score" + k] : ""}"></div>`;
    const choices = (label, t) => `<optgroup label="${label}">${t.players.map((p) => `<option value="${p.uid}" ${m.motm === p.uid ? "selected" : ""}>${esc(nameOf(p))}</option>`).join("")}</optgroup>`;
    dialog.innerHTML = `
    <form method="dialog" data-form="score" data-id="${m.id}">
      <div class="title"><h1 class="rate-title">${T("result_title")}</h1><p class="sub date">${esc(frDate(m.date))}</p></div>
      <div class="two">${field("A", T("team_a"))}${field("B", T("team_b"))}</div>
      <p class="sub">${T("result_hint")}</p>
      <div class="field"><label for="motm">★ ${T("motm")}</label><select id="motm" name="motm"><option value="">${T("motm_none")}</option>${choices(T("team_a"), m.teamA)}${choices(T("team_b"), m.teamB)}</select></div>
      ${hasScore(m) ? `<button type="button" class="link danger" data-action="score-clear" data-id="${m.id}">${T("result_clear")}</button>` : ""}
      <div class="sheet-actions">
        <button type="button" class="btn ghost" data-action="close-rate">${T("cancel")}</button>
        <button class="btn primary" value="ok">${T("save")}</button>
      </div>
    </form>`;
    showDialog();
    return "norender";
  },
  async "score-clear"(el) {
    if (!isAdmin()) return;
    dialog.close();
    await be.updateMatch(el.dataset.id, { scoreA: null, scoreB: null });
  },
  "edit-match"(el) {
    const m = state.matches.find((x) => x.id === el.dataset.id);
    if (!m || !isAdmin()) return;
    state.editMatch = { id: m.id, date: m.date, a: m.teamA.players.map((p) => ({ ...p })), b: m.teamB.players.map((p) => ({ ...p })), pa: null, pb: null, ga: m.teamA.gkOrder, gb: m.teamB.gkOrder };
    drawMatchEdit();
    showDialog();
    return "norender";
  },
  "swap-pick"(el) {
    const e = state.editMatch;
    e[el.dataset.team === "a" ? "pa" : "pb"] = +el.dataset.i;
    if (e.pa != null && e.pb != null) { [e.a[e.pa], e.b[e.pb]] = [e.b[e.pb], e.a[e.pa]]; e.pa = e.pb = null; }
    drawMatchEdit();
    return "norender";
  },
  async "del-match"(el) {
    // masqué plutôt qu'effacé : on peut le restaurer, et un match issu du vote n'est pas recréé
    if (el.dataset.sure) return be.updateMatch(el.dataset.id, { deleted: true });
    el.dataset.sure = "1";
    el.textContent = T("delete_confirm");
    return "norender";
  },
  async "restore-match"(el) {
    if (!isAdmin()) return;
    await be.updateMatch(el.dataset.id, { deleted: false });
    toast(T("match_restored"));
  },
};

async function run(fn) {
  state.busy = true;
  try { return await fn(); }
  catch (e) { console.error(e); toast(errorText(e)); }
  finally { state.busy = false; }
}

document.addEventListener("click", async (ev) => {
  const el = ev.target.closest("[data-action]");
  if (!el || el.disabled) return;
  const res = await run(() => ACTIONS[el.dataset.action]?.(el));
  if (res !== "norender") render();
});

function setPhoto(form, data) {
  form.querySelector("input[name=photo]").value = data || "none";
  form.querySelector("[data-preview]").innerHTML = picture(data);
  form.querySelector("[data-photo-label]").textContent = T(data ? "photo_change" : "photo_add");
  form.querySelector("[data-action=photo-remove]").hidden = !data;
}

document.addEventListener("change", (ev) => {
  const t = ev.target;
  if (t.dataset.field === "photo" && t.files?.[0]) {
    const form = t.closest("form");
    shrinkPhoto(t.files[0]).then((data) => setPhoto(form, data), (e) => { console.error(e); toast(T("photo_bad")); });
    t.value = "";
  } else if (t.dataset.pick && state.draft) {
    t.checked ? state.draft.selected.size < 10 && state.draft.selected.add(t.dataset.pick) : state.draft.selected.delete(t.dataset.pick);
    state.draft.teams = null; // la sélection a changé : les équipes sont à refaire
    render();
  } else if (t.dataset.field === "date" && state.draft && t.value) state.draft.date = t.value;
});

document.addEventListener("input", (ev) => {
  const t = ev.target;
  if (t.dataset.search) { state.search[t.dataset.search] = t.value; applySearch(); return; }
  if (t.name === "date" && state.editMatch) { state.editMatch.date = t.value; return; }
  if (t.type !== "range") return;
  if (state.rate && t.closest(".rate-panel")) { state.rate[t.name] = +t.value; state.rate.auto = false; }
  updateTotal();
});

document.addEventListener("submit", async (ev) => {
  const form = ev.target;
  const data = Object.fromEntries(new FormData(form));
  if (form.dataset.form === "auth") {
    ev.preventDefault();
    const reg = state.authMode === "register";
    const first = (data.first || "").trim(), last = (data.last || "").trim();
    const name = `${first} ${last}`;
    state.form = { first, last, email: data.email || "" };
    if (reg && (!first || !last)) { state.authError = T("err_name"); return render(); }
    if (!data.email || !data.password) { state.authError = T("err_fill"); return render(); }
    state.busy = true; state.authError = ""; state.registering = reg;
    try {
      await (reg ? be.register(name, data.email, data.password) : be.login(data.email, data.password));
    } catch (e) { state.authError = errorText(e); }
    state.busy = false; state.registering = false;
    render();
  } else if (form.dataset.form === "profile") {
    ev.preventDefault();
    const first = (data.first || "").trim(), last = (data.last || "").trim();
    if (!first || !last) return toast(T("err_name"));
    const uid = form.dataset.uid || state.me.uid;
    const kits = data.haskits ? new FormData(form).getAll("kits") : null;
    const photo = data.photo ? safePhoto(data.photo) : null; // null : photo inchangée
    state.form = { ...state.form, first, last };
    if (dialog.open) dialog.close();
    await run(async () => {
      if (uid === state.me.uid && !state.myDoc && !isAdmin()) await be.createProfile(uid, `${first} ${last}`);
      else {
        await be.saveName(uid, `${first} ${last}`);
        if (kits) await be.saveKits(uid, kits);
        if (photo !== null) await be.savePhoto(uid, photo);
      }
      toast(T("name_saved"));
    });
    render();
  } else if (form.dataset.form === "pw") {
    ev.preventDefault();
    if ((data.password || "").length < 6) return toast(T("pw_short"));
    const uid = form.dataset.uid;
    dialog.close();
    await run(async () => { await be.requestPassword(uid, data.password); toast(T("pw_requested")); });
    render();
  } else if (form.dataset.form === "score") {
    ev.preventDefault();
    const none = data.scoreA === "" && data.scoreB === ""; // homme du match seul
    const a = parseInt(data.scoreA, 10), b = parseInt(data.scoreB, 10);
    if (!none && !(a >= 0 && a <= 99 && b >= 0 && b <= 99)) return toast(T("score_both"));
    const id = form.dataset.id;
    dialog.close();
    await run(async () => { await be.updateMatch(id, { motm: data.motm || null, ...(none ? {} : { scoreA: a, scoreB: b }) }); toast(T("result_saved")); });
    render();
  } else if (form.dataset.form === "match") {
    ev.preventDefault();
    const e = state.editMatch;
    // un joueur échangé prend la place de celui qu'il remplace dans l'ordre des gardiens
    const order = (team, old) => {
      if (!old) return undefined;
      const incoming = team.map((p) => p.uid).filter((u) => !old.includes(u));
      return old.map((u) => (team.some((p) => p.uid === u) ? u : incoming.shift()));
    };
    const pack = (team, old) => ({ players: [...team].sort((x, y) => y.overall - x.overall), avg: teamAvg(team), ...(old ? { gkOrder: order(team, old) } : {}) });
    const upd = colorTeams({ date: data.date || e.date, teamA: pack(e.a, e.ga), teamB: pack(e.b, e.gb) }, stats());
    if (!e.ga) addKeeperOrder(upd);
    dialog.close();
    await run(async () => { await be.updateMatch(e.id, upd); toast(T("match_updated")); });
    render();
  } else if (form.dataset.form === "motm") {
    ev.preventDefault();
    if (!data.pick) return toast(T("motm_pick"));
    const m = state.matches.find((x) => x.id === form.dataset.id);
    dialog.close();
    if (!m || !motmState(m).canVote || data.pick === state.me.uid) { toast(T("motm_closed")); return render(); }
    await run(async () => { await be.saveMotmVote(state.me.uid, m.id, data.pick); toast(T("motm_saved")); });
    render();
  } else if (form.dataset.form === "rate") {
    ev.preventDefault();
    const uid = form.dataset.uid;
    if (dialog.open) dialog.close();
    if (lockedPlayers().has(uid)) { toast(T("rate_locked")); return render(); } // inscrit entre-temps
    const x = Object.fromEntries(CATS.map((c) => [c, Math.round(+data[c] * 10) / 10]));
    await run(async () => {
      await be.saveRating(state.me.uid, uid, { ...Object.fromEntries(CATS.map((c) => [c, Math.round(x[c])])), x });
      toast(T("rating_saved"));
    });
    state.rate = null; // le panneau passe au prochain joueur pas encore noté
    render();
  }
});

/* ---------- mise à jour automatique ---------- */

// Le numéro de version est dans l'adresse de ce fichier (?v=...). version.json donne le dernier publié :
// s'il est plus récent, on recharge la page pour que tout le monde ait la même version.
const MY_VERSION = new URL(import.meta.url).searchParams.get("v");
async function checkVersion() {
  if (!MY_VERSION || document.hidden) return;
  try {
    const { v } = await (await fetch(`./version.json?t=${Date.now()}`, { cache: "no-store" })).json();
    if (!v || String(v) === MY_VERSION) return;
    // pas pendant une saisie ou une fenêtre ouverte : on réessaie au prochain passage
    if (dialog.open || document.activeElement?.matches?.("input")) return;
    let tried = null;
    try { tried = sessionStorage.getItem("t3azila-reload"); sessionStorage.setItem("t3azila-reload", String(v)); } catch {}
    if (tried === String(v)) return; // déjà rechargé pour cette version : on n'insiste pas
    location.replace(`${location.pathname}?v=${v}`);
  } catch {}
}
checkVersion();
setInterval(checkVersion, 2 * 60 * 1000);
document.addEventListener("visibilitychange", checkVersion);

/* ---------- démarrage ---------- */

// Enregistrement automatique : dès que l'heure d'un match est passée, la première appli ouverte
// (celle de n'importe quel joueur) ajoute à l'historique les équipes issues du vote.
const autoTried = new Map(); // match → heure du dernier essai (un nouvel essai toutes les 10 minutes au plus)
async function autoSavePast() {
  if (!state.me || !state.usersLoaded || !state.ratingsLoaded || !state.matchesLoaded) return;
  for (const slot of pastSlots(wallNow(), 7)) {
    const id = `vote-${slot.date}`;
    if (state.matches.some((m) => m.id === id) || Date.now() - (autoTried.get(id) || 0) < 10 * 60 * 1000) continue;
    autoTried.set(id, Date.now());
    try {
      const st = slot.kickoff < RATINGS_SINCE ? computeStats(state.users, state.allRatings) : stats();
      const ins = (await be.getVotes(slot.date)).filter((v) => st.has(v.uid)).sort(voteOrder).slice(0, MAX_PLAYERS);
      if (ins.length < 2) continue;
      await be.createMatchIfAbsent(id, { date: slot.date, createdAt: Date.now(), auto: true, ...addKeeperOrder(makeTeams(ins.map((v) => v.uid), st, 0, false)) });
    } catch (e) { console.warn("Enregistrement automatique impossible", id, e?.code || e); }
  }
}

// Écoute les votes du prochain match ; à l'heure du match, passe tout seul au suivant
let voteUnsub = null;
function watchCurrentVote() {
  const date = nextSlot(wallNow()).date;
  if (date === state.voteDate && voteUnsub) return;
  voteUnsub?.();
  state.voteDate = date; state.votes = [];
  voteUnsub = be.watchVotes(date, (v) => { state.votes = v; liveRender(); }, (e) => { console.error(e); voteUnsub = null; });
}

// Message quand le vote ouvre pendant que l'appli est ouverte
let voteWasOpen = null;
function announceVote() {
  const wall = wallNow(), open = wall >= nextSlot(wall).open;
  if (voteWasOpen === false && open && allowed()) toast(T("vote_open_now"));
  voteWasOpen = open;
}
function onClock(everyTab) {
  announceVote();
  if (!allowed()) return;
  watchCurrentVote();
  autoSavePast();
  // l'ouverture du vote dépend de l'heure : on redessine l'onglet Match (tous les onglets à l'heure exacte), sauf pendant une saisie
  if ((everyTab || state.tab === "match") && !dialog.open && !document.activeElement?.matches?.("input")) liveRender();
}
// À l'heure exacte (ouverture du vote, coup d'envoi), l'écran change tout seul chez tous les connectés.
// Au moins toutes les heures on recalcule, car un téléphone en veille retarde les minuteries.
let changeTimer = null;
function scheduleChange() {
  clearTimeout(changeTimer);
  const wall = wallNow();
  changeTimer = setTimeout(() => { onClock(true); scheduleChange(); }, Math.min(nextChange(wall) - wall + 50, 3600e3));
}
announceVote();
scheduleChange();
setInterval(() => onClock(), 30000);

let hiddenAt = 0;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  onClock(true); scheduleChange();
  // de retour après une pause pendant un vote : on rouvre la connexion pour avoir la liste à jour
  const wall = wallNow();
  if (state.me && hiddenAt && Date.now() - hiddenAt > 30e3 && wall >= nextSlot(wall).open) be.refresh().catch(console.error);
});

const onDataError = (e) => { console.error(e); toast(T("err_rules")); };
let watching = false, sessionUnsubs = [];

// Dès la connexion : ma fiche (validée ou non) et les comptes retirés
function startSession() {
  sessionUnsubs = [
    be.watchMe(state.me.uid, (doc) => {
      const waited = state.myDoc?.pending;
      state.myDoc = doc;
      if (allowed()) {
        startWatching();
        if (waited) toast(T("approved_welcome"));
      } else stopWatching();
      liveRender();
    }, onDataError),
    be.watchBanned((v) => {
      if (v.some((b) => b.id === state.me?.uid)) { toast(T("banned_msg")); be.logout(); }
    }, console.error),
  ];
  // l'email de chaque joueur est rangé à part : seuls lui et l'admin peuvent le lire
  be.saveEmail(state.me.uid, state.me.email).catch(console.error);
}

// Les données de l'application : réservées aux joueurs validés
function startWatching() {
  if (watching) return;
  watching = true;
  unsubs = [
    be.watchUsers((v) => {
      state.users = v.filter((u) => !u.pending || u.id === state.me?.uid);
      state.pending = v.filter((u) => u.pending && u.id !== state.me?.uid);
      state.usersLoaded = true;
      liveRender();
    }, onDataError),
    be.watchRatings((v) => { state.allRatings = v; state.ratings = freshRatings(v); state.ratingsLoaded = true; autoSavePast(); liveRender(); }, onDataError),
    be.watchMatches((v) => { state.matches = v; state.matchesLoaded = true; autoSavePast(); liveRender(); }, onDataError),
  ];
  watchCurrentVote();
  if (isAdmin()) unsubs.push(be.watchPwRequests((v) => { state.pwRequests = v; liveRender(); }, console.error));
  if (isAdmin()) unsubs.push(be.watchEmails((v) => { state.emails = v; liveRender(); }, console.error));
}

function stopWatching() {
  watching = false;
  unsubs.forEach((u) => u && u());
  unsubs = [];
  voteUnsub?.(); voteUnsub = null;
  Object.assign(state, { users: [], pending: [], ratings: [], allRatings: [], matches: [], emails: [], pwRequests: [], votes: [], voteDate: null, usersLoaded: false, ratingsLoaded: false, matchesLoaded: false });
}

getBackend().then((b) => {
  be = b;
  be.onAuth((user) => {
    if (user?.uid === state.me?.uid && state.me !== undefined) return;
    sessionUnsubs.forEach((u) => u && u());
    sessionUnsubs = [];
    stopWatching();
    Object.assign(state, { me: user, myDoc: undefined, rate: null, draft: null, tab: "players" });
    if (user) startSession();
    render();
  });
}).catch((e) => {
  console.error(e);
  root.innerHTML = `<p class="loading">${T("err_firebase")}</p>`;
});
