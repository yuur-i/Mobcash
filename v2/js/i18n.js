/* Interface en arabe : traduit les libellés à l'écran (texte, placeholder, aria-label) et passe la page de droite à gauche.
   Les noms, montants et notes saisis ne sont jamais traduits. Un libellé absent du dictionnaire reste en français. */
import { h, chipRow } from './lib.js';
import { sheet } from './ui.js';

const AR = {
  'Accueil': 'الرئيسية', 'Agents': 'الوكلاء', 'Saisie': 'إدخال', 'Caisse': 'الصندوق', 'Plus': 'المزيد', 'Rapports': 'التقارير',
  'Nouvelle saisie': 'إدخال جديد', 'Nouveau dépôt': 'إيداع جديد', 'Dépôt': 'إيداع', 'Dépôts': 'الإيداعات', 'Paiement': 'دفع', 'Paiement reçu': 'دفع مستلم',
  'Retrait payé': 'سحب مدفوع', 'Retrait payé par moi': 'سحب دفعته أنا', 'Je lui dois': 'أنا مدين له', 'Payé à l’agent': 'مدفوع للوكيل', 'Payer l’agent': 'الدفع للوكيل', 'Correction': 'تصحيح',
  'Commission déduite': 'عمولة مخصومة', 'Solde de départ': 'الرصيد الأولي', 'VALIDER': 'تأكيد', 'Valider': 'تأكيد', 'Refuser': 'رفض', 'Annuler': 'إلغاء', 'Annuler la ligne': 'إلغاء السطر',
  'Enregistrer': 'حفظ', 'Enregistré': 'تم الحفظ', 'Retour': 'رجوع', 'Fermer': 'إغلاق', 'Terminé': 'انتهى', 'Modifier': 'تعديل', 'Supprimer': 'حذف', 'Ajouter': 'إضافة', 'Confirmer': 'تأكيد',
  'Agent': 'الوكيل', 'Caissier': 'أمين الصندوق', 'Montant': 'المبلغ', 'Note': 'ملاحظة', 'Date et heure': 'التاريخ والوقت', 'Masquer les options': 'إخفاء الخيارات',
  'Reste à payer': 'الباقي للدفع', 'Nouveau reste à payer': 'الباقي الجديد', 'Je lui dois maintenant': 'أنا مدين له الآن', 'En règle': 'مسدد', 'Retard': 'تأخير', 'Limite dépassée': 'تجاوز الحد',
  'Caissier hors limite': 'أمين صندوق خارج الحد', 'À payer à l’agent': 'للدفع للوكيل', 'Relevé': 'كشف الحساب', 'Lien de relevé': 'رابط كشف الحساب', 'Copier pour Telegram': 'نسخ لتيليغرام',
  'Image du relevé': 'صورة الكشف', 'Aujourd’hui': 'اليوم', '7 jours': '7 أيام', '30 jours': '30 يوما', '90 jours': '90 يوما', 'Ce mois': 'هذا الشهر', 'Mois dernier': 'الشهر الماضي',
  'Journal du jour': 'سجل اليوم', 'Mon journal du jour': 'سجلي اليومي', 'Mes dépôts du jour': 'إيداعاتي اليوم', 'Mes dépôts aujourd’hui': 'إيداعاتي اليوم', 'Nombre': 'العدد',
  'Dépôts aujourd’hui': 'إيداعات اليوم', 'Encaissé aujourd’hui': 'المحصل اليوم', 'Encaissé': 'المحصل', 'Caisse (espèces)': 'الصندوق (نقدا)', 'Solde management': 'رصيد الإدارة',
  'Dépôts à valider': 'إيداعات للتأكيد', 'Tout valider': 'تأكيد الكل', 'Aucune opération aujourd’hui.': 'لا توجد عمليات اليوم.', 'Aucune opération.': 'لا توجد عمليات.',
  'Qui appeler aujourd’hui': 'من يجب الاتصال به اليوم', 'Personne à relancer aujourd’hui.': 'لا أحد للتذكير اليوم.', 'Tout voir': 'عرض الكل', 'Tous les agents': 'كل الوكلاء',
  'À surveiller': 'للمراقبة', 'Aucun agent en retard ni hors limite.': 'لا يوجد وكيل متأخر أو خارج الحد.', 'Promesses de paiement': 'وعود الدفع', 'Nouvelle': 'جديد',
  'Montant promis': 'المبلغ الموعود', 'Pour le': 'بتاريخ', 'Enregistrer la promesse': 'حفظ الوعد', 'tenue': 'تم الوفاء', 'non tenue': 'لم يتم الوفاء', 'à venir': 'قادم', 'aujourd’hui': 'اليوم',
  'Annuler une ligne': 'إلغاء سطر', 'Motif (obligatoire)': 'السبب (إلزامي)', 'Doublon': 'مكرر', 'Erreur de montant': 'خطأ في المبلغ', 'Mauvais agent': 'وكيل خاطئ', 'Refusé': 'مرفوض',
  'Clôture de la journée': 'إقفال اليوم', 'Clôturer la journée': 'إقفال اليوم', 'Clôturer à nouveau': 'إقفال من جديد', 'Dernières clôtures': 'آخر الإقفالات',
  'Journal des modifications': 'سجل التعديلات', 'Historique de la ligne': 'تاريخ السطر', 'Historique': 'التاريخ', 'Tout': 'الكل', 'Annulations': 'الإلغاءات', 'Modifications': 'التعديلات', 'Ajouts': 'الإضافات',
  'Preuve': 'إثبات', 'Photo de preuve (reçu, capture)': 'صورة إثبات (وصل، لقطة شاشة)', 'Espèces': 'نقدا', 'BaridiMob / CCP': 'بريدي موب / CCP', 'Compensation': 'مقاصة', 'Référence (facultatif)': 'المرجع (اختياري)',
  'Contrôle du jour': 'مراقبة اليوم', 'Imports': 'الاستيراد', 'Finances': 'المالية', 'Application': 'التطبيق', 'Compte': 'الحساب', 'Mon activité': 'نشاطي', 'Mon compte': 'حسابي',
  'Réglages': 'الإعدادات', 'Apparence': 'المظهر', 'Langue / اللغة': 'اللغة', 'Sauvegarde complète': 'نسخة احتياطية كاملة', 'Nouvel agent': 'وكيل جديد', 'Commissions': 'العمولات',
  'Rapports et conseils': 'التقارير والنصائح', 'Caisse et soldes': 'الصندوق والأرصدة', 'Site management': 'موقع الإدارة', 'Groupe Telegram': 'مجموعة تيليغرام',
  'Prévision (3 jours)': 'التوقع (3 أيام)', 'Rentabilité par agent': 'الربحية حسب الوكيل', 'Limites suggérées': 'الحدود المقترحة', 'Appliquer': 'تطبيق', 'Opérations à vérifier (7 jours)': 'عمليات للتحقق (7 أيام)',
  'Objectifs du mois': 'أهداف الشهر', 'Objectif du mois': 'هدف الشهر', 'Rapport mensuel (PDF)': 'التقرير الشهري (PDF)', 'Bénéfice de la période': 'ربح الفترة', 'Conseils de gestion': 'نصائح التسيير',
  'Par agent': 'حسب الوكيل', '14 derniers jours': 'آخر 14 يوما', 'Variation de la dette': 'تغير الدين', 'Opérations': 'العمليات', 'Versé': 'مدفوع', 'Reste': 'الباقي',
  'Recharge USDT': 'شحن USDT', 'Contrôler les soldes': 'مراقبة الأرصدة', 'Importer du site': 'استيراد من الموقع', 'Dépense ou salaire': 'مصروف أو راتب', 'Mouvements': 'الحركات',
  'Capital en circulation': 'رأس المال المتداول', 'Dû par les agents': 'المستحق على الوكلاء', 'Je dois aux agents': 'أنا مدين للوكلاء', 'Dernier contrôle': 'آخر مراقبة',
  'Chercher un agent ou un caissier': 'ابحث عن وكيل أو أمين صندوق', 'Caissiers et reste à payer': 'أمناء الصندوق والباقي', 'Ajouter un caissier': 'إضافة أمين صندوق',
  '0 à 3 jours': '0 إلى 3 أيام', '4 à 7 jours': '4 إلى 7 أيام', 'Plus de 7 jours': 'أكثر من 7 أيام', 'Se déconnecter': 'تسجيل الخروج', 'Connexion': 'تسجيل الدخول', 'Se connecter': 'دخول',
  'E-mail': 'البريد الإلكتروني', 'Mot de passe': 'كلمة المرور', 'Code de vérification': 'رمز التحقق', 'Vérifier': 'تحقق', 'Clair': 'فاتح', 'Sombre': 'داكن', 'Automatique': 'تلقائي',
  'Fermer sans enregistrer': 'إغلاق بدون حفظ', 'Opérateur': 'المشغل', 'Administrateur': 'المسؤول', 'En ligne': 'متصل', 'Hors ligne': 'غير متصل', 'Chargement des données…': 'جاري تحميل البيانات…', 'Importer du site management': 'الاستيراد من موقع الإدارة', 'Clôturer la journée ': 'إقفال اليوم', 'Solde management bas': 'رصيد الإدارة منخفض', 'Dépôts à valider ': 'إيداعات للتأكيد', 'Agents ': 'الوكلاء'
};

