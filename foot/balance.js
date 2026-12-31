// Répartition des joueurs en 2 équipes (5 contre 5 quand ils sont 10), joueur par joueur et non au total :
// on les classe par note, puis le 1er et le 2e vont dans des équipes différentes, le 3e et le 4e aussi,
// et ainsi de suite. Aucune équipe ne réunit les forts et les faibles face à une équipe toute « moyenne ».
// Reste à choisir de quel côté va chacun : on garde le partage où l'écart est le plus petit
// (niveau global, puis poste par poste). Avec un nombre impair, le moins bien noté complète l'équipe A.

// Ce que les joueurs notent : 4 postes puis 3 qualités
export const POSITIONS = ["gk", "def", "mid", "att"];
export const SKILLS = ["sho", "pas", "spd"];
export const CATS = [...POSITIONS, ...SKILLS];

// Note donnée à une catégorie. La valeur à virgule est rangée dans x ; le champ principal garde
// un entier, le seul format accepté par les règles Firestore.
export const noteOf = (r, c) => r?.x?.[c] ?? r?.[c];

// Couleurs de tenue qu'un joueur peut cocher
export const KIT_COLORS = { white: "#F4F4F4", black: "#17181A", red: "#D93636", blue: "#2F6FE0", green: "#22B455", yellow: "#F2CF1D", orange: "#F28C28", grey: "#8C959C" };
// paires qu'on distingue mal sur le terrain
const ALIKE = ["white+grey", "red+orange", "yellow+orange"];
const alike = (a, b) => a === b || ALIKE.includes(`${a}+${b}`) || ALIKE.includes(`${b}+${a}`);

// Couleur de chaque équipe : celles que le plus de joueurs possèdent, différentes l'une de l'autre.
// Résultat identique sur tous les appareils ; null si personne dans l'équipe n'a une couleur utilisable.
export function teamColors(kitsA, kitsB) {
  const choices = [null, ...Object.keys(KIT_COLORS)];
  const owners = (team, c) => (c ? team.filter((kits) => kits.includes(c)).length : 0);
  let best = [null, null], top = -1;
  for (const a of choices) for (const b of choices) {
    if (a && b && alike(a, b)) continue;
    const na = owners(kitsA, a), nb = owners(kitsB, b);
    const score = (na + nb) * 100 + Math.min(na, nb);
    if (score > top) { top = score; best = [na ? a : null, nb ? b : null]; }
  }
  return best;
}

export function colorTeams(teams, stats) {
  const kits = (t) => t.players.map((p) => stats.get(p.uid)?.kits || []);
  const [a, b] = teamColors(kits(teams.teamA), kits(teams.teamB));
  return { ...teams, teamA: { ...teams.teamA, color: a }, teamB: { ...teams.teamB, color: b } };
}

function cost(a, b) {
  // moyennes par poste (et non sommes) : reste juste quand une équipe a un joueur de plus
  let signed = 0, abs = 0;
  for (const c of CATS) {
    const d = (a.reduce((s, p) => s + p[c], 0) / a.length - b.reduce((s, p) => s + p[c], 0) / b.length) * 5;
    signed += d;
    abs += Math.abs(d);
  }
  return Math.abs(signed) * 2 + abs;
}

// du meilleur au moins bon ; à note égale, le même ordre sur tous les appareils
export const ranking = (players) => [...players].sort((x, y) => y.overall - x.overall || (x.uid < y.uid ? -1 : 1));

export function allSplits(players) {
  const ranked = ranking(players), pairs = Math.floor(ranked.length / 2), odd = ranked.length % 2, out = [];
  // nombre pair : la 1re paire ne bouge pas, sinon chaque partage serait compté deux fois (A et B échangées)
  const first = odd ? 0 : 1;
  for (let mask = 0; mask < 1 << (pairs - first); mask++) {
    const a = [], b = [];
    for (let i = 0; i < pairs; i++) {
      const flip = i >= first && (mask >> (i - first)) & 1;
      a.push(ranked[2 * i + (flip ? 1 : 0)]);
      b.push(ranked[2 * i + (flip ? 0 : 1)]);
    }
    if (odd) a.push(ranked[ranked.length - 1]);
    out.push({ a, b, cost: cost(a, b) });
  }
  return out.sort((x, y) => x.cost - y.cost);
}

