/* Journal des erreurs : toute erreur de Moby est envoyée à la base (rpc log_error, table app_errors).
   Le serveur envoie chaque soir un résumé à adem sur Telegram ; le détail est dans Plus > Journal des erreurs. */
import { live, client, crochets } from './live.svelte';
import { VERSION } from './version';

const vues: Record<string, number> = {};

export function signaler(msg: string, info: Record<string, unknown> = {}) {
  const m = String(msg || '').slice(0, 500);
  if (!m || live.mode !== 'pret') return;
  // Même message : au plus une fois par minute (une erreur dans une boucle ne remplit pas le journal).
  const k = m.slice(0, 120), now = Date.now();
  if (vues[k] && now - vues[k] < 60000) return;
  vues[k] = now;
  try {
    client().rpc('log_error', { p_src: 'moby', p_msg: m, p_info: { ...info, v: VERSION, page: location.hash || '#/', ua: navigator.userAgent.slice(0, 120) } })
      .then(() => {}, () => {});
  } catch (e) { /* pas de connexion : tant pis */ }
}

let pose = false;
export function installer() {
  if (pose) return; pose = true;
  crochets.erreur = signaler;
  window.addEventListener('error', (e) => {
    // Image ou script qui ne charge pas : bruit réseau, pas une erreur de Moby.
    if (!e.message) return;
    signaler(e.message, { f: String(e.filename || '').split('/').pop(), l: e.lineno, c: e.colno });
  });
  window.addEventListener('unhandledrejection', (e) => {
    const r: any = e.reason;
    const m = String((r && (r.message || r.details)) || r || '');
    if (/fetch|network|load failed|timeout|aborted/i.test(m)) return; // hors ligne : la file s'en occupe
    signaler(m || 'Promesse rejetée', { s: String(r && r.stack || '').slice(0, 300) });
  });
}
