/* Touche retour (Android) et bouton précédent du navigateur : ferme d'abord la vue ouverte dans l'écran
   (caissier choisi dans Payer, fiche d'un caissier…), puis revient à l'onglet précédent (historique des #/). */
const pile: (() => void)[] = [];
let ignorer = 0;

/** Ouvre une sous-vue : la touche retour appellera `fermer`. */
export function empiler(fermer: () => void) {
  pile.push(fermer);
  history.pushState({ moby: pile.length }, '');
}
/** La sous-vue est fermée par un bouton de l'écran : on retire aussi l'entrée d'historique. */
export function depiler() {
  if (!pile.length) return;
  pile.pop(); ignorer++;
  history.back();
}
/** Changement d'onglet : les sous-vues ouvertes sont oubliées. */
export function vider() { pile.length = 0; }

window.addEventListener('popstate', () => {
  if (ignorer) { ignorer--; return; }
  const f = pile.pop();
  if (f) f();
});
