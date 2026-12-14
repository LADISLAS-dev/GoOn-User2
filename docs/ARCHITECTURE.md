# Architecture GoOn

## 1. Vue d’ensemble

GoOn est composé de quatre clients et d’une API :

| Composant | Dossier | Rôle |
| --- | --- | --- |
| API | `backend/` | Express, MongoDB, Firebase Auth, paiements, notifications, médias, gamification |
| Application mobile | `frontend/` | Expo / React Native, utilisateurs et professionnels |
| Console marchand | `merchant-web/` | React + Vite, tableau de bord commerçant |
| Console admin | `admin-web/` | React + Vite, exploitation plateforme |

Services externes : MongoDB Atlas, Firebase Authentication, Stripe, PayPal, Expo Push, Resend, ImageKit, AWS S3/SQS, Cloudinary.

```mermaid
flowchart LR
  Mobile[Application mobile Expo] --> API[API Express]
  Merchant[merchant-web] --> API
  Admin[admin-web] --> API
  API --> Mongo[(MongoDB Atlas)]
  API --> Firebase[Firebase Auth]
  API --> Stripe[Stripe]
  API --> PayPal[PayPal]
  API --> Push[Expo Push]
  API --> Mail[Resend]
  API --> Media[ImageKit / S3 / Cloudinary]
  API --> Workers[Workers internes]
  Workers --> Mongo
  Workers --> Push
  Workers --> Mail
```

## 2. Flux d’une requête HTTP

Le point d’entrée est `backend/server.js`.

```mermaid
sequenceDiagram
  participant C as Client
  participant E as Express
  participant O as Observabilité
  participant S as Sécurité
  participant A as Auth
  participant R as Route
  participant V as Service
  participant M as MongoDB

  C->>E: Requête HTTPS
  E->>O: requestContext + accessLog
  O-->>C: X-Request-Id
  E->>S: Helmet, compression, CORS, rate limit
  E->>E: JSON / urlencoded
  E->>S: sanitizeRequest
  E->>A: authMiddleware (si route protégée)
  A->>M: vérification compte / suspension
  E->>R: routeur métier
  R->>V: service
  V->>M: lecture / écriture
  M-->>V: résultat
  V-->>R: données
  R-->>C: JSON
```

Ordre réel dans `backend/server.js` :

1. `requestContext` et `accessLog` (`backend/middleware/observability.js`).
2. `helmet`, `compression`, CORS et rate limit (`backend/middleware/security.js`).
3. Corps JSON et formulaires.
4. `sanitizeRequest`.
5. Routes métier.
6. `notFound` puis `errorHandler`.

Les webhooks Stripe sont montés avant `express.json()` avec `express.raw()` pour conserver la signature.

## 3. Authentification et autorisation

```mermaid
flowchart TD
  T[Jeton Firebase Bearer] --> V[verifyIdToken]
  V --> D[DeletedAccount]
  D -->|compte supprimé| X[403]
  D --> U[User par firebaseUid]
  U -->|suspendu| X
  U --> P[Permissions RBAC]
  P --> R[Route autorisée]
```

- Vérification : `backend/middleware/authMiddleware.js`.
- Révocation Firebase optionnelle : `FIREBASE_CHECK_REVOKED_TOKENS=true`.
- Comptes supprimés : `DeletedAccount`.
- Suspension : `User.adminAccessStatus`.
- Rôles et permissions : `backend/services/rbacService.js`, `resolveCompanyAccess`.
- Super Admin : `SUPER_ADMIN_UIDS` ou claim `superAdmin`.

## 4. Paiements

```mermaid
sequenceDiagram
  participant U as Utilisateur
  participant API as API
  participant P as Stripe / PayPal
  participant W as Webhook
  participant DB as MongoDB

  U->>API: Créer / payer une commande
  API->>P: Création du paiement
  P-->>U: Page ou confirmation
  P->>W: Événement signé
  W->>API: Vérification signature
  API->>DB: Mise à jour commande / rendez-vous
  API->>DB: Journal GoOn Rewards idempotent
```

