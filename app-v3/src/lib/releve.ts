/* Relevé mensuel d'un agent (ou d'un seul de ses caissiers) en PDF, créé dans l'app ; adem le partage lui-même.
   Rien n'est envoyé automatiquement. Les chiffres viennent du même calcul que la fiche Dettes (C.calcAgent). */
import { Pdf, largeur } from './pdf';
import { typeDe } from './format';

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const da = (n: number) => Math.round(n).toLocaleString('fr-FR').replace(/[\s\u202f\u00a0]/g, ' ') + ' DA';
// Coupe un texte pour qu'il tienne dans w points.
const couper = (t: string, w: number, taille: number) => { let x = t; while (x.length > 1 && largeur(x, taille) > w) x = x.slice(0, -1); return x === t ? t : x.trimEnd() + '…'; };
const signe = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '') + da(Math.abs(n));
// Jour et heure d'Alger (UTC+1, sans heure d'été), quel que soit le fuseau du téléphone.
const alger = (t: number) => { const d = new Date(t + 3600_000); return { j: d.getUTCDate(), m: d.getUTCMonth(), y: d.getUTCFullYear(), h: d.getUTCHours(), mi: d.getUTCMinutes() }; };
const quand = (t: number) => { const d = alger(t); return `${String(d.j).padStart(2, '0')}/${String(d.m + 1).padStart(2, '0')} ${String(d.h).padStart(2, '0')}:${String(d.mi).padStart(2, '0')}`; };

/** Bornes du mois « AAAA-MM » en heure d'Alger. */
export function bornes(mois: string) {
  const [y, m] = mois.split('-').map(Number);
  return { de: Date.UTC(y, m - 1, 1) - 3600_000, a: Date.UTC(y, m, 1) - 3600_000, nom: MOIS[m - 1] + ' ' + y };
}
/** Les 12 derniers mois, le plus récent d'abord (le mois en cours compris). */
export function moisRecents(n = 12) {
  const d = alger(Date.now()), out: { v: string; nom: string }[] = [];
  for (let i = 0; i < n; i++) { const x = new Date(Date.UTC(d.y, d.m - i, 1)); const v = x.toISOString().slice(0, 7); out.push({ v, nom: bornes(v).nom }); }
  return out;
}

export function relevePdf(a: any, mois: string, caissier = ''): { octets: Uint8Array; nom: string; titre: string } {
  const { de, a: fin, nom: nomMois } = bornes(mois);
  const lignes: any[] = (a.c?.lines || []).filter((l: any) => !l.x && l.kind !== 'open' && (!caissier || l.c === caissier));
  const avant = lignes.filter((l) => l.t < de), dans = lignes.filter((l) => l.t >= de && l.t < fin);
  // Solde : pour l'agent, solde courant du calcul (l.bal) ; pour un caissier, somme de ses lignes.
  const tous = (a.c?.lines || []).filter((l: any) => !l.x);
  const balAvant = caissier ? avant.reduce((s, l) => s + (l.e || 0), 0) : (tous.filter((l: any) => l.t < de).pop()?.bal ?? 0);
  let solde = balAvant;
  const dep = dans.filter((l) => l.kind === 'dep').reduce((s, l) => s + l.m, 0);
  const ver = dans.filter((l) => l.kind !== 'dep' && l.k === 'p').reduce((s, l) => s + l.m, 0);
  const autres = dans.filter((l) => l.kind !== 'dep' && l.k !== 'p').reduce((s, l) => s + (l.e || 0), 0);

  const p = new Pdf(), x0 = p.marge, xFin = p.marge + p.largeurUtile;
  p.texte('Relevé du mois', x0, p.y, 20, true); p.droite(nomMois, xFin, p.y, 14, true); p.y -= 24;
  p.texte(caissier ? `${caissier} (compte ${a.n})` : `Agent : ${a.n}${a.city ? ' · ' + a.city : ''}`, x0, p.y, 12); p.y -= 16;
  p.texte(`Du 1er au dernier jour de ${nomMois} · montants en dinars`, x0, p.y, 9, false, true); p.y -= 22;

  // Résumé
  const resume: [string, string][] = [
    ['Reste au début du mois', da(balAvant)], ['Dépôts reçus (crédit)', '+' + da(dep)], ['Versements', '−' + da(ver)],
    ...(autres ? [['Corrections et autres', signe(autres)] as [string, string]] : []),
    ['Reste à la fin du mois', da(balAvant + dep - ver + autres)]
  ];
  p.fond(p.y - resume.length * 16 - 6, resume.length * 16 + 12);
  p.y -= 10;
  resume.forEach(([k, v], i) => { const g = i === resume.length - 1; p.texte(k, x0 + 10, p.y, 10.5, g); p.droite(v, xFin - 10, p.y, 10.5, g); p.y -= 16; });
  p.y -= 18;

  // Détail
  const cols = { date: x0, type: x0 + 70, cais: x0 + 190, montant: xFin - 95, solde: xFin };
  const entete = () => {
    p.texte('Date', cols.date, p.y, 9, true, true); p.texte('Opération', cols.type, p.y, 9, true, true);
    if (!caissier) p.texte('Caissier', cols.cais, p.y, 9, true, true);
    p.droite('Montant', cols.montant, p.y, 9, true, true); p.droite('Reste', cols.solde, p.y, 9, true, true);
    p.y -= 6; p.trait(p.y); p.y -= 13;
  };
  p.texte(`Détail · ${dans.length} opération${dans.length > 1 ? 's' : ''}`, x0, p.y, 12, true); p.y -= 18;
  entete();
  if (!dans.length) { p.texte('Aucune opération ce mois-ci.', x0, p.y, 10, false, true); p.y -= 14; }
  for (const l of dans) {
    if (p.y < 70) { p.page(); entete(); }
    solde += l.e || 0;
    p.texte(quand(l.t), cols.date, p.y, 9.5);
    p.texte(couper(typeDe(l) + (l.n && l.kind !== 'dep' && !/^(Ramassage|Tournée)$/.test(l.n) ? ' · ' + String(l.n) : ''), (caissier ? cols.montant - 90 : cols.cais) - cols.type - 8, 9.5), cols.type, p.y, 9.5);
    if (!caissier) p.texte(couper(String(l.c || '—'), cols.montant - 90 - cols.cais, 9.5), cols.cais, p.y, 9.5);
    p.droite(signe(l.e || 0), cols.montant, p.y, 9.5);
    p.droite(da(solde), cols.solde, p.y, 9.5, false, true);
    p.y -= 14;
  }
  p.y -= 4; p.trait(p.y); p.y -= 16;
  p.place(40);
  p.texte('Reste à la fin du mois', x0, p.y, 11, true); p.droite(da(solde), xFin, p.y, 11, true); p.y -= 22;
  if (caissier) { p.texte('Reste propre à ce caissier (versements attribués à lui seul).', x0, p.y, 8.5, false, true); p.y -= 12; }

  const d = alger(Date.now());
  const pied = `Moby · relevé créé le ${String(d.j).padStart(2, '0')}/${String(d.m + 1).padStart(2, '0')}/${d.y}`;
  const nom = `releve-${(caissier || a.n).replace(/[^\w-]+/g, '-')}-${mois}.pdf`;
  return { octets: p.fin(pied), nom, titre: `Relevé ${nomMois} – ${caissier || a.n}` };
}
