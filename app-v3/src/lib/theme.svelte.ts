/* Thème : suit le téléphone par défaut ; choix manuel dans Plus. */
export const theme = $state({ v: localStorage.getItem('mc-theme') || 'auto' });
export function appliquer() {
  if (theme.v === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = theme.v;
  localStorage.setItem('mc-theme', theme.v);
}
