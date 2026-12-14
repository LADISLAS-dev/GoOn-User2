# GoOn — Phase 5.5 : Production Readiness (Enterprise)

**Date :** 11 décembre 2026  
**Périmètre :** audit complet, sécurité, performance, base de données, observabilité, fiabilité, tests, déploiement, monitoring, documentation.  
**Contrainte respectée :** aucune nouvelle fonctionnalité métier, aucune API supprimée, `/health` conservé.

---

## 1. Audit complet

### 1.1 Méthode

Revue statique du backend, du mobile, du merchant web, de l’admin web, des modèles MongoDB, des routes, services, workers, files d’attente, caches, intégrations Firebase/Stripe/PayPal/ImageKit/S3/Cloudinary, puis tests automatisés et vérifications HTTP locales.

### 1.2 P0 — corrigés

| # | Constat | Correction |
|---|---|---|
| P0-1 | Aucun rate limiting global : brute force, scraping et abus d’API possibles. | `express-rate-limit` global, 600 req/min par IP par défaut, webhooks et health exclus. |
| P0-2 | Aucun en-tête de sécurité HTTP. | `helmet` : `X-Content-Type-Options`, `X-Frame-Options`, HSTS, Referrer-Policy, CORP `cross-origin` pour les médias. |
| P0-3 | CORS ouvert à toutes les origines. | Allowlist `CORS_ORIGINS`, origines sans `Origin` (mobile) autorisées, méthodes et en-têtes limités. |
| P0-4 | Pas de protection contre l’injection NoSQL et la pollution de prototype. | Sanitizer récursif : suppression de `$`, `.`, `__proto__`, `constructor`, `prototype` dans body et query. |
| P0-5 | Pas de Request ID ni de logs structurés corrélables. | `X-Request-Id` / `X-Correlation-Id`, logs JSON en production, request ID dans les erreurs. |
| P0-6 | Pas de readiness/liveness/metrics. | `/health` conservé, ajout de `/health/live`, `/health/ready`, `/metrics` Prometheus. |
| P0-7 | Arrêt brutal : workers et connexions Mongo non fermés. | Arrêt gracieux SIGTERM/SIGINT, arrêt des workers, fermeture HTTP et Mongo, log `Shutdown complete`. |
| P0-8 | Fragments de tokens push dans les logs. | Logs remplacés par des booléens `hasToken`, plus aucune valeur de token. |
| P0-9 | Index MongoDB manquants sur les nouveaux flux Phase 5. | Index ajoutés sur `BusinessEvent`, `SalesOrder`, `GoOnRewardRedemption`. |
| P0-10 | Workers sans fonction d’arrêt. | `stop*` ajoutés pour rappels, digest, communications admin, rewards, campagnes marchand. |

### 1.3 P1 — corrigés

| # | Constat | Correction |
|---|---|---|
| P1-1 | Réponses non compressées. | `compression` au-dessus de 1 Ko. |
| P1-2 | Pas de logs de requêtes lentes ni de requêtes Mongo lentes. | Seuils `SLOW_REQUEST_MS`, `SLOW_QUERY_MS`, plugin Mongoose. |
| P1-3 | Erreurs 404/500 en HTML ou formats hétérogènes. | 404 et erreurs JSON avec `requestId`, sans stack en production. |
| P1-4 | Image Docker root, `npm install --production`. | `npm ci --omit=dev`, utilisateur `node`, healthcheck, `.dockerignore`. |
| P1-5 | Aucun CI/CD versionné. | Workflow GitHub Actions backend/mobile/merchant/admin. |
| P1-6 | Aucun script de création d’index sûr. | `npm run db:indexes` additif, sans suppression d’index. |
| P1-7 | Pas de dashboard ni d’alertes. | Dashboard Grafana 9 panneaux, 7 règles Prometheus. |
| P1-8 | Documentation d’exploitation absente. | 8 documents dans `docs/` + `monitoring/README.md`. |

### 1.4 P2 / P3 — non corrigés (documentés)

