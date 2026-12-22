import { ADMIN_EMAILS } from "./config.js";
import { DEMO, getBackend, errorText } from "./backend.js";
import { CATS, balance, teamAvg } from "./balance.js";

const LABELS = { gk: "Gardien", def: "Défense", mid: "Milieu", att: "Attaque" };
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

const LOGO = `<div class="logo">T<span>3</span>AZILA</div>`;

function render() {
  if (state.me === undefined) { root.innerHTML = `<p class="loading">Chargement…</p>`; return; }
  root.innerHTML = state.me ? appView() : authView();
}

const demoBanner = () =>
  `<p class="demo">Mode démo : Firebase n'est pas encore configuré, les données restent dans ce navigateur.</p>`;

function authView() {
  const reg = state.authMode === "register";
  return `
  <main class="auth">
    <div class="auth-in">
      ${LOGO}
      <h1>${reg ? "Créer un compte" : "Connexion"}</h1>
      ${DEMO ? demoBanner() : ""}
      <form data-form="auth" novalidate>
        ${state.authError ? `<div class="alert" role="alert">${esc(state.authError)}</div>` : ""}
        ${reg ? `<div class="field"><label for="nom">Nom du joueur</label><input id="nom" name="name" required minlength="2" maxlength="40" autocomplete="nickname" placeholder="Ex. Yassine" value="${esc(state.form.name)}"></div>` : ""}
        <div class="field"><label for="email">Email</label><input id="email" name="email" type="email" required autocomplete="email" placeholder="toi@exemple.ma" value="${esc(state.form.email)}"></div>
        <div class="field"><label for="mdp">Mot de passe</label><input id="mdp" name="password" type="password" required minlength="6" autocomplete="${reg ? "new-password" : "current-password"}" placeholder="${reg ? "6 caractères minimum" : "Ton mot de passe"}">
          ${!reg && !DEMO ? `<button type="button" class="link forgot" data-action="reset">Mot de passe oublié ?</button>` : ""}
        </div>
        <button class="btn primary" ${state.busy ? "disabled" : ""}>${reg ? "Créer mon compte" : "Se connecter"}</button>
      </form>
      <p class="switch">${reg ? "Déjà inscrit ?" : "Pas encore de compte ?"}
        <button type="button" class="link" data-action="auth-mode">${reg ? "Se connecter" : "S'inscrire"}</button></p>
    </div>
  </main>`;
}

function appView() {
  const st = stats();
  const me = st.get(state.me.uid);
  const tabs = [["players", "Joueurs", "Joueurs"], ["match", "Match", "Nouveau match"], ["history", "Historique", "Historique"]];
  const view = state.tab === "players" ? playersView(st) : state.tab === "match" ? matchView(st) : historyView();
  return `
  <header class="top">
    ${LOGO}
    <nav class="nav" aria-label="Navigation principale">
      ${tabs.map(([id, short, long]) => `<button data-action="tab" data-tab="${id}" ${state.tab === id ? `aria-current="page"` : ""}><span class="m">${short}</span><span class="d">${long}</span></button>`).join("")}
    </nav>
    <div class="who"><span>${esc(me?.name || state.me.email)}${isAdmin() ? " · Admin" : ""}</span><button class="link" data-action="logout">Déconnexion</button></div>
  </header>
  ${DEMO ? demoBanner() : ""}
  <main class="page ${state.tab}">${view}</main>`;
}

