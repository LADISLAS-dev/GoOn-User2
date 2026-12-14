# GoOn — Rapport de scalabilité (Phase 9)

Date : 12 décembre 2026  
Aucun test de charge multi-instances n’a été exécuté. Ce rapport décrit les limites structurelles, les changements réalisés et les prérequis par palier.

## 1. Architecture actuelle

- Un processus Node.js Render sert l’API HTTP.
- Les workers tournent **dans le même processus** quand `WORKERS_ENABLED=true`.
- `render.yaml` force `numInstances: 1` pour éviter des workers dupliqués.
- MongoDB Atlas est la source de vérité.
- Les files sont représentées par des collections MongoDB avec leases :
  - webhooks : `WebhookDelivery` ;
  - messages : `IntegrationMessage` ;
  - campagnes : `MarketingAutomation` ;
  - digest : lease sur `User` ;
  - événements métier : `BusinessEvent`.
- Aucun Redis ni courtier de messages dédié n’est utilisé.

## 2. Ce que la Phase 9 améliore

| Contrainte | Changement |
|---|---|
| Scans complets | digest 250 utilisateurs/tick, rappels 500 rendez-vous/tick |
| Workers concurrents | leases webhook, messaging, digest et campagnes |
| Doublons | index unique partiel et upsert webhook |
| Connexions Mongo | pool borné (20 max, 2 min) |
| Redémarrage | reprise des leases expirés et campagnes bloquées |
| Monitoring | métriques Prometheus valides, readiness avec état des workers |

Ces changements rendent le système **plus sûr à 1 instance** et **compatible avec plusieurs instances**, mais ne suffisent pas pour 100 000 ou 1 million de commerces.

## 3. Paliers

### 100 commerces

État : architecture actuelle suffisante.

Prérequis :

- 1 instance Render ;
- Atlas tier avec backups ;
- alertes CPU, mémoire, Mongo, erreurs 5xx ;
- surveillance des workers.

Risque principal : aucun. C’est le palier cible immédiat.

### 1 000 commerces

État : architecture actuelle probablement suffisante avec surveillance.

Actions recommandées :

- séparer les workers du processus HTTP ;
- ajouter un cache pour les catalogues et catégories ;
- vérifier les agrégations analytics ;
- passer à une instance Render supérieure ;
- surveiller la taille des collections `BusinessEvent`, `Notification`, `AuditLog`.

Les scans digest/rappels sont désormais bornés, mais restent proportionnels au nombre d’utilisateurs actifs.

### 10 000 commerces

État : **non prêt sans travaux**.

Actions nécessaires :

- service worker dédié, scalable horizontalement ;
- file de messages durable (Redis/BullMQ, SQS ou équivalent) pour les envois ;
- cache partagé (Redis) pour les sessions chaudes, catalogues et quotas ;
- réplicas MongoDB et index validés par `explain` ;
- partitionnement des événements et des notifications ;
- rate limiting distribué ;
- métriques par tenant et par file ;
- tests de charge à 10 000 commerces.

### 100 000 commerces

État : **nécessite une refonte d’infrastructure**.

Actions :

- sharding MongoDB ou collections partitionnées par tenant ;
- workers événementiels, pas de polling toutes les minutes ;
- stockage objet pour médias et exports ;
- files séparées e-mail, SMS, push, webhooks ;
- budgets de requêtes par tenant ;
- cache multi-niveaux ;
- observabilité distribuée (traces, correlation IDs) ;
- plan de capacité et tests de panne.

### 1 million d’utilisateurs

État : **hors de portée de l’architecture actuelle**.

Actions :

- architecture multi-services ou modulaire avec workers indépendants ;
- événements asynchrones et idempotents de bout en bout ;
- sharding par entreprise ou par région ;
- CDN pour les assets ;
- rate limiting et quotas distribués ;
- stockage analytics séparé (OLAP) ;
- SLO, alerting 24/7 et astreinte ;
- tests de chaos et de reprise après sinistre.

## 4. Goulots d’étranglement identifiés

### P1 — Workers dans le processus web

Le CPU des campagnes, digest, rappels et webhooks peut dégrader les requêtes HTTP. À partir de 1 000 commerces, séparer les workers est la priorité.

### P1 — Files MongoDB

Les collections servent de files avec polling. C’est simple et idempotent, mais coûteux à volume élevé : lectures répétées, index à maintenir, pas de priorité native.

### P1 — Cache absent

Aucun cache partagé. Chaque instance interroge MongoDB. À plusieurs instances, les caches mémoire divergent.

### P2 — Rate limiting local

`express-rate-limit` utilise la mémoire du processus. Avec plusieurs instances, la limite réelle est multipliée par le nombre d’instances. Il faut un store partagé.

### P2 — Analytics

Les agrégations sur commandes, notifications et événements peuvent devenir coûteuses. Elles n’ont pas été profilées sur de gros volumes.

### P2 — Index

454 déclarations d’index, dont 84 candidats redondants. Trop d’index ralentit les écritures. Une revue par collection est nécessaire.

## 5. Plan de montée en charge recommandé

1. **Maintenant** : 1 instance, sauvegardes, alertes, tests staging.
2. **Palier 1 000** : service worker séparé + cache Redis + rate limit partagé.
3. **Palier 10 000** : file durable + partitionnement + tests de charge.
4. **Palier 100 000** : sharding, workers spécialisés, OLAP.
5. **Palier 1M** : architecture distribuée, SLO, chaos engineering.

## 6. Ce qui n’a pas été testé

- Aucun test avec 100, 1 000, 10 000 ou 100 000 commerces.
- Aucun test multi-instances Render.
- Aucun test de file saturée.
- Aucun test de reprise après crash de worker en production.
- Aucun test de charge HTTP.
- Aucune mesure de coût Atlas ou Render.
