# GoOn — Revue de code finale (Phase 9)

Date : 12 décembre 2026  
Périmètre : fichiers modifiés pendant la Phase 9, qualité, sécurité, lisibilité et dette restante.

## 1. Fichiers créés

| Fichier | Rôle |
|---|---|
| `backend/tests/phase9-hardening.test.js` | 7 tests de durcissement |
| `backend/tests/admin-notifications.test.js` | test de la route de notifications admin |
| `GOON_PRODUCTION_READY.md` | état production |
| `GOON_SECURITY_REPORT.md` | sécurité |
| `GOON_PERFORMANCE_REPORT.md` | performance |
| `GOON_DATABASE_REPORT.md` | base de données |
| `GOON_SCALABILITY_REPORT.md` | scalabilité |
| `GOON_FINAL_CODE_REVIEW.md` | cette revue |
| `GOON_GO_LIVE_CHECKLIST.md` | checklist de lancement |

## 2. Fichiers modifiés

### Backend — sécurité et configuration

- `backend/services/integrationCrypto.js` : clé obligatoire en production, validation de format, fallback limité au développement.
- `backend/middleware/security.js` : CORS en échec fermé en production.
- `backend/server.js` : validation au démarrage, import de la validation crypto/CORS.
- `backend/config/database.js` : pool MongoDB borné et timeouts.
- `backend/Dockerfile` : healthcheck `$PORT` + `/health/ready`.
- `render.yaml` : une instance, variable de chiffrement, commentaire de scale workers.

### Backend — fiabilité

- `backend/services/webhookService.js` : upsert idempotent, redirections bloquées, corps plafonné, secret non exposé.
- `backend/models/WebhookDelivery.js` : index unique partiel.
- `backend/services/integrationMessagingService.js` : leases, reprise, compteur d’essais corrigé.
- `backend/models/IntegrationMessage.js` : statut `processing`, champs de lease, index.
- `backend/services/notificationDigestService.js` : curseur et lot de 250.
- `backend/services/appointmentReminderService.js` : fenêtre bornée, tri, limite 500.
- `backend/services/growthMarketingService.js` : reprise des campagnes bloquées, échec explicite.
- `backend/models/User.js` : index digest.
- `backend/models/Appointment.js` : index `status/date`.

### Backend — qualité

- `backend/utils/metrics.js` : histogrammes Prometheus corrigés (`_bucket`, `_sum`, `_count`).
- `backend/models/company.js` : doublon `serviceCategories` supprimé.
- `backend/models/GoOnRewardsRecoveryRun.js` : avertissement Mongoose sur le champ `errors` volontairement supprimé.
- `backend/routes/adminRoutes.js` : route `GET /admin/notifications` recréée (audit plateforme + tickets support récents).
- `admin-web/src/App.jsx` : logique de notification non lue corrigée après lecture.
- `backend/tests/notification-digest-service.test.js` : mock complété pour `.sort()` et `.limit()`.

### Frontends

- `admin-web/eslint.config.js` : règle React Compiler `set-state-in-effect` en warning.
- `admin-web/src/App.jsx` : initialisation pure de `now`.
- `admin-web/src/IntegrationsPanel.jsx` : import `Check` inutilisé supprimé.
- `admin-web/vite.config.js` : import explicite de `process`.
- `merchant-web/src/pages/GrowthPage.jsx` : libellé SMS et mention du fournisseur/opt-in corrigés.
- `frontend/services/api.js` : logs de requêtes et de données supprimés ou conditionnés à `DEBUG_API_LOGS`.
- `frontend/context/UserContext.js` : logs de tokens push supprimés.

### Configuration locale non versionnée

- `backend/.env` : ajout d’une clé `INTEGRATIONS_ENCRYPTION_KEY` générée. Le fichier n’est pas suivi par Git.

## 3. Corrections de qualité

- Suppression d’une duplication de schéma Mongoose.
- Suppression d’un import React inutilisé.
- Suppression de logs de payload d’entreprise et de tokens.
- Correction d’une erreur `process is not defined` dans la configuration Vite.
- Correction d’une initialisation impure `Date.now()` dans un composant React.
- Aucun `TODO` ou `FIXME` trouvé dans le code backend/frontend analysé.
- Aucun test existant supprimé.

## 4. Résultats de lint et build

- Admin lint : **0 erreur, 11 warnings**.
- Admin build : **succès**, chunk principal 650,29 kB (176,67 kB gzip).
- Mobile : 229 tests verts.
- Merchant : 24 tests verts.

Les warnings admin restants concernent principalement :
- des effects qui appellent une fonction `load` non mémorisée ;
- la règle `set-state-in-effect`, volontairement en warning.

Ils ne bloquent pas le build, mais méritent un refactoring.

## 5. Dette restante

### P1 — Taille de l’admin

`admin-web/src/App.jsx` dépasse 3 300 lignes. Il mélange de nombreux panneaux. Un découpage par domaine réduirait le risque de régression et permettrait le code splitting.

### P1 — Bundle admin

Le chunk de 650 kB est au-dessus du seuil Vite. Ajouter des imports dynamiques pour les panneaux lourds (Intégrations, IA, Growth, Gamification).

### P1 — Écrans mobiles

Plusieurs écrans dépassent 1 000 lignes. Les copies `CreateAppointmentScreen copy.js`, `CreateAppointmentScreen copy 2.js` et `CompanyDetailScreen copy.jsx` sont du code mort apparent. Elles n’ont pas été supprimées sans validation des imports.

### P2 — Logs mobiles

De nombreux `console.log` restent dans les écrans, la navigation et les notifications. Les plus sensibles ont été retirés, mais une passe globale avec un logger de développement est recommandée.

### P2 — Effets React

Les appels `load()` dans les effects ne sont pas mémorisés. Cela produit 5 warnings `exhaustive-deps`. Un hook de chargement commun éviterait la duplication.

### P2 — Grosse fonction Growth

`sendAutomation` gère maintenant trois canaux, les erreurs, la reprise et la publication d’événement. Elle gagnerait à être découpée en fonctions par canal.

### P2 — Erreurs silencieuses

Plusieurs `.catch(() => {})` existent dans les workers. Ils évitent un crash, mais masquent la cause. Les erreurs devraient être incrémentées dans les métriques et loguées avec un identifiant de corrélation.

### P3 — Commentaires historiques

Des commentaires en français/anglais et des marqueurs d’anciennes phases restent dans le code. Ils n’affectent pas l’exécution.

## 6. Ce qui n’a pas été relu

- Les 112 modèles Mongoose n’ont pas été relus ligne par ligne.
- Les 3 371 lignes de `admin-web/src/App.jsx` n’ont pas été relues intégralement.
- Les écrans mobiles de plus de 1 000 lignes n’ont pas été relus intégralement.
- Les routes métier et services non touchés par les corrections n’ont pas été re-audités.
- Aucun outil de couverture n’a été exécuté.
- Aucun test statique TypeScript n’est applicable : le projet est en JavaScript.
