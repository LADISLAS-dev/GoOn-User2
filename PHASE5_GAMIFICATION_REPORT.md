# Phase 5 — Gamification Enterprise

Rapport final. Phase 6 non commencée.

Documents liés : `PHASE5_GAMIFICATION_AUDIT.md` (audit et code review) et `PHASE5_GAMIFICATION_CONTRACT.md` (contrat technique).

## 1. Audit

L’audit complet est dans `PHASE5_GAMIFICATION_AUDIT.md`.

Constats P0 corrigés :

- absence de niveaux utilisateur configurables ;
- absence de badges, missions, séries et défis ;
- absence de page Premium.

Constats P1 corrigés :

- absence de configuration administrateur ;
- absence de notifications d’engagement ;
- absence d’indicateurs marchands ;
- données d’activité dispersées sans service commun ;
- risque de calcul répété à chaque ouverture ;
- seuils de niveau codés en dur à plusieurs endroits.

P2 et P3 documentés, non bloquants : défi entre amis, partage social, classement public, libellés de niveau historiques.

## 2. Code review

- Aucune fonctionnalité existante retirée ou modifiée dans son comportement.
- Le moteur est additif : nouvelles collections, nouveau namespace `/gamification`, nouvelles routes admin et une route marchande ajoutée.
- Les services existants sont réutilisés : `GoOnRewardsAccount`, journal GoOn Rewards, `notifyRewardsEvent`, `notificationEngine`, `resolveCompanyAccess`, `logAuditEvent`.
- Les crédits de points passent par une clé d’idempotence. Un double clic ou un nouvel essai ne crédite pas deux fois.
- Seule extension de contrat existante : quatre valeurs ajoutées à l’énumération `sourceType` du journal GoOn Rewards.
- Les pages lourdes restent découpées. Aucun nouveau paquet de dépendance n’a été ajouté.

## 3. Nouveaux modèles

- `GamificationLevel` : nom, icône, couleur, rang, seuil, avantages, état.
- `GamificationBadge` : description, icône, rareté, condition, récompense, état.
- `GamificationMission` : période, objectif, cible, récompense, dates, saison.
- `GamificationChallenge` : portée personnelle, ville, quartier, commerçant ou amis, objectif, dates.
- `GamificationSeason` : période, multiplicateur, état.
- `GamificationBonus` : palier de série et points offerts.
- `UserGamification` : niveau, points à vie, série, badges obtenus, missions réclamées, défis, historique, statistiques et date de calcul.

Index ajoutés : niveau, badge obtenu, date de mise à jour, saison, seuil de bonus, commerçant du défi.

## 4. APIs

### Utilisateur — `/gamification`

