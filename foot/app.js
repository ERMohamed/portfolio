import { ADMIN_EMAILS } from "./config.js";
import { DEMO, getBackend, errorText } from "./backend.js";
import { CATS, balance, teamAvg } from "./balance.js";

const LABELS = { gk: "Gardien", def: "Défense", mid: "Milieu", att: "Attaque" };
const SHORT = { gk: "GAR", def: "DÉF", mid: "MIL", att: "ATT" };
const DEFAULT_NOTE = 5; // niveau supposé d'un joueur que personne n'a encore noté

const root = document.querySelector("#app");
const dialog = document.querySelector("#rate");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (n) => (n == null ? "–" : n.toFixed(1).replace(".", ","));
const today = () => new Date().toISOString().slice(0, 10);
const frDate = (d) => new Date(d + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

const state = {
  me: undefined, // undefined = chargement, null = déconnecté
  users: [], ratings: [], matches: [], emails: [],
  usersLoaded: false, registering: false,
  tab: "players", authMode: "login", authError: "", busy: false,
  form: { name: "", email: "" },
  draft: null, // { date, selected:Set, teams:{a,b}|null, variant }
};
let be, unsubs = [];

/* ---------- calculs ---------- */

function stats() {
  const map = new Map(state.users.map((u) => [u.id, { uid: u.id, name: u.name, count: 0, gk: 0, def: 0, mid: 0, att: 0 }]));
  for (const r of state.ratings) {
    const s = map.get(r.target);
    if (!s || r.rater === r.target) continue;
    s.count++;
    for (const c of CATS) s[c] += r[c];
  }
  for (const s of map.values()) {
    if (s.count) {
      for (const c of CATS) s[c] /= s.count;
      s.overall = CATS.reduce((t, c) => t + s[c], 0) / CATS.length;
    } else {
      for (const c of CATS) s[c] = null;
      s.overall = null;
    }
  }
  return map;
}

const isAdmin = () =>
  !!state.me &&
  (ADMIN_EMAILS.map((e) => e.toLowerCase()).includes((state.me.email || "").toLowerCase()) ||
    (DEMO && be.firstUid() === state.me.uid));

const myRating = (uid) => state.ratings.find((r) => r.rater === state.me.uid && r.target === uid);

/* ---------- rendu ---------- */

function render() {
  if (state.me === undefined) { root.innerHTML = `<p class="loading">Chargement…</p>`; return; }
  root.innerHTML = state.me ? appView() : authView();
}

function authView() {
  const reg = state.authMode === "register";
  return `
  <main class="auth">
    <div class="brand big"><span class="ball"></span>Five</div>
    <p class="tag">Notez-vous entre joueurs, l'appli forme deux équipes de 5 du même niveau.</p>
    ${DEMO ? demoBanner() : ""}
    <form class="card" data-form="auth" novalidate>
      <h1>${reg ? "Inscription" : "Connexion"}</h1>
      ${reg ? `<label>Nom du joueur<input name="name" required minlength="2" maxlength="40" autocomplete="nickname" placeholder="Ex. Yassine" value="${esc(state.form.name)}"></label>` : ""}
      <label>Email<input name="email" type="email" required autocomplete="email" placeholder="toi@exemple.com" value="${esc(state.form.email)}"></label>
      <label>Mot de passe<input name="password" type="password" required minlength="6" autocomplete="${reg ? "new-password" : "current-password"}" placeholder="6 caractères minimum"></label>
      ${state.authError ? `<p class="error" role="alert">${esc(state.authError)}</p>` : ""}
      <button class="btn primary" ${state.busy ? "disabled" : ""}>${reg ? "Créer mon compte" : "Se connecter"}</button>
      <p class="switch">
        ${reg ? "Déjà inscrit ?" : "Pas encore de compte ?"}
        <button type="button" class="link" data-action="auth-mode">${reg ? "Se connecter" : "S'inscrire"}</button>
        ${!reg && !DEMO ? `<br><button type="button" class="link" data-action="reset">Mot de passe oublié</button>` : ""}
      </p>
    </form>
  </main>`;
}

const demoBanner = () =>
  `<p class="demo">Mode démo : Firebase n'est pas encore configuré, les données restent dans ce navigateur.</p>`;

function appView() {
  const st = stats();
  const me = st.get(state.me.uid);
  return `
  <header class="top">
    <div class="brand"><span class="ball"></span>Five</div>
    <div class="who">
      <span>${esc(me?.name || state.me.email)}${isAdmin() ? ` <b class="chip">Admin</b>` : ""}</span>
      <button class="link" data-action="logout">Déconnexion</button>
    </div>
  </header>
  ${DEMO ? demoBanner() : ""}
  <nav class="tabs">
    <button data-action="tab" data-tab="players" class="${state.tab === "players" ? "on" : ""}">Joueurs <i>${state.users.length}</i></button>
    <button data-action="tab" data-tab="matches" class="${state.tab === "matches" ? "on" : ""}">Matchs <i>${state.matches.length}</i></button>
  </nav>
  <main>${state.tab === "players" ? playersView(st) : state.draft ? draftView(st) : matchesView()}</main>`;
}

function playersView(st) {
  const list = [...st.values()].sort((a, b) => (b.overall ?? -1) - (a.overall ?? -1) || a.name.localeCompare(b.name));
  const others = list.filter((p) => p.uid !== state.me.uid);
  const done = others.filter((p) => myRating(p.uid)).length;
  return `
  <section class="head">
    <h1>Joueurs</h1>
    <p>${others.length ? `Tu as noté ${done} joueur${done > 1 ? "s" : ""} sur ${others.length}.` : "Tu es le premier inscrit. Partage le lien aux autres joueurs."}</p>
  </section>
  <ul class="players">
    ${list.map((p, i) => {
      const self = p.uid === state.me.uid;
      const mine = !self && myRating(p.uid);
      return `
      <li class="player ${self ? "self" : ""}">
        <span class="rank">${i + 1}</span>
        <div class="info">
          <strong>${esc(p.name)}${self ? ` <b class="chip ghost">Toi</b>` : ""}</strong>
          <div class="cats">${CATS.map((c) => `<span><abbr title="${LABELS[c]}">${SHORT[c]}</abbr> ${fmt(p[c])}</span>`).join("")}</div>
          <small>${p.count ? `${p.count} note${p.count > 1 ? "s" : ""} reçue${p.count > 1 ? "s" : ""}` : "Pas encore noté"}</small>
        </div>
        <div class="score ${p.overall == null ? "none" : ""}">${fmt(p.overall)}<small>/10</small></div>
        ${self ? `<span class="btn ghost off">Tu ne peux pas te noter</span>`
               : `<button class="btn ${mine ? "ghost" : "primary"}" data-action="rate" data-uid="${p.uid}">${mine ? "Modifier ma note" : "Noter"}</button>`}
        ${!self && isAdmin() && state.emails.some((e) => e.id === p.uid) ? `<button class="link admin" data-action="reset-user" data-uid="${p.uid}">Réinitialiser son mot de passe</button>` : ""}
      </li>`;
    }).join("")}
  </ul>`;
}

function teamCard(title, team) {
  const keeper = [...team.players].sort((a, b) => b.gk - a.gk)[0];
  return `
  <div class="team">
    <h3>${title}<span>${fmt(team.avg)}<small> de moyenne</small></span></h3>
    <ol>${team.players.map((p) => `<li><span>${esc(p.name)}${p.uid === keeper.uid ? ` <b class="chip ghost">Gardien conseillé</b>` : ""}</span><b>${fmt(p.overall)}</b></li>`).join("")}</ol>
  </div>`;
}

function matchesView() {
  const list = [...state.matches].sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt));
  return `
  <section class="head">
    <h1>Matchs</h1>
    ${isAdmin() ? `<button class="btn primary" data-action="new-match">Nouveau match</button>` : `<p>L'admin choisit les 10 joueurs, l'appli forme les équipes.</p>`}
  </section>
  ${list.length ? list.map((m) => `
    <article class="match">
      <header><h2>${esc(frDate(m.date))}</h2>${isAdmin() ? `<button class="link danger" data-action="del-match" data-id="${m.id}">Supprimer</button>` : ""}</header>
      <div class="teams">${teamCard("Équipe A", m.teamA)}${teamCard("Équipe B", m.teamB)}</div>
    </article>`).join("") : `<p class="empty">Aucun match pour l'instant.</p>`}`;
}

