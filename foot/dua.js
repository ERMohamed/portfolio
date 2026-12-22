// Une invocation (دعاء) tirée du Coran, affichée sur l'écran de connexion.
// Le texte vient de l'API publique api.alquran.cloud ; si elle ne répond pas, on affiche une des trois ci-dessous.
const REFS = ["2:201", "2:250", "3:8", "3:16", "3:53", "3:147", "3:193", "7:23", "7:126", "10:85", "14:40", "14:41",
  "18:10", "20:25", "20:26", "21:87", "21:89", "23:29", "23:97", "23:109", "23:118", "25:65", "25:74", "26:83",
  "27:19", "28:16", "28:24", "40:7", "59:10", "60:4", "66:8", "71:28"];

const LOCAL = [
  { text: "رَبَّنَا آتِنَا فِي الدُّنْيَا حَسَنَةً وَفِي الْآخِرَةِ حَسَنَةً وَقِنَا عَذَابَ النَّارِ", ref: "سورة البقرة · 201" },
  { text: "رَبِّ اشْرَحْ لِي صَدْرِي وَيَسِّرْ لِي أَمْرِي", ref: "سورة طه · 25-26" },
  { text: "رَبِّ زِدْنِي عِلْمًا", ref: "سورة طه · 114" },
];

const pick = (list) => list[Math.floor(Math.random() * list.length)];

export async function loadDua() {
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 4000);
    const res = await fetch(`https://api.alquran.cloud/v1/ayah/${pick(REFS)}/quran-uthmani`, { signal: ctl.signal });
    clearTimeout(timer);
    const { data } = await res.json();
    if (!res.ok || !data?.text) throw new Error("réponse vide");
    return { text: data.text, ref: `${data.surah.name} · ${data.numberInSurah}` };
  } catch {
    return pick(LOCAL);
  }
}
