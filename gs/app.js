import {
  CATS, emptyData, normalize, sum, monthOf, addMonths, salaryFor, extrasFor, fixedFor, expensesFor, movesFor,
  summary, setSalary, fixedLine, editFixed, stopFixed, savingsEntries, goalBalance, freeSavings, totalSavings,
  removeGoal, monthlyNeeded,
} from "./model.js";
import { connect, OWNER } from "./account.js";
import { openStore, cacheKey, oldCopies } from "./store.js";

// l'application Android se signale par « MonSalaire/ »
const inApp = navigator.userAgent.includes("MonSalaire/");
const APK_URL = "https://github.com/ERMohamed/portfolio/releases/download/apk-salaire/MonSalaire.apk";
const $ = (s, el = document) => el.querySelector(s);
const view = $("#app");
const dialog = $("#sheet");

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const pad = (n) => String(n).padStart(2, "0");
const today = () => { const t = new Date(); return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`; };
const thisMonth = () => monthOf(today());
const whole = new Intl.NumberFormat("fr-FR");
const cents = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function money(v) {
  const n = Math.round(v * 100) / 100;
  return `${(Number.isInteger(n) ? whole : cents).format(n)}\u00a0DH`;
}
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const toDate = (s) => new Date(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10) || 1));
const monthName = (m, options = { month: "long", year: "numeric" }) => new Intl.DateTimeFormat("fr-FR", options).format(toDate(m));
const dayName = (d) => new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long" }).format(toDate(d));

// « 8 500,50 » comme « 8500.5 » ; null si ce n'est pas un montant
function parseAmount(text, { zero = false } = {}) {
  let t = String(text ?? "").replace(/\s/g, "");
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) t = t.replace(/\./g, ""); // « 8.500 » = huit mille cinq cents
  t = t.replace(",", ".");
  if (!t) return null;
  const v = Number(t);
  if (!Number.isFinite(v) || v < 0 || (!zero && v === 0) || v > 1e9) return null;
  return Math.round(v * 100) / 100;
}

// ---------- compte et données ----------
let account = null; // Firebase, une fois chargé
let connectError = false;
let user; // undefined : on vérifie ; null : déconnecté
let store = null;
let data = emptyData();
const state = { tab: "mois", month: thisMonth() };

const goalOf = (id) => data.goals.find((g) => g.id === id);
const goalOptions = (selected) => `<option value="">Sans objectif</option>${data.goals.map((g) => `<option value="${esc(g.id)}" ${g.id === selected ? "selected" : ""}>${esc(g.name)}</option>`).join("")}`;

// les lignes « épargne » qu'on peut affecter : celles du mois en cours, ou du mois affiché s'il est plus loin
const planMonth = () => (state.month > thisMonth() ? state.month : thisMonth());
const savingLines = () => fixedFor(data, planMonth()).filter((f) => f.saving);

function commit(message) {
  store.data = data;
  if (!store.commit()) message = "Impossible d'enregistrer sur cet appareil.";
  render();
  if (message) toast(message);
}

function userChanged(next) {
  if (next && user && next.uid === user.uid) return;
  store?.close();
  store = null;
  user = next;
  data = emptyData();
  Object.assign(state, { tab: "mois", month: thisMonth() });
  dialog.close();
  view.dataset.tab = "";
  if (user) {
    const opened = openStore(account, user.uid, {
      onChange: () => { if (store !== opened) return; data = opened.data; render(); },
      onError: () => toast("Impossible d'enregistrer sur cet appareil."),
    });
    store = opened;
    data = store.data;
    store.start();
    // nouvel appareil sans réseau : on n'attend pas le serveur indéfiniment
    setTimeout(() => { if (store === opened && !opened.loaded) { opened.showAnyway(); render(); } }, 4000);
  }
  render();
}

let toastTimer = 0;
function toast(message) {
  const t = $("#toast");
  t.textContent = message;
  t.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("on"), 2600);
}

// ---------- écran du mois ----------
const trash = (action, id, name) => `<button class="del" data-action="${action}" data-id="${esc(id)}" aria-label="Supprimer ${esc(name)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/></svg></button>`;
const monthNav = () => `
  <header class="top">
    <button class="step" data-action="prev" aria-label="Mois précédent"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg></button>
    <h1>${cap(monthName(state.month))}</h1>
    <button class="step" data-action="next" aria-label="Mois suivant"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg></button>
  </header>
  ${state.month !== thisMonth() ? `<button class="link back" data-action="now">Revenir à ${monthName(thisMonth())}</button>` : ""}`;

// Le salaire découpé : chaque part a la hauteur de son montant
function stack(s) {
  const part = (kind, label, v) => (v > 0 ? `<div class="part ${kind}" style="--v:${v}"><span>${label}</span><b>${money(v)}</b></div>` : "");
  const rest = s.rest >= 0
    ? `<div class="part rest" style="--v:${s.rest}"><span>Il te reste</span><b>${money(s.rest)}</b>${s.saved < 0 ? `<small>en comptant ${money(-s.saved)} retirés de l'épargne</small>` : ""}</div>`
    : `<div class="part over" style="--v:${-s.rest}"><span>Tu dépasses tes revenus de</span><b>${money(-s.rest)}</b></div>`;
  return `<div class="stack">${part("fixed", "Charges fixes", s.fixed)}${part("spent", "Dépenses", s.spent)}${part("saved", "Épargne", s.saved)}${rest}</div>`;
}

// le total de chaque catégorie, la plus grosse en premier, avec une barre à sa mesure
function catBars(items, kind = "") {
  const totals = Object.entries(items.reduce((m, x) => ((m[x.cat || "autre"] = (m[x.cat || "autre"] || 0) + x.amount), m), {})).sort((a, b) => b[1] - a[1]);
  return `<ul class="cats ${kind}">${totals.map(([cat, v]) => `<li><span>${CATS[cat]}</span><b>${money(Math.round(v * 100) / 100)}</b><i style="width:${(v / totals[0][1]) * 100}%"></i></li>`).join("")}</ul>`;
}

function monthView() {
  const s = summary(data, state.month);
  const extras = extrasFor(data, state.month);
  const fixed = fixedFor(data, state.month);
  const paid = new Set(data.paid[state.month] || []);
  const paidCount = fixed.filter((f) => paid.has(f.id)).length;
  const mixed = fixed.some((f) => f.saving); // des lignes « épargne » parmi les charges
  const done = `${mixed ? "réglée" : "payée"}${paidCount > 1 ? "s" : ""}`;
  const expenses = expensesFor(data, state.month).sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  const charges = fixed.filter((f) => !f.saving);
  const empty = !s.income && !s.fixed && !s.spent && !s.saved;

  const hero = empty
    ? `<section class="start">
        <div class="stack ghost" aria-hidden="true">
          <div class="part fixed" style="--v:3"><span>Charges fixes</span></div>
          <div class="part spent" style="--v:2"><span>Dépenses</span></div>
          <div class="part saved" style="--v:2"><span>Épargne</span></div>
          <div class="part rest" style="--v:3"><span>Il te reste</span></div>
        </div>
        <h2>Commence par ton salaire</h2>
        <p>Il sert de base à tout le reste : charges, dépenses et épargne.</p>
        <button class="btn" data-action="salary">Ajouter mon salaire</button>
        <p class="note">Seul ton compte peut lire tes montants.</p>
      </section>`
    : `<section class="hero">
        <p class="income"><span>Revenus <strong>${money(s.income)}</strong></span>
          <button class="link" data-action="salary">${s.salary ? "Modifier le salaire" : "Ajouter le salaire"}</button></p>
        ${stack(s)}
      </section>`;

  return `${monthNav()}
  ${store.status === "denied" ? `<p class="warn">Tes montants ne sont pas encore synchronisés avec ton compte. <button class="link" data-action="tab" data-tab="reglages">Voir</button></p>` : ""}
  <div class="cols">
    ${hero}
    <div>
      <section>
        <div class="head"><h2>Charges fixes</h2><button class="link" data-action="add-fixed">Ajouter</button></div>
        ${fixed.length ? `${charges.some((f) => f.cat) ? catBars(charges, "of-fixed") : ""}
          <ul class="rows">${fixed.map((f) => `
          <li class="row${f.saving ? " saving" : ""}">
            <button class="check" role="checkbox" aria-checked="${paid.has(f.id)}" aria-label="${esc(f.name)} : ${f.saving ? "mise de côté" : "payée"}" data-action="paid" data-id="${esc(f.id)}"></button>
            <button class="line" data-action="edit-fixed" data-id="${esc(f.id)}"><span>${esc(f.name)}${f.saving ? `<small class="tag">Épargne${goalOf(f.goalId) ? `, ${esc(goalOf(f.goalId).name)}` : ""}</small>` : f.cat ? `<small>${CATS[f.cat]}</small>` : ""}</span><b>${money(f.amount)}</b></button>
            ${trash("del-fixed", f.id, f.name)}
          </li>`).join("")}</ul>
          <p class="note">${paidCount} sur ${fixed.length} ${done}. ${mixed ? "Coche une ligne quand elle est payée ou mise de côté." : "Coche une charge quand elle est réglée."}</p>`
    : `<p class="empty">Loyer, crédit, internet ou épargne du mois : ajoute la ligne une fois, elle revient chaque mois.</p>`}
      </section>

      <section>
        <div class="head"><h2>Dépenses</h2><button class="link" data-action="add-expense">Ajouter</button></div>
        ${expenses.length ? `
          ${catBars(expenses)}
          <ul class="rows">${expenses.map((e) => `
            <li class="row"><button class="line" data-action="edit-expense" data-id="${esc(e.id)}">
              <span>${esc(e.note || CATS[e.cat])}<small>${dayName(e.date)}${e.note ? `, ${CATS[e.cat].toLowerCase()}` : ""}</small></span><b>${money(e.amount)}</b>
            </button>${trash("del-expense", e.id, e.note || CATS[e.cat])}</li>`).join("")}</ul>`
    : `<p class="empty">Aucune dépense ce mois-ci. Note-les au fur et à mesure, avec leur catégorie.</p>`}
      </section>

      <section>
        <div class="head"><h2>Autres revenus</h2><button class="link" data-action="add-extra">Ajouter</button></div>
        ${extras.length ? `<ul class="rows">${extras.map((x) => `
          <li class="row"><button class="line" data-action="edit-extra" data-id="${esc(x.id)}"><span>${esc(x.name)}</span><b>${money(x.amount)}</b></button>${trash("del-extra", x.id, x.name)}</li>`).join("")}</ul>`
    : `<p class="empty">Prime, remboursement, travail en plus : ils s'ajoutent au salaire du mois.</p>`}
      </section>
    </div>
  </div>`;
}

// ---------- épargne ----------
function goalItem(g) {
  const balance = goalBalance(data, g);
  const pct = g.target > 0 ? Math.max(0, Math.min(100, Math.floor((balance / g.target) * 100))) : 0;
  const need = monthlyNeeded(data, g, thisMonth());
  let hint = `Il manque ${money(Math.max(0, g.target - balance))}`;
  if (balance >= g.target) hint = "Objectif atteint";
  else if (g.deadline && g.deadline < thisMonth()) hint = `Date dépassée, il manque ${money(g.target - balance)}`;
  else if (need) hint = `${money(need)} par mois jusqu'à ${monthName(g.deadline)}`;
  const lines = savingLines().filter((f) => f.goalId === g.id);
  return `<article class="goal">
    <button class="line" data-action="edit-goal" data-id="${esc(g.id)}"><span>${esc(g.name)}</span><b>${money(balance)}<small>sur ${money(g.target)}</small></b></button>
    <div class="bar" role="progressbar" aria-label="${esc(g.name)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><i style="width:${pct}%"></i></div>
    <p><span>${pct}\u00a0%</span><span>${hint}</span></p>
    ${lines.length ? `<p class="feed">Chaque mois : ${lines.map((f) => `${esc(f.name)} ${money(f.amount)}`).join(", ")}</p>` : ""}
  </article>`;
}

function savingsView() {
  const total = totalSavings(data);
  const entries = savingsEntries(data);
  const month = sum(entries.filter((x) => (x.month ?? monthOf(x.date)) === thisMonth()));
  const ticked = data.paid[thisMonth()] || [];
  const waiting = sum(fixedFor(data, thisMonth()).filter((f) => f.saving && !ticked.includes(f.id)));
  const order = (x) => x.date ?? `${x.month}-00`; // une ligne cochée n'a qu'un mois, pas de jour
  const moves = entries.sort((a, b) => order(b).localeCompare(order(a)) || String(b.id).localeCompare(String(a.id))).slice(0, 40);
  const goalName = (id) => goalOf(id)?.name ?? "Sans objectif";
  return `<header class="top"><h1>Épargne</h1></header>
  <div class="cols">
    <section class="total">
      <span>Mis de côté en tout</span>
      <b>${money(total)}</b>
      <p>${month ? `${month > 0 ? "+" : "−"}${money(Math.abs(month))} ce mois-ci` : "Rien de nouveau ce mois-ci"}</p>
      ${waiting ? `<p>Pas encore coché dans « Mois » : ${money(waiting)}</p>` : ""}
      <div class="duo"><button class="btn" data-action="deposit">Mettre de côté</button><button class="btn ghost" data-action="withdraw">Retirer</button></div>
    </section>
    <div>
      <section>
        <div class="head"><h2>Objectifs</h2><button class="link" data-action="new-goal">Nouvel objectif</button></div>
        ${data.goals.length ? data.goals.map(goalItem).join("")
    : `<p class="empty">Un voyage, une voiture, une réserve pour les imprévus : donne un montant à chaque projet.</p>`}
        <p class="free"><span>Sans objectif</span><b>${money(freeSavings(data))}</b></p>
        <button class="link" data-action="start">Indiquer l'épargne que j'avais déjà</button>
      </section>
      <section>
        <h2>Mouvements</h2>
        ${moves.length ? `<ul class="rows">${moves.map((x) => `
          <li class="row"><button class="line" data-action="${x.fixedId ? "edit-tick" : "edit-move"}" data-id="${esc(x.fixedId ?? x.id)}" ${x.fixedId ? `data-m="${x.month}"` : ""}>
            <span>${esc(goalName(x.goalId))}<small>${x.fixedId ? `${monthName(x.month)}, ${esc(x.name)}` : `${dayName(x.date)}${x.note ? `, ${esc(x.note)}` : ""}`}</small></span>
            <b class="${x.amount > 0 ? "in" : "out"}">${x.amount > 0 ? "+" : "−"}${money(Math.abs(x.amount))}</b>
          </button></li>`).join("")}</ul>`
    : `<p class="empty">Ce que tu mets de côté ou retires apparaît ici.</p>`}
      </section>
    </div>
  </div>`;
}

// ---------- historique ----------
function historyView() {
  const end = state.month > thisMonth() ? state.month : thisMonth();
  const list = Array.from({ length: 6 }, (_, i) => addMonths(end, i - 5)).map((m) => ({ m, s: summary(data, m) }));
  const height = (s) => s.fixed + s.spent + Math.max(0, s.saved) + Math.max(0, s.rest);
  const max = Math.max(1, ...list.map(({ s }) => height(s)));
  const seg = (kind, v) => (v > 0 ? `<i class="${kind}" style="height:${(v / max) * 100}%"></i>` : "");
  const used = list.filter(({ s }) => s.income || s.fixed || s.spent || s.saved).reverse();
  return `<header class="top"><h1>Historique</h1></header>
  <section>
    <div class="chart">${list.map(({ m, s }) => `
      <button class="col ${s.rest < 0 ? "over" : ""}" data-action="open-month" data-m="${m}" aria-label="Ouvrir ${monthName(m)}">
        <span class="bars">${seg("fixed", s.fixed)}${seg("spent", s.spent)}${seg("saved", s.saved)}${seg("rest", s.rest)}</span>
        <span>${monthName(m, { month: "short" })}</span>
      </button>`).join("")}</div>
    <p class="legend"><span><i class="fixed"></i>Charges fixes</span><span><i class="spent"></i>Dépenses</span><span><i class="saved"></i>Épargne</span><span><i class="rest"></i>Reste</span></p>
  </section>
  <section>
    ${used.length ? `<ul class="rows">${used.map(({ m, s }) => `
      <li class="row"><button class="line" data-action="open-month" data-m="${m}">
        <span>${cap(monthName(m))}<small>Dépensé ${money(Math.round((s.fixed + s.spent) * 100) / 100)}, ${s.saved < 0 ? `retiré ${money(-s.saved)}` : `épargné ${money(s.saved)}`}</small></span>
        <b class="${s.rest < 0 ? "out" : ""}">${s.rest < 0 ? "−" : ""}${money(Math.abs(s.rest))}<small>${s.rest < 0 ? "en trop" : "de reste"}</small></b>
      </button></li>`).join("")}</ul>`
    : `<p class="empty">Les mois apparaissent ici dès que tu as ajouté ton salaire ou une dépense.</p>`}
  </section>`;
}

// ---------- réglages ----------
const SYNC = {
  ok: "Synchronisé avec ton compte.",
  pending: "Envoi en attente de la connexion internet.",
  denied: "Ce compte ne peut pas enregistrer en ligne : tes montants restent sur cet appareil.",
  error: "Synchronisation impossible pour le moment.",
};
const getApp = () => `<a class="btn" href="${APK_URL}">Télécharger l'application Android</a>`;

function settingsView() {
  const salary = salaryFor(data, thisMonth());
  return `<header class="top"><h1>Réglages</h1></header>
  <section>
    <h2>Compte</h2>
    <p class="who">${esc(user.email)}<br><span class="sync ${store.status}">${SYNC[store.status]}</span></p>
    <button class="btn ghost" data-action="logout">Se déconnecter</button>
  </section>
  <section>
    <h2>Salaire</h2>
    <p>${salary ? `${money(salary)} par mois` : "Pas encore indiqué"}</p>
    <button class="btn ghost" data-action="salary-now">Modifier mon salaire</button>
  </section>
  <section>
    <h2>Sauvegarde</h2>
    <p>Tu peux garder une copie de tes données dans un fichier, et la restaurer plus tard.</p>
    <div class="duo column"><button class="btn" data-action="export">Sauvegarder mes données</button><button class="btn ghost" data-action="import">Restaurer une sauvegarde</button></div>
    <input type="file" id="file" accept=".json,application/json" hidden>
  </section>
  ${inApp ? "" : `<section>
    <h2>Application Android</h2>
    <p>Télécharge le fichier sur ton téléphone puis ouvre-le pour l'installer. Connecte-toi avec le même compte.</p>
    ${getApp()}
  </section>
  <section>
    <h2>Sur l'écran d'accueil</h2>
    <p>Sans installer l'application : dans le navigateur, ouvre le menu puis « Ajouter à l'écran d'accueil ».</p>
  </section>`}
  <section><button class="link danger" data-action="erase">Tout effacer</button></section>`;
}

// ---------- connexion ----------
let creating = false; // première fois : on crée le compte au lieu de se connecter

function loginView() {
  return `<section class="login">
    <div class="stack ghost" aria-hidden="true">
      <div class="part fixed" style="--v:3"><span>Charges fixes</span></div>
      <div class="part spent" style="--v:2"><span>Dépenses</span></div>
      <div class="part saved" style="--v:2"><span>Épargne</span></div>
      <div class="part rest" style="--v:3"><span>Il te reste</span></div>
    </div>
    <h1>Mon salaire</h1>
    ${connectError ? `<p>Impossible de joindre le serveur. Vérifie ta connexion internet.</p><button class="btn" data-action="reload">Réessayer</button>` : `
    <p>${creating ? "Choisis le mot de passe de ton compte « Mon salaire » (6 caractères au minimum)." : "Connecte-toi à ton compte « Mon salaire »."}</p>
    ${oldCopies().length ? `<p class="note">« Mon salaire » a maintenant son propre compte, séparé de T3AZILA. Ce que tu as saisi sur cet appareil sera gardé.</p>` : ""}
    <form id="login" novalidate>
      <label class="field">Email<input name="email" type="email" autocomplete="username"></label>
      <label class="field">Mot de passe<input name="password" type="password" autocomplete="${creating ? "new-password" : "current-password"}"></label>
      ${creating ? `<label class="field">Le même mot de passe, encore<input name="confirm" type="password" autocomplete="new-password"></label>` : ""}
      <p class="err" role="alert"></p>
      <p class="info" role="status"></p>
      <button class="btn" type="submit">${creating ? "Créer mon compte" : "Se connecter"}</button>
      ${creating ? "" : `<button type="button" class="link" data-action="forgot">Mot de passe oublié ?</button>`}
      <button type="button" class="link" data-action="switch-login">${creating ? "J'ai déjà un compte" : "Première fois ? Créer mon compte"}</button>
    </form>`}
    ${inApp ? "" : `<p class="get"><a class="link" href="${APK_URL}">Télécharger l'application Android</a></p>`}
  </section>`;
}

const AUTH_ERRORS = {
  "auth/invalid-credential": "Email ou mot de passe incorrect.",
  "auth/invalid-login-credentials": "Email ou mot de passe incorrect.",
  "auth/wrong-password": "Email ou mot de passe incorrect.",
  "auth/user-not-found": "Email ou mot de passe incorrect.",
  "auth/invalid-email": "Cet email n'est pas valide.",
  "auth/user-disabled": "Ce compte est désactivé.",
  "auth/too-many-requests": "Trop d'essais. Attends quelques minutes puis réessaie.",
  "auth/network-request-failed": "Pas de connexion internet.",
  "auth/email-already-in-use": "Ce compte existe déjà : touche « J'ai déjà un compte ».",
  "auth/weak-password": "Choisis un mot de passe d'au moins 6 caractères.",
};
const authMessage = (error) => AUTH_ERRORS[error?.code] || (creating ? "La création du compte a échoué. Réessaie." : "La connexion a échoué. Réessaie.");

function switchLogin() {
  creating = !creating;
  const email = $("#login").elements.email.value;
  view.innerHTML = loginView();
  const { elements } = $("#login");
  elements.email.value = email;
  elements[email ? "password" : "email"].focus();
}

async function signIn(form) {
  const email = form.elements.email.value.trim();
  const password = form.elements.password.value;
  const button = $("[type=submit]", form);
  const label = button.textContent;
  $(".info", form).textContent = "";
  let problem = "";
  if (!email || !password) problem = "Écris ton email et ton mot de passe.";
  else if (creating && email.toLowerCase() !== OWNER) problem = "Cette application est personnelle : utilise ton adresse Gmail habituelle.";
  else if (creating && password.length < 6) problem = AUTH_ERRORS["auth/weak-password"];
  else if (creating && form.elements.confirm.value !== password) problem = "Les deux mots de passe sont différents.";
  $(".err", form).textContent = problem;
  if (problem) return;
  button.disabled = true;
  button.textContent = creating ? "Création…" : "Connexion…";
  try {
    await (creating ? account.signUp : account.signIn)(email, password);
    creating = false;
  } catch (error) {
    $(".err", form).textContent = authMessage(error);
    button.disabled = false;
    button.textContent = label;
  }
}

async function forgotPassword() {
  const form = $("#login");
  const email = form.elements.email.value.trim();
  $(".err", form).textContent = "";
  $(".info", form).textContent = "";
  if (!email) {
    $(".err", form).textContent = "Écris ton email ci-dessus, puis touche « Mot de passe oublié ».";
    form.elements.email.focus();
    return;
  }
  try {
    await account.resetPassword(email);
    $(".info", form).textContent = `Si un compte existe pour ${email}, un email vient de partir. Regarde aussi dans les spams.`;
  } catch (error) { $(".err", form).textContent = authMessage(error); }
}

function render() {
  const inside = Boolean(user && store?.loaded);
  $("#tabs").hidden = !inside;
  if (!inside) {
    $("#fab").hidden = true;
    if (user === null || connectError) {
      // ne pas redessiner un formulaire en cours de saisie
      if (view.dataset.tab !== "login") { view.dataset.tab = "login"; view.innerHTML = loginView(); }
    } else {
      view.dataset.tab = "wait";
      view.innerHTML = `<p class="wait">Chargement…</p>`;
    }
    return;
  }
  const a = document.activeElement;
  const keep = view.contains(a) && a.dataset.action
    ? `[data-action="${a.dataset.action}"]${a.dataset.id ? `[data-id="${CSS.escape(a.dataset.id)}"]` : ""}`
    : "";
  view.dataset.tab = state.tab;
  view.innerHTML = { mois: monthView, epargne: savingsView, historique: historyView, reglages: settingsView }[state.tab]();
  if (keep) $(keep, view)?.focus({ preventScroll: true });
  for (const b of document.querySelectorAll("#tabs button")) {
    if (b.dataset.tab === state.tab) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  }
  $("#fab").hidden = state.tab !== "mois" || !!$(".start", view);
}

// ---------- fiches de saisie ----------
const amountField = (value = "", label = "Montant (DH)", name = "amount") =>
  `<label class="field">${label}<input name="${name}" inputmode="decimal" autocomplete="off" value="${esc(String(value).replace(".", ","))}"></label>`;
const textField = (name, label, value = "", max = 80) =>
  `<label class="field">${label}<input name="${name}" type="text" autocomplete="off" maxlength="${max}" value="${esc(value)}"></label>`;
const dateField = (value) => `<label class="field">Date<input name="date" type="date" value="${esc(value)}"></label>`;
const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d);
const catChips = (selected) => Object.entries(CATS).map(([key, name]) =>
  `<label><input type="radio" name="cat" value="${key}" ${key === selected ? "checked" : ""}><span>${name}</span></label>`).join("");

// onOk renvoie un message d'erreur, ou rien quand tout est bon
function sheet({ title, body, ok = "Enregistrer", onOk, danger, onDanger, done, save = true, red = false }) {
  dialog.innerHTML = `<form novalidate>
    <h2>${title}</h2>
    ${body}
    <p class="err" role="alert"></p>
    <div class="duo"><button type="button" class="btn ghost" data-close>Annuler</button>${ok ? `<button type="submit" class="btn${red ? " red" : ""}">${ok}</button>` : ""}</div>
    ${danger ? `<button type="button" class="link danger" data-danger>${danger}</button>` : ""}
  </form>`;
  const form = $("form", dialog);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!onOk) return;
    const error = onOk(new FormData(form));
    if (error) { $(".err", form).textContent = error; return; }
    dialog.close();
    if (save) commit(typeof done === "function" ? done() : done);
  });
  $("[data-close]", form).addEventListener("click", () => dialog.close());
  const del = $("[data-danger]", form);
  del?.addEventListener("click", () => {
    if (!del.dataset.sure) { del.dataset.sure = "1"; del.textContent = "Appuie encore pour confirmer"; return; }
    onDanger();
    dialog.close();
    commit();
  });
  dialog.showModal();
  // ligne déjà enregistrée : pas de clavier d'office, il cacherait le bas de la fiche
  if (danger) { const heading = $("h2", form); heading.tabIndex = -1; heading.focus(); }
  else $("input, select", form)?.focus();
}

function salarySheet(month) {
  sheet({
    title: "Salaire",
    body: `${amountField(salaryFor(data, month) || "", "Salaire net par mois (DH)")}
      <fieldset class="choice"><legend>Ce montant vaut</legend>
        <label><input type="radio" name="scope" value="from" checked> à partir de ${monthName(month)}</label>
        <label><input type="radio" name="scope" value="one"> seulement pour ${monthName(month)}</label>
      </fieldset>`,
    done: "Salaire enregistré",
    onOk(f) {
      const amount = parseAmount(f.get("amount"), { zero: true });
      if (amount === null) return "Écris un montant, par exemple 8500.";
      if (f.get("scope") === "one") data.overrides[month] = amount;
      else setSalary(data, month, amount);
    },
  });
}

function expenseSheet(id) {
  const old = data.expenses.find((x) => x.id === id);
  sheet({
    title: old ? "Modifier la dépense" : "Nouvelle dépense",
    body: `${amountField(old?.amount)}
      <fieldset class="chips"><legend>Catégorie</legend>${catChips(old?.cat ?? "courses")}</fieldset>
      ${textField("note", "Note (facultatif)", old?.note, 120)}
      ${dateField(old?.date ?? (state.month === thisMonth() ? today() : `${state.month}-01`))}`,
    ok: old ? "Enregistrer" : "Ajouter",
    done: old ? "Dépense modifiée" : "Dépense ajoutée",
    onOk(f) {
      const amount = parseAmount(f.get("amount"));
      const date = f.get("date");
      if (amount === null) return "Écris un montant, par exemple 120 ou 45,50.";
      if (!isDate(date)) return "Choisis une date.";
      const entry = { date, amount, cat: f.get("cat"), note: f.get("note").trim() };
      const item = data.expenses.find((x) => x.id === id);
      if (item) Object.assign(item, entry);
      else data.expenses.push({ id: id ?? uid(), ...entry });
      state.month = monthOf(date);
    },
    danger: old && "Supprimer la dépense",
    onDanger() { data.expenses = data.expenses.filter((x) => x.id !== id); },
  });
}

function fixedSheet(id) {
  const old = data.fixed.find((x) => x.id === id);
  let message = "";
  sheet({
    title: old ? "Modifier la charge" : "Nouvelle charge fixe",
    body: `${textField("name", "Nom (loyer, crédit, internet)", old?.name)}
      ${amountField(old?.amount, "Montant par mois (DH)")}
      <fieldset class="choice"><legend>Type</legend>
        <label><input type="radio" name="kind" value="spend" ${old?.saving ? "" : "checked"}> Dépense</label>
        <label><input type="radio" name="kind" value="save" ${old?.saving ? "checked" : ""}> Épargne</label>
      </fieldset>
      <fieldset class="chips if-spend" ${old?.saving ? "hidden" : ""}><legend>Catégorie</legend>${catChips(old?.cat ?? "autre")}</fieldset>
      <div class="if-saving" ${old?.saving ? "" : "hidden"}>
        <label class="field">Pour quel objectif<select name="goal">${goalOptions(old?.goalId)}<option value="+">Nouvel objectif…</option></select></label>
        <div class="new-goal" hidden>
          ${textField("goalName", "Nom de l'objectif (voyage, voiture)")}
          ${amountField("", "Montant à atteindre (DH)", "goalTarget")}
        </div>
        <p class="note">Coche la ligne chaque mois quand l'argent est de côté : il s'ajoute alors à ton épargne.</p>
      </div>
      <p class="note">${old ? `Le changement vaut à partir de ${monthName(state.month)}, les mois d'avant ne bougent pas.` : `Elle sera comptée chaque mois à partir de ${monthName(state.month)}.`}</p>`,
    ok: old ? "Enregistrer" : "Ajouter",
    onOk(f) {
      const name = f.get("name").trim();
      const amount = parseAmount(f.get("amount"));
      if (!name) return "Donne un nom à cette charge.";
      if (amount === null) return "Écris un montant, par exemple 2500.";
      const saving = f.get("kind") === "save";
      let goalId = saving ? f.get("goal") || "" : "";
      if (goalId === "+") {
        const goalName = f.get("goalName").trim();
        const target = parseAmount(f.get("goalTarget"));
        if (!goalName) return "Donne un nom à l'objectif.";
        if (target === null) return "Écris le montant à atteindre pour l'objectif.";
        goalId = uid();
        data.goals.push({ id: goalId, name: goalName, target, deadline: "", initial: 0 });
      }
      const changes = { name, amount, cat: f.get("cat"), saving, goalId };
      let line = id;
      if (data.fixed.some((x) => x.id === id)) line = editFixed(data, id, state.month, changes, uid());
      else {
        line = uid();
        data.fixed.push(fixedLine({ id: line, ...changes, from: state.month, to: null }));
      }
      if (saving) {
        const where = goalOf(goalId)?.name;
        if ((data.paid[state.month] || []).includes(line)) message = where ? `Comptée dans « ${where} »` : "Comptée dans ton épargne";
        else message = where ? `Coche-la : l'argent ira dans « ${where} »` : "Coche-la quand l'argent est de côté";
      }
    },
    done: () => message,
    danger: old && (old.from < state.month ? `Supprimer à partir de ${monthName(state.month)}` : "Supprimer la charge"),
    onDanger() { if (data.fixed.some((x) => x.id === id)) stopFixed(data, id, state.month); },
  });
  const extra = $(".if-saving", dialog);
  const fresh = $(".new-goal", dialog);
  $("form", dialog).addEventListener("change", (event) => {
    if (event.target.name === "kind") {
      extra.hidden = event.target.value !== "save";
      $(".if-spend", dialog).hidden = !extra.hidden;
    }
    if (event.target.name === "goal") fresh.hidden = event.target.value !== "+";
  });
}

