# GoOn Phase 4 — Merchant Experience

## 1. Rapport de code review (avant implémentation)

### Périmètre examiné

- `frontend/screens/Pro*` : dashboards, commandes, rendez-vous, clients, promotions, fidélité, avis, notifications, audit, abonnement.
- `backend/routes` : `companyRoutes`, `salesOrderRoutes`, `appointmentRoutes`, `customerRoutes`, `productRoutes`, `promotionRoutes`, `goOnRewardsRoutes`, `subscriptionRoutes`, `messageRoutes`, `adminRoutes`.
- `backend/services` : `rbacService`, `businessAnalyticsService`, `businessInsightsService`, `goOnRewardOfferService`, `loyaltyService`, `notificationEngine`, `auditLogService`.
- `backend/models` : `company`, `SalesOrder`, `Appointment`, `AppointmentAppreciation`, `Customer`, `GoOnRewardOffer`, `GoOnRewardRedemption`, `LoyaltyAccount`, `PromotionCoupon`, `Notification`, `Message`.
- `admin-web/src/App.jsx` (3 358 lignes) : console plateforme, pas une console commerçant.

### Ce qui existe déjà et qui sera réutilisé

| Domaine | Existant | Réutilisation |
| --- | --- | --- |
| Accès entreprise | `resolveCompanyAccess` (propriétaire + employé + rôle) | Toutes les routes `/merchant` |
| Commandes | `SalesOrder`, `salesOrderRoutes` | Lecture, KPI, analytics |
| Rendez-vous | `Appointment`, `appointmentRoutes` | Lecture, KPI, analytics |
| Clients | `Customer`, `customerRoutes` | CRM, favoris, export |
| Récompenses | `GoOnRewardOffer`, `goOnRewardOfferService`, routes `/rewards/company/:id/offers` | CRUD existant, statistiques ajoutées |
| Fidélité | `LoyaltyAccount`, `LoyaltyTransaction` | Points, niveaux |
| Avis | `AppointmentAppreciation`, réponse entreprise existante | Agrégats, masquage, signalement |
| Avis plateforme | `Report` | Signalement d’avis |
| Notifications | `Notification`, `notificationEngine` | Envoi des campagnes |
| Audit | `logAuditEvent`, listes blanches | Journalisation |
| Design | `GOON_DESIGN_SYSTEM.md` | Nouvelle console web |

### Constats classés

#### P0 — bloquants pour une expérience commerçant

1. **Aucune console web commerçant.** Les outils Pro existent uniquement dans l’application mobile Expo. Aucun tableau de bord desktop/tablette responsive.
2. **Aucun tableau de bord unifié.** Les indicateurs sont dispersés entre `ProBusinessDashboardScreen`, `ProRestaurantDashboardScreen`, `ProBeautyDashboardScreen` et `ProAnalyticsDashboardScreen`. Il n’existe ni chiffre d’affaires, ni panier moyen, ni taux de retour, ni taux d’annulation consolidés.
3. **Module campagnes absent.** `BusinessProductCampaign` est un mécanisme interne d’événements produit, pas une campagne marketing. Aucune audience, prévisualisation, budget, programmation ou suivi.
4. **Centre de notifications commerçant absent.** Les notifications existantes sont destinées aux clients (`receiverId` = utilisateur). Le commerçant n’a que le journal d’audit.

#### P1 — à corriger dans cette phase

5. **CRM incomplet.** `Customer` est un carnet d’adresses : ni dépenses, ni points, ni niveau, ni dernière visite, ni nombre de commandes/rendez-vous, ni récompenses utilisées. Pas de favoris, pas d’export, pas de fiche 360.
6. **Gestion des avis incomplète.** La réponse existe par rendez-vous, mais il n’y a ni note moyenne agrégée, ni répartition, ni évolution, ni masquage, ni signalement depuis une vue commerçant.
7. **Récompenses sans pilotage.** Pas de taux d’utilisation, d’expirations, de revenu estimé, de duplication ni de suspension en un clic.
8. **Risque de requêtes lentes.** Les agrégats par entreprise et par date manquent d’index composés ; les listes `/rewards/company/:id/offers` et `/promotions/company/:id` ne sont pas paginées.
9. **Contrôles d’accès dupliqués.** `resolveSalesAccess`, `resolveCompanyPermission` et `getManagedLoyaltyCompany` répètent la même logique. Les nouvelles routes doivent utiliser un seul helper.
10. **`admin-web/src/App.jsx` monolithique (3 358 lignes)** : pas de découpage, pas de chargement différé. Ne pas y ajouter la console commerçant.
11. **Aucun test de la couche commerçant web.**

