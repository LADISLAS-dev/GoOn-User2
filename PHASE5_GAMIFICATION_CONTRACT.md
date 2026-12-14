# Phase 5 — Contrat d’implémentation

## Modèles

### GamificationLevel
`key`, `name`, `icon`, `color`, `rank` (unique), `threshold` (points à vie), `benefits[]`, `active`, timestamps.
Défauts : explorer 0, bronze 500, silver 2000, gold 5000, platinum 10000, diamond 25000.

### GamificationBadge
`key`, `name`, `description`, `icon`, `rarity` (`common|rare|epic|legendary`), `condition { type, target }`, `pointsReward`, `active`, `sortOrder`.
Types de condition : `orders`, `reviews`, `visits`, `rewards_used`, `categories`, `follows`, `referrals`, `streak_days`, `missions`, `profile_complete`.

### GamificationMission
`key`, `name`, `description`, `icon`, `period` (`daily|weekly|monthly|seasonal`), `objective { type, target }`, `rewardPoints`, `seasonKey`, `startsAt`, `expiresAt`, `active`, `sortOrder`.
Types d’objectif : `orders`, `reviews`, `visits`, `rewards_used`, `categories`, `follows`, `referrals`, `profile_complete`, `badges`, `missions`.

### GamificationChallenge
`key`, `name`, `description`, `icon`, `scope` (`personal|city|neighborhood|merchant|friends`), `objectiveType` (`visits|new_businesses|reviews`), `target`, `companyId`, `city`, `neighborhood`, `startsAt`, `expiresAt`, `rewardPoints`, `active`.

### GamificationSeason
`key`, `name`, `description`, `startsAt`, `endsAt`, `active`, `rewardMultiplier`.

### UserGamification
`userId` unique, `lifetimePoints`, `levelKey`, `levelSince`, `streak { current, best, lastActiveDay, milestones[] }`, `badges [{ key, earnedAt }]`, `claimedMissions [{ key, periodKey, claimedAt, points }]`, `challenges [{ key, joinedAt, completedAt, claimedAt }]`, `history [{ type, title, key, points, at }]`, `stats` (dernier instantané), `computedAt`.
Index : `levelKey`, `badges.key`, `updatedAt`.

## Services

### `gamificationStatsService`
`collectCounts(userId)` : compteurs à vie (`orders`, `reviews`, `visits`, `rewardsUsed`, `follows`, `categories`, `referrals`, `profileComplete`) + `points`.
`collectActivity({ userId, from, to })` : listes légères de dates et `companyId` pour visites, commandes, avis, récompenses, abonnements. Plafond 5 000 par source.
`collectStreakDays(userId, days=180)` : jours `YYYY-MM-DD` UTC avec activité.
`collectProfileExtras(userId)` : nom, avatar, bio, points à vie.

### `gamificationProfileService`
`resolveLevel(levels, lifetimePoints)` pure.
`computeStreak(days, today, { graceDays: 1 })` pure : série courante, meilleure série.
`listLevels()`, `getProfile(userId)`, `syncProfile(userId)`, `getHistory(userId, {page, limit})`, `invalidate(userId)`.
Le profil est recalculé si `computedAt` date de plus de 5 minutes. Chaque badge ou niveau nouveau est enregistré une seule fois et notifié.

### `gamificationRewardService`
`grant({ userId, points, sourceType, sourceId, description })` : crédit idempotent dans le compte et le journal GoOn Rewards. Clé `gamification:<sourceType>:<userId>:<sourceId>`. Maximum 10 000 points par crédit. Types ajoutés au journal : `gamification_badge`, `gamification_mission`, `gamification_streak`, `gamification_challenge`.

### `gamificationMissionService`
`periodRange(period, now)`, `periodKey(period, now)`.
`listMissions(userId)` : définitions actives + progression + état réclamé.
`claimMission(userId, key)` : refuse si non terminé, réclame une seule fois, crédite, écrit l’historique, notifie.

### `gamificationChallengeService`
`listChallenges(userId)` : défis actifs + progression + adhésion.
`joinChallenge(userId, key)`, `claimChallenge(userId, key)`.
Progression : visites de la période, commerces distincts, avis. Filtre ville, quartier ou commerçant.

### `gamificationNotificationService`
`notify({ userId, type, title, message, key })` : catégorie `bonus`, déduplication `gamification:<type>:<key>`. Une notification par badge, niveau, jalon de série, mission réclamée et défi réclamé. Aucune notification répétée.

### `merchantGamificationService`
`getSummary(companyId, { days })` : répartition des niveaux, clients Gold/Platinum, badges, missions réclamées, récompenses utilisées, taux d’engagement, taux de retour, série de jours, top clients (nom, niveau, nombre de badges, missions). Aucun solde de points ni e-mail exposé.

### `gamificationAdminService`
`listAll()`, CRUD niveaux, badges, missions, défis, saisons, `ensureDefaults()`. Validation stricte, pas d’écrasement des règles modifiées.

## API utilisateur — `/gamification`
```
GET  /levels
GET  /me
GET  /me/history?page&limit
GET  /badges
GET  /missions
POST /missions/:key/claim
GET  /streak
GET  /challenges
POST /challenges/:key/join
POST /challenges/:key/claim
```

## API marchand — `/merchant`
```
GET /companies/:companyId/gamification?days=30|90|365
```
Permission : `customers:read` ou `analytics:read`.

## API admin — `/admin/gamification`
```
GET    /overview
GET    /levels        POST /levels        PATCH /levels/:id        DELETE /levels/:id
GET    /badges        POST /badges        PATCH /badges/:id        DELETE /badges/:id
GET    /missions      POST /missions      PATCH /missions/:id      DELETE /missions/:id
GET    /challenges    POST /challenges    PATCH /challenges/:id    DELETE /challenges/:id
GET    /seasons       POST /seasons       PATCH /seasons/:id       DELETE /seasons/:id
POST   /seed-defaults
```
Super administrateur uniquement. Chaque écriture est auditée.

## UI

- Mobile : `GoOnPremiumScreen` (niveau, progression, badges, missions, série, défis, historique). Entrée depuis GoOn Rewards et Profil.
- `merchant-web` : page Gamification (niveaux des clients, badges, missions, récompenses, engagement, top clients).
- `admin-web` : panneau Gamification avec cinq onglets et formulaires de création/édition.

## Défauts

Niveaux : Explorer 0, Bronze 500, Silver 2 000, Gold 5 000, Platinum 10 000, Diamond 25 000.

Badges : Premier achat, Premier avis, Premier parrainage, 10 visites, 50 visites, 100 visites, Client fidèle (10 commandes), Explorateur (5 catégories), Top contributeur (20 avis), Supporter local (5 abonnements), Utilisateur récompensé, Série 7, Série 30, Série 100, Maître des missions (10 missions).

Missions : avis quotidien, 3 visites hebdomadaires, récompense hebdomadaire, 3 avis mensuels, 2 catégories mensuelles, exploration saisonnière (10 visites), profil complet.

Défis : 5 nouveaux commerces ce mois (personnel), explorateur de ville (ville), 3 avis ce mois (personnel), défi commerçant (commerçant).

Saisons : saison courante trimestrielle, multiplicateur 1.