// confirmations des poubelles de la liste
function removeSheet(title, body, done, remove) {
  sheet({ title, body, ok: "Supprimer", red: true, done, onOk() { remove(); } });
}
function removeExpense(id) {
  const x = data.expenses.find((e) => e.id === id);
  if (!x) return;
  removeSheet("Supprimer la dépense ?", `<p><strong>${money(x.amount)}</strong>, ${esc(x.note || CATS[x.cat])}, ${dayName(x.date)}</p>`,
    "Dépense supprimée", () => { data.expenses = data.expenses.filter((e) => e.id !== id); });
}
function removeExtra(id) {
  const x = data.extras.find((e) => e.id === id);
  if (!x) return;
  removeSheet("Supprimer le revenu ?", `<p><strong>${money(x.amount)}</strong>, ${esc(x.name)}</p>`,
    "Revenu supprimé", () => { data.extras = data.extras.filter((e) => e.id !== id); });
}
function removeFixed(id) {
  const f = data.fixed.find((x) => x.id === id);
  if (!f) return;
  const month = state.month;
  const ticked = f.saving && (data.paid[month] || []).includes(id);
  removeSheet("Supprimer la charge ?", `<p><strong>${money(f.amount)}</strong> par mois, ${esc(f.name)}</p>
      ${f.from < month ? `<p class="note">Elle disparaît à partir de ${monthName(month)}. Les mois d'avant la gardent.</p>` : ""}
      ${ticked ? `<p class="note">Le montant coché pour ${monthName(month)} sort aussi de ton épargne.</p>` : ""}`,
    "Charge supprimée", () => { if (data.fixed.some((x) => x.id === id)) stopFixed(data, id, month); });
}

function extraSheet(id) {
  const old = data.extras.find((x) => x.id === id);
  sheet({
    title: old ? "Modifier le revenu" : "Autre revenu",
    body: `${textField("name", "Nom (prime, remboursement)", old?.name)}${amountField(old?.amount)}`,
    ok: old ? "Enregistrer" : "Ajouter",
    onOk(f) {
      const name = f.get("name").trim() || "Autre revenu";
      const amount = parseAmount(f.get("amount"));
      if (amount === null) return "Écris un montant, par exemple 1000.";
      const item = data.extras.find((x) => x.id === id);
      if (item) Object.assign(item, { name, amount });
      else data.extras.push({ id: id ?? uid(), month: old?.month ?? state.month, name, amount });
    },
    danger: old && "Supprimer le revenu",
    onDanger() { data.extras = data.extras.filter((x) => x.id !== id); },
  });
}

function moveSheet(sign) {
  sheet({
    title: sign > 0 ? "Mettre de côté" : "Retirer de l'épargne",
    body: `${amountField()}
      <label class="field">${sign > 0 ? "Pour" : "Depuis"}<select name="goal">${goalOptions()}</select></label>
      ${textField("note", "Note (facultatif)", "", 120)}
      ${dateField(today())}`,
    ok: sign > 0 ? "Mettre de côté" : "Retirer",
    done: sign > 0 ? "Montant mis de côté" : "Montant retiré",
    onOk(f) {
      const amount = parseAmount(f.get("amount"));
      const date = f.get("date");
      const goalId = f.get("goal");
      if (amount === null) return "Écris un montant, par exemple 500.";
      if (!isDate(date)) return "Choisis une date.";
      if (sign < 0) {
        const goal = data.goals.find((g) => g.id === goalId);
        const available = goal ? goalBalance(data, goal) : freeSavings(data);
        if (amount > available) return `Il n'y a que ${money(available)} à cet endroit.`;
      }
      data.moves.push({ id: uid(), date, goalId, amount: sign * amount, note: f.get("note").trim() });
    },
  });
}