- **P2** : médias de chat servis publiquement sous `/uploads/messages-media` (URL non devinable, mais non authentifiée).
- **P2** : rate limit en mémoire, donc par instance ; plusieurs replicas contournent la limite.
- **P2** : workers in-process, hypothèse mono-instance ; `WORKERS_ENABLED=false` sur les replicas API.
- **P2** : pas de cache partagé Redis ; caches mémoire non cohérents entre instances.
- **P2** : pas de tracing distribué (OpenTelemetry) ni de collecteur centralisé.
- **P2** : pas de TTL appliqué ; plan de rétention documenté mais non activé.
- **P2** : bundle admin volumineux (avertissement de chunk).
- **P3** : `hashEmail` a un sel de secours si `DELETED_ACCOUNT_EMAIL_SALT` est absent.
- **P3** : `AUTH_DEBUG` peut journaliser des détails Firebase si activé.
- **P3** : `/metrics` public par défaut ; `METRICS_TOKEN` optionnel.

---

## 2. Code review

### 2.1 Fichiers ajoutés

| Fichier | Rôle |
|---|---|
| `backend/middleware/security.js` | CORS, helmet, compression, rate limit, sanitizer. |
| `backend/middleware/observability.js` | Request ID, logs d’accès, health, 404, erreurs. |
| `backend/utils/structuredLogger.js` | Logs JSON/text, niveaux, redaction. |
| `backend/utils/metrics.js` | Compteurs, histogrammes, jauges workers. |
| `backend/config/mongooseObservability.js` | Logs de requêtes/saves Mongo lentes. |
| `backend/tests/observability-security.test.js` | 13 tests HTTP/sécurité. |
| `backend/tests/mongodb-integration.test.js` | Test Mongo réel, skip sans URI sûre. |
| `backend/tests/worker-lifecycle.test.js` | 3 tests cycle de vie workers. |
| `backend/scripts/createIndexes.js` | Création additive des index. |
| `backend/.dockerignore` | Exclusion `.env`, `node_modules`, uploads, tests. |
| `.github/workflows/ci.yml` | CI 4 jobs. |
| `monitoring/grafana-dashboard.json` | Dashboard 9 panneaux. |
| `monitoring/alerts.yml` | 7 alertes Prometheus. |
| `monitoring/README.md` | Scraping, import, limites. |
| `docs/*.md` | Architecture, sécurité, runbook, incident, déploiement, migration, monitoring, checklist. |

### 2.2 Fichiers modifiés

- `backend/server.js` : middleware, health, metrics, workers optionnels, arrêt gracieux, export `app`.
- `backend/routes/userRoutes.js` : suppression des fragments de tokens dans les logs.
- `backend/models/BusinessEvent.js`, `SalesOrder.js`, `GoOnRewardRedemption.js` : index.
- `backend/services/appointmentReminderService.js`, `notificationDigestService.js`, `adminCommunicationService.js` : fonctions d’arrêt.
- `backend/package.json` / `package-lock.json` : `helmet`, `compression`, `express-rate-limit`, script `db:indexes`.
- `backend/.env.example` : variables de production documentées.
- `render.yaml` : services `goon-user`, `goon-admin`, `goon-merchant`.
- `backend/Dockerfile` : image production non-root.

### 2.3 Compatibilité

- `/health` reste `200` avec le même format.
- Aucune route supprimée ou renommée.
- Les réponses d’erreur changent de forme (JSON), ce qui est un changement de contrat mineur pour les clients qui lisaient du HTML.
- Le sanitizer supprime les clés contenant un point ; les clients qui envoient des clés plates de type `address.city` doivent envoyer un objet imbriqué.
- `express-rate-limit` v8 utilise l’export nommé `{ rateLimit }`.

---

## 3. Optimisations

- Compression HTTP (> 1 Ko).
- Index composés sur les lectures Phase 5.
- Logs de requêtes lentes et de requêtes Mongo lentes.
- Métriques de latence, débit, erreurs, mémoire, workers.
- Arrêt propre des intervalles de workers (moins de handles et de fuites au redémarrage).
- `trust proxy` limité à 1 pour Render.
- Suppression de `X-Powered-By`.
- Health checks séparés pour ne pas faire redémarrer Render sur une dépendance transitoire.

**Non mesuré :** aucun benchmark de charge, aucun profilage CPU/RAM, aucune mesure avant/après des temps de réponse. Les optimisations sont structurelles, pas chiffrées.

---

## 4. Sécurité

### 4.1 Contrôles en place

