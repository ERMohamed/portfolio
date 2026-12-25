// Deux implémentations de la même interface :
//  - Firebase (comptes + base partagée) quand config.js est rempli
//  - Démo (localStorage) sinon
import { firebaseConfig } from "./config.js";

export const DEMO = !firebaseConfig || !firebaseConfig.apiKey;
const V = "10.12.2";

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
    saveKits: (uid, kits) => F.setDoc(F.doc(db, "users", uid), { kits }, { merge: true }),
    savePhoto: (uid, photo) => F.setDoc(F.doc(db, "users", uid), { photo }, { merge: true }),
    // vote « homme du match » : rangé dans la fiche du votant, qu'il est le seul (avec l'admin) à pouvoir écrire
    saveMotmVote: (uid, matchId, pick) => F.setDoc(F.doc(db, "users", uid), { motmVotes: { [matchId]: pick } }, { merge: true }),
    saveEmail: (uid, email) => F.setDoc(F.doc(db, "emails", uid), { email }),
    watchEmails: (cb, onErr) => watch("emails", cb, onErr),
    watchUsers: (cb, onErr) => watch("users", cb, onErr),
    watchRatings: (cb, onErr) => watch("ratings", cb, onErr),
    watchMatches: (cb, onErr) => watch("matches", cb, onErr),
    saveRating: (rater, target, notes) =>
      F.setDoc(F.doc(db, "ratings", `${rater}_${target}`), { rater, target, ...notes, updatedAt: Date.now() }),
    saveMatch: (match) => F.addDoc(F.collection(db, "matches"), match),
    saveMatchAs: (id, match) => F.setDoc(F.doc(db, "matches", id), match),
    // crée le match seulement s'il n'existe pas encore (plusieurs applis peuvent essayer en même temps)
    createMatchIfAbsent: (id, match) => F.runTransaction(db, async (tx) => {
      const ref = F.doc(db, "matches", id);
      if (!(await tx.get(ref)).exists()) tx.set(ref, match);
    }),
    // Vote « je joue » : l'heure est celle du serveur, elle fixe l'ordre d'arrivée.
    // Les votes arrivent en direct ; pending = le mien, pas encore confirmé par le serveur (rang pas sûr).
    watchVotes: (date, cb, onErr) =>
      F.onSnapshot(F.query(F.collection(db, "votes"), F.where("match", "==", date)), { includeMetadataChanges: true }, (s) =>
        cb(s.docs.map((d) => { const v = d.data({ serverTimestamps: "estimate" }); return { id: d.id, uid: v.uid, at: v.at?.toMillis?.() ?? Date.now(), pending: d.metadata.hasPendingWrites }; })), onErr),
    // au retour dans l'appli (téléphone), on rouvre la connexion pour recevoir tout de suite les votes manqués
    async refresh() { await F.disableNetwork(db); await F.enableNetwork(db); },
    // votes d'un match passé, lus une seule fois (pour récupérer un match non enregistré)
    async getVotes(date) {
      const s = await F.getDocs(F.query(F.collection(db, "votes"), F.where("match", "==", date)));
      return s.docs.map((d) => ({ id: d.id, uid: d.data().uid, at: d.data().at?.toMillis?.() ?? 0 }));
    },
    vote: (date, uid) => F.setDoc(F.doc(db, "votes", `${date}_${uid}`), { match: date, uid, at: F.serverTimestamp() }),
    unvote: (date, uid) => F.deleteDoc(F.doc(db, "votes", `${date}_${uid}`)),
    deleteMatch: (id) => F.deleteDoc(F.doc(db, "matches", id)),
    updateMatch: (id, data) => F.updateDoc(F.doc(db, "matches", id), data),
    watchBanned: (cb, onErr) => watch("banned", cb, onErr),
    // Demande de nouveau mot de passe : appliquée par la tâche GitHub (tools/admin-job)
    requestPassword: (uid, password) => F.setDoc(F.doc(db, "pwRequests", uid), { password, at: Date.now() }),
    watchPwRequests: (cb, onErr) => watch("pwRequests", cb, onErr),
    // Retire un joueur : sa fiche, son email, toutes ses notes (données et reçues), et bloque son compte
    async deletePlayer(uid, ratingIds) {
      const batch = F.writeBatch(db);
      batch.set(F.doc(db, "banned", uid), { at: Date.now() });
      batch.delete(F.doc(db, "users", uid));
      batch.delete(F.doc(db, "emails", uid));
      ratingIds.slice(0, 450).forEach((id) => batch.delete(F.doc(db, "ratings", id)));
      await batch.commit();
    },
  };
}

