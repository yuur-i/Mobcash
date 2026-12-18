/* Gestion des agents reprise de la v2 (sheets/agent.js, links.js) : fiche, caissiers, liens de relevé.
   Mêmes documents v2 : agents/<id> { n, city, tel, adr, geo, jour, cash[], ep{}, cl{}, ctok{}, tok, open, openT, del, off }. */
import { etat } from './etat.svelte';
import { live, ecrire, remplacer, brut, uid } from './live.svelte';

export const PRINCIPAL = 'Compte principal';
const nk = (s: string) => String(s || '').trim().toLowerCase();

/** Document de l'agent tel qu'en base (sans les champs calculés). */
export function docAgent(id: string): any {
  if (live.mode === 'pret') return brut('agents', id);
  const a: any = { ...(etat.agents.find(x => x.id === id) || {}) };
  delete a.id; delete a.c;
  return JSON.parse(JSON.stringify(a));
}

/** Enregistre le document complet de l'agent (propriétaire). */
export async function enregistrerAgent(id: string, doc: any): Promise<string> {
  const d = { ...doc }; delete d.id; delete d.c;
  const e = await remplacer('agents', id, d);
  if (!e && live.mode !== 'pret') {
    const i = etat.agents.findIndex(x => x.id === id);
    if (i >= 0) etat.agents[i] = { ...d, id } as any; else etat.agents.push({ ...d, id } as any);
  }
  return e;
}

export const nouvelId = uid;

/** Renomme un caissier (to = '' le retire) : fiche de l'agent + ses lignes de dépôt et de paiement, comme renameCash de la v2. */
export async function renommerCaissier(id: string, from: string, to: string): Promise<string> {
  const doc = docAgent(id);
  if (to && (doc.cash || []).some((x: string) => x !== from && nk(x) === nk(to))) return 'Ce caissier existe déjà chez ' + (doc.n || 'cet agent') + '.';
  doc.cash = (doc.cash || []).map((x: string) => x === from ? to : x).filter((x: string, i: number, arr: string[]) => x && arr.indexOf(x) === i);
  doc.ep = { ...(doc.ep || {}) }; for (const k in doc.ep) if (doc.ep[k] === from) { if (to) doc.ep[k] = to; else delete doc.ep[k]; }
  doc.cl = { ...(doc.cl || {}) }; if (from in doc.cl) { if (to && doc.cl[from]) doc.cl[to] = doc.cl[from]; delete doc.cl[from]; }
  doc.ctok = { ...(doc.ctok || {}) }; if (from in doc.ctok) { if (to) doc.ctok[to] = doc.ctok[from]; delete doc.ctok[from]; }
  const e = await enregistrerAgent(id, doc); if (e) return e;
  const parJour = (l: any[]) => { const o: Record<string, Record<string, any>> = {}; l.forEach(x => { if (x.a === id && x.c === from) (o[x.day] = o[x.day] || {})[x.id] = { c: to }; }); return o; };
  const dep = parJour(etat.depots), pay = parJour(etat.paiements);
  for (const j in dep) await ecrire('dep', j, { o: dep[j] });
  for (const j in pay) await ecrire('pay', j, { o: pay[j] });
  if (live.mode !== 'pret') [...etat.depots, ...etat.paiements].forEach(x => { if (x.a === id && x.c === from) x.c = to; });
  return '';
}

/** Ajoute un caissier à l'agent. */
export async function ajouterCaissier(id: string, nom: string): Promise<string> {
  const doc = docAgent(id), n = nom.trim();
  if (!n) return 'Tapez le nom du caissier.';
  if ((doc.cash || []).some((x: string) => nk(x) === nk(n))) return 'Ce caissier existe déjà chez ' + (doc.n || 'cet agent') + '.';
  doc.cash = [...(doc.cash || []), n];
  return enregistrerAgent(id, doc);
}

/* ---------- Liens de relevé en lecture seule (page v2/releve.html + edge function « releve ») ---------- */
export function nouveauJeton() {
  const b = new Uint8Array(24); crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
/** La page de relevé reste celle de la v2 : les liens déjà envoyés aux agents continuent de marcher. */
export const urlReleve = (tok: string) => new URL('../v2/releve.html?k=' + tok, location.href.replace(/[#?].*$/, '')).href;

/** Crée, change (nouveau jeton) ou retire (null) le lien de l'agent (caissier = '') ou d'un de ses caissiers. */
export async function lienReleve(id: string, caissier: string, tok: string | null): Promise<string> {
  const doc = docAgent(id);
  if (!caissier) { if (tok) doc.tok = tok; else delete doc.tok; }
  else { doc.ctok = { ...(doc.ctok || {}) }; if (tok) doc.ctok[caissier] = tok; else delete doc.ctok[caissier]; }
  return enregistrerAgent(id, doc);
}