- **Authentification** : Firebase ID token vérifié côté backend, `authMiddleware`, tokens de test uniquement hors production.
- **Autorisation** : RBAC/ACL existants conservés ; routes admin protégées ; session d’assistance admin transmise par `X-Admin-Assistance-Session`.
- **Validation** : validateurs de routes existants + sanitizer global.
- **Rate limiting** : global, health/metrics/webhooks exclus.
- **CORS** : allowlist, origines mobiles sans `Origin` autorisées.
- **En-têtes** : helmet, HSTS, frame deny, nosniff, referrer policy.
- **Uploads** : validation MIME/taille existante ; stockage local ou cloud selon configuration.
- **Secrets** : variables d’environnement, aucun secret dans le dépôt ; `.env` exclu de Docker.
- **Logs** : tokens push masqués ; erreurs tronquées ; pas de body ni de query dans les logs d’accès.
- **Webhooks** : Stripe/PayPal vérifiés par signature ; exclus du rate limit pour ne pas perdre d’événements.
- **Idempotence** : clés et contraintes existantes conservées ; tests de double traitement existants.
- **CSRF** : non applicable aux API Bearer token ; à ajouter si des cookies de session sont introduits.
- **Replay** : signatures webhook + idempotence ; pas de fenêtre anti-replay supplémentaire.

### 4.2 Risques acceptés

- **CVE critique `mongodb` / `mongoose`** : `GHSA-c5cf-gf4q-92vj` (OIDC ENVIRONMENT confusion). L’application n’utilise pas OIDC. Correction = Mongoose 9, changement majeur non appliqué pour ne pas casser les APIs.
- **Médias de chat publics** : URLs non authentifiées. Correction recommandée : route signée ou proxy authentifié, sans casser les URLs existantes.
- **Rate limit par instance** : suffisant en mono-instance ; Redis recommandé en multi-instance.
- **CORS permissif si `CORS_ORIGINS` vide** : un avertissement est loggé en production ; la variable doit être configurée sur Render.

---

## 5. Base de données

### 5.1 État

- 79 modèles Mongoose chargés par le script d’index.
- `npm run db:indexes` exécuté sur un MongoDB local : **79 modèles, 0 échec**.
- Index ajoutés : `BusinessEvent {userId,eventType,occurredAt}`, `SalesOrder {createdBy,status,createdAt}`, `GoOnRewardRedemption {userId,status,confirmedAt}`.
- Aucune migration destructive, aucun `drop`, aucun `syncIndexes`.
- Transactions existantes conservées pour paiements/récompenses.

### 5.2 Plan de migration

1. Sauvegarde Atlas avant déploiement.
2. Déployer le code backend (index additifs, pas de changement de schéma bloquant).
3. Exécuter `npm run db:indexes` avec `MONGODB_URI` de production.
4. Vérifier `db.collection.getIndexes()` sur les collections modifiées.
5. Laisser les profils de gamification se créer à la demande ; aucun backfill obligatoire.
6. Activer les TTL après décision produit (voir ci-dessous).
7. Rollback : redéployer la version précédente ; les index additifs peuvent rester, ou être supprimés manuellement.

### 5.3 TTL / rétention (planifié, non activé)

| Collection | Rétention proposée | Statut |
|---|---|---|
| `BusinessEvent` | 180 jours | À valider produit |
| Notifications lues | 90 jours | À valider produit |
| Sessions / tokens temporaires | 30 jours | À valider sécurité |
| Logs d’audit | 1 an | À valider conformité |

Aucun TTL n’est créé dans cette phase : une suppression automatique est irréversible et doit être validée.

---

## 6. Performance

- Compression activée.
- Index ajoutés pour les requêtes Phase 5.
- Pagination existante conservée.
- Pas de N+1 corrigé dans cette phase : aucun N+1 critique confirmé par un test de charge.
- Pas de virtualisation ajoutée : les listes existantes utilisent la pagination.
- Bundle merchant : 365,09 Ko (112,55 Ko gzip).
- Bundle admin : build réussi avec avertissement de taille de chunk ; pas de découpage ajouté.
- Workers : intervalles `unref`, arrêt propre, garde anti-chevauchement pour les campagnes marchand.
- Aucune mesure de mémoire, de CPU ou de latence sous charge.

---

## 7. Monitoring

### 7.1 Endpoints