#### P2 — performance et robustesse

12. `admin-web` charge tous les panneaux dans un seul bundle ; pas de `lazy()`.
13. Les tableaux longs ne sont ni virtualisés ni paginés côté client.
14. Le centre de notifications admin interroge l’API toutes les 30 s même onglet caché.
15. Les exports CSV sont absents de la plupart des listes.

#### P3 — qualité

16. Mélange FR/EN dans les libellés.
17. Documentation commerçant absente.
18. Certains écrans Pro dupliquent le calcul des indicateurs côté client.

### Décision d’architecture

- **Nouvelle application `merchant-web`** (Vite + React 19, `lucide-react`), design basé sur `GOON_DESIGN_SYSTEM.md`. Justification : aucune interface web commerçant n’existe ; l’application mobile React Native ne peut pas être réutilisée sur desktop.
- **Nouveau namespace API `/merchant`** monté dans `backend/server.js`. Aucune route existante n’est modifiée ou supprimée. Les services existants sont appelés, pas recopiés.
- **CRUD des récompenses** : les routes existantes `/rewards/company/:companyId/offers` restent la source de vérité. `/merchant` ajoute uniquement les statistiques, la duplication et la suspension.
- **Campagnes** : nouveau modèle `MerchantCampaign` + worker de 60 s pour les envois programmés.
- **Notifications commerçant** : agrégation à la lecture (commandes, rendez-vous, messages, avis, récompenses, campagnes, paiements, statistiques) + état lu/masqué dans `MerchantNotificationState`.
- **IA** : cinq services préparés, réponses simulées déterministes, drapeau `simulated: true`. Aucun modèle IA n’est appelé.
- **Accès** : un seul helper `resolveMerchantAccess`. Permissions réutilisées : `analytics:read`, `customers:read`, `orders:read`, `appointments:read/manage`, `loyalty:read/manage`, `promotions:manage`.

### Contrat d’API (résumé)

```text
GET    /merchant/companies
GET    /merchant/companies/:companyId/dashboard?period=today|week|month|year
GET    /merchant/companies/:companyId/analytics?days=7|30|90|365
GET    /merchant/companies/:companyId/customers?q&status&favorite&sort&page&limit
GET    /merchant/companies/:companyId/customers/export
GET    /merchant/companies/:companyId/customers/:customerId
PATCH  /merchant/companies/:companyId/customers/:customerId/favorite
GET    /merchant/companies/:companyId/reward-offers?status&q&page&limit
GET    /merchant/companies/:companyId/reward-offers/:offerId/stats
POST   /merchant/companies/:companyId/reward-offers/:offerId/duplicate
POST   /merchant/companies/:companyId/reward-offers/:offerId/suspend
GET    /merchant/companies/:companyId/campaigns
POST   /merchant/companies/:companyId/campaigns/preview
POST   /merchant/companies/:companyId/campaigns
PATCH  /merchant/companies/:companyId/campaigns/:campaignId
POST   /merchant/companies/:companyId/campaigns/:campaignId/send
DELETE /merchant/companies/:companyId/campaigns/:campaignId
GET    /merchant/companies/:companyId/notifications?category&unread&q&page&limit
POST   /merchant/companies/:companyId/notifications/read
POST   /merchant/companies/:companyId/notifications/read-all
DELETE /merchant/companies/:companyId/notifications
GET    /merchant/companies/:companyId/reviews?rating&replied&hidden&q&page&limit
POST   /merchant/companies/:companyId/reviews/:reviewId/reply
POST   /merchant/companies/:companyId/reviews/:reviewId/report
PATCH  /merchant/companies/:companyId/reviews/:reviewId/visibility
GET    /merchant/companies/:companyId/insights
GET    /merchant/companies/:companyId/insights/sales-forecast?days
GET    /merchant/companies/:companyId/insights/segments
GET    /merchant/companies/:companyId/insights/campaign-suggestions
```

### Risques restants connus

- Les points de fidélité sont liés à un `userId`, pas à `Customer`. Le rapprochement se fait par e-mail normalisé ; un client sans e-mail n’a pas de points affichés.
- Le « revenu généré » par une récompense est une estimation par attribution temporelle (commandes payées dans les 7 jours suivant l’utilisation).
- Les campagnes utilisent le moteur de notifications existant : les préférences de l’utilisateur restent respectées.
- Les tests backend utilisent des modèles simulés ; ils ne remplacent pas un test sur une base MongoDB réelle.
- Aucune vérification visuelle sur appareil n’est possible dans cet environnement ; les captures seront produites depuis le build web si le navigateur est disponible.
