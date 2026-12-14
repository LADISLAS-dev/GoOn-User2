# GoOn — Phase 8 — Ecosystem & Integrations

Rapport final. Date : 12 décembre 2026.
Périmètre : API publique, webhooks, connecteurs, fournisseurs e-mail/SMS, administration, sécurité, tests et documentation.
La Phase 9 n’est pas commencée.

---

## 1. Audit

### P0 — bloquants corrigés

1. **Aucune API publique versionnée.** Les routes existantes étaient toutes couplées à Firebase et à l’utilisateur connecté. Ajout de `/api/v1`, d’un contrat OpenAPI et d’un SDK.
2. **Aucune authentification par application.** Ajout des applications développeur, clés API, scopes, quotas, expiration, rotation et révocation.
3. **Aucun webhook sortant signé.** Ajout du moteur HMAC, historique, retry, rejeu et workers.
4. **Secrets fournisseurs partagés dans les variables globales.** Ajout d’une configuration par entreprise, chiffrée AES-256-GCM.

### P1 — importants corrigés

1. E-mail limité à Resend. Ajout d’une abstraction Resend / SendGrid / Amazon SES.
2. SMS absent. Ajout de Twilio / Vonage / MessageBird, opt-in/opt-out, journal et retry.
3. Aucun quota ni journal de consommation API. Ajout des compteurs minute/mois et de `IntegrationRequestLog`.
4. Aucun contrôle admin des intégrations. Ajout de la section **Integrations**.
5. Aucune documentation développeur. Ajout des guides, OpenAPI, Swagger, exemples et SDK.
6. Aucune observabilité des webhooks et messages. Ajout des métriques et de l’agrégation admin.

### P2 — non corrigés dans cette phase

- Les appels POS réels ne sont pas branchés. La couche d’abstraction et les simulations sont prêtes.
- Google Business Profile, Apple Business Connect, Google Maps et Apple Maps sont des connecteurs de préparation, sans appel externe.
- Google Calendar, Outlook et Apple Calendar ne créent pas encore d’événement chez le fournisseur.
- Les événements `badge.earned`, `level.changed` et `mission.completed` sont dans le catalogue, mais le profil de gamification global n’a pas de contexte entreprise pour les émettre automatiquement.
- Le callback de bounce utilise une signature HMAC GoOn, pas les signatures natives de chaque fournisseur.
- Pas de portail développeur en libre-service. La gestion passe par l’admin.

### P3 — non traités

- Aucun portail public de statut ou de consommation.
- Aucune politique automatique de dépréciation des versions.
- Aucun scan de sécurité automatisé.

---

## 2. Code review

### Backend

- 13 nouveaux modèles : `IntegrationApplication`, `IntegrationApiKey`, `IntegrationRequestLog`, `IntegrationUsage`, `IntegrationEvent`, `WebhookEndpoint`, `WebhookDelivery`, `ConnectorInstallation`, `ConnectorSyncRun`, `CalendarLink`, `IntegrationMessage`, `SmsConsent`, `IntegrationLog`.
- 8 services métier : applications, clés API, webhooks, connecteurs, messagerie, observabilité, journal, événements. Trois utilitaires : chiffrement, registre, OpenAPI.
- Routes : `/api/v1`, `/integrations`, callback de bounce.
- Aucune route existante supprimée ou renommée.
- Les hooks ajoutés sont non bloquants : une panne d’intégration ne doit pas annuler une commande, un client ou une récompense.
- Les workers `webhooks` et `integrationMessages` sont enregistrés dans `/health/ready`.
- Les secrets ne sont jamais renvoyés par les routes de lecture.

### Interfaces

- Admin : nouvel onglet **Integrations** avec applications, clés, webhooks, livraisons, connecteurs, erreurs et journaux.
- Mobile et Merchant : aucune fonctionnalité retirée. Pas de nouvel écran demandé dans cette phase.
- Les écrans existants ne sont pas modifiés par les hooks serveur.

### Points de vigilance

- Les modèles `Company` et `company` ont la même cible sur macOS. Les nouveaux fichiers utilisent `../models/company` pour éviter `OverwriteModelError`.
- Le worker webhook utilise un bail (`leaseToken`) pour éviter deux envois simultanés.
- Un rejeu de webhook rejoue uniquement la livraison, pas l’action métier.

---

## 3. Architecture

```text
Application partenaire
  │  X-API-Key
  ▼
/api/v1  →  clé → scopes → quota → ressource entreprise
  │
  ├── IntegrationRequestLog
  ├── IntegrationUsage
  └── événements métier
          │
          ▼
   IntegrationEvent
          │
          ▼
   WebhookDelivery ── HMAC ──► URL HTTPS partenaire
          │
          ├── retry worker
          └── replay admin

Commerçant
  └── ConnectorInstallation
        ├── POS
        ├── Google / Apple
        ├── Calendrier
        ├── E-mail
        └── SMS
              └── IntegrationMessage + retry
```