// variant = 0 : le meilleur partage ; variant > 0 : un autre partage presque aussi équilibré
// shuffle = false : résultat identique sur tous les appareils (utilisé pour le vote)
export function balance(players, variant = 0, shuffle = true) {
  if (players.length < 2 || players.length > 12) throw new Error("Il faut entre 2 et 12 joueurs");
  const splits = allSplits(players);
  // « autre répartition » : les partages presque aussi bons, et au moins trois quand il y en a
  const good = splits.slice(0, Math.max(3, splits.filter((s) => s.cost <= splits[0].cost + 4).length)).slice(0, 8);
  const pick = good[variant % good.length];
  return !shuffle || Math.random() < 0.5 ? { a: pick.a, b: pick.b } : { a: pick.b, b: pick.a };
}

export const teamAvg = (team) =>
  team.reduce((s, p) => s + p.overall, 0) / (team.length || 1);

export const DEFAULT_NOTE = 5; // niveau supposé d'un joueur que personne n'a encore noté

// Remise à zéro des notes (demande de l'admin, 26/12/2026) : une note enregistrée avant cette date
// ne compte plus. Rien n'est effacé dans la base : mettre 0 ici fait revenir les anciennes notes
// (sauf celles qui ont été refaites depuis).
export const RATINGS_SINCE = Date.UTC(2026, 11, 26, 23, 13);
export const freshRatings = (ratings) => ratings.filter((r) => (r.updatedAt || 0) >= RATINGS_SINCE);

// Moyennes par poste et note globale de chaque joueur, à partir de toutes les notes reçues
export function computeStats(users, ratings) {
  const map = new Map(users.map((u) => [u.id, { uid: u.id, name: u.name, kits: u.kits || [], count: 0, n: {}, ...Object.fromEntries(CATS.map((c) => [c, 0])) }]));
  for (const r of ratings) {
    const s = map.get(r.target);
    if (!s || r.rater === r.target) continue;
    s.count++;
    // une ancienne note peut ne pas avoir tir / passe / vitesse : on ne compte que ce qui a été noté
    for (const c of CATS) { const v = noteOf(r, c); if (typeof v === "number") { s[c] += v; s.n[c] = (s.n[c] || 0) + 1; } }
  }
  for (const s of map.values()) {
    if (s.count) {
      for (const c of CATS) s[c] = s.n[c] ? s[c] / s.n[c] : null;
      const rated = CATS.filter((c) => s[c] != null);
      s.overall = rated.reduce((t, c) => t + s[c], 0) / rated.length;
    } else {
      for (const c of CATS) s[c] = null;
      s.overall = null;
    }
    delete s.n;
  }
  return map;
}

// Deux équipes équilibrées pour une liste de 10 identifiants de joueurs, prêtes à être enregistrées
export function makeTeams(uids, stats, variant = 0, shuffle = true) {
  const players = uids.map((uid) => {
    const s = stats.get(uid);
    const p = { uid, name: s.name };
    for (const c of CATS) p[c] = s[c] ?? DEFAULT_NOTE;
    p.overall = s.overall ?? DEFAULT_NOTE;
    return p;
  });
  const { a, b } = balance(players, variant, shuffle);
  const pack = (t) => ({ players: [...t].sort((x, y) => y.overall - x.overall), avg: teamAvg(t) });
  return colorTeams({ teamA: pack(a), teamB: pack(b) }, stats);
}

// Ordre de passage au but, tiré au sort dans chaque équipe : tout le monde est gardien à son tour.
// Ajouté au moment où le match est enregistré.
export function addKeeperOrder(teams) {
  const shuffle = (list) => {
    const a = [...list];
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  };
  for (const t of [teams.teamA, teams.teamB]) t.gkOrder = shuffle(t.players.map((p) => p.uid));
  return teams;
}

// Placement des joueurs d'une équipe sur le terrain, d'après leurs meilleures notes par poste.
// Le gardien est le premier de l'ordre des gardiens s'il existe, sinon le meilleur en « gardien ».
// À 5 : 1 gardien, 2 défenseurs, 1 milieu, 1 attaquant.
export function lineup(team) {
  let rest = [...team.players];
  const take = (cat, n) => {
    const picked = [...rest].sort((a, b) => b[cat] - a[cat]).slice(0, n);
    rest = rest.filter((p) => !picked.includes(p));
    return picked;
  };
  const first = team.gkOrder && rest.find((p) => p.uid === team.gkOrder[0]);
  const gk = first ? (rest = rest.filter((p) => p !== first), [first]) : take("gk", 1);
  const k = rest.length;
  const att = take("att", k >= 1 ? 1 : 0);
  const def = take("def", k >= 4 ? 2 : k >= 2 ? 1 : 0);
  return { att, mid: rest, def, gk };
}
