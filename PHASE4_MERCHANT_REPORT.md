# GoOn Phase 4 — Merchant Experience (Enterprise)

Rapport final. Phase 5 non commencée.

## 1. Audit

Le rapport d’audit et de code review complet est dans `PHASE4_MERCHANT_AUDIT.md`.
Il liste 18 constats classés P0 à P3. Les P0 et P1 ont été corrigés :

- console web commerçant créée ;
- tableau de bord unifié ;
- module campagnes ;
- centre de notifications commerçant ;
- CRM 360 avec favoris et export ;
- gestion complète des avis ;
- statistiques des récompenses ;
- index et pagination ;
- helper d’accès unique ;
- découpage de la nouvelle console ;
- tests de la couche commerçant.

## 2. Code review

- Aucune route existante supprimée ou modifiée. Le namespace `/merchant` est ajouté à côté des API existantes.
- Un seul helper d’accès : `resolveMerchantAccess`, basé sur `resolveCompanyAccess` (propriétaire, employé actif, rôle).
- Les services existants sont réutilisés : `notificationEngine`, `resolveCompanyAccess`, `getCompanyModuleKeys`, `logAuditEvent`, `GoOnRewardOffer`, `AppointmentAppreciation`.
- Les services métier sont injectables (`createXService({ ...models })`) et testables sans base.
- Les calculs d’argent restent en unités mineures entières. Le client ne calcule jamais un montant métier.
- Le CRUD des récompenses reste sur `/rewards/company/:companyId/offers`. `/merchant` n’ajoute que les statistiques, la duplication et la suspension.
- L’état lu/masqué des notifications est persistant (`MerchantNotificationState`). Les notifications sont dérivées à la lecture.
- Les envois de campagne passent par le moteur de notifications existant, donc les préférences utilisateur sont respectées.

## 3. Fichiers créés

### Backend

- `backend/routes/merchantRoutes.js`
- `backend/models/MerchantCampaign.js`
- `backend/models/MerchantNotificationState.js`
- `backend/services/merchantDashboardService.js`
- `backend/services/merchantAnalyticsService.js`
- `backend/services/merchantCrmService.js`
- `backend/services/merchantReviewService.js`
- `backend/services/merchantCampaignService.js`
- `backend/services/merchantCampaignWorker.js`
- `backend/services/merchantNotificationService.js`
- `backend/services/merchantRewardService.js`
- `backend/services/merchantInsightsService.js`
- `backend/services/salesPredictionService.js`
- `backend/services/customerSegmentationService.js`
- `backend/services/campaignSuggestionService.js`
- `backend/tests/merchant-dashboard-analytics.test.js` (12 tests)
- `backend/tests/merchant-crm-reviews.test.js` (18 tests)
- `backend/tests/merchant-campaigns-notifications.test.js` (16 tests)
- `backend/tests/merchant-insights.test.js` (16 tests)
- `backend/tests/merchant-rewards.test.js` (7 tests)

### Console web

- `merchant-web/package.json`
- `merchant-web/vite.config.js`
- `merchant-web/index.html`
- `merchant-web/.env.example`
- `merchant-web/src/main.jsx`
- `merchant-web/src/App.jsx`
- `merchant-web/src/api.js`
- `merchant-web/src/firebase.js`
- `merchant-web/src/format.js`
- `merchant-web/src/styles.css`
- `merchant-web/src/components/ui.jsx`
- `merchant-web/src/components/charts.jsx`
- `merchant-web/src/pages/DashboardPage.jsx`
- `merchant-web/src/pages/AnalyticsPage.jsx`
- `merchant-web/src/pages/CustomersPage.jsx`
- `merchant-web/src/pages/RewardsPage.jsx`
- `merchant-web/src/pages/CampaignsPage.jsx`
- `merchant-web/src/pages/NotificationsPage.jsx`
- `merchant-web/src/pages/ReviewsPage.jsx`
- `merchant-web/src/pages/InsightsPage.jsx`
- `merchant-web/tests/format.test.js` (7 tests)

