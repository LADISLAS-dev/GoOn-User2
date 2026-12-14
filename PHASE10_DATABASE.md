# PHASE 10 — BASE DE DONNÉES ENTERPRISE

Base : MongoDB via Mongoose.  
Principe : collections nouvelles uniquement. Aucune migration destructive.

## 1. Vue d’ensemble

| Collection | Rôle | Écriture |
|---|---|---|
| `enterprisesnapshots` | Cache des vues coûteuses | API et worker |
| `enterprisegoals` | Objectifs admin, commerçant et client | API |
| `enterpriseworkflows` | Définition versionnée des automatisations | API |
| `enterpriseworkflowruns` | Simulations, exécutions et historique | API |

## 2. EnterpriseSnapshot

Champs :

| Champ | Type | Rôle |
|---|---|---|
| `scope` | enum `admin`, `merchant`, `customer` | Propriétaire logique |
| `subjectKey` | string ≤ 80 | `platform`, `companyId` ou `userId` |
| `kind` | enum `executive`, `merchant_360`, `customer_360`, `health`, `monitoring` | Type de vue |
| `periodDays` | number 1–365 | Fenêtre |
| `data` | Mixed | Résultat complet sérialisé |
| `generatedAt` | Date | Date de calcul |
| `expiresAt` | Date | Fin logique du cache |
| `createdAt`, `updatedAt` | Date | Suivi Mongoose |

Index :

- unique : `{ scope: 1, subjectKey: 1, kind: 1, periodDays: 1 }` ;
- TTL : `{ expiresAt: 1 }` avec `expireAfterSeconds: 604800` (7 jours).

Le TTL supprime les snapshots 7 jours après leur expiration logique. Une lecture ne sert jamais un snapshot dont `expiresAt` est dépassé.

Durées :

| Vue | Durée de cache |
|---|---|
| Admin exécutif | 6 h |
| Merchant 360 | 15 min |
| Customer 360 | 10 min |

## 3. EnterpriseGoal

Champs :

| Champ | Type | Contrainte |
|---|---|---|
| `scope` | enum admin/merchant/customer | requis |
| `subjectKey` | string ≤ 80 | requis, indexé |
| `title` | string 2–120 | requis |
| `description` | string ≤ 500 | optionnel |
| `metric` | enum | requis |
| `targetValue` | number > 0 | requis |
| `currentValue` | number ≥ 0 | défaut 0 |
| `unit` | string ≤ 24 | défaut `number` |
| `deadline` | Date ou null | optionnel |
| `status` | active/completed/paused/cancelled | défaut active |
| `rewardPoints` | 0–100 000 | défaut 0 |
| `notifyOnComplete` | booléen | défaut true |
| `completedAt` | Date ou null | automatique |
| `createdBy`, `updatedBy` | ObjectId User | audit |
| `metadata` | Mixed | extension |

Métriques : `revenue`, `orders`, `customers`, `retention`, `health_score`, `rewards`, `campaigns`, `appointments`, `lifetime_value`, `custom`.

Index :

- `{ scope: 1, subjectKey: 1, status: 1, deadline: 1 }` ;
- `{ deadline: 1, status: 1 }`.

La progression n’est pas un champ stocké dans les snapshots. Elle est calculée à la lecture et mise à jour par `/goals/sync`.

## 4. EnterpriseWorkflow

Champs principaux :

| Champ | Type | Rôle |
|---|---|---|
| `companyId` | ObjectId Company | requis, isolation |
| `name` | string 2–120 | requis |
| `description` | string ≤ 500 | optionnel |
| `status` | draft/active/paused | défaut draft |
| `trigger` | objet `type`, `config` | déclencheur |
| `conditions` | tableau | max 20 |
| `actions` | tableau | max 20 |
| `version` | number ≥ 1 | incrémenté à chaque mise à jour |
| `approvalRequired` | booléen | défaut true |
| `lastSimulationAt` | Date | suivi |
| `lastRunAt` | Date | suivi |
| `runCount` | number | compteur |
| `createdBy`, `updatedBy` | ObjectId User | audit |
| `archivedAt` | Date | archivage |

Condition : `field`, `operator`, `value`, sans `_id` de sous-document.  
Action : `type`, `title`, `message`, `delayMinutes`, `config`.

Index :

- `{ companyId: 1, status: 1, updatedAt: -1 }` ;
- `{ status: 1, 'trigger.type': 1 }`.

## 5. EnterpriseWorkflowRun

Champs :

| Champ | Type | Rôle |
|---|---|---|
| `workflowId` | ObjectId | requis |
| `workflowVersion` | number | version exécutée |
| `companyId` | ObjectId | isolation |
| `idempotencyKey` | string ≤ 180 | unique |
| `mode` | simulation/execution | type de run |
| `status` | simulated/executed/partial/failed/skipped | résultat |
| `matched` | booléen | conditions |
| `context` | Mixed | données d’entrée |
| `conditionResults` | tableau | preuve par condition |
| `actionResults` | tableau | résultat par action |
| `error` | string ≤ 500 | erreur globale |
| `startedAt`, `finishedAt` | Date | durée |

Index :

- unique : `{ idempotencyKey: 1 }` ;
- `{ workflowId: 1, createdAt: -1 }` ;
- `{ companyId: 1, status: 1, createdAt: -1 }`.

L’unicité de `idempotencyKey` protège contre un double envoi réseau. Le service vérifie d’abord la clé, puis la base applique la contrainte unique en cas de course.

## 6. Données non modifiées

Aucune collection existante n’est migrée. Les lectures utilisent :

`User`, `Company`, `Customer`, `Product`, `SalesOrder`, `SalesOrderPayment`, `Appointment`, `CompanySubscription`, `AccountSubscription`, `MarketingAutomation`, `GoOnRewardOffer`, `GoOnRewardRedemption`, `GoOnRewardsAccount`, `GoOnRewardsTransaction`, `UserGamification`, `Notification`, `FeedbackEntry`, `SupportTicket`, `AIHistory`, `AIJob`, `AuditLog`, `BusinessTask`.

## 7. Rétention et volume

- Snapshots : expiration logique + suppression TTL 7 jours.
- Runs de workflow : conservés pour l’historique ; aucune purge automatique n’est configurée.
- Simulations : également conservées comme runs.
- Objectifs : conservés ; statut `cancelled` au lieu d’une suppression.
- Workflows : archivage, pas de suppression physique.

Recommandation : ajouter une purge des runs de plus de 365 jours si le volume devient important. Cette purge n’est pas implémentée.

## 8. Index en production

Script fourni :

```bash
cd backend
node scripts/createEnterpriseIndexes.js
```

Il crée les index des quatre modèles. Il ne modifie pas les collections existantes.

## 9. Confidentialité

`Customer 360` contient des données personnelles : email, achats, notifications, tickets, récompenses. L’accès est limité au client concerné ou au super-admin. Les réponses portent `Cache-Control: private, no-store`. Les snapshots client sont stockés en clair dans MongoDB, comme les collections existantes. Aucun chiffrement de champ supplémentaire n’est ajouté en Phase 10.
