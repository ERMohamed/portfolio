// Deux implémentations de la même interface :
//  - Firebase (comptes + base partagée) quand config.js est rempli
//  - Démo (localStorage) sinon
import { firebaseConfig } from "./config.js";

export const DEMO = !firebaseConfig || !firebaseConfig.apiKey;
const V = "10.12.2";

const ERRORS = {
  "auth/email-already-in-use": "Cet email a déjà un compte. Connecte-toi.",
  "auth/invalid-email": "Email invalide.",
  "auth/weak-password": "Mot de passe trop court (6 caractères minimum).",
  "auth/invalid-credential": "Email ou mot de passe incorrect.",
  "auth/wrong-password": "Email ou mot de passe incorrect.",
  "auth/user-not-found": "Aucun compte avec cet email.",
  "auth/too-many-requests": "Trop d'essais. Réessaie dans quelques minutes.",
  "auth/network-request-failed": "Pas de connexion internet.",
  "permission-denied": "Action non autorisée.",
};
export const errorText = (e) => ERRORS[e?.code] || e?.message || "Une erreur est survenue.";

async function firebaseBackend() {
  const [{ initializeApp }, A, F] = await Promise.all([
    import(`https://www.gstatic.com/firebasejs/${V}/firebase-app.js`),
    import(`https://www.gstatic.com/firebasejs/${V}/firebase-auth.js`),
    import(`https://www.gstatic.com/firebasejs/${V}/firebase-firestore.js`),
  ]);
  const app = initializeApp(firebaseConfig);
  const auth = A.getAuth(app);
  const db = F.getFirestore(app);
  const watch = (name, cb, onErr) =>
    F.onSnapshot(F.collection(db, name), (s) => cb(s.docs.map((d) => ({ id: d.id, ...d.data() }))), onErr);

  return {
    onAuth: (cb) => A.onAuthStateChanged(auth, (u) => cb(u ? { uid: u.uid, email: u.email } : null)),
    async register(name, email, password) {
      const { user } = await A.createUserWithEmailAndPassword(auth, email, password);
      await F.setDoc(F.doc(db, "users", user.uid), { name, createdAt: Date.now() });
    },
    login: (email, password) => A.signInWithEmailAndPassword(auth, email, password),
    logout: () => A.signOut(auth),
    resetPassword: (email) => A.sendPasswordResetEmail(auth, email),
    saveName: (uid, name) => F.setDoc(F.doc(db, "users", uid), { name }, { merge: true }),
    saveEmail: (uid, email) => F.setDoc(F.doc(db, "emails", uid), { email }),
    watchEmails: (cb, onErr) => watch("emails", cb, onErr),
    watchUsers: (cb, onErr) => watch("users", cb, onErr),
    watchRatings: (cb, onErr) => watch("ratings", cb, onErr),
    watchMatches: (cb, onErr) => watch("matches", cb, onErr),
    saveRating: (rater, target, notes) =>
      F.setDoc(F.doc(db, "ratings", `${rater}_${target}`), { rater, target, ...notes, updatedAt: Date.now() }),
    saveMatch: (match) => F.addDoc(F.collection(db, "matches"), match),
    deleteMatch: (id) => F.deleteDoc(F.doc(db, "matches", id)),
  };
}

function demoBackend() {
  const KEY = "foot-demo";
  const load = () => JSON.parse(localStorage.getItem(KEY) || '{"accounts":[],"ratings":[],"matches":[],"session":null}');
  const subs = { auth: [], users: [], ratings: [], matches: [] };
  const values = () => {
    const d = load();
    const acc = d.accounts.find((a) => a.uid === d.session);
    return {
      auth: acc ? { uid: acc.uid, email: acc.email } : null,
      users: d.accounts.map((a) => ({ id: a.uid, name: a.name, createdAt: a.createdAt })),
      ratings: d.ratings,
      matches: d.matches,
    };
  };
  const emit = () => { const v = values(); for (const k in subs) subs[k].forEach((cb) => cb(v[k])); };
  const save = (fn) => { const d = load(); fn(d); localStorage.setItem(KEY, JSON.stringify(d)); emit(); };
  const fail = (code) => { throw { code }; };
  const sub = (k) => (cb) => {
    subs[k].push(cb);
    cb(values()[k]);
    return () => { subs[k] = subs[k].filter((x) => x !== cb); };
  };
  const id = () => Math.random().toString(36).slice(2, 12);

  return {
    onAuth: sub("auth"),
    async register(name, email, password) {
      email = email.trim().toLowerCase();
      if (load().accounts.some((a) => a.email === email)) fail("auth/email-already-in-use");
      if (password.length < 6) fail("auth/weak-password");
      save((d) => { const uid = id(); d.accounts.push({ uid, name, email, password, createdAt: Date.now() }); d.session = uid; });
    },
    async login(email, password) {
      const acc = load().accounts.find((a) => a.email === email.trim().toLowerCase() && a.password === password);
      if (!acc) fail("auth/invalid-credential");
      save((d) => { d.session = acc.uid; });
    },
    async logout() { save((d) => { d.session = null; }); },
    async resetPassword() { throw { message: "Indisponible en mode démo." }; },
    async saveName(uid, name) { save((d) => { d.accounts.find((a) => a.uid === uid).name = name; }); },
    async saveEmail() {},
    watchEmails: (cb) => { cb(load().accounts.map((a) => ({ id: a.uid, email: a.email }))); return () => {}; },
    watchUsers: sub("users"),
    watchRatings: sub("ratings"),
    watchMatches: sub("matches"),
    async saveRating(rater, target, notes) {
      if (rater === target) fail("permission-denied");
      save((d) => {
        d.ratings = d.ratings.filter((r) => r.id !== `${rater}_${target}`);
        d.ratings.push({ id: `${rater}_${target}`, rater, target, ...notes, updatedAt: Date.now() });
      });
    },
    async saveMatch(match) { save((d) => { d.matches.push({ id: id(), ...match }); }); },
    async deleteMatch(mid) { save((d) => { d.matches = d.matches.filter((m) => m.id !== mid); }); },
    firstUid: () => load().accounts[0]?.uid,
  };
}

export const getBackend = () => (DEMO ? Promise.resolve(demoBackend()) : firebaseBackend());
