// Calculs du budget, sans interface : utilisés par l'application et par les tests.

export const CATS = {
  courses: "Courses",
  resto: "Café et restaurant",
  transport: "Transport",
  maison: "Maison et factures",
  credit: "Crédit",
  abonnements: "Abonnements",
  sante: "Santé",
  enfants: "Enfants",
  famille: "Famille",
  loisirs: "Loisirs",
  achats: "Achats",
  autre: "Autre",
};

export const emptyData = () => ({
  v: 1,
  start: 0, // épargne déjà de côté avant l'application, sans objectif
  salaries: [], // { from: "2026-12", amount } : salaire à partir de ce mois
  overrides: {}, // { "2026-12": montant } : salaire d'un seul mois
  extras: [], // { id, month, name, amount }
  fixed: [], // lignes répétées chaque mois, voir fixedLine
  paid: {}, // { "2026-12": [id de ligne, ...] } : payées ou mises de côté
  expenses: [], // { id, date, amount, cat, note }
  goals: [], // { id, name, target, deadline, initial }
  moves: [], // { id, date, goalId, amount (+ mis de côté, - retiré), note }
});

export const round = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
export const sum = (list, f = (x) => x.amount) => round(list.reduce((t, x) => t + f(x), 0));
export const monthOf = (date) => date.slice(0, 7);

const index = (m) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1;
export function addMonths(m, n) {
  const t = index(m) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}
export const monthsBetween = (a, b) => index(b) - index(a);

export function salaryFor(d, m) {
  if (m in d.overrides) return d.overrides[m];
  let best = null;
  for (const s of d.salaries) if (s.from <= m && (!best || s.from > best.from)) best = s;
  return best ? best.amount : 0;
}
export const extrasFor = (d, m) => d.extras.filter((x) => x.month === m);
export const fixedFor = (d, m) => d.fixed.filter((f) => f.from <= m && (!f.to || m <= f.to));
export const expensesFor = (d, m) => d.expenses.filter((x) => monthOf(x.date) === m);
export const movesFor = (d, m) => d.moves.filter((x) => monthOf(x.date) === m);

// Une ligne fixe est une dépense (cat : sa catégorie, absente pour « Autre »), sauf avec saving :
// c'est alors de l'épargne (goalId : l'objectif, "" sans).
export const fixedLine = ({ id, name, amount, from, to, cat, saving, goalId }) =>
  ({ id, name, amount, from, to,
    ...(saving ? { saving: true, goalId: goalId || "" } : Object.hasOwn(CATS, cat) && cat !== "autre" ? { cat } : {}) });
// Chaque mois coché d'une ligne « épargne » compte dans l'épargne.
export const fixedSavings = (d) => Object.entries(d.paid).flatMap(([month, ids]) => fixedFor(d, month)
  .filter((f) => f.saving && ids.includes(f.id))
  .map((f) => ({ fixedId: f.id, month, goalId: f.goalId, amount: f.amount, name: f.name })));
export const savingsEntries = (d) => [...d.moves, ...fixedSavings(d)];

export function summary(d, m) {
  const salary = salaryFor(d, m);
  const extra = sum(extrasFor(d, m));
  const income = round(salary + extra);
  const lines = fixedFor(d, m);
  const fixed = sum(lines.filter((f) => !f.saving));
  const spent = sum(expensesFor(d, m));
  // les lignes « épargne » sont réservées sur le salaire du mois, cochées ou non (comme les charges)
  const saved = round(sum(movesFor(d, m)) + sum(lines.filter((f) => f.saving)));
  return { salary, extra, income, fixed, spent, saved, rest: round(income - fixed - spent - saved) };
}

export function setSalary(d, m, amount) {
  d.salaries = d.salaries.filter((s) => s.from !== m);
  d.salaries.push({ from: m, amount });
  delete d.overrides[m];
}

// Changer une ligne à partir d'un mois ne réécrit pas les mois d'avant.
// changes : { name, amount, cat, saving, goalId }
export function editFixed(d, id, m, changes, newId) {
  const at = d.fixed.findIndex((x) => x.id === id);
  const f = d.fixed[at];
  const next = fixedLine({ ...f, ...changes });
  if (f.from >= m || JSON.stringify(next) === JSON.stringify(fixedLine(f))) {
    d.fixed[at] = next;
    return f.id;
  }
  d.fixed.push({ ...next, id: newId, from: m });
  f.to = addMonths(m, -1);
  for (const month of Object.keys(d.paid)) {
    if (month >= m) d.paid[month] = d.paid[month].map((x) => (x === id ? newId : x));
  }
  return newId;
}
export function stopFixed(d, id, m) {
  const f = d.fixed.find((x) => x.id === id);
  if (f.from >= m) d.fixed = d.fixed.filter((x) => x.id !== id);
  else f.to = addMonths(m, -1);
}