function playersView(st) {
  const list = [...st.values()].sort((a, b) => (b.overall ?? -1) - (a.overall ?? -1) || a.name.localeCompare(b.name));
  const others = list.filter((p) => p.uid !== state.me.uid);
  const done = others.filter((p) => myRating(p.uid)).length;
  let rank = 0;
  return `
  <div class="title">
    <h1>Joueurs</h1>
    <p class="sub">Classement · note globale sur 10${others.length ? ` · tu as noté ${done} joueur${done > 1 ? "s" : ""} sur ${others.length}` : ""}</p>
  </div>
  ${others.length ? "" : `<p class="sub">Tu es le premier inscrit. Partage le lien aux autres joueurs.</p>`}
  <ul class="list players">
    <li class="prow phead" aria-hidden="true"><span>#</span><span>Joueur</span><span class="num">Globale</span><span class="num cell">Gardien</span><span class="num cell">Défense</span><span class="num cell">Milieu</span><span class="num cell">Attaque</span><span class="num cell">Notes</span><span></span></li>
    ${list.map((p) => {
      const self = p.uid === state.me.uid;
      const mine = !self && myRating(p.uid);
      const none = !p.count;
      const canReset = !self && isAdmin() && state.emails.some((e) => e.id === p.uid);
      return `
      <li class="prow ${self ? "self" : ""}">
        <span class="rank">${none ? "–" : ++rank}</span>
        <span class="name">${esc(p.name)}${self ? ` <em class="me">· moi</em>` : ""}${none ? ` <em class="d">· pas encore noté</em>` : ""}</span>
        <span class="global num">${fmt(p.overall)}</span>
        ${CATS.map((c) => `<span class="cell num">${fmt(p[c])}</span>`).join("")}
        <span class="cell num soft">${p.count}</span>
        <span class="act">${self
          ? `<span class="moi m">Moi</span><span class="moi d">Tu ne peux pas te noter</span>`
          : `<button class="nb ${mine ? "ghost" : ""}" data-action="rate" data-uid="${p.uid}">${mine ? "Modifier" : "Noter"}</button>`}</span>
        <span class="detail">${none ? "Pas encore noté" : `Gar. ${fmt(p.gk)} · Déf. ${fmt(p.def)} · Mil. ${fmt(p.mid)} · Att. ${fmt(p.att)} · ${p.count} note${p.count > 1 ? "s" : ""}`}${self ? " · tu ne peux pas te noter" : ""}</span>
        ${canReset ? `<button class="link adm" data-action="reset-user" data-uid="${p.uid}">Réinitialiser son mot de passe</button>` : ""}
      </li>`;
    }).join("")}
  </ul>`;
}

function teamCard(title, team) {
  const keeper = [...team.players].sort((a, b) => b.gk - a.gk)[0];
  return `
  <section class="team">
    <div class="team-head"><h2>${title}</h2><div class="avg">Moyenne <strong>${fmt(team.avg)}</strong></div></div>
    <ul>${team.players.map((p) => `<li><span>${esc(p.name)}</span><span class="soft">${fmt(p.overall)}</span></li>`).join("")}</ul>
    <div class="keeper">Gardien conseillé : <strong>${esc(keeper.name)}</strong></div>
  </section>`;
}

function historyView() {
  const list = [...state.matches].sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt));
  if (!list.length) return `
    <div class="title"><h1>Historique</h1></div>
    <div class="empty"><h2>Aucun match pour l'instant</h2><p>Les matchs enregistrés apparaîtront ici, avec la date et les deux équipes.</p></div>`;
  const names = (t) => t.players.map((p) => esc(p.name)).join(", ");
  return `
  <div class="title"><h1>Historique</h1></div>
  <div class="list hist">
    <div class="hrow hhead" aria-hidden="true"><span>Date</span><span>Équipe A</span><span>Équipe B</span><span></span></div>
    ${list.map((m) => `
    <article class="hrow">
      <h2>${esc(frDate(m.date))}</h2>
      <p><strong>Équipe A</strong> <span class="soft">· ${fmt(m.teamA.avg)}</span><br>${names(m.teamA)}</p>
      <p><strong>Équipe B</strong> <span class="soft">· ${fmt(m.teamB.avg)}</span><br>${names(m.teamB)}</p>
      <span>${isAdmin() ? `<button class="link danger" data-action="del-match" data-id="${m.id}">Supprimer</button>` : ""}</span>
    </article>`).join("")}
  </div>`;
}

