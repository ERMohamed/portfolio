// Calendrier des matchs : mercredi 20h et samedi 20h (heure du Maroc).
// Le vote de chaque match ouvre 46 h avant : lundi 22h pour mercredi, jeudi 22h pour samedi.
// Fichier partagé par le site et par la tâche GitHub (tools/admin-job).
export const SLOTS = [
  { day: 3, hour: 20, openBefore: 46 }, // mercredi
  { day: 6, hour: 20, openBefore: 46 }, // samedi
];
export const MAX_PLAYERS = 10;
export const MATCH_MS = 3600e3; // durée d'un match : ensuite ses inscrits peuvent de nouveau être notés
export const MOTM_MS = 48 * 3600e3; // vote « homme du match » : ouvert jusqu'à 48 h après le coup d'envoi
export const kickoffOf = (date) => Date.parse(`${date}T00:00:00Z`) + 20 * 3600e3; // 20h au Maroc (= GMT)
const H = 3600e3, DAY = 24 * H;

// Depuis le 20 septembre 2026, le Maroc est à l'heure GMT toute l'année : l'heure au Maroc est l'heure UTC.
// On n'utilise pas le fuseau du téléphone : un appareil pas à jour croit encore à GMT+1 et ouvrirait
// le vote une heure trop tôt.
export const wallNow = (now = new Date()) => now.getTime();

export function slotsAround(wall, back, ahead) {
  const out = [];
  const day0 = Math.floor(wall / DAY) * DAY;
  for (let i = -back; i <= ahead; i++) {
    const d = day0 + i * DAY;
    const s = SLOTS.find((x) => x.day === new Date(d).getUTCDay());
    if (s) out.push({ date: new Date(d).toISOString().slice(0, 10), kickoff: d + s.hour * H, open: d + (s.hour - s.openBefore) * H });
  }
  return out;
}

// Le prochain match à jouer, et ceux qui viennent d'être joués
export const nextSlot = (wall) => slotsAround(wall, 0, 8).find((s) => s.kickoff > wall);
export const pastSlots = (wall, days = 4) => slotsAround(wall, days, 0).filter((s) => s.kickoff <= wall);

// Prochain moment où l'écran change : ouverture du vote, coup d'envoi ou fin du match
export const nextChange = (wall) => {
  const s = nextSlot(wall);
  const ends = pastSlots(wall, 1).map((p) => p.kickoff + MATCH_MS).filter((end) => end > wall);
  return Math.min(wall < s.open ? s.open : s.kickoff, ...ends);
};
