/* Plus : tout ce qui n'est pas la saisie quotidienne, rangé par thème. */
import { C, h, fDT, menuRow, prevMonth } from '../lib.js';
import { S, X, owner, can, canTour, canVal, pending, active, opName, colName } from '../state.js';
import { sheetVehicle } from './tournee.js';
import { go } from '../main.js';
import { sheetPending, sheetJournal } from '../sheets/ops.js';
import { sheetMgmt, sheetImport, sheetCommHub } from '../sheets/imports.js';
import { sheetSettings, sheetTheme, backup } from '../sheets/settings.js';
import { regroupPlan, sheetRegroup, dupPlan, sheetDup } from '../sheets/cleanup.js';
import { sheetAgentEdit } from '../sheets/agent.js';
import { sheetCloseDay, sheetAudit } from '../sheets/extra.js';
import { sheetLang } from '../i18n.js';
import { sheetSite } from '../sheets/site.js';

const group = (title, ...rows) => { const r = rows.flat().filter(Boolean); return r.length ? [h('p', { class: 'section-title' }, title), h('section', { class: 'card flush' }, h('div', { class: 'rows' }, r))] : null; };

export function vPlus() {
  if (!owner()) return [
    group('Mon activité', menuRow('list', 'Mon journal du jour', 'Mes dépôts d’aujourd’hui', sheetJournal),
      canVal() ? menuRow('check', 'Dépôts à valider', pending().length ? pending().length + ' en attente' : 'Rien en attente', sheetPending, pending().length || null) : null,
      canTour() ? menuRow('car', 'Ma tournée', 'Agents à visiter, itinéraire, argent en main', () => go('tournee')) : null,
      canTour() ? menuRow('car', 'Carburant / véhicule', 'Noter un plein payé avec l’argent ramassé', () => sheetVehicle(colName())) : null,
      can('rep') ? menuRow('chart', 'Rapports', 'Dépôts et encaissements', () => go('rapports')) : null),
    group('Compte', menuRow('user', 'Mon compte', 'Mot de passe, échanges, déconnexion', sheetSettings), menuRow('moon', 'Apparence', 'Clair, sombre ou automatique', sheetTheme), menuRow('user', 'Langue / اللغة', 'Français ou arabe', sheetLang))
  ];
  const pend = pending().length, lm = S.D.reduce((m, d) => d.mg && d.t > m ? d.t : m, 0), pm = prevMonth();
  const miss = new Date().getDate() >= 3 ? active().filter(a => S.D.some(o => !o.x && o.a === a.id && C.monthKey(o.t) === pm) && !S.O.some(o => o.k === 'm' && !o.x && o.a === a.id && o.month === pm)).length : 0;
  const plan = regroupPlan().length, dups = dupPlan().length;
  return [
    group('Contrôle du jour',
      menuRow('check', 'Dépôts à valider', pend ? 'Saisis par ' + opName() : 'Rien en attente', sheetPending, pend || null),
      menuRow('list', 'Journal du jour', 'Toutes les opérations d’aujourd’hui', sheetJournal),
      menuRow('clock', 'Clôture de la journée', S.CLOS[C.dayKey(Date.now())] ? 'Clôturée aujourd’hui' : 'Compter les espèces et figer le jour', sheetCloseDay),
      X.cloud ? menuRow('file', 'Journal des modifications', 'Qui a ajouté, modifié ou annulé quoi', () => sheetAudit()) : null),
    group('Imports',
      X.cloud ? menuRow('wallet', 'Site management en direct', 'Soldes réels, écarts, payer sur le site', sheetSite) : null,
      menuRow('upload', 'Site management', lm ? 'Dernier dépôt importé : ' + fDT(lm) : 'Deposit history ou Profit report', sheetMgmt, !lm || Date.now() - lm > 36 * 3600000 ? '!' : null, 'bad'),
      menuRow('telegram', 'Groupe Telegram', 'Historique JSON exporté de Telegram Desktop', sheetImport)),
    group('Finances',
      menuRow('percent', 'Commissions', miss ? miss + ' agent(s) à saisir pour ' + pm : 'Importer le Profit report ou saisir', sheetCommHub, miss || null),
      menuRow('chart', 'Rapports et conseils', 'Bénéfice, détail par agent, 14 jours', () => go('rapports')),
      menuRow('wallet', 'Caisse et soldes', 'Espèces, management, USDT, dépenses', () => go('caisse')),
      menuRow('car', 'Tournée de ramassage', 'Qui visiter, itinéraire, espèces chez ' + colName() + ', carburant', () => go('tournee'))),
    group('Agents',
      menuRow('users', 'Nouvel agent', 'Créer une fiche à la main', () => sheetAgentEdit()),
      plan ? menuRow('merge', 'Comptes à regrouper', plan + ' compte(s) selon votre liste', sheetRegroup, plan) : null,
      dups ? menuRow('alert', 'Doublons', dups + ' doublon(s) à nettoyer', sheetDup, dups, 'bad') : null),
    group('Application',
      menuRow('gear', 'Réglages', 'Opérateurs, valeurs par défaut, noms des comptes', sheetSettings),
      menuRow('save', 'Sauvegarde complète', 'Télécharger toutes les données (JSON)', backup),
      menuRow('moon', 'Apparence', 'Clair, sombre ou automatique', sheetTheme),
      menuRow('user', 'Langue / اللغة', 'Français ou arabe', sheetLang))
  ];
}