function moveInfoSheet(id) {
  const x = data.moves.find((m) => m.id === id);
  sheet({
    title: x.amount > 0 ? "Mis de côté" : "Retrait",
    body: `<p><strong>${money(Math.abs(x.amount))}</strong> le ${dayName(x.date)}</p>`,
    ok: null,
    danger: "Supprimer ce mouvement",
    onDanger() { data.moves = data.moves.filter((m) => m.id !== id); },
  });
}

// un mois coché d'une ligne « épargne »
function tickSheet(id, month) {
  const f = data.fixed.find((x) => x.id === id);
  sheet({
    title: "Mis de côté",
    body: `<p><strong>${money(f.amount)}</strong> en ${monthName(month)}, avec la ligne « ${esc(f.name)} »</p>`,
    ok: null,
    danger: "Décocher cette ligne",
    onDanger() { data.paid[month] = (data.paid[month] || []).filter((x) => x !== id); },
  });
}

function goalSheet(id) {
  const old = data.goals.find((x) => x.id === id);
  const month = planMonth();
  const lines = savingLines();
  const elsewhere = (f) => (f.goalId !== old?.id && goalOf(f.goalId) ? ` (aujourd'hui pour ${esc(goalOf(f.goalId).name)})` : "");
  sheet({
    title: old ? "Modifier l'objectif" : "Nouvel objectif",
    body: `${textField("name", "Nom du projet", old?.name)}
      ${amountField(old?.target, "Montant à atteindre (DH)", "target")}
      <label class="field">Pour quand (facultatif)<input name="deadline" type="month" value="${esc(old?.deadline ?? "")}" placeholder="2027-06"></label>
      ${amountField(old ? old.initial : "", "Déjà de côté pour ce projet (DH)", "initial")}
      ${lines.length ? `<fieldset class="choice"><legend>Charges d'épargne affectées à cet objectif</legend>${lines.map((f) =>
    `<label><input type="checkbox" name="line" value="${esc(f.id)}" ${old && f.goalId === old.id ? "checked" : ""}><span>${esc(f.name)}, ${money(f.amount)} par mois${elsewhere(f)}</span></label>`).join("")}
        <p class="note">Les montants cochés à partir de ${monthName(month)} vont dans cet objectif.</p></fieldset>`
    : `<p class="note">Tu peux aussi l'alimenter chaque mois avec une charge fixe de type « Épargne ».</p>`}`,
    ok: old ? "Enregistrer" : "Créer",
    onOk(f) {
      const name = f.get("name").trim();
      const target = parseAmount(f.get("target"));
      const deadline = f.get("deadline").trim();
      const initial = f.get("initial").trim() ? parseAmount(f.get("initial"), { zero: true }) : 0;
      if (!name) return "Donne un nom au projet.";
      if (target === null) return "Écris le montant à atteindre.";
      if (deadline && !/^\d{4}-(0[1-9]|1[0-2])$/.test(deadline)) return "Écris le mois comme ceci : 2027-06.";
      if (initial === null) return "Le montant déjà de côté n'est pas valide.";
      const item = data.goals.find((x) => x.id === id);
      const goalId = id ?? uid();
      if (item) Object.assign(item, { name, target, deadline, initial });
      else data.goals.push({ id: goalId, name, target, deadline, initial });
      const chosen = new Set(f.getAll("line"));
      // seules les lignes proposées dans la fiche changent d'objectif
      for (const line of savingLines().filter((x) => lines.some((y) => y.id === x.id))) {
        if (chosen.has(line.id) !== (line.goalId === goalId)) {
          editFixed(data, line.id, month, { goalId: chosen.has(line.id) ? goalId : "" }, uid());
        }
      }
    },
    danger: old && "Supprimer l'objectif (l'argent reste dans ton épargne)",
    onDanger() { if (data.goals.some((x) => x.id === id)) removeGoal(data, id); },
  });
}

