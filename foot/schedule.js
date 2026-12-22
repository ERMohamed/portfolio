// Calendrier des matchs : mercredi 20h et samedi 20h (heure du Maroc).
// Le vote de chaque match ouvre 46 h avant : lundi 22h pour mercredi, jeudi 22h pour samedi.
// Fichier partagé par le site et par la tâche GitHub (tools/admin-job).
export const TZ = "Africa/Casablanca";
export const SLOTS = [
  { day: 3, hour: 20, openBefore: 46 }, // mercredi
  { day: 6, hour: 20, openBefore: 46 }, // samedi
];
export const MAX_PLAYERS = 10;
const H = 3600e3, DAY = 24 * H;

// L'heure qu'il est au Maroc, exprimée en millisecondes « d'horloge murale »
export function wallNow(now = new Date()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(now).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute);
}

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
