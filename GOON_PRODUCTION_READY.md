# GoOn — Production Readiness (Phase 9)

Date : 12 décembre 2026  
Périmètre : backend, mobile, merchant-web, admin-web, workers, API publique, webhooks, intégrations, base MongoDB, déploiement et observabilité.  
Verdict : **prêt pour un déploiement contrôlé (staging puis production), pas déclaré « validé en production réelle »**. Les tests automatisés et les vérifications locales passent ; Render, Firebase réel, Stripe/PayPal Sandbox, Google/Apple Maps, Android, iPhone et le trafic réel n’ont pas été exécutés.

## 1. Ce qui a été fait

La Phase 9 n’ajoute pas de module fonctionnel. Elle durcit l’existant :

- clé de chiffrement des intégrations obligatoire en production, sans fallback prévisible ;
- CORS en échec fermé en production si `CORS_ORIGINS` est vide ;
- livraisons webhook idempotentes et index unique partiel ;
- webhooks sans suivi de redirection et corps de réponse plafonné ;
- workers digest et rappels bornés par lot au lieu d’un scan complet ;
- reprise des campagnes Growth bloquées en `sending` ;
- leases et reprise après crash pour les retries e-mail/SMS ;
- histogrammes Prometheus valides ;
- pool MongoDB borné et timeouts ;
- healthcheck Docker sur `/health/ready` et sur `$PORT` ;
- une seule instance Render tant que les workers tournent dans le processus web ;
- doublon `serviceCategories` supprimé ;
- logs mobiles sensibles supprimés ou conditionnés à `__DEV__` ;
- incohérence SMS corrigée dans merchant-web ;
- lint admin sans erreur bloquante ;
- route `/admin/notifications` manquante recréée et testée (le centre de notifications admin renvoyait 404).

## 2. Tests réellement exécutés

| Suite | Commande | Résultat |
|---|---|---|
| Backend complet | `cd backend && npm test` | **796 tests, 785 pass, 11 skipped, 0 fail** |
| Durcissement Phase 9 | `node --test tests/phase9-hardening.test.js` | **7/7 pass** |
| Notifications admin | `node --test tests/admin-notifications.test.js` | **1/1 pass** |
| Mobile | `cd frontend && node --test tests/` | **229/229 pass** |
| Admin | `cd admin-web && node --test tests/` | **24/24 pass** |
| Merchant | `cd merchant-web && node --test tests/` | **24/24 pass** |
| Build admin production | `npm run build` avec variables factices | **succès**, 2 198 modules |
| Lint admin | `npm run lint` | **0 erreur, 11 warnings** |

Les 11 tests backend ignorés sont ceux qui exigent une base MongoDB de test locale. Le disque disponible était insuffisant pour démarrer une instance MongoDB complète (`MongoServerError 14031`, minimum 500 Mo). Ils ne sont donc **pas** déclarés validés dans cette phase.

## 3. Vérifications live locales

Serveur redémarré sur le port 3000, workers actifs, MongoDB Atlas connecté.

| Endpoint | Code | Temps local observé |
|---|---:|---:|
| `/health/ready` | 200 | 2,4 ms |
| `/api/v1/health` | 200 | 1,4 ms |
| `/api/v1/openapi.json` | 200 | 1,6 ms |
| `/api/v1/docs` | 200 | 1,4 ms |
| `/api/v1/me` sans jeton | 401 | 1,3 ms |
| `/admin/notifications` sans jeton | 401 | 4,1 ms |
| `/metrics` | 200 | 3,2 ms |

La route admin précédemment manquante répond désormais **401 sans jeton** (et non 404), puis les données protégées avec un super-admin.  
`/health/ready` retourne les 9 workers à `true` : `eventDispatcher`, `appointmentReminders`, `notificationDigest`, `adminCommunications`, `rewardsMaintenance`, `merchantCampaigns`, `marketingAutomation`, `webhooks`, `integrationMessages`.

Les métriques contiennent désormais des séries valides du type :

```text
goon_http_request_duration_ms_bucket{method="GET",route="/api/v1/docs",le="25"} 1
goon_http_request_duration_ms_sum{method="GET",route="/api/v1/docs"} ...
goon_http_request_duration_ms_count{method="GET",route="/api/v1/docs"} 1
```

## 4. Non-régression des phases précédentes

| Phase | État vérifié |
|---|---|
| 1 — socle backend / auth / profils | tests backend verts |
| 2 — entreprises, catalogue, découverte | tests backend et mobile verts |
| 3 — rendez-vous, messagerie, notifications | tests backend et mobile verts |
| 4 — paiements et abonnements | tests backend verts ; aucun paiement réel exécuté |
| 5 — rewards, gamification, fidélité | tests backend, admin et mobile verts |
| 6 — IA, analytics, growth | tests backend, admin et merchant verts |
| 7 — marketplace, commandes, médias | tests backend et mobile verts |
| 8 — API publique, SDK, webhooks, connecteurs | tests backend verts ; test MongoDB dédié ignoré |

Aucun test existant n’a été supprimé ou affaibli. Un mock du test digest a seulement été complété pour accepter `.sort()` et `.limit()`, désormais utilisés par le service.

## 5. Variables d’environnement obligatoires en production

```text
NODE_ENV=production
PORT=<port Render>
MONGODB_URI=<Atlas SRV>
MONGODB_URI_DIRECT=<Atlas direct, secours>
CORS_ORIGINS=https://admin.example.com,https://merchant.example.com
INTEGRATIONS_ENCRYPTION_KEY=<64 caractères hex ou base64 de 32 octets>
FIREBASE_PROJECT_ID=<projet>
FIREBASE_CLIENT_EMAIL=<compte de service>
FIREBASE_PRIVATE_KEY=<clé>
PUBLIC_API_URL=https://api.example.com
```

Génération de la clé :

```bash
openssl rand -hex 32
```

Le serveur refuse de démarrer en production si la clé d’intégration ou `CORS_ORIGINS` manque. Une clé locale a été générée dans `backend/.env` pour le serveur de développement ; elle n’est pas versionnée.

## 6. Ce qui reste obligatoire avant go-live

1. Sauvegarder la base Atlas.
2. Dédupliquer les anciennes livraisons webhook avant de créer l’index unique.
3. Déployer sur Render staging avec les variables ci-dessus.
4. Vérifier `/health/ready`, les workers et les métriques.
5. Tester Firebase, Stripe Sandbox, PayPal Sandbox, Google Maps et Apple Maps avec de vrais comptes de test.
6. Tester Android et iPhone sur build EAS, pas seulement en Expo Go.
7. Faire un test de charge contrôlé et surveiller Mongo, CPU, mémoire et files workers.
8. Configurer les alertes Grafana/Prometheus et la rotation des secrets.

## 7. Limites de cette validation

- Aucun déploiement Render n’a été fait.
- Aucun appareil Android ou iPhone n’a été utilisé.
- Aucun navigateur n’a été piloté pour vérifier visuellement admin ou merchant.
- Aucun paiement Stripe/PayPal réel ou Sandbox n’a été lancé.
- Aucune carte Google/Apple n’a été rendue.
- Aucun test avec du trafic réel ou plusieurs instances n’a été exécuté.
- Les performances avant/après ne sont pas mesurées par profiler ; seules les optimisations structurelles et les temps locaux des endpoints sont rapportés.
