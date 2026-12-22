// Tâche d'administration lancée par GitHub Actions (toutes les 5 minutes environ).
// Elle applique ce que l'admin a demandé dans l'application et que le site seul ne peut pas faire :
//  - changer le mot de passe d'un joueur (collection pwRequests)
//  - effacer le compte de connexion d'un joueur supprimé (collection banned)
import { initializeApp, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldValue } from "firebase-admin/firestore";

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