Les applications sont liées à une entreprise. Les connecteurs sont liés à une entreprise. Les webhooks d’une application ne reçoivent que les événements de son entreprise.

---

## 4. API publique

### Routes

- `GET /api/v1/` : version et ressources.
- `GET /api/v1/health` : santé publique.
- `GET /api/v1/openapi.json` : contrat OpenAPI 3.0.3.
- `GET /api/v1/docs` : Swagger UI.
- `GET /api/v1/me` : application et scopes de la clé.
- `GET /api/v1/companies/:companyId` : entreprise.
- `GET /api/v1/companies/:companyId/customers` : clients.
- `POST /api/v1/companies/:companyId/customers` : création client.
- `GET /api/v1/companies/:companyId/orders` : commandes.
- `GET /api/v1/companies/:companyId/rewards` : récompenses.

### Clés

- Format : `goon_live_<prefix>_<secret>` ou `goon_sandbox_<prefix>_<secret>`.
- Stockage : hash SHA-256 uniquement.
- Comparaison : temps constant.
- Expiration, rotation et révocation.
- La clé complète n’est affichée qu’une fois.

### Scopes et quotas

- Scopes par application, puis sous-ensemble par clé.
- Limite par minute et quota mensuel.
- Réponse `429` avec `Retry-After`.
- Journal des requêtes pendant 90 jours.
- SDK JavaScript : `sdk/goon-api-client.js`.

---

## 5. Webhooks

### Événements

`order.created`, `order.paid`, `reward.redeemed`, `customer.created`, `customer.updated`, `campaign.sent`, `badge.earned`, `level.changed`, `mission.completed`, `payment.failed`, `connector.sync.completed`.

### Sécurité

- HTTPS obligatoire.
- Adresses locales et privées refusées par défaut.
- `X-GoOn-Signature: t=<timestamp>,v1=<hmac>`.
- HMAC sur `timestamp + "." + corps brut`.
- Tolérance de 300 secondes.
- Secret chiffré en AES-256-GCM.
- Rotation du secret.

### Retry et historique

- 6 tentatives.
- Retry sur `408`, `425`, `429`, `5xx` et erreur réseau.
- Délai exponentiel de 15 secondes à 1 heure.
- Statuts : `pending`, `delivering`, `retry`, `delivered`, `dead`.
- Rejeu admin d’une livraison.
- Worker toutes les 15 secondes.

### Hooks réellement branchés

- `order.created` : événement métier `ORDER_CREATED`.
- `order.paid` : capture Stripe/PayPal.
- `payment.failed` : `payment_intent.payment_failed` Stripe.
- `customer.created` / `customer.updated` : routes clients et API publique.
- `campaign.sent` : automatisations Growth approuvées.
- `reward.redeemed` : confirmation d’une récompense GoOn.
- `connector.sync.completed` : fin de synchronisation.

Les événements badge, niveau et mission sont acceptés par le moteur mais ne sont pas tous émis automatiquement (voir P2).

---

## 6. Connecteurs

### Catalogue

- POS : Square, Stripe Terminal, Toast, Clover, Lightspeed.
- Local : Google Business Profile, Apple Business Connect, Google Maps, Apple Maps.
- Calendrier : Google Calendar, Microsoft Outlook, Apple Calendar.
- E-mail : Resend, SendGrid, Amazon SES.
- SMS : Twilio, Vonage, MessageBird.

### Cycle de vie

Installation, configuration, activation, désactivation, test, synchronisation, version, permissions, journal et suppression.

### POS, local et calendrier

- Aucune intégration fournisseur réelle n’est déclarée comme active.
- Les synchronisations produisent un rapport `ConnectorSyncRun`.
- Les horaires et photos locaux viennent des données GoOn.
- Les avis ne sont pas récupérés sans autorisation et conditions du fournisseur.
- Les liens calendrier sont stockés dans `CalendarLink`.

### E-mail et SMS

- Resend et SendGrid sont réellement appelés si configurés.
- Amazon SES retourne `501` tant que le client SDK SES n’est pas ajouté.
- Twilio, Vonage et MessageBird sont réellement appelés si configurés.
- Un SMS marketing exige un opt-in.
- Les messages sont journalisés et retentés.

---

## 7. Admin

Section **Integrations** :

- Vue d’ensemble : applications, clés actives, requêtes, erreurs, latence, webhooks, messages.
- Applications : création, liste, clés, quotas, révocation.
- Webhooks : création, événements, pause, rotation du secret, livraisons, rejeu.
- Connecteurs : installations, statuts, versions, tests, synchronisations.
- Journaux : actions, erreurs, messages.
- Secrets affichés une seule fois après création ou rotation.

Le panneau réutilise les composants et styles admin existants.

---

## 8. Sécurité

### Mesures ajoutées

- Clés API hashées, jamais stockées en clair.
- Comparaison à temps constant.
- Scopes obligatoires par route.
- Isolation par entreprise.
- Quotas par application.
- Secrets de webhook et de connecteur chiffrés AES-256-GCM.
- Signature HMAC et fenêtre temporelle.
- HTTPS et protection SSRF de base.
- Opt-in SMS.
- Révocation en cascade des clés et webhooks.
- Journalisation des requêtes et des actions.

