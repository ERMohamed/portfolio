// Le compte et la base Firebase : le même projet que T3AZILA (configuration publique, pas un secret).
// Les règles Firestore (foot/firestore.rules) réservent chaque budget à son propriétaire.
const CDN = "https://www.gstatic.com/firebasejs/10.12.2/";
const config = {
  apiKey: "AIzaSyAVIgO0cfH0Sq0lSChJBbG57NZi3YIwR3E",
  authDomain: "kooraappweb.firebaseapp.com",
  projectId: "kooraappweb",
  appId: "1:443084831116:web:18931b774d4cab06eafea9",
};

export async function connect() {
  const [{ initializeApp }, A, F] = await Promise.all([
    import(`${CDN}firebase-app.js`), import(`${CDN}firebase-auth.js`), import(`${CDN}firebase-firestore.js`),
  ]);
  // un nom à part : sa propre session, se déconnecter ici ne déconnecte pas T3AZILA
  const app = initializeApp(config, "gs");
  const auth = A.initializeAuth(app, { persistence: [A.indexedDBLocalPersistence, A.browserLocalPersistence] });
  const db = F.getFirestore(app);
  const budget = (uid) => F.doc(db, "budgets", uid);
  return {
    onUser: (cb) => A.onAuthStateChanged(auth, (u) => cb(u ? { uid: u.uid, email: u.email } : null)),
    signIn: (email, password) => A.signInWithEmailAndPassword(auth, email, password),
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
