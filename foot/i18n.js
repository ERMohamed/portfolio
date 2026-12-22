// Textes de l'interface en français et en arabe.
const fr = {
  loading: "Chargement…",
  demo: "Mode démo : Firebase n'est pas encore configuré, les données restent dans ce navigateur.",
  other_lang: "العربية",
  // connexion
  register_title: "Créer un compte", login_title: "Connexion",
  first_label: "Prénom", first_ph: "Ex. Yassine", last_label: "Nom", last_ph: "Ex. Alaoui",
  edit_name: "Modifier mon nom", save: "Enregistrer", name_saved: "Nom enregistré.",
  email: "Email", password: "Mot de passe",
  pw_ph_new: "6 caractères minimum", pw_ph: "Ton mot de passe",
  forgot: "Mot de passe oublié ?",
  create_btn: "Créer mon compte", login_btn: "Se connecter",
  have_account: "Déjà inscrit ?", no_account: "Pas encore de compte ?", signup: "S'inscrire",
  err_name: "Écris ton prénom et ton nom.", err_fill: "Remplis l'email et le mot de passe.",
  reset_need_email: "Écris d'abord ton email.", reset_sent_self: "Email de réinitialisation envoyé.",
  // navigation
  nav_players: "Joueurs", nav_match: "Match", nav_new_match: "Nouveau match", nav_history: "Historique",
  admin: "Admin", logout: "Déconnexion",
  // joueurs
  players: "Joueurs", players_sub: "Classement · note globale sur 10",
  progress: (v) => `tu as noté ${v.n} joueur${v.n > 1 ? "s" : ""} sur ${v.total}`,
  first_player: "Tu es le premier inscrit. Partage le lien aux autres joueurs.",
  col_player: "Joueur", col_global: "Globale", col_count: "Notes",
  gk: "Gardien", def: "Défense", mid: "Milieu", att: "Attaque",
  gk_s: "Gar.", def_s: "Déf.", mid_s: "Mil.", att_s: "Att.",
  me: "moi", me_cap: "Moi", not_rated: "pas encore noté", not_rated_cap: "Pas encore noté",
  cant_self: "Tu ne peux pas te noter", cant_self_low: "tu ne peux pas te noter",
  count: (v) => `${v.n} note${v.n > 1 ? "s" : ""}`,
  rate: "Noter", edit: "Renoter",
  search_ph: "Rechercher un joueur", no_result: "Aucun joueur ne correspond.",
  adm_edit: "Modifier le nom", adm_delete: "Supprimer le joueur", adm_edit_title: "Modifier le joueur",
  player_deleted: "Joueur supprimé.", banned_msg: "Ton compte a été retiré par l'admin.",
  reset_no_email: "Email inconnu : ce joueur doit se connecter une fois à l'application.",
  modify: "Modifier", edit_match: "Modifier le match", swap_hint: "Touche un joueur de chaque équipe pour les échanger.",
  match_updated: "Match modifié.",
  reset_user: "Changer le mot de passe", pw_title: (v) => `Mot de passe de ${v.name}`,
  pw_label: "Nouveau mot de passe", pw_hint: "6 caractères minimum. Le changement est appliqué en quelques minutes, puis communique-le au joueur.",
  pw_requested: "Demande enregistrée : le mot de passe sera changé dans quelques minutes.",
  pw_pending: "mot de passe : changement en attente", pw_failed: "mot de passe : échec, recommence",
  pw_short: "Mot de passe trop court (6 caractères minimum).",
  reset_confirm: (v) => `Confirmer : envoyer l'email à ${v.email}`,
  reset_sent: (v) => `Email de réinitialisation envoyé à ${v.email}.`,
  // notation
  rate_title: (v) => `Noter ${v.name}`, rate_sub: "De 1 à 10 pour chaque poste.",
  global: "Note globale", cancel: "Annuler", validate: "Valider", rating_saved: "Note enregistrée.",
  // match
  admin_only: "Réservé à l'admin",
  admin_only_text: "L'admin choisit la date et les 10 joueurs, puis l'application forme deux équipes de même niveau. Les matchs enregistrés sont dans l'historique.",
  new_match: "Nouveau match", new_match_sub: "Admin · choisis la date et 10 joueurs",
  match_date: "Date du match", selected: "joueurs sélectionnés",
  need10: (v) => `Il faut au moins 10 joueurs inscrits (${v.n} pour l'instant).`,
  make_teams: "Former les équipes",
  left: (v) => `Encore ${v.n} joueur${v.n > 1 ? "s" : ""} à sélectionner`,
  proposed: "Équipes proposées", save_match: "Enregistrer le match", reshuffle: "Autre répartition",
  change_players: "Changer les joueurs",
  team_a: "Équipe A", team_b: "Équipe B", avg: "Moyenne", keeper: "Gardien conseillé :",
  match_saved: "Match enregistré.",
  // historique
  history: "Historique", no_match: "Aucun match pour l'instant",
  no_match_text: "Les matchs enregistrés apparaîtront ici, avec la date et les deux équipes.",
  col_date: "Date", delete: "Supprimer", delete_confirm: "Confirmer la suppression",
  // erreurs
  err_rules: "Lecture impossible : vérifie les règles Firestore.",
  err_firebase: "Impossible de charger Firebase. Vérifie foot/config.js et ta connexion.",
  err_generic: "Une erreur est survenue.",
  "auth/email-already-in-use": "Cet email a déjà un compte. Connecte-toi.",
  "auth/invalid-email": "Email invalide.",
  "auth/weak-password": "Mot de passe trop court (6 caractères minimum).",
  "auth/invalid-credential": "Email ou mot de passe incorrect. Vérifie tes identifiants et réessaie.",
  "auth/wrong-password": "Email ou mot de passe incorrect. Vérifie tes identifiants et réessaie.",
  "auth/user-not-found": "Aucun compte avec cet email.",
  "auth/too-many-requests": "Trop d'essais. Réessaie dans quelques minutes.",
  "auth/network-request-failed": "Pas de connexion internet.",
  "auth/operation-not-allowed": "La connexion par email n'est pas activée dans Firebase.",
  "permission-denied": "Action non autorisée.",
  "demo/no-reset": "Indisponible en mode démo.",
};