### Documentation et captures

- `PHASE4_MERCHANT_AUDIT.md`
- `PHASE4_MERCHANT_CONTRACT.md`
- `PHASE4_MERCHANT_REPORT.md`
- `screenshots/*.png` (6 captures)

## 4. Fichiers modifiés

- `backend/server.js` : montage de `/merchant` et démarrage du worker de campagnes.
- `backend/models/Customer.js` : `isFavorite` + index.
- `backend/models/AppointmentAppreciation.js` : masquage, signalement, index.
- `backend/models/SalesOrder.js` : index d’agrégation par entreprise et par client.
- `backend/models/Appointment.js` : index d’agrégation par entreprise et par client.
- `backend/services/auditLogService.js` : actions et entités `merchant.*`.

Aucun fichier de `admin-web` ni de l’application mobile n’a été modifié pour cette phase.

## 5. APIs

Toutes les routes ci-dessous exigent un jeton Firebase et un accès à l’entreprise.

```text
GET    /merchant/companies
GET    /merchant/companies/:companyId/dashboard?period=today|week|month|year
GET    /merchant/companies/:companyId/analytics?days=7|30|90|365
GET    /merchant/companies/:companyId/customers
GET    /merchant/companies/:companyId/customers/export
GET    /merchant/companies/:companyId/customers/:customerId
PATCH  /merchant/companies/:companyId/customers/:customerId/favorite
GET    /merchant/companies/:companyId/reward-offers
GET    /merchant/companies/:companyId/reward-offers/:offerId/stats
POST   /merchant/companies/:companyId/reward-offers/:offerId/duplicate
POST   /merchant/companies/:companyId/reward-offers/:offerId/suspend
GET    /merchant/companies/:companyId/campaigns
POST   /merchant/companies/:companyId/campaigns/preview
POST   /merchant/companies/:companyId/campaigns
PATCH  /merchant/companies/:companyId/campaigns/:campaignId
POST   /merchant/companies/:companyId/campaigns/:campaignId/send
DELETE /merchant/companies/:companyId/campaigns/:campaignId
GET    /merchant/companies/:companyId/notifications
POST   /merchant/companies/:companyId/notifications/read
POST   /merchant/companies/:companyId/notifications/read-all
DELETE /merchant/companies/:companyId/notifications
GET    /merchant/companies/:companyId/reviews
POST   /merchant/companies/:companyId/reviews/:reviewId/reply
POST   /merchant/companies/:companyId/reviews/:reviewId/report
PATCH  /merchant/companies/:companyId/reviews/:reviewId/visibility
GET    /merchant/companies/:companyId/insights
GET    /merchant/companies/:companyId/insights/sales-forecast
GET    /merchant/companies/:companyId/insights/segments
GET    /merchant/companies/:companyId/insights/campaign-suggestions
```

Réutilisation sans duplication :

```text
GET/POST/PATCH/DELETE /rewards/company/:companyId/offers
GET                   /rewards/company/:companyId/offers
```

## 6. Nouveaux composants

- Shell commerçant : navigation, sélecteur d’entreprise, en-tête, déconnexion, compteur de notifications.
- `PageHeading`, `Panel`, `StatCard`, `Badge`, `Avatar`, `EmptyState`, `ErrorBanner`, `SuccessBanner`, `LoadingLine`, `Toolbar`, `SearchInput`, `Select`, `Pagination`, `Modal` accessible (focus piégé, Échap), `ProgressBar`, `Field`.
- Graphiques SVG sans dépendance : `LineChart`, `BarChart`, `Donut`, avec largeur mesurée (`ResizeObserver`) pour garder des libellés lisibles sur mobile.
- Pages : tableau de bord, analytics, clients, récompenses, campagnes, notifications, avis, assistant.

## 7. Tests

