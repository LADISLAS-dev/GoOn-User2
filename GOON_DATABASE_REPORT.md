# GoOn — Rapport base de données (Phase 9)

Date : 12 décembre 2026  
Base auditée : MongoDB Atlas, base de développement/production locale. Aucune migration n’a été exécutée sur Atlas dans cette phase.

## 1. Inventaire

| Élément | Valeur constatée |
|---|---:|
| Modèles Mongoose | **112** |
| Déclarations d’index composés `.index(...)` | **208** |
| Index de champ `index: true` | **246** |
| Total de déclarations d’index | **454** |
| Index `unique: true` | **81** |
| Index TTL (`expireAfterSeconds`) | **13** |
| Occurrences de sessions/transactions | **118** |

L’audit a également relevé **84 index simples potentiellement redondants** avec des index composés. Ils n’ont pas été supprimés : une suppression à l’aveugle peut casser une requête ou une contrainte d’unicité. La liste doit être validée avec le profiler MongoDB avant migration.

## 2. Corrections de schéma

### 2.1 Livraisons webhook

Fichier : `backend/models/WebhookDelivery.js`

Ajout :

```js
webhookDeliverySchema.index(
  { eventId: 1, endpointId: 1 },
  { unique: true, partialFilterExpression: { replayedFrom: null } },
);
```

Objectif : une seule livraison normale par événement et par endpoint. Les rejeux ont `replayedFrom` non nul et restent autorisés.

Index existants conservés :

- `{ endpointId, createdAt }` ;
- `{ status, availableAt, leaseUntil }` ;
- `{ applicationId, status, createdAt }`.

### 2.2 Messages d’intégration

Fichier : `backend/models/IntegrationMessage.js`

- ajout des champs `leaseToken` et `leaseUntil` ;
- ajout du statut `processing` ;
- index `{ status, availableAt, leaseUntil }` à la place de `{ status, availableAt }`.

### 2.3 Digest notifications

Fichier : `backend/models/User.js`

Ajout :

```js
userSchema.index({
  'notificationPreferences.digestEnabled': 1,
  'notificationPreferences.masterEnabled': 1,
  _id: 1,
});
```

Cet index couvre le filtre du worker et la pagination par curseur `_id`.

### 2.4 Rappels de rendez-vous

Fichier : `backend/models/Appointment.js`

Ajout :

```js
appointmentSchema.index({ status: 1, date: 1 });
```

Le champ `date` reste une **chaîne**. La fenêtre de rappel compare des chaînes ISO 8601. Les rendez-vous enregistrés avec un format localisé non ISO pourraient être ignorés par le worker. Une migration vers `Date` est recommandée, mais n’a pas été faite pour ne pas casser les clients existants.

### 2.5 Entreprise

Fichier : `backend/models/company.js`

Suppression du doublon de définition `serviceCategories`. La dernière définition écrasait la première ; le comportement fonctionnel est conservé.

## 3. Transactions et idempotence

Points favorables :

- 118 usages de sessions/transactions dans le backend ;
- rewards et gamification utilisent des écritures atomiques ;
- les webhooks utilisent des leases ;
- les retries messaging utilisent un lease ;
- les livraisons webhook utilisent un upsert ;
- les campagnes Growth ont une transition d’état contrôlée.

Points à surveiller :

- les doubles paiements Stripe/PayPal dépendent des clés d’idempotence fournisseur et des handlers webhook ; aucun test Sandbox n’a été exécuté ;
- les doubles récompenses, badges, missions et commandes n’ont pas été rejoués sur une vraie base pendant cette phase ;
- les index uniques sont la dernière barrière contre les doublons, mais ils ne remplacent pas une transaction métier.

## 4. Migration production

### Étape 1 — Sauvegarde

```bash
mongodump --uri="$MONGODB_URI" --out=/backup/goon-$(date +%F)
```

Tester la restauration sur une base staging avant toute écriture.

### Étape 2 — Détecter les doublons webhook

```javascript
// mongosh
use goon
db.webhookdeliveries.aggregate([
  { $match: { replayedFrom: null } },
  { $group: {
      _id: { eventId: "$eventId", endpointId: "$endpointId" },
      count: { $sum: 1 },
      ids: { $push: "$_id" }
  } },
  { $match: { count: { $gt: 1 } } }
])
```

Ne supprimer que les doublons dont le statut est `delivered`, ou conserver la livraison la plus avancée. Journaliser chaque suppression.

### Étape 3 — Créer les index

Les index sont déclarés dans les modèles. Selon la configuration Mongoose, ils sont créés au démarrage. En production, préférer une création explicite :

```javascript
await WebhookDelivery.syncIndexes();
await IntegrationMessage.syncIndexes();
await User.syncIndexes();
await Appointment.syncIndexes();
```

`syncIndexes()` supprime les index qui ne sont plus déclarés. **Ne pas l’exécuter sans revue** : utiliser `createIndexes()` si la suppression n’est pas voulue.

### Étape 4 — Valider

```javascript
db.webhookdeliveries.getIndexes()
db.integrationmessages.getIndexes()
db.users.getIndexes()
db.appointments.getIndexes()
```

Puis vérifier les plans :

```javascript
db.appointments.find({ status: "pending", date: { $gte: "...", $lte: "..." } }).explain("executionStats")
db.integrationmessages.find({ status: "retry", availableAt: { $lte: new Date() } }).explain("executionStats")
```

## 5. Rollback

- Webhook : `db.webhookdeliveries.dropIndex("eventId_1_endpointId_1")`.
- Messaging : recréer `{ status: 1, availableAt: 1 }`, supprimer `{ status: 1, availableAt: 1, leaseUntil: 1 }`.
- Digest : supprimer l’index préférences + `_id`.
- Rendez-vous : supprimer `{ status: 1, date: 1 }`.
- Les champs `leaseToken` et `leaseUntil` peuvent rester : ils sont optionnels et sans effet si le code est rollbacké.

Le rollback du code doit précéder ou accompagner la suppression des index, jamais l’inverse.

## 6. Risques restants

### P1 — Index unique et doublons existants

Tant que les doublons ne sont pas nettoyés, la création de l’index unique échoue. L’upsert réduit les nouveaux doublons, mais ne supprime pas les anciens.

### P1 — Date de rendez-vous en chaîne

La fenêtre de rappel suppose un format ISO. Les anciennes valeurs non ISO peuvent ne plus être scannées. Une migration `string -> Date` avec validation est nécessaire.

### P2 — Index redondants

84 index simples sont candidats à la suppression. Chaque suppression doit être précédée d’un `explain` et d’une période d’observation.

### P2 — TTL

13 index TTL existent. Leurs durées n’ont pas été revues une par une. Vérifier notamment les usages, l’audit et les messages d’intégration.

### P2 — Taille des documents

Les payloads webhook sont stockés en `Mixed` et plafonnés par la réponse, pas par le payload entrant. Un événement métier volumineux peut produire un document proche de la limite Mongo de 16 Mo. Une validation de taille d’événement est recommandée.

### P3 — Collections inutiles

Aucune collection inutilisée n’a été supprimée. Le nettoyage nécessite une analyse d’usage sur Atlas.

## 7. Ce qui n’a pas été vérifié

- Aucune migration exécutée sur Atlas.
- Aucun `explain` sur la base de production.
- Aucun test de restauration de sauvegarde.
- Aucun test de charge sur les index.
- Les 11 tests MongoDB locaux sont ignorés faute de disque suffisant.