- Routes : `backend/routes/onlinePaymentRoutes.js`, `backend/routes/providerWebhookRoutes.js`, `backend/routes/subscriptionRoutes.js`.
- Services : `backend/services/onlinePaymentService.js`, `goOnRewardsService.js`.
- Les webhooks utilisent le corps brut et une clé d’idempotence.

## 5. Notifications

```mermaid
flowchart LR
  Event[Événement métier] --> Engine[notificationEngine]
  Engine --> N[(Notification)]
  Engine --> Push[Expo Push]
  Engine --> Pref[Préférences utilisateur]
  Digest[notificationDigestService] --> N
  Digest --> Push
  Reminder[appointmentReminderService] --> Engine
```

- Moteur : `backend/services/notificationEngine.js`.
- Préférences : `User.notificationPreferences`.
- Digest : `backend/services/notificationDigestService.js`.
- Rappels de rendez-vous : `backend/services/appointmentReminderService.js`.
- Gamification : `backend/services/gamificationNotificationService.js` via `rewardsNotificationService`.

## 6. Workers internes

Les workers tournent dans le processus web, sauf indication contraire.

| Worker | Fichier | Intervalle | Arrêt |
| --- | --- | --- | --- |
| Événements métier | `backend/services/businessEventEngine.js` | configurable | non exposé |
| Rappels rendez-vous | `backend/services/appointmentReminderService.js` | 60 s | `stopAppointmentReminderService` |
| Digest notifications | `backend/services/notificationDigestService.js` | 60 s | `stopNotificationDigestService` |
| Communications admin | `backend/services/adminCommunicationService.js` | 2 s | `stopAdminCommunicationWorker` |
| Maintenance Rewards | `backend/services/rewardsMaintenanceService.js` | 15 min | `stopRewardsMaintenanceService` |
| Campagnes marchand | `backend/services/merchantCampaignWorker.js` | 60 s | `stopMerchantCampaignWorker` |
| Médias | `backend/workers/mediaWorker.js` | processus séparé | SIGINT / SIGTERM |

`WORKERS_ENABLED=false` désactive les workers du processus web. Une seule instance doit exécuter les workers.

## 7. Données

Collections principales :

- Utilisateurs et entreprises : `User`, `Company`, `Employee`, `Role`, `Permission`.
- Commerce : `Product`, `SalesOrder`, `Invoice`, `InventoryMovement`.
- Rendez-vous : `Appointment`, `AppointmentAppreciation`.
- Fidélité : `LoyaltyAccount`, `LoyaltyTransaction`.
- Rewards : `GoOnRewardsAccount`, `GoOnRewardsTransaction`, `GoOnRewardOffer`, `GoOnRewardRedemption`.
- Gamification : `GamificationLevel`, `GamificationBadge`, `GamificationMission`, `GamificationChallenge`, `GamificationSeason`, `GamificationBonus`, `UserGamification`.
- Notifications : `Notification`, `NotificationInteraction`, `MerchantNotificationState`.
- Événements : `BusinessEvent`, `BusinessEventDelivery`, `BusinessEventCheckpoint`, `BusinessAnalyticsEvent`.
- Médias : `MediaAsset`.

Les modèles sont dans `backend/models/`. Les index sont déclarés dans chaque schéma.

## 8. Découpage des clients

- Mobile : `frontend/App.js`, `frontend/navigation/AppNavigator.js`, `frontend/screens/`.
- Marchand : `merchant-web/src/App.jsx`, `merchant-web/src/pages/`.
- Admin : `admin-web/src/App.jsx`, `admin-web/src/GamificationPanel.jsx`.

Les pages web sont chargées à la demande avec `React.lazy` dans `merchant-web/src/App.jsx`.

## 9. Limites connues

- Les workers ne sont pas répartis par file de messages ; une seule instance doit les exécuter.
- Le rate limit est en mémoire, donc par instance.
- Les médias de chat sont servis sous `/uploads/messages-media` par `express.static`.
- Aucun cache partagé Redis n’est branché.
- Les tests sur appareils, navigateurs et sandboxes de paiement ne sont pas exécutés par ce dépôt.