function matchView(st) {
  if (!isAdmin()) return `
    <div class="title"><h1>Match</h1></div>
    <div class="empty"><h2>Réservé à l'admin</h2><p>L'admin choisit la date et les 10 joueurs, puis l'application forme deux équipes de même niveau. Les matchs enregistrés sont dans l'historique.</p></div>`;
  if (!state.draft) state.draft = { date: today(), selected: new Set(), teams: null, variant: 0 };
  const d = state.draft;
  const list = [...st.values()].sort((a, b) => (b.overall ?? -1) - (a.overall ?? -1) || a.name.localeCompare(b.name));
  const n = d.selected.size, left = 10 - n;
  return `
  <div class="match-layout ${d.teams ? "has-teams" : ""}">
    <section class="select">
      <div class="title"><h1>Nouveau match</h1><p class="sub">Admin · choisis la date et 10 joueurs</p></div>
      <div class="field"><label for="date">Date du match</label><input id="date" type="date" data-field="date" value="${d.date}"></div>
      <div class="count" aria-live="polite"><span>${n} / 10</span> joueurs sélectionnés</div>
      ${list.length < 10 ? `<p class="sub">Il faut au moins 10 joueurs inscrits (${list.length} pour l'instant).</p>` : ""}
      <div class="list picks">
        ${list.map((p) => {
          const on = d.selected.has(p.uid);
          return `<label><input type="checkbox" data-pick="${p.uid}" ${on ? "checked" : ""} ${!on && n >= 10 ? "disabled" : ""}><span>${esc(p.name)}</span><span class="soft">${p.overall == null ? "Pas encore noté" : fmt(p.overall)}</span></label>`;
        }).join("")}
      </div>
      <div class="cta">
        <button class="btn primary" data-action="make-teams" ${n === 10 ? "" : "disabled"}>Former les équipes</button>
        ${n === 10 ? "" : `<p class="hint">Encore ${left} joueur${left > 1 ? "s" : ""} à sélectionner</p>`}
      </div>
    </section>
    ${d.teams ? `
    <section class="proposal">
      <div class="title"><h1>Équipes proposées</h1><p class="sub date">${esc(frDate(d.date))}</p></div>
      <div class="teams">${teamCard("Équipe A", d.teams.teamA)}${teamCard("Équipe B", d.teams.teamB)}</div>
      <div class="cta row">
        <button class="btn primary" data-action="save-match" ${state.busy ? "disabled" : ""}>Enregistrer le match</button>
        <button class="btn ghost" data-action="reshuffle">Autre répartition</button>
        <button class="link back" data-action="draft-back">Changer les joueurs</button>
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
    <div class="title"><h1>Noter ${esc(user.name)}</h1><p class="sub">De 1 à 10 pour chaque poste.</p></div>
    <div class="sliders">
    ${CATS.map((c) => `
      <div class="slider">
        <div><label for="note-${c}">${LABELS[c]}</label><output>${mine?.[c] ?? 5}</output></div>
        <input id="note-${c}" class="rg" type="range" name="${c}" min="1" max="10" step="1" value="${mine?.[c] ?? 5}">
      </div>`).join("")}
    </div>
    <div class="total" aria-live="polite"><div>Note globale</div><div class="big"><b data-total></b><span> /10</span></div></div>
    <div class="sheet-actions">
      <button type="button" class="btn ghost" data-action="close-rate">Annuler</button>
      <button class="btn primary" value="ok">Valider</button>
    </div>
  </form>`;
  updateTotal();
  dialog.showModal();
}

function updateTotal() {
  const inputs = [...dialog.querySelectorAll("input[type=range]")];
  inputs.forEach((i) => {
    i.closest(".slider").querySelector("output").textContent = i.value;
    const pct = Math.round(((i.value - 1) / 9) * 100) + "%";
    i.style.background = `linear-gradient(to right, var(--lime) ${pct}, var(--line) ${pct})`;
  });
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
  "draft-back": () => { state.draft.teams = null; },
  "make-teams": () => { state.draft.variant = 0; buildTeams(); },
  reshuffle: () => { state.draft.variant++; buildTeams(); },
  async "save-match"() {
    const { date, teams } = state.draft;
    await be.saveMatch({ date, createdAt: Date.now(), ...teams });
    state.draft = null;
    state.tab = "history";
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
    state.draft.teams = null; // la sélection a changé : les équipes sont à refaire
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
