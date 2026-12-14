# Audit GoOn Rewards

Date : 11 décembre 2026
Périmètre : `backend/`, `frontend/` (app mobile), `admin-web/`.
Méthode : lecture du code et des routes, plus tests automatisés existants. Aucune modification n'a été faite pendant l'audit.

## 1. État général

Le socle technique est bon. Il existe un registre de points idempotent, avec débit atomique et contrôle de solde. La réservation d'une récompense avec code à usage unique et confirmation par le commerçant fonctionne.

Le module est incomplet comme produit. Sur les cinq systèmes demandés, un seul existe (GoOn Points). Bonus, Challenges, niveaux et Premium utilisateur n'existent pas. L'admin ne peut ni corriger un solde, ni annuler une transaction, ni suspendre une offre.

Note : socle 7/10, produit 3/10, exploitation 2/10.

## 2. Fonctionnalités entièrement opérationnelles

| Fonction | Preuve |
|---|---|
| Portefeuille par utilisateur, solde jamais négatif | `backend/models/GoOnRewardsAccount.js:4-6` |
| Registre immuable, clé d'idempotence unique | `backend/models/GoOnRewardsTransaction.js:19-20` |
| Gain sur commande payée, dans la transaction de paiement | `services/goOnRewardsService.js:15-52`, `onlinePaymentService.js:419`, `salesOrderRoutes.js:837` |
| Gain sur rendez-vous payé en ligne | `goOnRewardsService.js:21-27`, `onlinePaymentService.js:363` |
| Points calculés par le serveur | `services/goOnRewardOfferService.js:133` |
| Débit atomique avec contrôle du stock et du solde | `goOnRewardOfferService.js:104-137` |
| Réservation, code haché SHA-256, 30 min, confirmation commerçant | `goOnRewardOfferService.js:99-194` |
| Remise des points si la réservation expire | `goOnRewardOfferService.js:66-97` |
| Catalogue d'offres filtré | `routes/goOnRewardsRoutes.js:60-91` |
| CRUD d'offre par le commerce, avec audit | `goOnRewardsRoutes.js:93-160` |
| Isolation multi-commerce côté serveur | `services/rbacService.js:171-194`, `goOnRewardsRoutes.js:107,121,137,190` |
| Admin : règle de gain configurable, avec audit | `routes/adminRoutes.js:1370-1401` |
| Admin : statistiques globales | `adminRoutes.js:1403-1456`, `admin-web/src/App.jsx:741-760` |
| 15 tests backend dédiés | `backend/tests/goon-rewards-service.test.js`, `goon-reward-offer-service.test.js` |

## 3. Fonctionnalités partiellement terminées

| # | Problème | Fichiers |
|---|---|---|
| 1 | Une seule règle de gain (`paid_order`), les autres cas sont interdits par le schéma | `models/GoOnRewardsRule.js:4` |
| 2 | Le code de récompense s'affiche une seule fois, puis est perdu | `screens/GoOnRewardsScreen.js:71`, `routes/goOnRewardsRoutes.js:148-153` |
| 3 | Aucune liste des réservations pour l'utilisateur ni le commerçant | `models/GoOnRewardRedemption.js` (modèle prêt, jamais lu) |
| 4 | Aucune notification de gain ou d'échange | `context/NotificationContext.js` |
| 5 | Pagination d'historique prête côté API, jamais utilisée dans l'app | `services/api.js:1040`, `routes/goOnRewardsRoutes.js:196-215` |
| 6 | Formulaire commerce sans dates ni limite par client | `screens/ProLoyaltyScreen.js:115-129` |
| 7 | Aucune statistique des récompenses côté commerce | `routes/loyaltyRoutes.js:51-120` |
| 8 | Libération des réservations expirées sans tâche planifiée | `goOnRewardOfferService.js:67`, `goOnRewardsRoutes.js:19` |
| 9 | Taux de fidélité par commerce figé | `services/loyaltyService.js:22-25,199-200` |
| 10 | Champs `adjust`, `expire`, `challenge`, `referral` jamais écrits | `GoOnRewardsTransaction.js:9,11` |

## 4. Fonctionnalités visuellement présentes, sans logique réelle

- Confirmation de visite : le commerçant accepte et finalise un rendez-vous (`frontend/screens/ProAppointmentDetailsScreen.js:476-497`), mais aucun point n'est accordé. Le texte renvoie au paiement en ligne (`ProLoyaltyScreen.js:41`).
- « Cette semaine » : calcul en 7 jours glissants (`goOnRewardsRoutes.js:22-26`), sans période affichée.
- Ajustement : tout type inconnu devient « Ajustement », un montant négatif s'écrirait `+-50` (`GoOnRewardsScreen.js`).
- Erreur d'offres masquée : si `/rewards/offers` échoue, l'écran affiche « Aucune récompense disponible » (`GoOnRewardsScreen.js:50-54`).

