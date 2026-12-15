export const DA = (n: number) => Math.round(n).toLocaleString('fr-FR').replace(/\s/g, ' ') + ' DA';
export const nombre = (n: number) => Math.round(n).toLocaleString('fr-FR').replace(/\s/g, ' ');
export const heure = (t: number) => new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
export const date = (t: number) => new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
export const TYPES: Record<string, string> = { dep: 'Dépôt', p: 'Paiement', w: 'Retrait payé', c: 'Commission déduite', r: 'Correction', d: 'Je lui dois', o: 'Payé à l’agent', open: 'Solde de départ' };
export const typeDe = (o: Record<string, any>) => o.kind !== 'dep' && o.k === 'e' ? (o.cat === 'veh' ? 'Carburant' : 'Dépense') : o.kind !== 'dep' && o.k === 'h' ? 'Remise' : TYPES[o.kind === 'dep' ? 'dep' : o.k] || 'Ligne';
