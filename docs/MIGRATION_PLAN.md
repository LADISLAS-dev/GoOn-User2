# Plan de migration

## 1. Principe

La Phase 5 ajoute des collections et des index. Elle ne supprime aucune collection et ne renomme aucun champ existant.

Migration destructive : aucune.

## 2. Nouvelles collections

- `gamificationlevels`
- `gamificationbadges`
- `gamificationmissions`
- `gamificationchallenges`
- `gamificationseasons`
- `gamificationbonuses`
- `usergamifications`

Les modèles sont dans `backend/models/Gamification*.js` et `backend/models/UserGamification.js`.

## 3. Index ajoutés

| Collection | Index | Usage |
| --- | --- | --- |
| `businessevents` | `userId + eventType + occurredAt` | visites et activité utilisateur |
| `salesorders` | `createdBy + status + createdAt` | commandes d’un utilisateur |
| `goonrewardredemptions` | `userId + status + confirmedAt` | récompenses utilisées |
| `usergamifications` | `userId` unique | profil unique |
| `usergamifications` | `levelKey + updatedAt` | répartition marchande |
| `usergamifications` | `badges.key` | badges |
| `gamificationlevels` | `key`, `rank` uniques | configuration |
| `gamificationbadges` | `key` unique | configuration |
| `gamificationmissions` | `key` unique | configuration |
| `gamificationchallenges` | `key` unique | configuration |
| `gamificationseasons` | `key` unique | configuration |
| `gamificationbonuses` | `key` unique | configuration |

## 4. Création des index

```bash
cd backend
npm run db:indexes
```

Le script `backend/scripts/createIndexes.js` :

1. se connecte à `MONGODB_URI` ;
2. charge tous les modèles ;
3. appelle `createIndexes()` ;
4. affiche un rapport JSON ;
5. quitte avec le code 1 si un index échoue.

`createIndexes()` ajoute les index manquants. Il ne supprime pas les index existants.

## 5. Backfill

Aucun backfill obligatoire.

- Les profils `UserGamification` sont créés à la première ouverture de `/gamification/me`.
- Les niveaux marchands utilisent les points du compte si le profil n’existe pas encore.
- Les badges sont évalués lors de la synchronisation du profil.
- Les missions et défis sont calculés à la lecture.

Un backfill de confort peut être ajouté plus tard pour préchauffer les profils. Il n’est pas implémenté.

## 6. Données existantes

- `GoOnRewardsTransaction.sourceType` accepte quatre nouvelles valeurs : `gamification_badge`, `gamification_mission`, `gamification_streak`, `gamification_challenge`.
- Aucune donnée existante n’est réécrite.
- Les anciens index `clerkId_1` et `username_1` sont supprimés au démarrage par `backend/config/database.js`.

## 7. Rétention et TTL

Aucun TTL n’est appliqué aujourd’hui.

Plan proposé, à valider avant application :

| Collection | Rétention proposée | Raison |
| --- | --- | --- |
| `businessevents` | 180 jours | volume élevé, analytics historiques |
| `businessanalytics events` | 365 jours | rapports annuels |
| `notifications` | 180 jours | historique utilisateur |
| `auditlogs` | 365 jours | conformité |
| `mediaassets` | selon politique | stockage coûteux |

Ne pas ajouter de TTL sans validation produit et sans vérifier les dépendances.

## 8. Vérifications

```javascript
// mongosh
db.usergamifications.countDocuments()
db.usergamifications.getIndexes()
db.gamificationlevels.countDocuments()
db.businessevents.getIndexes()
db.salesorders.getIndexes()
db.goonrewardredemptions.getIndexes()
```

Vérifier aussi :

- `/health/ready` renvoie 200 ;
- `/gamification/me` répond pour un utilisateur de test ;
- `/merchant/companies/:id/gamification` répond pour une entreprise de test ;
- `/admin/gamification/overview` répond pour un Super Admin.

## 9. Rollback

1. Redéployer l’ancien backend.
2. Laisser les nouvelles collections et les index en place : l’ancien code les ignore.
3. Ne supprimer les collections que si leur contenu n’est plus nécessaire.
4. Restaurer une sauvegarde Atlas si une écriture incorrecte est constatée.

## 10. Limites

- Pas de test sur une copie de production.
- Pas de script de backfill.
- Pas de TTL.
- Les index doivent être créés manuellement après le déploiement.