### Points à traiter avant production

1. Définir `INTEGRATIONS_ENCRYPTION_KEY` avec une valeur stable de 32 octets. Le fallback de développement ne doit pas servir en production.
2. Faire une résolution DNS contrôlée des URL de webhook pour bloquer le DNS rebinding.
3. Utiliser les signatures natives SendGrid/Twilio pour les callbacks si elles sont activées.
4. Faire un audit externe des scopes et des données exposées.
5. Ne jamais activer `WEBHOOK_ALLOW_INSECURE` en production.

---

## 9. Tests

### Résultats

- Backend sans base de test : **788 tests, 777 pass, 11 skipped, 0 fail**.
- Backend avec bases Mongo locales : **788 tests, 783 pass, 1 fail environnemental, 4 skipped**.
  - Le seul échec est le test legacy `mongodb-integration` : `MongoServerError 14031`, disque disponible inférieur au minimum Mongo de 500 Mo. Ce n’est pas un échec fonctionnel GoOn.
- Test d’intégration MongoDB Phase 8 exécuté seul : **1/1 pass**.
- Admin : **24/24 pass**, build Vite OK.
- Mobile : **229/229 pass**.
- Merchant : **24/24 pass**.
- Charge API publique : **100 requêtes concurrentes, 100 réponses 200**, sous 5 secondes.

### Couverture ajoutée

- Clés API, hash, parsing, environnements.
- HMAC et rejet de signature modifiée ou expirée.
- Chiffrement authentifié.
- Scopes, événements et configuration connecteur.
- Quotas minute.
- Retry, 404 permanent, épuisement, rejeu.
- Création de livraison par endpoint.
- Routes API publiques non authentifiées.
- Contexte de clé, isolation entreprise, scope manquant, quota 429.
- SDK : auth, query, JSON, erreurs.
- Connecteurs : installation chiffrée et test.
- E-mail Resend, SMS Twilio, opt-in et opt-out.

### Non testé

- Aucun E2E Firebase avec un vrai token.
- Aucun appel réel Square, Toast, Clover, Lightspeed, Google, Apple, Outlook.
- Aucun test de charge authentifié à grande échelle.
- Aucun test navigateur ou appareil mobile.
- Aucune capture d’écran.

---

## 10. Documentation

- `docs/integrations/README.md`
- `docs/integrations/api-guide.md`
- `docs/integrations/webhooks-guide.md`
- `docs/integrations/connectors-guide.md`
- `docs/integrations/developer-guide.md`
- `docs/integrations/marketplace-guide.md`
- `docs/integrations/integrations-guide.md`
- `docs/integrations/openapi.json`
- `docs/integrations/examples/curl.sh`
- `docs/integrations/examples/node.js`
- `docs/integrations/examples/verify-webhook.js`
- SDK : `sdk/goon-api-client.js`

---

## 11. Captures

Aucune capture d’écran n’a été produite.

Raisons :

- L’admin exige Firebase et un compte Super Admin.
- Aucun navigateur authentifié n’a été utilisé.
- Le panneau a été construit et compilé, mais son rendu visuel n’a pas été vérifié.
- Les routes publiques `/api/v1/health`, `/api/v1/openapi.json`, `/api/v1/docs` ont été vérifiées en HTTP, pas en capture.

À vérifier visuellement : onglet **Integrations**, tableaux, formulaires de scopes, affichage du secret unique, historique des livraisons.

---

## 12. Risques restants

1. **Connecteurs non réels** : POS, Google/Apple et calendriers sont des simulations. Ne pas les présenter comme opérationnels.
2. **Événements gamification incomplets** : badge, niveau et mission ne sont pas toujours émis, faute de contexte entreprise.
3. **SES non branché** : retour `501`.
4. **Bounce fournisseur** : HMAC GoOn, pas la signature native du fournisseur.
5. **Pas de portail développeur libre-service** : tout passe par l’admin.
6. **Pas de test visuel** : l’interface admin n’a pas été regardée.
7. **Pas d’indexation vérifiée** : 112 modèles sont chargés, mais le script d’index n’a pas été exécuté à cause du disque inférieur à 500 Mo.
8. **Pas de test Firebase authentifié** : les routes privées restent non testées de bout en bout.
9. **Pas de résolution DNS anti-rebinding** : protection SSRF de base seulement.
10. **Clé de chiffrement** : le fallback de développement doit être remplacé en production.

---

## État final

- API publique versionnée : opérationnelle.
- Clés, scopes, quotas et journalisation : opérationnels.
- Webhooks signés, retry, historique et rejeu : opérationnels.
- Connecteurs et fournisseurs : architecture et adaptateurs en place.
- Admin Integrations : compilé.
- Tests backend : verts hors limite disque Mongo.
- Documentation : complète.
- Phase 9 : non commencée.
