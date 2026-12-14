# GoOn — Rapport de sécurité (Phase 9)

Date : 12 décembre 2026  
Mode : audit en lecture seule, puis corrections ciblées et tests locaux. Aucun test d’intrusion externe n’a été exécuté.

## 1. Synthèse

| Sévérité | Nombre identifié | Corrigé | Reste ouvert |
|---|---:|---:|---:|
| P0 | 2 | 2 | 0 |
| P1 | 6 | 5 | 1 |
| P2 | 7 | 4 | 3 |
| P3 | 6 | 3 | 3 |

Les deux P0 étaient la clé de chiffrement des intégrations et le CORS permissif en production. Ils sont corrigés dans le code et couverts par des tests.

## 2. Corrections appliquées

### 2.1 Clé de chiffrement des intégrations — P0

Fichier : `backend/services/integrationCrypto.js`

Avant : une clé absente ou invalide retombait sur une clé déterministe `goon-development:integrations`. Toute installation sans variable pouvait déchiffrer les secrets d’une autre.

Après :

- une clé configurée doit faire 32 octets, en 64 caractères hexadécimaux ou en base64 ;
- une clé malformée lève une erreur, même en développement ;
- en production, une clé absente lève une erreur au démarrage ;
- le fallback déterministe n’existe plus qu’en développement/test.

Test : `production rejects a missing or malformed encryption key`.

Impact opérationnel : les secrets déjà chiffrés avec l’ancien fallback ne sont plus lisibles. Il faut reconnecter les fournisseurs concernés après déploiement de la clé. Aucun secret de production n’a été manipulé dans cette phase.

### 2.2 CORS — P0

Fichier : `backend/middleware/security.js`

Avant : `CORS_ORIGINS` vide acceptait toutes les origines navigateur.

Après :

- en production, une liste vide refuse les requêtes avec `Origin` ;
- le serveur refuse aussi de démarrer sans `CORS_ORIGINS` ;
- les appels sans `Origin` (mobile, serveur à serveur, webhooks) restent autorisés ;
- la liste est normalisée sans slash final.

Test : `production CORS fails closed when no origin is configured`.

### 2.3 Webhooks — redirections et réponses — P1

Fichier : `backend/services/webhookService.js`

- `redirect: 'manual'` : une réponse 3xx est un échec, jamais suivie ;
- le corps de réponse est lu en flux et plafonné à 1 000 caractères ;
- le statut 3xx devient `dead`, car non retryable ;
- le `secretCiphertext` n’est plus renvoyé par `createEndpoint`.

Tests : `webhooks do not follow redirects and cap response bodies`, plus les tests webhook existants.

### 2.4 Idempotence des livraisons webhook — P1

Fichiers : `backend/models/WebhookDelivery.js`, `backend/services/webhookService.js`

- index unique partiel `{ eventId, endpointId }` pour les livraisons normales ;
- les rejeux portent `replayedFrom` et sont exclus de l’index ;
- `publishEvent` utilise un upsert `$setOnInsert`, donc deux publishers concurrents ne créent pas deux livraisons.

Test : `publishing the same event twice creates no duplicate delivery`.

Risque de migration : si des doublons existent déjà en production, la création de l’index échouera. La procédure de dédoublonnage est dans `GOON_DATABASE_REPORT.md`.

### 2.5 Retries e-mail/SMS — P1

Fichiers : `backend/models/IntegrationMessage.js`, `backend/services/integrationMessagingService.js`

- nouveau statut `processing` avec `leaseToken` et `leaseUntil` ;
- un worker doit louer le message avant l’appel fournisseur ;
- un lease expiré est repris ;
- le compteur d’essais n’est plus incrémenté deux fois ;
- un worker qui perd son lease ne peut plus écraser le résultat d’un autre.

Test : `messaging retries claim a lease before calling the provider`.

Limite : un crash après acceptation par le fournisseur mais avant l’écriture `sent` peut encore produire un doublon. Les fournisseurs e-mail ne sont pas tous idempotents. Ce risque résiduel est documenté.

### 2.6 Secrets et logs — P1/P2

- Les logs de requête et de données de `frontend/services/api.js` sont supprimés ou limités à `DEBUG_API_LOGS` (`__DEV__` + option Expo).
- Les logs de tokens push dans `frontend/context/UserContext.js` sont supprimés.
- Les erreurs de création d’entreprise ne loguent plus le payload complet.
- Aucun jeton Firebase, clé API ou secret de webhook n’est logué par le backend.

## 3. Contrôles vérifiés dans le code

| Contrôle | État |
|---|---|
| Helmet, `x-powered-by` désactivé | oui |
| Rate limit global et exceptions webhooks/health | oui |
| Sanitization `$`, `.`, `__proto__` | oui, testée |
| Firebase ID token + middleware auth | oui, tests backend |
| RBAC et permissions | oui, catalogue synchronisé |
| API keys publiques hashées | oui |
| Signature HMAC webhook + tolérance 300 s | oui, testée |
| AES-256-GCM pour secrets | oui |
| Rotation du secret webhook | oui |
| CORS allowlist | oui, échec fermé en production |
| Webhooks SSRF basique (localhost, privé, `.local`) | oui |
| Redirection webhook | bloquée |
| TTL / expiration des leases | oui |
| Logs de debug frontend | réduits |

## 4. Risques résiduels

### P1 — SSRF par DNS rebinding

La validation d’URL bloque les adresses littérales locales et privées, mais `fetch` résout le DNS après la validation. Un domaine public peut résoudre vers une IP privée. Une protection complète exige une résolution DNS contrôlée et une connexion sur l’IP validée, ou un proxy de sortie.

### P1 — Rotation de la clé d’intégration

La clé est unique et globale. Il n’existe pas de période de grâce avec deux clés. Une rotation nécessite de rechiffrer les secrets ou de reconnecter les fournisseurs. Procédure à automatiser avant une rotation en production.

### P2 — Webhooks rejouables

La signature protège l’intégrité et l’âge, mais le récepteur doit dédupliquer sur `X-GoOn-Delivery` ou l’ID d’événement. Ce n’est pas garanti côté client.

### P2 — CSRF

L’API utilise `Authorization: Bearer` et non des cookies de session. Le risque CSRF classique est faible. Aucun jeton CSRF dédié n’est présent.

### P2 — Secrets dans l’environnement

Les secrets Render sont des variables d’environnement. Le projet ne dispose pas encore d’un coffre-fort managé ni d’une rotation automatique.

### P2 — Firebase en mode projectId-only

Le démarrage affiche : `FIREBASE ADMIN: using projectId-only initialization`. En production, fournir un compte de service complet (`FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` ou `FIREBASE_SERVICE_ACCOUNT_JSON`) pour un contrôle plus strict.

### P3 — CSP désactivée

`contentSecurityPolicy: false` dans Helmet. Les frontends statiques ont leurs propres en-têtes, mais une CSP backend stricte reste à définir.

### P3 — Métriques non authentifiées

`/metrics` est public. Les labels ne contiennent pas de PII, mais l’endpoint devrait être restreint au réseau de monitoring en production.

## 5. Ce qui n’a pas été vérifié

- Aucun pentest externe.
- Aucun test avec un vrai jeton Firebase de production.
- Aucun test Stripe/PayPal Sandbox.
- Aucun test d’injection sur une vraie instance MongoDB.
- Aucun test de charge ou de concurrence multi-instances.
- Aucune vérification des secrets Render réels.
