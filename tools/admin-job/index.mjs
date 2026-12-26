// Tâche d'administration lancée par GitHub Actions (toutes les 5 minutes environ).
// Elle applique ce que l'admin a demandé dans l'application et que le site seul ne peut pas faire :
//  - changer le mot de passe d'un joueur (collection pwRequests)
//  - effacer le compte de connexion d'un joueur supprimé (collection banned)
//  - à l'heure du match, enregistrer dans l'historique les équipes issues du vote
import { initializeApp, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { wallNow, pastSlots, MAX_PLAYERS } from "../../foot/schedule.js";
import { computeStats, makeTeams, addKeeperOrder, freshRatings, RATINGS_SINCE } from "../../foot/balance.js";

const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
if (!raw) {
  console.log("Secret FIREBASE_SERVICE_ACCOUNT absent : rien à faire.");
  process.exit(0);
}
initializeApp({ credential: cert(JSON.parse(raw)) });
const auth = getAuth();
const db = getFirestore();

for (const doc of (await db.collection("pwRequests").get()).docs) {
  const { password, error } = doc.data();
  if (error || !password) continue; // demande déjà en échec : l'admin doit la refaire
  try {
    await auth.updateUser(doc.id, { password });
    await doc.ref.delete();
    console.log("Mot de passe changé pour le compte", doc.id);
  } catch (e) {
    // on ne garde jamais le mot de passe d'une demande en échec
    await doc.ref.set({ error: e.code || "erreur", at: Date.now() });
    console.log("Échec pour le compte", doc.id, e.code || e.message);
  }
}

for (const doc of (await db.collection("banned").get()).docs) {
  if (doc.data().done) continue;
  try {
    await auth.deleteUser(doc.id);
    console.log("Compte de connexion effacé :", doc.id);
  } catch (e) {
    if (e.code !== "auth/user-not-found") { console.log("Échec de suppression", doc.id, e.code || e.message); continue; }
  }
  await doc.ref.update({ done: true, doneAt: FieldValue.serverTimestamp() });
}

// Matchs dont l'heure est passée : on fige les équipes des 10 premiers inscrits dans l'historique
let data = null;
for (const slot of pastSlots(wallNow(), 4)) {
  const ref = db.collection("matches").doc(`vote-${slot.date}`);
  if ((await ref.get()).exists) continue;
  if (!data) {
    const all = async (name) => (await db.collection(name).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
    data = { users: (await all("users")).filter((u) => !u.pending), ratings: await all("ratings") };
  }
  const stats = computeStats(data.users, slot.kickoff < RATINGS_SINCE ? data.ratings : freshRatings(data.ratings));
  const votes = (await db.collection("votes").where("match", "==", slot.date).get()).docs
    .map((d) => ({ uid: d.data().uid, at: d.data().at?.toMillis?.() ?? 0 }))
    .filter((v) => stats.has(v.uid))
    .sort((a, b) => a.at - b.at || a.uid.localeCompare(b.uid))
    .slice(0, MAX_PLAYERS);
  if (votes.length < MAX_PLAYERS) { console.log("Match du", slot.date, ": moins de 10 inscrits, rien à enregistrer."); continue; }
  await ref.set({ date: slot.date, createdAt: Date.now(), auto: true, ...addKeeperOrder(makeTeams(votes.map((v) => v.uid), stats, 0, false)) });
  console.log("Match du", slot.date, "enregistré dans l'historique.");
}