| Vérification | Résultat |
| --- | --- |
| Backend, suite complète | 651 tests · 647 réussis · 4 ignorés · 0 échec |
| Dont nouveaux tests commerçant | 69 tests · 69 réussis |
| `merchant-web`, tests unitaires | 7 / 7 |
| Application mobile, suite existante | 212 / 212 |
| Build `merchant-web` | réussite, 559 ms puis 216 ms |
| Build `admin-web` | réussite |
| Chargement du routeur `/merchant` | réussite |

Les tests backend simulent les modèles Mongoose. Ils ne remplacent pas un test sur une base MongoDB réelle.

## 8. Performances

Mesures faites : tailles du build uniquement.

- Bundle principal `merchant-web` : 364,47 kB (112,35 kB gzip).
- Pages découpées par `React.lazy` : 6 à 15 kB chacune.
- CSS : 22,78 kB (5,21 kB gzip).
- Pagination serveur sur clients, récompenses, campagnes, notifications et avis (max 100 par page).
- Index ajoutés : entreprise + date sur commandes et rendez-vous, entreprise + client + date, entreprise + favori, entreprise + note d’avis, entreprise + clé de notification.
- Plafonds : 5 000 lignes par agrégat CRM, 1 000 destinataires par campagne, séries annuelles regroupées par semaine.

Aucun benchmark de latence n’a été exécuté.

## 9. Captures

Les captures viennent d’un serveur de démonstration temporaire. Un bandeau « Mode aperçu · données de démonstration » est visible sur chaque page. Ce ne sont pas des données de production.

![Analytics et indicateurs](screenshots/merchant-analytics.png)

![Clients](screenshots/merchant-customers.png)

![Campagnes](screenshots/merchant-campaigns.png)

![Aperçu obligatoire d’une campagne](screenshots/merchant-campaign-preview.png)

![Notifications](screenshots/merchant-notifications.png)

![Avis](screenshots/merchant-reviews.png)

Pages ouvertes et contrôlées dans le navigateur en 1 440 px : tableau de bord, analytics, clients, fiche client, campagnes, aperçu d’audience, notifications, avis. Récompenses et Assistant ont chargé leurs données sans erreur console, sans capture dédiée. Vérifié à 390 px : cartes KPI en une colonne, tableaux transformés en lignes étiquetées, libellés de graphiques lisibles. Aucune capture mobile propre n’a pu être conservée ; le navigateur a repris la main pendant la capture.

## 10. Risques restants

1. **Rapprochement des points** : `Customer` n’a pas de `userId`. Les points sont rapprochés par e-mail normalisé. Un client sans e-mail n’affiche pas ses points.
2. **Revenu des récompenses** : le « revenu généré » est une estimation sur les commandes payées dans les 7 jours après utilisation. Ce n’est pas une attribution comptable.
3. **Campagnes** : un client sans compte GoOn lié n’est pas joignable par notification. Les envois sont plafonnés à 1 000 destinataires et ne sont pas rejoués après échec partiel.
4. **Planification** : le worker envoie les campagnes programmées seulement quand le serveur backend tourne. Il n’y a pas de file de messages durable.
5. **Notifications** : elles sont calculées à la lecture depuis plusieurs collections. Le volume devra être surveillé si l’historique devient très grand.
6. **Avis masqués** : le masquage est immédiat pour le commerçant autorisé. Aucune validation préalable par GoOn n’est imposée.
7. **Tests** : pas de test d’intégration MongoDB réel ni de test de charge pour `/merchant`.
8. **Déploiement** : `merchant-web` n’est pas déployé. Le build exige une URL API HTTPS publique et les variables Firebase publiques.
9. **Rôles** : le tableau de bord et les analyses demandent `analytics:read`. Un employé Staff ne voit pas ces pages.
10. **Vérification visuelle** : les captures utilisent des données de démonstration. Aucun test sur téléphone physique n’a été fait.

## Décision

La Phase 4 s’arrête ici. La Phase 5 n’a pas été commencée.
