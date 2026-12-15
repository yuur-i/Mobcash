# managment.io : toutes les fonctions et comment Moby y accède

Relevé le 2026-12-15 (lecture seule, compte d'adem). Le site n'a que 5 pages : Home page, List of EPOSes, Pre-payment structure, Deposit history et Profit report.
Tous les appels se font en POST JSON avec les cookies du site et l'en-tête `X-Requested-With: XMLHttpRequest`. Une réponse `is_guest:true` veut dire que la session est déconnectée.

## Accès depuis Moby
- Données synchronisées toutes les 5 min, sans attente : `rpc app_site_state(p_day)` (tables site_epos, site_deposits, site_sync).
- Données à la demande : `rpc app_site_request(p_action, p_params)` renvoie un id ; ensuite `rpc app_site_result(p_id)` donne `{status, result, error}`. AutoMob exécute la demande sur le téléphone (en quelques secondes si AutoMob est connecté).
  Les actions `read`, `get` et `discover` sont réservées au propriétaire. Seules les lectures sont acceptées : aucune action ne déplace d'argent.

## 1. Liste des EPOS : `read {path:'/en/admin/report/cashboxlist', body:{fin_group_id:null,country_id:null,city_id:null,ref_id:null,kassa_id:null,teamId:null}}`
AutoMob relance l'appel lui-même jusqu'au résultat. La réponse contient `result.count` (124 aujourd'hui, EPOS supprimés compris) et `result.data[]`.
Champs utiles d'une ligne :
- `name` (« Timezrit - bddkaci »), `cityName`, `adress` ;
- `cashdeskId[0].name` = numéro de l'EPOS ;
- `imperiumBalanceRaw` = solde de pré-paiement, celui que l'on crédite (9 225,03) ;
- `balanceRaw` = solde du compte EPOS ;
- `online` Yes/No, `deleted` Yes/No, `blockTypeName`, `kassaDeleteDt` ;
- `cashierLogin`, `cashierId` ;
- `lastOperationDt` (« 2026-12-15 01:37:00 »), `kassaCreateDt` ;
- `balanceControl`, `phoneLink`, `verifyAgent` (Yes/No), `finName` / `finId` (173147).

## 2. Structure de pré-paiement (soldes) : `tree {}`
Équivaut à `getimperiumtree {id:133463}`. La réponse est `data["173147"]` avec `ostatok` (solde du compte maître) et `children[]`, où chaque élément contient `{cashdeskId, cashdeskName, finGroupId, ostatok, deleted, isCashdesk}`.

## 3. Historique des dépôts : `history {dateFrom:'DD.MM.YYYY', dateTo:'DD.MM.YYYY', kassaIds?}`
La réponse est `data[]`, où chaque élément contient `{date, agentFrom, kassaTo, kassaName, nameAgentTo, summa_sort, adminLogin}`. Il est aussi synchronisé dans site_deposits.

## 4. Rapport de profit : `read {path:'/en/admin/report/reportbyprofit', body:{date_from:'01.12.2026', date_to:'15.12.2026', fin_group:[173147], kassa:[], showTotal:false}}`
Le site répond d'abord par un `guid`. AutoMob relance l'appel avec ce guid et transforme `data` (une chaîne JSON) en tableau.
- Avec `fin_group:[173147]`, on obtient une ligne par EPOS et par jour (274 lignes du 1er au 15 décembre).
- Avec `fin_group:[]`, on obtient seulement les totaux.
- Champs d'une ligne :
  - `kassaId`, `name` (« Timezrit - bddkaci (DZDM) »), `dt` (« 2026-12-01 » ou « Total by fingroup ») ;
  - `rowTypeId` : 0 = ligne d'un EPOS, 2 = total ;
  - `sumDepIn` (dépôts joueurs), `sumDepOut` (retraits joueurs), `procDep` (5 %), `procDepOut` (2 %) ;
  - `nachislDepAgent` (commission), `nachislDepFraudAgent` (exclu), `itogoNachislAgent` (total crédité à l'agent).
- Exemple du 1er au 15 décembre : dépôts 15 477 312,52 ; retraits 10 361 718,50 ; commission 981 100 ; exclu −8 203,75 ; total crédité 972 896,25.

## 5. Opérations qui déplacent de l'argent ou modifient le site (NON exposées pour l'instant)
- Dépôt sur un EPOS : `imperiumreplenish {agent_from:173147, kassa_to, fingroup_to, summa>0}`. Il est déjà en place par la file de paiement (bot, Moby, AutoMob).
- **Retrait du pré-paiement d'un EPOS** : même endpoint avec `summa < 0`, à condition que |summa| ≤ `ostatok` de l'EPOS. Le site le permet ; ce n'est pas encore branché.
- Transfert vers un autre nœud (`is_translate`) : même endpoint, la cible étant choisie dans une liste. À vérifier avant tout usage.
- Retirer ou remettre un EPOS dans la structure : `imperiumdelete {kassa_id, is_del}`. Pas encore branché.

Pages absentes : il n'existe ni « session list » ni « cashbox movement » (404) ; la colonne « Report » renvoie vers des pages qui n'existent pas sur ce compte.
