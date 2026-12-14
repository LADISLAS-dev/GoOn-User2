# Phase 5 — Audit et code review Gamification

Date : 11 décembre 2026. Périmètre : Rewards, Merchant, Notifications, Profil, CRM, Campagnes, Analytics.

## Résumé

L’application possède déjà les briques nécessaires : compte GoOn Points, transactions idempotentes, notifications, accès entreprise, CRM, analytics marchand. Elle n’a aucun moteur de gamification : ni niveau, ni badge, ni mission, ni série, ni défi.

Décision : ajouter un moteur indépendant, branché sur les données existantes, sans modifier le comportement des achats, des rendez-vous, des récompenses ou des campagnes.

## Constats

### P0 — bloquant pour l’expérience demandée

1. **Aucun niveau utilisateur.** Le niveau est calculé uniquement côté marchand (`levelForPoints` dans `merchantCrmService`) avec des seuils codés en dur (Bronze, Silver, Gold, Platinum). Il n’existe ni seuil configurable, ni progression, ni avantage, ni affichage utilisateur.
2. **Aucun badge, mission, série ou défi.** Aucun modèle, aucune API, aucune interface.
3. **Aucune page Premium.** Le profil mobile ne montre ni niveau, ni progression, ni historique d’engagement.

### P1 — nécessaire pour une expérience complète

4. **Aucune configuration administrateur.** Toute règle d’engagement exigerait un déploiement de code.
5. **Aucune notification d’engagement.** Les notifications existantes couvrent les points, les récompenses et les commandes, pas les niveaux, badges, missions ou séries.
6. **Aucun indicateur d’engagement marchand.** Le tableau de bord mesure le chiffre d’affaires et la fidélité, pas les niveaux, badges ou missions des clients.
7. **Données d’activité dispersées.** Visites dans `BusinessEvent`, commandes dans `SalesOrder`, rendez-vous dans `Appointment`, avis dans `AppointmentAppreciation`, récompenses dans `GoOnRewardRedemption`, abonnements dans `BusinessFollower`. Aucun service ne les réunit.
8. **Risque de calcul répété.** Une page de gamification qui interroge toutes les collections à chaque ouverture ne tiendra pas la charge. Il faut un instantané par utilisateur et un cache court.
9. **Seuils de niveau dupliqués.** `campaignSuggestionService` et `merchantInsightsService` répètent les paliers Gold et Platinum. Ils doivent lire la configuration.

### P2 — amélioration

10. Le niveau marchand ne distingue pas Diamond ni Explorer.
11. Aucune notion de saison ni de multiplicateur de saison.
12. Aucun journal d’événements dédié à l’engagement ; l’analyse repose sur les collections métier.
13. Les libellés de niveau ne sont pas localisés.

### P3 — plus tard

14. Pas de défi entre amis (demandé « prévu pour plus tard »).
15. Pas de partage social des badges.
16. Pas de classement public.

## Corrections P0 et P1

- Moteur de niveaux configurable et partagé.
- Moteur de badges avec conditions et date d’obtention.
- Missions quotidiennes, hebdomadaires, mensuelles et saisonnières avec progression et réclamation.
- Séries avec marge de 2 jours et jalons 7 / 30 / 100.
- Défis personnel, ville, quartier et commerçant.
- Page Premium mobile.
- Page Gamification dans `merchant-web`.
- Panneau de configuration dans `admin-web`.
- Notifications anti-spam avec clés d’idempotence.
- Instantané `UserGamification` et cache mémoire court.

## Réutilisation

| Besoin | Service existant |
| --- | --- |
| Solde et points à vie | `GoOnRewardsAccount` |
| Crédit de points | `goOnRewardsService` (écriture comptable) |
| Notifications | `rewardsNotificationService` → `notificationEngine` |
| Accès entreprise | `resolveCompanyAccess` |
| Audit admin | `logAuditEvent` |
| Visites | `BusinessEvent` (`USER_VISITED_BUSINESS`) |
| Avis | `AppointmentAppreciation` |
| Récompenses utilisées | `GoOnRewardRedemption` |
| Commandes | `SalesOrder` |
| Rendez-vous | `Appointment` |
| Abonnements | `BusinessFollower` |

## Décisions

- Les points de mission, badge, série et défi sont des GoOn Points réels, écrits avec une clé d’idempotence. Aucun double crédit possible.
- Les avantages de niveau sont affichés. Les remises monétaires ne sont pas appliquées, pour ne pas changer l’économie de Rewards.
- La progression est dérivée des données existantes, puis mise en cache dans `UserGamification`.
- Une série tolère un jour manquant. Deux jours manquants la terminent.
- Les défis « entre amis » ne sont pas implémentés. Le modèle accepte le scope `friends` plus tard.
- Les thématiques de badges « parrainage » restent définies, mais aucun système de parrainage n’existe : la condition ne peut pas être remplie aujourd’hui.

## Risques identifiés avant implementation

- Les commandes sont rattachées par `createdBy`, pas par un identifiant client direct.
- Les clients marchands sont rapprochés par e-mail normalisé (limite déjà connue en Phase 4).
- Les visites reposent sur `BusinessEvent`; si le moteur d’événements est désactivé, les visites ne comptent pas.
- Les agrégations restent plafonnées. Un très gros utilisateur peut voir une progression tronquée sur les périodes extrêmes.
