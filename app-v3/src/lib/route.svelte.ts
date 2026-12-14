/* Routes en #/ : GitHub Pages ne renvoie pas toutes les adresses vers l'app. */
export const route = $state({ page: lire(), agent: '' as string });
function lire() { return (location.hash.replace(/^#\/?/, '').split('/')[0] || 'accueil'); }
window.addEventListener('hashchange', () => { route.page = lire(); route.agent = location.hash.split('/')[2] || ''; });
route.agent = location.hash.split('/')[2] || '';
export const aller = (p: string) => { location.hash = '#/' + p; };