export const goalBalance = (d, g) => round((g.initial || 0) + sum(savingsEntries(d).filter((x) => x.goalId === g.id)));
// « sans objectif » : aussi ce qui visait un objectif qui n'existe plus
export const freeSavings = (d) => round(d.start + sum(savingsEntries(d).filter((x) => !d.goals.some((g) => g.id === x.goalId))));
export const totalSavings = (d) => round(freeSavings(d) + sum(d.goals, (g) => goalBalance(d, g)));

// Supprimer un objectif garde l'argent : il devient de l'épargne sans objectif.
export function removeGoal(d, id) {
  const g = d.goals.find((x) => x.id === id);
  d.start = round(d.start + (g.initial || 0));
  for (const x of d.moves) if (x.goalId === id) x.goalId = "";
  for (const f of d.fixed) if (f.goalId === id) f.goalId = "";
  d.goals = d.goals.filter((x) => x.id !== id);
}

// Ce qu'il faut mettre de côté chaque mois pour tenir l'échéance (null s'il n'y en a pas).
export function monthlyNeeded(d, g, current) {
  const left = round(g.target - goalBalance(d, g));
  if (!g.deadline || left <= 0) return null;
  return Math.ceil(left / Math.max(1, monthsBetween(current, g.deadline) + 1));
}

// Une sauvegarde importée (ou les données enregistrées) repasse par ici : seuls les champs attendus restent.
export function normalize(raw) {
  if (!raw || typeof raw !== "object" || raw.v !== 1) throw new Error("format inconnu");
  const d = emptyData();
  const num = (v) => (Number.isFinite(Number(v)) ? round(Number(v)) : 0);
  const str = (v, n = 80) => String(v ?? "").slice(0, n);
  const month = (v) => (typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v) ? v : null);
  const date = (v) => (typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v) ? v : null);
  const list = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : []);
  d.start = num(raw.start);
  d.salaries = list(raw.salaries).filter((s) => month(s.from)).map((s) => ({ from: s.from, amount: num(s.amount) }));
  for (const [m, v] of Object.entries(raw.overrides || {})) if (month(m)) d.overrides[m] = num(v);
  d.extras = list(raw.extras).filter((x) => month(x.month))
    .map((x) => ({ id: str(x.id, 40), month: x.month, name: str(x.name), amount: num(x.amount) }));
  d.fixed = list(raw.fixed).filter((x) => month(x.from))
    .map((x) => fixedLine({ id: str(x.id, 40), name: str(x.name), amount: num(x.amount), from: x.from, to: month(x.to), cat: str(x.cat, 20), saving: x.saving === true, goalId: str(x.goalId, 40) }));
  for (const [m, v] of Object.entries(raw.paid || {})) if (month(m) && Array.isArray(v)) d.paid[m] = v.map((x) => str(x, 40));
  d.expenses = list(raw.expenses).filter((x) => date(x.date))
    .map((x) => ({ id: str(x.id, 40), date: x.date, amount: num(x.amount), cat: Object.hasOwn(CATS, x.cat) ? x.cat : "autre", note: str(x.note, 120) }));
  d.goals = list(raw.goals)
    .map((g) => ({ id: str(g.id, 40), name: str(g.name), target: num(g.target), deadline: month(g.deadline) || "", initial: num(g.initial) }));
  d.moves = list(raw.moves).filter((x) => date(x.date))
    .map((x) => ({ id: str(x.id, 40), date: x.date, goalId: str(x.goalId, 40), amount: num(x.amount), note: str(x.note, 120) }));
  return d;
}

// Deux versions qui ont évolué depuis `base` (la dernière connue du serveur) : ce que cet appareil
// a changé ou supprimé l'emporte, tout le reste vient du serveur. Les trois doivent être « normalisées ».
export function merge(base, local, remote) {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const pick = (b, l, r) => (same(l, b) ? r : l);
  const list = (name, key = "id") => {
    const [b, l, r] = [base, local, remote].map((d) => new Map(d[name].map((x) => [x[key], x])));
    return [...new Set([...r.keys(), ...l.keys()])].map((k) => pick(b.get(k), l.get(k), r.get(k))).filter((x) => x !== undefined);
  };
  const object = (name) => Object.fromEntries([...new Set([...Object.keys(remote[name]), ...Object.keys(local[name])])]
    .map((k) => [k, pick(base[name][k], local[name][k], remote[name][k])])
    .filter(([, v]) => v !== undefined));
  // les coches se fusionnent une par une : deux appareils peuvent cocher des lignes différentes du même mois
  const ticks = () => Object.fromEntries([...new Set([...Object.keys(remote.paid), ...Object.keys(local.paid)])]
    .map((m) => {
      const [b, l, r] = [base, local, remote].map((d) => new Set(d.paid[m]));
      return [m, [...new Set([...r, ...l])].filter((id) => (l.has(id) === b.has(id) ? r.has(id) : l.has(id)))];
    })
    .filter(([, ids]) => ids.length));
  return {
    v: 1,
    start: pick(base.start, local.start, remote.start),
    salaries: list("salaries", "from"),
    overrides: object("overrides"),
    extras: list("extras"),
    fixed: list("fixed"),
    paid: ticks(),
    expenses: list("expenses"),
    goals: list("goals"),
    moves: list("moves"),
  };
}