| Endpoint | Usage |
|---|---|
| `/health` | Compatibilité, `200` si le processus répond. |
| `/health/live` | Liveness Render/Docker. |
| `/health/ready` | Readiness : Mongo connecté + workers attendus. |
| `/metrics` | Prometheus, token optionnel `METRICS_TOKEN`. |

### 7.2 Métriques

`goon_http_requests_total`, `goon_http_request_duration_ms`, `goon_http_in_flight`, `goon_http_server_errors_total`, `goon_process_resident_memory_bytes`, `goon_process_uptime_seconds`, `goon_worker_up`, `goon_worker_last_run_timestamp_seconds`.

### 7.3 Dashboard et alertes

- `monitoring/grafana-dashboard.json` : 9 panneaux (débit, 5xx, in-flight, p50/p95/p99, erreurs, RSS, workers, uptime, scrape).
- `monitoring/alerts.yml` : API down, readiness, taux 5xx, p95, worker down, mémoire, Mongo/readiness.
- **Non déployé** : aucun Prometheus/Grafana n’est installé dans cet environnement. Les fichiers sont prêts à importer.

### 7.4 Logs

- JSON en production (`LOG_FORMAT=json`).
- `requestId`, `correlationId`, méthode, chemin, statut, durée.
- Requêtes lentes au-delà de `SLOW_REQUEST_MS`.
- Requêtes Mongo lentes au-delà de `SLOW_QUERY_MS` (modèle, opération, durée).
- Pas de body, query, token ou secret dans les logs d’accès.

---

## 8. Tests

### 8.1 Résultats exécutés

| Suite | Résultat |
|---|---|
| Backend `npm test` | **717 tests, 712 pass, 5 skipped, 0 fail** |
| HTTP/sécurité `observability-security.test.js` | **13/13 pass** |
| Mongo réel `mongodb-integration.test.js` | **1/1 pass** avec mongod local `127.0.0.1:27018` |
| Workers `worker-lifecycle.test.js` | **3/3 pass** |
| Mobile `frontend` | **220/220 pass** |
| Merchant web | **14/14 pass** |
| Admin web | **9/9 pass** |
| Build merchant | **OK** (365,09 Ko, 112,55 Ko gzip) |
| Build admin | **OK** (avertissement de taille de chunk) |
| Index MongoDB | **79 modèles, 0 échec** |
| Serveur réel + Mongo local | `/health/ready` **200**, 6 workers `true`, `/metrics` OK |
| Arrêt gracieux | `Shutdown complete`, code 0 |
| Backend live port 3000 | `/health/ready` **200**, `/admin/gamification/levels` **401** sans token |

### 8.2 Non exécuté (à faire avant production)

- Tests Stripe Sandbox et PayPal Sandbox (aucune clé sandbox disponible).
- Tests Firebase avec un vrai ID token (aucun token disponible).
- Tests Render réels (aucun accès au service).
- Tests Android/iPhone, caméra, galerie, GPS, push, rotation, offline.
- Tests Chrome/Safari/Firefox/Edge, clavier, lecteur d’écran.
- Tests de charge, de concurrence extrême, de perte réseau et de reprise après crash.
- Test de paiement interrompu de bout en bout.
- Build Docker (Docker non installé sur cette machine).

---

## 9. Documentation

| Document | Contenu |
|---|---|
| `docs/ARCHITECTURE.md` | Contexte, composants, diagrammes Mermaid, flux HTTP/auth/paiement/notification/workers. |
| `docs/SECURITY.md` | Authentification, RBAC, CORS, rate limit, uploads, secrets, webhooks, gaps. |
| `docs/RUNBOOK.md` | Démarrage, arrêt, health, incidents courants, rollback. |
| `docs/INCIDENT_RESPONSE.md` | Sévérités, premiers 15 minutes, communication, postmortem. |
| `docs/DEPLOYMENT.md` | Render, Atlas, Firebase, Stripe/PayPal, médias, env, rollback. |
| `docs/MIGRATION_PLAN.md` | Index, collections, backfill, TTL, vérifications, rollback. |
| `docs/MONITORING.md` | Métriques, endpoints, alertes, logs, limites. |
| `docs/PRODUCTION_CHECKLIST.md` | Checklist avant/après déploiement. |
| `monitoring/README.md` | Scraping, dashboard, alertes, limites. |