const ATTRS = ['placeholder', 'aria-label', 'title'];
let on = false, obs = null;
const tr = s => { const k = s.trim(); if (AR[k]) return s.replace(k, AR[k]); const m = k.match(/^(.+?) \((\d+)\)$/); return m && AR[m[1]] ? s.replace(k, AR[m[1]] + ' (' + m[2] + ')') : null; };
function walk(root) {
  if (!on || !root) return;
  if (root.nodeType === 3) { const t = tr(root.nodeValue); if (t) root.nodeValue = t; return; }
  if (root.nodeType !== 1 || root.tagName === 'SCRIPT' || root.tagName === 'TEXTAREA' || root.tagName === 'INPUT' && root.type !== 'button') { if (root.nodeType === 1) ATTRS.forEach(a => { const v = root.getAttribute(a); const t = v && tr(v); if (t) root.setAttribute(a, t); }); return; }
  ATTRS.forEach(a => { const v = root.getAttribute(a); const t = v && tr(v); if (t) root.setAttribute(a, t); });
  root.childNodes.forEach(walk);
}
export function setLang(l) {
  on = l === 'ar';
  document.documentElement.lang = on ? 'ar' : 'fr'; document.documentElement.dir = on ? 'rtl' : 'ltr';
  if (on && !obs) { obs = new MutationObserver(ms => ms.forEach(m => { if (m.type === 'characterData') walk(m.target); else m.addedNodes.forEach(walk); })); obs.observe(document.body, { childList: true, subtree: true, characterData: true }); walk(document.body); }
  if (!on && obs) { obs.disconnect(); obs = null; }
}
export const lang = () => { try { return localStorage.getItem('mobcash-lang') || 'fr'; } catch (e) { return 'fr'; } };
export function sheetLang() {
  const set = l => { try { localStorage.setItem('mobcash-lang', l); } catch (e) {} if (l === 'fr' && on) return location.reload(); setLang(l); sheetLang(); };
  sheet('Langue / اللغة', chipRow([['fr', 'Français'], ['ar', 'العربية']], lang(), set), h('p', { class: 'hint' }, 'العربية : les menus, boutons et titres principaux sont traduits ; les noms et montants restent tels quels.'));
}
setLang(lang());