## 5. Fonctionnalités manquantes

Aucun modèle, service ou route pour :

1. GoOn Bonus (défis, missions, événements, parrainage).
2. GoOn Challenges (quotidien, hebdomadaire, mensuel, événementiel).
3. Niveaux Bronze / Argent / Or / Platine.
4. Parrainage (code, validation, anti-abus).
5. GoOn Business Rewards comme système distinct (seules existent les offres par commerce).
6. GoOn Premium utilisateur (seul l'abonnement Pro commerce existe : `models/AccountSubscription.js`).
7. Réclamations Rewards dédiées.
8. Export de rapports Rewards (l'export CSV existe seulement pour Payments, `App.jsx:2232-2262`).
9. Détection de fraude.
10. Règles métier : inscription, profil, réservation, visite confirmée, avis, parrainage. Seules « commande payée » et « rendez-vous payé » donnent des points.

Côté GoOn Admin, absents : ajustement manuel avec motif, annulation de transaction, suspension d'offre, transactions filtrables, soldes dans la fiche utilisateur, défis, niveaux, activité suspecte, export.

## 6. Problèmes de design et UX

Mobile :
- Un seul point d'entrée, le menu latéral (`HomeScreen.js:2375`).
- Aucune phrase « il te manque X points » ; seul indice, un bouton grisé.
- Chargement en spinner plein écran, le solde disparaît à chaque retour.
- Erreur unique qui remplace toute la page.
- Vocabulaire mélangé : « Fidélité » (points du commerce) et « GoOn Rewards » (points globaux).
- Écran unique très chargé : solde, semaine, guide, offres, historique.

Commerce :
- La section « Derniers gains GoOn » est rendue après la liste défilante (`ProLoyaltyScreen.js:149-158`).
- Boutons désactivés sans explication.
- Le bouton exige 20 caractères, le serveur 24 à 64 (`ProLoyaltyScreen.js:91` contre `goOnRewardOfferService.js:137`).

Admin :
- Page Rewards limitée à une règle et deux tableaux tronqués à 100 lignes.
- Aucun filtre, aucune recherche, aucune pagination.
- Actions d'audit nommées `loyalty.reward_offer.*` pour des offres Rewards (`goOnRewardsRoutes.js:113,162`).

Points positifs : jetons de design partagés, cibles de 44 px, libellés d'accessibilité, états vides, thème clair et sombre, guide pédagogique en cinq étapes.

## 7. Problèmes backend

| Prio | Problème | Fichiers |
|---|---|---|
| P1 | Points jamais repris après remboursement ou annulation d'une commande payée | `services/goOnRewardsService.js`, `services/loyaltyService.js:144-191` |
| P1 | Réservations expirées non libérées si l'utilisateur ne revient pas | `goOnRewardOfferService.js:67` |
| P1 | Doublon de clé dans le paiement : l'erreur `E11000` peut annuler le paiement | `goOnRewardsService.js:33-47` |
| P2 | Transactions Mongo obligatoires, échec sans replica set | `goOnRewardOfferService.js:101,105` |
| P2 | Aucun plafond journalier ni détection d'abus | `goOnRewardsService.js` |
| P2 | Statistiques admin tronquées à 100 lignes | `adminRoutes.js:1405-1411` |
| P2 | Un employé du commerce peut réserver sa propre offre | `goOnRewardsRoutes.js:148` |
| P2 | Code de récompense perdu après fermeture de l'alerte | `GoOnRewardsScreen.js:71` |

## 8. Problèmes de sécurité

Solide : routes derrière `authMiddleware`, routes commerce derrière `resolveCompanyAccess` et module `loyalty`, admin derrière `superAdminMiddleware` (`adminRoutes.js:63`). Montant jamais accepté du client. Débit atomique. La confirmation vérifie l'appartenance du code au commerce (`goOnRewardOfferService.js:178-186`).

Manquant :
- Aucun chemin de correction : pas d'annulation de transaction, pas d'ajustement de solde.
- Aucune limite d'usage par utilisateur et par offre.
- Aucune règle anti-parrainage.
- Aucun journal des échecs de validation de code.
- Aucune alerte sur un pic anormal de points.

## 9. Doublons et incohérences

1. Deux systèmes de points : `LoyaltyAccount`/`LoyaltyTransaction` (par commerce) et `GoOnRewardsAccount`/`GoOnRewardsTransaction` (plateforme). Les deux sont légitimes, mais partagent l'écran, le tunnel d'achat et le menu sans frontière nommée.
2. Les offres GoOn Rewards dépendent du module commerce `loyalty` et de la permission `loyalty:manage` (`goOnRewardsRoutes.js:41-55`).
3. Les rendez-vous utilisent la règle « commande » (`goOnRewardsService.js:31`).
4. Audit nommé `loyalty.reward_offer.*` pour des offres Rewards.
5. `earnedThisWeek` présenté comme une semaine calendaire.

## 10. Architecture cible recommandée

Sans remplacer l'existant :

| Concept | Support |
|---|---|
| GoOn Points | `GoOnRewardsAccount` + `GoOnRewardsTransaction` (garder) |
| GoOn Bonus | Même registre, `sourceType: 'challenge' | 'referral' | 'bonus'`. Aucune nouvelle collection de solde |
| GoOn Challenges | `RewardsChallenge` + `RewardsChallengeProgress` |
| GoOn Premium | `AccountSubscription` + `subscriptionEntitlementsService`, cible `user` |
| GoOn Business Rewards | Déjà présent : `GoOnRewardOffer` + `GoOnRewardRedemption` |
| Niveaux | Un document `RewardsTierConfig`, niveau calculé depuis `lifetimeEarnedPoints` |
| Règles | Étendre `GoOnRewardsRule.key` : `paid_order`, `signup`, `profile_complete`, `visit_confirmed`, `review`, `referral` |
| Parrainage | `RewardsReferral` |

Total : quatre nouvelles collections, pas de duplication des soldes.

## 11. Corrections prioritaires

P0, bloque une exploitation sûre :
1. `POST /admin/rewards/users/:id/adjust` avec motif obligatoire, écriture `adjust`, audit.
2. `POST /admin/rewards/transactions/:id/reverse`, contre-écriture, jamais de suppression.
3. Codes de récompense revoyables : `GET /rewards/redemptions` et `GET /rewards/company/:id/redemptions`.

P1, à corriger rapidement :
4. Reprise des points sur remboursement ou annulation.
5. Tâche planifiée de libération des réservations expirées.
6. Règle de points extensible et configurable.
7. Gestion et suspension des offres par l'admin.
8. Soldes et historique dans la fiche utilisateur admin.
9. Corriger les erreurs d'offres avalées et l'erreur `E11000`.

P2, amélioration nécessaire :
10. Pagination, filtres et export CSV Rewards.
11. Formulaire commerce : dates, limite par client, statistiques par offre.
12. Points à la visite confirmée, jamais à la réservation.
13. « Il te manque X points », détail de transaction, notifications.
14. Séparer visuellement fidélité du commerce et GoOn Rewards.
15. Plafond journalier, alerte de pic, journal des échecs de code.

P3, facultatif :
16. QR code et minuteur de réservation.
17. Renommer les actions d'audit en `rewards.*`.
18. Décorréler les offres Rewards du module `loyalty`.
19. Expiration des points, ou retrait du champ inutilisé.

## 12. Plan de correction

| Phase | Contenu | Dépend de |
|---|---|---|
| 1. Règles et architecture | Étendre `GoOnRewardsRule`, documenter la frontière Points / Fidélité / Bonus / Challenges / Premium | — |
| 2. Portefeuille et transactions | Ajustement, contre-écriture, reprise sur remboursement, plafonds, libération, tests d'intégrité | 1 |
| 3. Parcours utilisateur | Réservations visibles, code revoyable, « il te manque X », détail, notifications, pagination | 2 |
| 4. Espace commerçant | Dates et limites d'offre, clients, statistiques, mise en page | 2 |
| 5. GoOn Admin | Ajustements, annulation, suspension, soldes, filtres, export | 2 |
| 6. Défis, bonus, Premium | Challenges, parrainage, niveaux, Premium utilisateur | 1, 2 |
| 7. UI/UX et responsive | Hiérarchie, chargements, vocabulaire, accessibilité | 3, 4, 5 |
| 8. Sécurité, tests, optimisation | Autorisations, antifraude, charge, audit final | 1 à 7 |

## 13. Limites de l'audit

- Base de production non inspectée : soldes, transactions et index réels inconnus.
- Portail `goon-admin.onrender.com` non ouvert : l'audit admin vient du code du dépôt.
- App non lancée sur un appareil : les constats UX viennent du code.
- Paiements Stripe et PayPal non testés en conditions réelles.