function draftView(st) {
  const d = state.draft;
  const list = [...st.values()].sort((a, b) => a.name.localeCompare(b.name));
  const n = d.selected.size;
  if (d.teams) {
    return `
    <section class="head"><h1>Équipes proposées</h1><p>${esc(frDate(d.date))}</p></section>
    <div class="teams">${teamCard("Équipe A", d.teams.teamA)}${teamCard("Équipe B", d.teams.teamB)}</div>
    <div class="actions">
      <button class="btn ghost" data-action="draft-back">Changer les joueurs</button>
      <button class="btn ghost" data-action="reshuffle">Autre répartition</button>
      <button class="btn primary" data-action="save-match" ${state.busy ? "disabled" : ""}>Enregistrer le match</button>
    </div>`;
  }
  return `
  <section class="head">
    <h1>Nouveau match</h1>
    <label class="inline">Date <input type="date" data-field="date" value="${d.date}"></label>
  </section>
  <p class="count ${n === 10 ? "ok" : ""}">${n} / 10 joueurs sélectionnés</p>
  ${list.length < 10 ? `<p class="empty">Il faut au moins 10 joueurs inscrits (${list.length} pour l'instant).</p>` : ""}
  <ul class="pick">
    ${list.map((p) => {
      const on = d.selected.has(p.uid);
      return `<li><label class="${on ? "on" : ""}"><input type="checkbox" data-pick="${p.uid}" ${on ? "checked" : ""} ${!on && n >= 10 ? "disabled" : ""}><span>${esc(p.name)}</span><b>${fmt(p.overall)}</b></label></li>`;
    }).join("")}
  </ul>
  <div class="actions sticky">
    <button class="btn ghost" data-action="cancel-draft">Annuler</button>
    <button class="btn primary" data-action="make-teams" ${n === 10 ? "" : "disabled"}>Former les équipes</button>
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
  const st = stats();
  const players = [...state.draft.selected].map((uid) => {
    const s = st.get(uid);
    const p = { uid, name: s.name };
    for (const c of CATS) p[c] = s[c] ?? DEFAULT_NOTE;
    p.overall = s.overall ?? DEFAULT_NOTE;
    return p;
  });
  const { a, b } = balance(players, state.draft.variant);
  const pack = (t) => ({ players: [...t].sort((x, y) => y.overall - x.overall), avg: teamAvg(t) });
  state.draft.teams = { teamA: pack(a), teamB: pack(b) };
}

function openRate(uid) {
  const user = state.users.find((u) => u.id === uid);
  if (!user || uid === state.me.uid) return;
  const mine = myRating(uid);
  dialog.innerHTML = `
  <form method="dialog" data-form="rate" data-uid="${uid}">
    <h2>Noter ${esc(user.name)}</h2>
    ${CATS.map((c) => `
      <label class="slider">
        <span>${LABELS[c]}</span>
        <input type="range" name="${c}" min="1" max="10" step="1" value="${mine?.[c] ?? 5}">
        <output>${mine?.[c] ?? 5}</output>
      </label>`).join("")}
    <p class="total">Note globale : <b data-total></b> / 10</p>
    <div class="actions">
      <button type="button" class="btn ghost" data-action="close-rate">Annuler</button>
      <button class="btn primary" value="ok">Enregistrer</button>
    </div>
  </form>`;
  updateTotal();
  dialog.showModal();
}

function updateTotal() {
  const inputs = [...dialog.querySelectorAll("input[type=range]")];
  inputs.forEach((i) => (i.nextElementSibling.textContent = i.value));
  dialog.querySelector("[data-total]").textContent = fmt(inputs.reduce((s, i) => s + +i.value, 0) / inputs.length);
}

const ACTIONS = {
  "auth-mode": () => { state.authMode = state.authMode === "login" ? "register" : "login"; state.authError = ""; },
  async reset() {
    const email = root.querySelector("input[name=email]").value.trim();
    if (!email) return toast("Écris d'abord ton email.");
    await be.resetPassword(email);
    toast("Email de réinitialisation envoyé.");
  },
  async "reset-user"(el) {
    const email = state.emails.find((e) => e.id === el.dataset.uid)?.email;
    if (!email) return;
    if (!el.dataset.sure) {
      el.dataset.sure = "1";
      el.textContent = `Confirmer : envoyer l'email à ${email}`;
      return "norender";
    }
    await be.resetPassword(email);
    toast(`Email de réinitialisation envoyé à ${email}.`);
  },
  logout: () => be.logout(),
  tab: (el) => { state.tab = el.dataset.tab; },
  rate: (el) => openRate(el.dataset.uid),
  "close-rate": () => dialog.close(),
  "new-match": () => { state.draft = { date: today(), selected: new Set(), teams: null, variant: 0 }; },
  "cancel-draft": () => { state.draft = null; },
  "draft-back": () => { state.draft.teams = null; },
  "make-teams": () => { state.draft.variant = 0; buildTeams(); },
  reshuffle: () => { state.draft.variant++; buildTeams(); },
  async "save-match"() {
    const { date, teams } = state.draft;
    await be.saveMatch({ date, createdAt: Date.now(), ...teams });
    state.draft = null;
    toast("Match enregistré.");
  },
  async "del-match"(el) {
    if (el.dataset.sure) return be.deleteMatch(el.dataset.id);
    el.dataset.sure = "1";
    el.textContent = "Confirmer la suppression";
    return "norender";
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

document.addEventListener("change", (ev) => {
  const t = ev.target;
  if (t.dataset.pick && state.draft) {
    t.checked ? state.draft.selected.size < 10 && state.draft.selected.add(t.dataset.pick) : state.draft.selected.delete(t.dataset.pick);
    render();
  } else if (t.dataset.field === "date" && state.draft && t.value) state.draft.date = t.value;
});

document.addEventListener("input", (ev) => { if (ev.target.type === "range") updateTotal(); });

document.addEventListener("submit", async (ev) => {
  const form = ev.target;
  const data = Object.fromEntries(new FormData(form));
  if (form.dataset.form === "auth") {
    ev.preventDefault();
    const reg = state.authMode === "register";
    const name = (data.name || "").trim();
    state.form = { name, email: data.email || "" };
    if (reg && name.length < 2) { state.authError = "Écris ton nom de joueur."; return render(); }
    if (!data.email || !data.password) { state.authError = "Remplis l'email et le mot de passe."; return render(); }
    state.busy = true; state.authError = ""; state.registering = reg;
    try {
      await (reg ? be.register(name, data.email, data.password) : be.login(data.email, data.password));
    } catch (e) { state.authError = errorText(e); }
    state.busy = false; state.registering = false;
    render();
  } else if (form.dataset.form === "rate") {
    ev.preventDefault();
    const notes = Object.fromEntries(CATS.map((c) => [c, Math.round(+data[c])]));
    dialog.close();
    await run(() => be.saveRating(state.me.uid, form.dataset.uid, notes));
    toast("Note enregistrée.");
    render();
  }
});

/* ---------- démarrage ---------- */

function startWatching() {
  const onErr = (e) => { console.error(e); toast("Lecture impossible : vérifie les règles Firestore."); };
  unsubs = [
    be.watchUsers((v) => {
      state.users = v; state.usersLoaded = true;
      // compte sans fiche joueur (inscription interrompue) : on en crée une
      if (state.me && !state.registering && !v.some((u) => u.id === state.me.uid))
        be.saveName(state.me.uid, state.me.email.split("@")[0]).catch(console.error);
      render();
    }, onErr),
    be.watchRatings((v) => { state.ratings = v; render(); }, onErr),
    be.watchMatches((v) => { state.matches = v; render(); }, onErr),
  ];
  // l'email de chaque joueur est rangé à part : seuls lui et l'admin peuvent le lire
  be.saveEmail(state.me.uid, state.me.email).catch(console.error);
  if (isAdmin()) unsubs.push(be.watchEmails((v) => { state.emails = v; render(); }, console.error));
}

getBackend().then((b) => {
  be = b;
  be.onAuth((user) => {
    if (user?.uid === state.me?.uid && state.me !== undefined) return;
    unsubs.forEach((u) => u && u());
    unsubs = [];
    Object.assign(state, { me: user, users: [], ratings: [], matches: [], emails: [], usersLoaded: false, draft: null, tab: "players" });
    if (user) startWatching();
    render();
  });
}).catch((e) => {
  console.error(e);
  root.innerHTML = `<p class="loading">Impossible de charger Firebase. Vérifie foot/config.js et ta connexion.</p>`;
});