function startSheet() {
  sheet({
    title: "Épargne déjà de côté",
    body: `${amountField(data.start || "", "Montant sans objectif, d'avant l'application (DH)")}
      <p class="note">Ce montant compte dans ton épargne, pas dans les dépenses du mois.</p>`,
    onOk(f) {
      const amount = parseAmount(f.get("amount"), { zero: true });
      if (amount === null) return "Écris un montant, par exemple 10000.";
      data.start = amount;
    },
  });
}

function eraseSheet() {
  sheet({
    title: "Tout effacer",
    body: "<p>Salaire, charges, dépenses et épargne de ton compte seront supprimés, sur tous tes appareils. Fais d'abord une sauvegarde si tu veux les garder.</p>",
    ok: null,
    danger: "Effacer toutes mes données",
    onDanger() { data = emptyData(); state.month = thisMonth(); },
  });
}

function logoutSheet() {
  sheet({
    title: "Se déconnecter",
    body: store.status === "ok" ? "<p>Tes données restent dans ton compte.</p>"
      : "<p>Tes derniers changements ne sont pas encore synchronisés. Ils restent sur cet appareil et seront envoyés à ta prochaine connexion.</p>",
    ok: "Se déconnecter",
    save: false,
    onOk() { account.signOut(); },
  });
}

