// Répartition de 10 joueurs en 2 équipes de 5 de même niveau.
// On teste les 126 partages possibles et on garde celui où l'écart est le plus petit :
// d'abord l'écart de niveau global, puis l'écart poste par poste (gardien, défense, milieu, attaque).

export const CATS = ["gk", "def", "mid", "att"];

function cost(a, b) {
  let signed = 0, abs = 0;
  for (const c of CATS) {
    const d = a.reduce((s, p) => s + p[c], 0) - b.reduce((s, p) => s + p[c], 0);
    signed += d;
    abs += Math.abs(d);
  }
  return Math.abs(signed) * 2 + abs;
}

export function allSplits(players) {
  const n = players.length, half = n / 2, out = [];
  for (let mask = 0; mask < 1 << n; mask++) {
    if (!(mask & 1)) continue; // le joueur 0 toujours en équipe A : évite les doublons miroir
    let bits = 0;
    for (let i = 0; i < n; i++) if (mask & (1 << i)) bits++;
    if (bits !== half) continue;
    const a = [], b = [];
    players.forEach((p, i) => (mask & (1 << i) ? a : b).push(p));
    out.push({ a, b, cost: cost(a, b) });
  }
  return out.sort((x, y) => x.cost - y.cost);
}

// variant = 0 : le meilleur partage ; variant > 0 : un autre partage presque aussi équilibré
export function balance(players, variant = 0) {
  if (players.length !== 10) throw new Error("Il faut exactement 10 joueurs");
  const splits = allSplits(players);
  const good = splits.filter((s) => s.cost <= splits[0].cost + 4).slice(0, 8);
  const pick = good[variant % good.length];
  return Math.random() < 0.5 ? { a: pick.a, b: pick.b } : { a: pick.b, b: pick.a };
}

export const teamAvg = (team) =>
  team.reduce((s, p) => s + p.overall, 0) / (team.length || 1);