const ar = {
  loading: "جارٍ التحميل…",
  demo: "وضع تجريبي: لم يتم إعداد Firebase بعد، البيانات تبقى في هذا المتصفح فقط.",
  other_lang: "Français",
  register_title: "إنشاء حساب", login_title: "تسجيل الدخول",
  first_label: "الاسم الشخصي", first_ph: "مثال: ياسين", last_label: "الاسم العائلي", last_ph: "مثال: العلوي",
  edit_name: "تعديل اسمي", save: "حفظ", name_saved: "تم حفظ الاسم.",
  email: "البريد الإلكتروني", password: "كلمة المرور",
  pw_ph_new: "6 أحرف على الأقل", pw_ph: "كلمة المرور",
  forgot: "نسيت كلمة المرور؟",
  create_btn: "إنشاء حسابي", login_btn: "دخول",
  have_account: "لديك حساب؟", no_account: "ليس لديك حساب؟", signup: "سجّل الآن",
  err_name: "اكتب اسمك الشخصي والعائلي.", err_fill: "أدخل البريد الإلكتروني وكلمة المرور.",
  reset_need_email: "اكتب بريدك الإلكتروني أولاً.", reset_sent_self: "تم إرسال بريد إعادة تعيين كلمة المرور.",
  nav_players: "اللاعبون", nav_match: "المباراة", nav_new_match: "مباراة جديدة", nav_history: "السجل",
  admin: "مشرف", logout: "خروج",
  players: "اللاعبون", players_sub: "الترتيب · التقييم العام من 10",
  progress: (v) => `قيّمت ${v.n} من ${v.total} لاعبين`,
  first_player: "أنت أول المسجلين. شارك الرابط مع باقي اللاعبين.",
  col_player: "اللاعب", col_global: "العام", col_count: "العدد",
  gk: "الحراسة", def: "الدفاع", mid: "الوسط", att: "الهجوم",
  gk_s: "حارس", def_s: "دفاع", mid_s: "وسط", att_s: "هجوم",
  me: "أنا", me_cap: "أنا", not_rated: "لم يُقيَّم بعد", not_rated_cap: "لم يُقيَّم بعد",
  cant_self: "لا يمكنك تقييم نفسك", cant_self_low: "لا يمكنك تقييم نفسك",
  count: (v) => `${v.n} تقييم`,
  rate: "قيّم", edit: "إعادة",
  search_ph: "ابحث عن لاعب", no_result: "لا يوجد لاعب مطابق.",
  adm_edit: "تعديل الاسم", adm_delete: "حذف اللاعب", adm_edit_title: "تعديل اللاعب",
  player_deleted: "تم حذف اللاعب.", banned_msg: "تم حذف حسابك من طرف المشرف.",
  reset_no_email: "البريد غير معروف: يجب أن يدخل هذا اللاعب إلى التطبيق مرة واحدة.",
  modify: "تعديل", edit_match: "تعديل المباراة", swap_hint: "اضغط على لاعب من كل فريق لتبديلهما.",
  match_updated: "تم تعديل المباراة.",
  reset_user: "تغيير كلمة المرور", pw_title: (v) => `كلمة مرور ${v.name}`,
  pw_label: "كلمة المرور الجديدة", pw_hint: "6 أحرف على الأقل. يُطبَّق التغيير خلال دقائق، ثم أبلغ اللاعب بها.",
  pw_requested: "تم تسجيل الطلب: ستتغير كلمة المرور خلال دقائق.",
  pw_pending: "كلمة المرور: التغيير قيد الانتظار", pw_failed: "كلمة المرور: فشل، أعد المحاولة",
  pw_short: "كلمة المرور قصيرة (6 أحرف على الأقل).",
  reset_confirm: (v) => `تأكيد: إرسال البريد إلى ${v.email}`,
  reset_sent: (v) => `تم إرسال بريد إعادة التعيين إلى ${v.email}.`,
  rate_title: (v) => `تقييم ${v.name}`, rate_sub: "من 1 إلى 10 لكل مركز.",
  global: "التقييم العام", cancel: "إلغاء", validate: "تأكيد", rating_saved: "تم حفظ التقييم.",
  admin_only: "خاص بالمشرف",
  admin_only_text: "المشرف يختار التاريخ و10 لاعبين، ثم يكوّن التطبيق فريقين بنفس المستوى. المباريات المحفوظة موجودة في السجل.",
  new_match: "مباراة جديدة", new_match_sub: "المشرف · اختر التاريخ و10 لاعبين",
  match_date: "تاريخ المباراة", selected: "لاعبين تم اختيارهم",
  need10: (v) => `يجب تسجيل 10 لاعبين على الأقل (${v.n} حالياً).`,
  make_teams: "تكوين الفريقين",
  left: (v) => `بقي ${v.n} للاختيار`,
  proposed: "الفريقان المقترحان", save_match: "حفظ المباراة", reshuffle: "توزيع آخر",
  change_players: "تغيير اللاعبين",
  team_a: "الفريق أ", team_b: "الفريق ب", avg: "المعدل", keeper: "الحارس المقترح:",
  match_saved: "تم حفظ المباراة.",
  history: "السجل", no_match: "لا توجد مباريات بعد",
  no_match_text: "ستظهر هنا المباريات المحفوظة مع التاريخ والفريقين.",
  col_date: "التاريخ", delete: "حذف", delete_confirm: "تأكيد الحذف",
  err_rules: "تعذرت القراءة: تحقق من قواعد Firestore.",
  err_firebase: "تعذر تحميل Firebase. تحقق من الاتصال.",
  err_generic: "حدث خطأ.",
  "auth/email-already-in-use": "هذا البريد لديه حساب. سجّل الدخول.",
  "auth/invalid-email": "بريد إلكتروني غير صالح.",
  "auth/weak-password": "كلمة المرور قصيرة (6 أحرف على الأقل).",
  "auth/invalid-credential": "البريد الإلكتروني أو كلمة المرور غير صحيحة. تحقق وأعد المحاولة.",
  "auth/wrong-password": "البريد الإلكتروني أو كلمة المرور غير صحيحة. تحقق وأعد المحاولة.",
  "auth/user-not-found": "لا يوجد حساب بهذا البريد.",
  "auth/too-many-requests": "محاولات كثيرة. أعد المحاولة بعد دقائق.",
  "auth/network-request-failed": "لا يوجد اتصال بالإنترنت.",
  "auth/operation-not-allowed": "تسجيل الدخول بالبريد غير مفعّل في Firebase.",
  "permission-denied": "إجراء غير مسموح.",
  "demo/no-reset": "غير متاح في الوضع التجريبي.",
};

const DICT = { fr, ar };
let lang = "fr";
try { if (localStorage.getItem("t3azila-lang") === "ar") lang = "ar"; } catch {}

function apply() {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
}
apply();

export const getLang = () => lang;
export function toggleLang() {
  lang = lang === "fr" ? "ar" : "fr";
  try { localStorage.setItem("t3azila-lang", lang); } catch {}
  apply();
}
export function t(key, vars) {
  const v = DICT[lang][key] ?? fr[key] ?? key;
  return typeof v === "function" ? v(vars) : v;
}
export const has = (key) => key in fr;
export const dateLocale = () => (lang === "ar" ? "ar-MA" : "fr-FR");
