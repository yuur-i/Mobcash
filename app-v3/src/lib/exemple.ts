/* Données d'exemple de la maquette (noms inventés). Même forme que la v2 : agents, lignes de dépôt et de paiement, trésorerie. */
import type { Agent, Ligne } from './core';

const J = 86400000, H = 3600000;
const maintenant = Date.now();
const il_y_a = (jours: number, heures = 0) => maintenant - jours * J - heures * H;

export const agents: Agent[] = [
  { id: 'a1', n: 'Nadir Cash', city: 'Béjaïa', tel: '0550 00 00 01', lim: 800000, days: 3, jour: new Date().getDay(), cash: ['Nadir06', 'Lina Bet'], cl: { 'Lina Bet': 250000 }, geo: '36.7509, 5.0567', adr: 'Rue de la Liberté' },
  { id: 'a2', n: 'Akli Services', city: 'Akbou', tel: '0550 00 00 02', lim: 500000, days: 3, cash: ['Akli1'], geo: '36.4575, 4.5347' },
  { id: 'a3', n: 'Sofiane Pay', city: 'El Kseur', tel: '0550 00 00 03', lim: 600000, days: 2, cash: ['Sofi06', 'Kseur Point'], geo: '36.6847, 4.8521' },
  { id: 'a4', n: 'Yanis Top', city: 'Amizour', tel: '0550 00 00 04', lim: 400000, days: 3, cash: [], geo: '36.6439, 4.9019' },
  { id: 'a5', n: 'Dihia Mobile', city: 'Tichy', tel: '0550 00 00 05', lim: 300000, days: 4, cash: ['Dihia1'] },
  { id: 'a6', n: 'Massi Recharge', city: 'Sidi Aïch', tel: '0550 00 00 06', lim: 500000, days: 3, cash: ['Massi'], off: 1 }
];

let n = 0;
const id = () => 'x' + (++n);
export const depots: Ligne[] = [
  { id: id(), a: 'a1', c: 'Nadir06', m: 200000, t: il_y_a(9), by: 'o' },
  { id: id(), a: 'a1', c: 'Lina Bet', m: 150000, t: il_y_a(5), by: 'o' },
  { id: id(), a: 'a1', c: 'Nadir06', m: 300000, t: il_y_a(1, 3), by: 'o' },
  { id: id(), a: 'a1', c: 'Lina Bet', m: 180000, t: il_y_a(0, 2), by: 's' },
  { id: id(), a: 'a2', c: 'Akli1', m: 250000, t: il_y_a(6), by: 'o' },
  { id: id(), a: 'a2', c: 'Akli1', m: 120000, t: il_y_a(4), by: 'o' },
  { id: id(), a: 'a3', c: 'Sofi06', m: 400000, t: il_y_a(2), by: 'o' },
  { id: id(), a: 'a3', c: 'Kseur Point', m: 250000, t: il_y_a(1), by: 'o' },
  { id: id(), a: 'a3', c: 'Sofi06', m: 90000, t: il_y_a(0, 1), by: 's' },
  { id: id(), a: 'a4', m: 100000, t: il_y_a(3), by: 'o' },
  { id: id(), a: 'a5', c: 'Dihia1', m: 80000, t: il_y_a(1), by: 'o' },
  { id: id(), a: 'a5', c: 'Dihia1', m: 50000, t: il_y_a(0, 5), by: 'o', x: 1, xb: 'o', xr: 'saisi deux fois' }
].map(d => ({ ...d, kind: 'dep', day: '' }));

export const paiements: Ligne[] = [
  { id: id(), k: 'p', a: 'a1', c: 'Nadir06', m: 200000, t: il_y_a(6), col: 'Salim' },
  { id: id(), k: 'p', a: 'a2', m: 100000, t: il_y_a(5) },
  { id: id(), k: 'p', a: 'a3', c: 'Sofi06', m: 300000, t: il_y_a(0, 4), col: 'Salim' },
  { id: id(), k: 'p', a: 'a5', m: 80000, t: il_y_a(0, 3), col: 'Salim' },
  { id: id(), k: 'c', a: 'a1', m: 12000, t: il_y_a(12), n: 'Commission du mois dernier' }
];

export const tresorerie: Ligne[] = [
  { id: id(), k: 't', usdt: 2000, buy: 255, cr: 262, t: il_y_a(4), n: 'Recharge USDT' },
  { id: id(), k: 't', auto: 1, m: 524000, usdt: 2000, buy: 255, cr: 262, t: il_y_a(0, 3), n: 'Détectée sur le compte maître' },
  { id: id(), k: 'e', cat: 'veh', m: 2500, t: il_y_a(0, 2), col: 'Salim', n: 'Carburant' },
  { id: id(), k: 'h', col: 'Salim', m: 200000, t: il_y_a(1), n: 'Remise à adem' }
];

export const promesses: Ligne[] = [
  { id: id(), a: 'a2', m: 150000, d: new Date(maintenant).toISOString().slice(0, 10), t: il_y_a(1), by: 'bot' }
];

export const reglages = { cashOpen: 350000, masterOpen: 2400000, colName: 'Salim', tourStart: '36.7509, 5.0567', tourMin: 35 };
