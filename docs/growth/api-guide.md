# Guide API — GoOn Growth

Base : `https://votre-api`  
Préfixe : `/growth`  
Authentification : `Authorization: Bearer <Firebase ID token>`

Les réponses utilisent généralement `{ success, data }`. Les erreurs utilisent `{ error, code? }`.

## 1. Routes publiques

| Méthode | Route | Description |
|---|---|---|
| GET | `/growth/health` | État de la plateforme Growth |
| GET | `/growth/help` | Liste et recherche d’articles |
| GET | `/growth/help/:slug` | Article détaillé |
| GET | `/growth/announcements` | Annonces actives |
| GET | `/growth/invite/:code` | Aperçu d’un code d’invitation |

### Recherche d’aide

`GET /growth/help?q=campagne&category=marketing&audience=merchant&limit=50`

## 2. Utilisateur authentifié

### Onboarding

`GET /growth/onboarding`

`PATCH /growth/onboarding`

Exemple :

```json
{
  "step": "interests",
  "status": "completed",
  "interests": ["restaurant", "beauty"],
  "favoriteCategories": ["2", "4"],
  "locationPermission": "granted",
  "notificationsPermission": "skipped",
  "profile": {
    "name": "Amina",
    "bio": "J’aime les bonnes adresses.",
    "avatar": "https://..."
  }
}
```

`status` accepte `completed` ou `skipped`. `skipAll: true` ignore les étapes restantes.

Réponse : étapes, progression, permissions, centres d’intérêt.

### Invitations

| Méthode | Route | Description |
|---|---|---|
| GET | `/growth/invites` | Codes et statistiques |
| POST | `/growth/invites` | Créer un code |
| POST | `/growth/invites/accept` | Accepter un code |
| POST | `/growth/invites/:codeId/revoke` | Révoquer un code |

Création :

```json
{
  "maxUses": 10,
  "rewardPoints": 200,
  "inviteeRewardPoints": 100,
  "rewardDescription": "Parrainage GoOn",
  "expiresAt": "2027-01-31T23:59:59.000Z"
}
```

Acceptation :

```json
{ "code": "ABCD2345" }
```

### Feedback

| Méthode | Route | Description |
|---|---|---|
| POST | `/growth/feedback` | Créer un retour |
| GET | `/growth/feedback/mine` | Mes retours |

```json
{
  "type": "nps",
  "score": 9,
  "title": "Très utile",
  "message": "Je recommande GoOn."
}
```

Types : `rating`, `review`, `suggestion`, `bug`, `nps`, `satisfaction`, `feature_vote`.

## 3. Commerçant

Le paramètre `companyId` est obligatoire. Les permissions sont vérifiées par entreprise.

### Onboarding

| Méthode | Route | Permission |
|---|---|---|
| GET | `/growth/merchant/:companyId/onboarding` | `modules:read` |
| PATCH | `/growth/merchant/:companyId/onboarding` | `modules:manage` |

```json
{ "step": "logo", "status": "completed" }
```

La checklist est recalculée depuis le commerce, les produits, les services, les récompenses, les campagnes, les employés et les paiements.

### BI

`GET /growth/merchant/:companyId/bi?from=2026-11-01&to=2026-12-01`

Permission : `analytics:read`.

### Marketing

| Méthode | Route | Permission |
|---|---|---|
| GET | `/growth/merchant/:companyId/automations` | `promotions:read` |
| POST | `/growth/merchant/:companyId/automations` | `promotions:manage` |
| PATCH | `.../automations/:id` | `promotions:manage` |
| POST | `.../automations/:id/approve` | `promotions:manage` |
| POST | `.../automations/:id/send` | `promotions:manage` |
| POST | `.../automations/:id/cancel` | `promotions:manage` |

Création :

```json
{
  "name": "Retour des clients inactifs",
  "type": "inactive",
  "channel": "push",
  "audience": "inactive",
  "title": "Vous nous manquez",
  "body": "Une offre vous attend cette semaine.",
  "scheduledAt": "2026-12-20T10:00:00.000Z"
}
```

Un envoi sans approbation renvoie HTTP 409.

### Import et export

`POST /growth/merchant/:companyId/import`

```json
{
  "entity": "products",
  "format": "csv",
  "content": "name,sku,priceMinor,currency\nCafé,CAF-1,350,USD"
}
```

Entités importables : `products`, `customers`, `services`.  
Formats : `csv`, `json`.  
Limite : 1 000 lignes.

`GET /growth/merchant/:companyId/export?entity=customers&format=csv`

Entités : `products`, `customers`, `services`, `orders`, `rewards`, `campaigns`, `analytics`, `crm`.  
Formats : `csv`, `json`, `xls`, `pdf`.  
La réponse est un fichier avec `Content-Disposition` et `X-GoOn-Rows`.

### Parrainage commerçant

| Méthode | Route |
|---|---|
| GET | `/growth/merchant/:companyId/referrals` |
| POST | `/growth/merchant/:companyId/referrals` |
| POST | `/growth/merchant/:companyId/referrals/:codeId/revoke` |

### Feedback commerçant

`POST /growth/merchant/:companyId/feedback`

## 4. Admin

Toutes les routes ci-dessous exigent le Super Admin.

| Méthode | Route | Description |
|---|---|---|
| GET | `/growth/admin/bi` | BI et AARRR |
| GET | `/growth/admin/observability` | Métriques, SLO, alertes |
| GET | `/growth/admin/flags` | Liste des flags |
| PATCH | `/growth/admin/flags/:key` | Modifier un flag |
| GET | `/growth/admin/announcements` | Toutes les annonces |
| POST | `/growth/admin/announcements` | Créer |
| PATCH | `/growth/admin/announcements/:id` | Modifier |
| GET | `/growth/admin/beta-testers` | Liste |
| POST | `/growth/admin/beta-testers` | Ajouter |
| PATCH | `/growth/admin/beta-testers/:id` | Statut ou note |
| POST | `/growth/admin/invites` | Créer une invitation globale |
| GET | `/growth/admin/feedback` | Liste filtrable |
| PATCH | `/growth/admin/feedback/:id` | Changer le statut |
| GET | `/growth/admin/referrals` | Codes et invitations |
| GET | `/growth/admin/system-changes` | Journal |
| POST | `/growth/admin/defaults` | Recréer les données par défaut |

Exemple de flag :

```json
{ "enabled": false, "rolloutPercent": 0, "audience": "all" }
```

## 5. Codes HTTP

| Code | Sens |
|---|---|
| 200 | Lecture ou mise à jour réussie |
| 201 | Création réussie |
| 400 | Données invalides |
| 401 | Token absent ou invalide |
| 403 | Permission refusée ou fonctionnalité désactivée |
| 404 | Ressource introuvable |
| 409 | Conflit métier (code déjà utilisé, envoi non approuvé) |
| 410 | Code expiré |
| 503 | Service indisponible ou fournisseur absent |

## 6. Limites actuelles

- L’import reçoit le contenu du fichier, pas un upload multipart.
- Le PDF est limité aux 80 premières lignes.
- Le XLS est un tableau HTML.
- Le SMS est prévu mais non envoyé sans fournisseur.
- Les routes admin de parrainage sont en lecture, sauf la création d’une invitation globale.
- Le QR est généré en PNG sur `GET /growth/invite/:code/qr`. L’app mobile affiche encore le lien de partage.