---

## 10. Captures

Captures existantes (Phase 5, interface inchangée en Phase 5.5) :

- `screenshots/admin-gamification.png`
- `screenshots/merchant-gamification.png`
- `screenshots/merchant-analytics.png`
- `screenshots/merchant-campaigns.png`
- `screenshots/merchant-campaign-preview.png`
- `screenshots/merchant-customers.png`
- `screenshots/merchant-notifications.png`
- `screenshots/merchant-reviews.png`

**Aucune capture device, navigateur ou dashboard Grafana n’a été produite dans cette phase.** Le dashboard est un fichier JSON non déployé.

---

## 11. Risques restants

| Risque | Sévérité | Mitigation |
|---|---|---|
| CVE critique `mongodb`/`mongoose` (OIDC) | Critique (théorique) | OIDC non utilisé ; planifier Mongoose 9. |
| Médias de chat publics | Élevée | Route signée/proxy authentifié. |
| Rate limit par instance | Moyenne | Redis ou limite au niveau Render. |
| Workers multi-instances | Moyenne | `WORKERS_ENABLED=false` sur les replicas API. |
| CORS permissif si variable absente | Moyenne | Configurer `CORS_ORIGINS` sur Render. |
| Pas de tracing | Moyenne | OpenTelemetry + collecteur. |
| Pas de TTL | Moyenne | Valider la rétention puis activer. |
| `render.yaml` peut entrer en conflit avec le service `goon-user` existant | Moyenne | Vérifier le nom avant sync blueprint. |
| Sanitizer supprime les clés pointées | Faible | Clients doivent envoyer des objets imbriqués. |
| Bundle admin volumineux | Faible | Code splitting. |
| Aucun test sandbox/device/navigateur | Élevée (couverture) | Exécuter la checklist avant go-live. |

---

## 12. Checklist de mise en production

### Avant

- [ ] Sauvegarde Atlas.
- [ ] `CORS_ORIGINS` configuré avec les URLs admin/merchant exactes.
- [ ] `MONGODB_URI`, `MONGODB_URI_DIRECT`, Firebase, Stripe, PayPal, médias configurés.
- [ ] `WORKERS_ENABLED=true` sur une seule instance.
- [ ] `GOON_EVENT_ENGINE_ENABLED=true` si les notifications événementielles sont attendues.
- [ ] `METRICS_TOKEN` si `/metrics` doit être privé.
- [ ] `npm run db:indexes` exécuté.
- [ ] Tests backend/mobile/merchant/admin verts.
- [ ] Tests sandbox Stripe/PayPal exécutés.
- [ ] Tests Firebase authentifiés exécutés.
- [ ] Vérification mobile Android/iPhone et web Chrome/Safari/Firefox/Edge.

### Déploiement

- [ ] Déployer le backend.
- [ ] Vérifier `/health/live` et `/health/ready`.
- [ ] Vérifier `/metrics`.
- [ ] Déployer admin et merchant.
- [ ] Vérifier CORS depuis les deux domaines.
- [ ] Vérifier un upload, un paiement, une notification, un chat.

### Après

- [ ] Surveiller 5xx, p95, mémoire, workers pendant 30 minutes.
- [ ] Vérifier les logs JSON et les request IDs.
- [ ] Vérifier les webhooks paiement.
- [ ] Vérifier les index avec `getIndexes()`.
- [ ] Documenter l’incident si rollback.

### Rollback

- [ ] Redéployer la version précédente.
- [ ] Laisser les index additifs (sans impact) ou les supprimer manuellement.
- [ ] Vérifier `/health/ready` et les workers.
- [ ] Informer les utilisateurs si paiement/notification impacté.

---

## Conclusion

Les P0 et P1 identifiés sont corrigés sans nouvelle fonctionnalité métier et sans suppression d’API. Le backend dispose maintenant de contrôles de sécurité de base, d’une observabilité exploitable, d’un arrêt gracieux, d’index additifs, d’une CI et d’une documentation d’exploitation.

La plateforme n’est pas encore « enterprise-ready » sans les vérifications externes listées en section 8.2 : sandbox paiement, Firebase réel, Render, appareils mobiles, navigateurs et tests de charge. Ces points doivent être exécutés avant une mise en production réelle.