function demoBackend() {
  const KEY = "foot-demo";
  const load = () => JSON.parse(localStorage.getItem(KEY) || '{"accounts":[],"ratings":[],"matches":[],"session":null}');
  const subs = { auth: [], users: [], ratings: [], matches: [], votes: [] };
  const values = () => {
    const d = load();
    const acc = d.accounts.find((a) => a.uid === d.session);
    return {
      auth: acc ? { uid: acc.uid, email: acc.email } : null,
      users: d.accounts.map((a) => ({ id: a.uid, name: a.name, createdAt: a.createdAt, kits: a.kits || [], motmVotes: a.motmVotes || {}, photo: a.photo || "" })),
      ratings: d.ratings,
      matches: d.matches,
      votes: d.votes || [],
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
    async resetPassword() { throw { code: "demo/no-reset" }; },
    async saveName(uid, name) { save((d) => { d.accounts.find((a) => a.uid === uid).name = name; }); },
    async saveKits(uid, kits) { save((d) => { d.accounts.find((a) => a.uid === uid).kits = kits; }); },
    async savePhoto(uid, photo) { save((d) => { d.accounts.find((a) => a.uid === uid).photo = photo; }); },
    async saveMotmVote(uid, matchId, pick) { save((d) => { const a = d.accounts.find((x) => x.uid === uid); a.motmVotes = { ...a.motmVotes, [matchId]: pick }; }); },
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
    async createMatchIfAbsent(mid, match) { save((d) => { if (!d.matches.some((m) => m.id === mid)) d.matches.push({ id: mid, ...match }); }); },
    async saveMatchAs(mid, match) { save((d) => { d.matches = d.matches.filter((m) => m.id !== mid); d.matches.push({ id: mid, ...match }); }); },
    watchVotes: (date, cb) => sub("votes")((all) => cb(all.filter((v) => v.match === date))),
    async getVotes(date) { return (load().votes || []).filter((v) => v.match === date); },
    async refresh() { emit(); },
    async vote(date, uid) { save((d) => { d.votes = (d.votes || []).filter((v) => v.id !== `${date}_${uid}`); d.votes.push({ id: `${date}_${uid}`, match: date, uid, at: Date.now() }); }); },
    async unvote(date, uid) { save((d) => { d.votes = (d.votes || []).filter((v) => v.id !== `${date}_${uid}`); }); },
    async deleteMatch(mid) { save((d) => { d.matches = d.matches.filter((m) => m.id !== mid); }); },
    async updateMatch(mid, data) { save((d) => { Object.assign(d.matches.find((m) => m.id === mid), data); }); },
    watchBanned: (cb) => { cb([]); return () => {}; },
    async requestPassword(uid, password) { save((d) => { d.accounts.find((a) => a.uid === uid).password = password; }); },
    watchPwRequests: (cb) => { cb([]); return () => {}; },
    async deletePlayer(uid) {
      save((d) => {
        d.accounts = d.accounts.filter((a) => a.uid !== uid);
        d.ratings = d.ratings.filter((r) => r.rater !== uid && r.target !== uid);
      });
    },
    firstUid: () => load().accounts[0]?.uid,
  };
}

export const getBackend = () => (DEMO ? Promise.resolve(demoBackend()) : firebaseBackend());
