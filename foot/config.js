// 1) Colle ici la configuration de ton projet Firebase
//    (console Firebase > Paramètres du projet > Tes applications > Application Web).
//    Tant que ce bloc n'est pas rempli, le site tourne en MODE DÉMO :
//    les données restent dans le navigateur et ne sont pas partagées.
export const firebaseConfig = {
  apiKey: "",
  authDomain: "",
  projectId: "",
  appId: "",
};

// 2) Emails des administrateurs (ceux qui créent les matchs).
//    Mets le même email dans firestore.rules.
export const ADMIN_EMAILS = ["ton-email@exemple.com"];