function exportData() {
  const name = `mon-salaire-${today()}.json`;
  const text = JSON.stringify(data, null, 2);
  if (window.AndroidApp) { window.AndroidApp.save(name, text); return; } // l'application Android demande où ranger le fichier
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  toast("Sauvegarde dans les téléchargements");
}

async function importData(file) {
  let next;
  try {
    if (file.size > 5_000_000) throw new Error("trop gros");
    next = normalize(JSON.parse(await file.text()));
  } catch { toast("Ce fichier n'est pas une sauvegarde de cette application."); return; }
  sheet({
    title: "Restaurer la sauvegarde",
    body: `<p>Elle contient ${next.expenses.length} dépenses, ${next.fixed.length} charges fixes et ${next.goals.length} objectifs. Elle remplacera les données de ton compte.</p>`,
    ok: "Remplacer",
    done: "Sauvegarde restaurée",
    onOk() { data = next; },
  });
}

// ---------- actions ----------
const actions = {
  tab: (el) => { state.tab = el.dataset.tab; render(); window.scrollTo(0, 0); },
  prev: () => { state.month = addMonths(state.month, -1); render(); },
  next: () => { state.month = addMonths(state.month, 1); render(); },
  now: () => { state.month = thisMonth(); render(); },
  "open-month": (el) => { state.month = el.dataset.m; state.tab = "mois"; render(); window.scrollTo(0, 0); },
  salary: () => salarySheet(state.month),
  "salary-now": () => salarySheet(thisMonth()),
  "add-expense": () => expenseSheet(),
  "edit-expense": (el) => expenseSheet(el.dataset.id),
  "add-fixed": () => fixedSheet(),
  "edit-fixed": (el) => fixedSheet(el.dataset.id),
  "del-fixed": (el) => removeFixed(el.dataset.id),
  "del-expense": (el) => removeExpense(el.dataset.id),
  "del-extra": (el) => removeExtra(el.dataset.id),
  paid: (el) => {
    const { id } = el.dataset;
    const list = new Set(data.paid[state.month] || []);
    const ticked = !list.delete(id);
    if (ticked) list.add(id);
    data.paid[state.month] = [...list];
    const saving = data.fixed.find((f) => f.id === id)?.saving;
    commit(saving ? (ticked ? "Ajouté à ton épargne" : "Retiré de ton épargne") : "");
  },
  "add-extra": () => extraSheet(),
  "edit-extra": (el) => extraSheet(el.dataset.id),
  deposit: () => moveSheet(1),
  withdraw: () => moveSheet(-1),
  "edit-move": (el) => moveInfoSheet(el.dataset.id),
  "edit-tick": (el) => tickSheet(el.dataset.id, el.dataset.m),
  "new-goal": () => goalSheet(),
  "edit-goal": (el) => goalSheet(el.dataset.id),
  start: startSheet,
  export: exportData,
  logout: logoutSheet,
  forgot: forgotPassword,
  "switch-login": switchLogin,
  reload: () => location.reload(),
  import: () => $("#file").click(),
  erase: eraseSheet,
};

