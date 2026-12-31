# T3AZILA — équipes de foot équilibrées

Site statique (HTML + JavaScript, aucun build) servi par GitHub Pages à l'adresse `/foot/`.
Les comptes et les données sont dans Firebase (offre gratuite).

## Fonctionnement

- Interface en français et en arabe (bouton de langue en haut, affichage de droite à gauche en arabe).

- Chaque joueur s'inscrit puis se connecte.
- Il note chaque autre joueur de 1 à 10 sur 4 postes (gardien, défense, milieu, attaque) et 3 qualités (tir, passe, condition physique). Il ne peut pas se noter lui-même.
- Les notes acceptent une décimale (6,5). La note des inscrits à un match est bloquée jusqu'à une heure après le coup d'envoi, ou jusqu'à la saisie du résultat (blocage fait par l'application, pas par les règles Firestore).
- Chaque joueur coche les couleurs de tenue qu'il possède ; l'application en choisit une par équipe.
- Après le match, l'admin saisit le résultat (Historique > Résultat).
- Inscription : un nouveau compte reste « en attente » tant que l'admin ne l'a pas validé (bandeau « Inscriptions à valider »). Le blocage est aussi imposé par `firestore.rules`, à publier dans la console Firebase.
- Profil (toucher son nom en haut) : photo, nom et couleurs de tenue, à renseigner une seule fois. La photo est réduite à 240 px et rangée dans la fiche Firestore du joueur (pas besoin de Firebase Storage, payant). Elle est visible par tout compte de l'application.
- Homme du match : les joueurs du match votent (pas pour eux-mêmes) pendant 48 h après le coup d'envoi, ou jusqu'à ce que tous aient voté. L'admin peut trancher depuis « Résultat ». Le vote est enregistré dans la fiche du votant : la liste des votants et le délai sont contrôlés par l'application.
- La note d'un joueur = moyenne des notes reçues par poste, puis moyenne des 4 postes.
- Remise à zéro des notes : `RATINGS_SINCE` dans `balance.js` — les notes plus anciennes sont ignorées (pas effacées).
- L'admin crée un match, coche 10 joueurs, et l'application propose 2 équipes de 5, joueur par joueur : les joueurs sont classés par note, puis le 1er et le 2e sont séparés, le 3e et le 4e aussi, etc. Parmi les partages qui respectent cette règle, elle garde celui où les deux équipes sont les plus proches. Un joueur encore jamais noté compte pour 5/10.

## Vote des matchs

- Matchs le mercredi et le samedi à 20h (heure du Maroc). Le vote ouvre le lundi à 22h pour le mercredi, le jeudi à 22h pour le samedi (réglage dans `schedule.js`).
- Les 10 premiers inscrits jouent, les suivants sont en liste d'attente ; les équipes sont formées dès qu'il y a 10 inscrits.
- Avant le coup d'envoi, l'admin peut annuler l'enregistrement d'un match : le vote et les équipes redeviennent actifs.
- À l'heure du match, la tâche GitHub `tools/admin-job` enregistre les équipes dans l'historique.

Avant chaque mise en ligne, lancer `./bump.sh` à la racine pour que tous les appareils rechargent les fichiers.

## Mise en service (une seule fois)

1. Sur https://console.firebase.google.com, crée un projet.
2. **Authentication** > Méthode de connexion > active **Adresse e-mail/Mot de passe**.
3. **Authentication** > Paramètres > Domaines autorisés > ajoute `errebache.is-a.dev`.
4. **Firestore Database** > Créer une base (mode production).
5. Firestore > onglet **Règles** : colle le contenu de `firestore.rules`, remplace `ton-email@exemple.com` par l'email de l'admin, puis **Publier**.
6. Paramètres du projet > Tes applications > ajoute une application **Web**, copie `firebaseConfig` dans `config.js`.
7. Dans `config.js`, mets le même email admin dans `ADMIN_EMAILS`.
8. Commit + push sur `main` : GitHub Pages publie le site.

L'admin doit s'inscrire en premier avec son email, avant de partager le lien.
La clé `apiKey` de Firebase n'est pas un secret : la sécurité vient des règles Firestore.

Tant que `config.js` est vide, le site fonctionne en mode démo (données dans le navigateur seulement).

## Fichiers

| Fichier | Rôle |
| --- | --- |
| `index.html` | page et styles |
| `app.js` | écrans et actions |
| `backend.js` | accès Firebase (ou démo locale) |
| `balance.js` | algorithme de répartition des équipes |
| `config.js` | configuration Firebase + emails admin |
| `firestore.rules` | règles de sécurité à publier dans Firebase |
