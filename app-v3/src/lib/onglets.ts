/* Onglets du bas, dans l'ordre affiché : partagé entre la barre et le balayage. */
export type Onglet = { p: 'accueil' | 'payer' | 'site' | 'tournee' | 'dettes' | 'plus'; t: string };
export function onglets(role: string, paye: boolean): Onglet[] {
  return [
    { p: 'accueil', t: 'Accueil' },
    ...(role === 'proprietaire'
      ? [{ p: 'payer', t: 'Payer' }, { p: 'site', t: 'Site' }]
      : [{ p: 'tournee', t: 'Tournée' }, ...(paye ? [{ p: 'payer', t: 'Payer' }] : [])]),
    { p: 'dettes', t: 'Dettes' }, { p: 'plus', t: 'Plus' }
  ] as Onglet[];
}
/* Les pages rangées dans Plus comptent comme l'onglet Plus. */
export function ongletDe(page: string, role: string): string {
  if (page === 'agent') return 'dettes';
  return page === 'caisse' || page === 'salim' || page === 'rapports' || page === 'reglages' || page === 'import' || page === 'automob' || page === 'erreurs' || page === 'cloture' || page === 'jour' || page === 'audit' || page === 'saisie' || page === 'journal' || (page === 'tournee' && role === 'proprietaire') ? 'plus' : page;
}

/* Balayage horizontal : renvoie -1 (vers la gauche = onglet suivant), 1 (onglet précédent) ou 0. */
export function balayage(dx: number, dy: number, ms: number): number {
  if (ms > 700 || Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.6) return 0;
  return dx < 0 ? -1 : 1;
}
/* On ne balaie pas depuis un champ de saisie ni depuis une rangée qui défile déjà de côté. */
export function balayable(el: EventTarget | null): boolean {
  for (let n = el as HTMLElement | null; n && n !== document.body; n = n.parentElement) {
    if (n.matches?.('input, textarea, select, [data-sans-balayage]')) return false;
    if (n.scrollWidth > n.clientWidth + 2 && /(auto|scroll)/.test(getComputedStyle(n).overflowX)) return false;
  }
  return true;
}
