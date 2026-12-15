/* Thème : une palette (3 au choix) + clair/sombre qui suit le téléphone par défaut. */
export const theme = $state({ v: localStorage.getItem('mc-theme') || 'auto', palette: localStorage.getItem('mc-palette') || 'indigo' });
export const PALETTES = [
  ['indigo', 'Indigo', '#4F46E5'], ['nuit', 'Nuit', '#34D399'], ['emeraude', 'Émeraude', '#0F766E']
];
export function appliquer() {
  const r = document.documentElement;
  if (theme.v === 'auto') delete r.dataset.theme; else r.dataset.theme = theme.v;
  r.dataset.palette = theme.palette;
  localStorage.setItem('mc-theme', theme.v);
  localStorage.setItem('mc-palette', theme.palette);
}