```text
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

### Marchand — `/merchant`

```text
GET /companies/:companyId/gamification?days=30|90|365
```

Permission : `customers:read` ou `analytics:read`.

### Admin — `/admin/gamification`

```text
GET    /overview
GET    /levels       POST /levels       PATCH /levels/:id       DELETE /levels/:id
GET    /badges       POST /badges       PATCH /badges/:id       DELETE /badges/:id
GET    /missions     POST /missions     PATCH /missions/:id     DELETE /missions/:id
GET    /challenges   POST /challenges   PATCH /challenges/:id   DELETE /challenges/:id
GET    /bonuses      POST /bonuses      PATCH /bonuses/:id      DELETE /bonuses/:id
GET    /seasons      POST /seasons      PATCH /seasons/:id      DELETE /seasons/:id
POST   /seed-defaults
```

Super administrateur uniquement. Chaque écriture est auditée.

## 5. Interface utilisateur

Nouvelle page `GoOnPremiumScreen` dans l’application mobile :

- niveau actuel, icône, couleur, points à vie ;
- prochain niveau, points restants, barre de progression ;
- avantages du niveau ;
- série actuelle, meilleure série, prochain palier, règle de tolérance ;
- missions quotidiennes, hebdomadaires, mensuelles et saisonnières avec progression et bouton de réclamation ;
- défis avec adhésion et réclamation ;
- badges obtenus et badges verrouillés ;
- statistiques personnelles et historique.

Points d’entrée ajoutés dans GoOn Rewards et dans le profil. Les textes existent en français et en anglais. Aucun test sur appareil physique n’a été fait.

## 6. Merchant

Nouvelle page `Gamification` dans `merchant-web` :

- clients engagés ;
- clients Gold et Platinum ;
- badges obtenus, missions réclamées, récompenses utilisées ;
- répartition des niveaux ;
- taux d’engagement, taux de retour, série moyenne ;
- classement des badges ;
- top clients avec nom, niveau, nombre de badges et de missions ;
- filtre 30 / 90 / 365 jours.

Aucun e-mail, solde de points ou adresse n’est exposé dans cette vue.

## 7. Admin

Nouveau panneau `Gamification` dans `admin-web`, avec six onglets :

- Niveaux ;
- Badges ;
- Missions ;
- Défis ;
- Bonus ;
- Saisons.

Chaque onglet permet créer, modifier, activer, désactiver et supprimer une règle. Les champs sont validés côté client et côté serveur. Les compteurs d’ensemble affichent les participants, badges gagnés, missions terminées et utilisateurs actifs du jour. Le dernier niveau actif ne peut pas être supprimé.

## 8. Analytics

Indicateurs ajoutés :

- taux d’engagement sur la période ;
- taux de retour ;
- répartition et progression des niveaux ;
- missions terminées ;
- badges gagnés ;
- récompenses utilisées ;
- série moyenne ;
- classement des clients engagés.

Les calculs sont agrégés par entreprise. Les données personnelles inutiles sont exclues.

## 9. Tests

| Vérification | Résultat |
| --- | --- |
| Backend complet | 700 tests · 696 réussis · 4 ignorés · 0 échec |
| Nouveaux tests backend | 49 / 49 |
| Application mobile | 220 / 220 |
| `merchant-web` | 14 / 14 |
| `admin-web` | 9 / 9 |
| Build `merchant-web` | réussite |
| Build `admin-web` | réussite |
| Chargement des routeurs | réussite |
| Build mobile | non exécuté (projet Expo, pas de build natif demandé) |

Les 49 nouveaux tests couvrent les niveaux, séries, badges, crédits idempotents, agrégations, missions, défis, filtres de portée, expiration, réclamation, configuration admin et validation des formulaires.

Limite : les tests backend simulent Mongoose. Aucun test HTTP authentifié ni test sur base MongoDB réelle n’a été exécuté.

## 10. Performances

- Instantané `UserGamification` conservé en base et recalculé au plus toutes les 5 minutes.
- Activités plafonnées à 5 000 lignes par source.
- Vue marchande plafonnée à 5 000 clients et 20 000 lignes par source.
- Index sur utilisateur, niveau, badge, date et commerçant.
- Calculs admin par agrégation, sans chargement de tous les profils.
- Bundle commerçant : 365,09 kB, 112,55 kB gzip. Page Gamification : environ 9,6 kB.
- Aucun test de charge ni mesure de latence n’a été exécuté.

Pour plusieurs millions d’utilisateurs, il faudra précalculer les profils par événements en arrière-plan, ajouter un cache partagé et des files de messages. Cette évolution n’est pas implémentée.

## 11. Captures

Les captures utilisent le mode aperçu et des données de démonstration. Ce ne sont pas des données réelles. Les deux pages ont été contrôlées en 1 440 px.

![Gamification marchand](screenshots/merchant-gamification.png)

![Configuration admin](screenshots/admin-gamification.png)

La page Premium mobile n’a pas pu être capturée : aucun émulateur ni appareil n’était disponible. Son rendu réel reste à vérifier.

## 12. Risques restants

1. **Pas de test sur base réelle.** Les modèles et agrégations sont simulés dans les tests.
2. **Badges et notifications différés.** Un badge est enregistré et notifié lors de l’ouverture du profil Premium, pas en temps réel après l’action.
3. **Commandes.** Les commandes sont rattachées par `createdBy`. Une commande créée par un commerçant pour un client ne compte pas pour ce client.
4. **Visites.** Elles dépendent de `BusinessEvent` et du moteur d’événements activé. Sans lui, les visites restent à zéro.
5. **Rapprochement marchand.** Les clients sont liés par e-mail normalisé. Un client sans e-mail ou avec un autre e-mail n’apparaît pas.
6. **Réclamation concurrente.** Deux clics simultanés peuvent passer la vérification avant l’écriture. Le crédit reste unique, mais une erreur ou un doublon d’historique est possible.
7. **Défis de ville et de quartier.** Ils nécessitent une ville ou un quartier renseigné sur le commerce. Aucun défi de ville n’est actif par défaut.
8. **Défis entre amis.** Le type existe dans le modèle, mais l’interface et la logique ne sont pas implémentées.
9. **Avantages de niveau.** Ils sont affichés comme information. Aucune remise ou priorité économique n’est appliquée.
10. **Parrainage.** Le badge « Premier parrainage » existe, mais aucun système de parrainage ne peut le déclencher aujourd’hui.
11. **Suppression admin.** Une règle supprimée disparaît de la configuration. Les badges déjà obtenus restent dans l’historique utilisateur.
12. **Migration.** Aucune migration destructive n’est nécessaire. Les index doivent être créés en production ; aucun backfill n’a été exécuté.
13. **Plafonds de points.** Les bonus de gamification ne sont pas soumis au plafond journalier des achats. Un contrôle budgétaire global reste à définir.
14. **Vérification visuelle.** Les pages web sont vérifiées en mode démonstration uniquement. La page mobile n’a pas été vue sur appareil.

## Décision

La Phase 5 s’arrête après ce rapport. La Phase 6 n’a pas été commencée.