document.addEventListener("click", (event) => {
  const el = event.target.closest("[data-action]");
  if (el) actions[el.dataset.action]?.(el);
});
document.addEventListener("change", (event) => {
  if (event.target.id !== "file") return;
  const file = event.target.files[0];
  event.target.value = "";
  if (file) importData(file);
});
// toucher le fond ferme la fiche (mais pas une sélection de texte qui déborde)
let pressedOutside = false;
dialog.addEventListener("pointerdown", (event) => { pressedOutside = event.target === dialog; });
dialog.addEventListener("click", (event) => { if (event.target === dialog && pressedOutside) dialog.close(); });
document.addEventListener("submit", (event) => {
  if (event.target.id !== "login") return;
  event.preventDefault();
  signIn(event.target);
});
// deux onglets ouverts : on relit la copie écrite par l'autre
window.addEventListener("storage", (event) => {
  if (store && event.key === cacheKey(user.uid) && event.newValue && store.reload()) { data = store.data; render(); }
});
// retour du réseau ou dans l'application : on reprend la synchronisation
window.addEventListener("online", () => store?.retry());
document.addEventListener("visibilitychange", () => { if (!document.hidden) store?.retry(); });
// pas encore relié (coupure, serveur indisponible) : on réessaie tout seul, sans fermer l'application
setInterval(() => { if (store && !document.hidden && (!store.live || store.status !== "ok")) store.retry(); }, 15000);
// bouton « retour » de l'application Android
window.gsBack = () => {
  if (dialog.open) { dialog.close(); return true; }
  if (store && state.tab !== "mois") { state.tab = "mois"; render(); return true; }
  return false;
};

if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
render();
connect().then((connected) => {
  account = connected;
  account.onUser(userChanged);
}).catch(() => { connectError = true; render(); });
