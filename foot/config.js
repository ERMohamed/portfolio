// 1) Colle ici la configuration de ton projet Firebase
//    (console Firebase > Paramètres du projet > Tes applications > Application Web).
//    Tant que ce bloc n'est pas rempli, le site tourne en MODE DÉMO :
//    les données restent dans le navigateur et ne sont pas partagées.
export const firebaseConfig = {
  apiKey: "AIzaSyAVIgO0cfH0Sq0lSChJBbG57NZi3YIwR3E",
  authDomain: "kooraappweb.firebaseapp.com",
  projectId: "kooraappweb",
  storageBucket: "kooraappweb.firebasestorage.app",
  messagingSenderId: "443084831116",
  appId: "1:443084831116:web:18931b774d4cab06eafea9",
};

// 2) Emails des administrateurs (ceux qui créent les matchs).
//    Mets le même email dans firestore.rules.
export const ADMIN_EMAILS = ["mohamed.errebache@gmail.com"];
