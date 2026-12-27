// Le compte et la base Firebase de « Mon salaire » : un projet à part, séparé de T3AZILA
// (configuration publique, pas un secret). La règle publiée (gs/firestore.rules) réserve
// le budget au compte du propriétaire.
const CDN = "https://www.gstatic.com/firebasejs/10.12.2/";
const config = {
  apiKey: "AIzaSyD0Qt2NIKO6HZyT4Y0HgmHNQ7Upaa44-TA",
  authDomain: "monsalaire.firebaseapp.com",
  projectId: "monsalaire",
  appId: "1:759120188795:web:7c1881da26ec5ca98319de",
};

// le même email que dans gs/firestore.rules : c'est la règle qui protège, ceci évite une erreur de saisie
export const OWNER = "mohamed.errebache@gmail.com";

export async function connect() {
  const [{ initializeApp }, A, F] = await Promise.all([
    import(`${CDN}firebase-app.js`), import(`${CDN}firebase-auth.js`), import(`${CDN}firebase-firestore.js`),
  ]);
  const app = initializeApp(config, "gs");
  const auth = A.initializeAuth(app, { persistence: [A.indexedDBLocalPersistence, A.browserLocalPersistence] });
  const db = F.getFirestore(app);
  const budget = (uid) => F.doc(db, "budgets", uid);
  return {
    onUser: (cb) => A.onAuthStateChanged(auth, (u) => cb(u ? { uid: u.uid, email: u.email } : null)),
    signIn: (email, password) => A.signInWithEmailAndPassword(auth, email, password),
    signUp: (email, password) => A.createUserWithEmailAndPassword(auth, email, password),
    resetPassword: (email) => A.sendPasswordResetEmail(auth, email),
    signOut: () => A.signOut(auth),
    // seulement ce que le serveur a confirmé : ni copie en mémoire, ni écriture encore en route
    watch: (uid, cb, onError) => F.onSnapshot(budget(uid), { includeMetadataChanges: true }, (s) => {
      if (s.metadata.fromCache || s.metadata.hasPendingWrites) return;
      cb(s.exists() ? s.data().json : null);
    }, onError),
    // lit la version du serveur et écrit la version réunie en une seule opération, sans rien écraser
    update: (uid, combine) => F.runTransaction(db, async (tx) => {
      const snapshot = await tx.get(budget(uid));
      const before = snapshot.exists() ? snapshot.data().json : null;
      const json = combine(before);
      if (json !== before) tx.set(budget(uid), { json, updatedAt: Date.now() });
      return json;
    }),
  };
}
