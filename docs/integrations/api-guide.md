# Guide API publique GoOn v1

## Base

`https://api.goon.app/api/v1`

En local : `http://localhost:3000/api/v1`

## Authentification

Une clé est liée à **une seule entreprise**, à un environnement (`sandbox` ou `live`) et à des scopes.

```http
X-API-Key: goon_live_xxxxxxxxxxxx_xxxxxxxx
```

ou :

```http
Authorization: Bearer goon_live_xxxxxxxxxxxx_xxxxxxxx
```

La clé complète est affichée **une seule fois** à la création ou à la rotation. GoOn stocke uniquement son hash SHA-256.

## Scopes

| Scope | Usage |
| --- | --- |
| `companies:read` | Lire la fiche entreprise. |
| `customers:read` | Lister les clients. |
| `customers:write` | Créer ou modifier un client. |
| `orders:read` | Lister les commandes. |
| `orders:write` | Réservé aux écritures de commande. |
| `rewards:read` | Lister les récompenses. |
| `rewards:write` | Réserver aux opérations de récompense. |
| `campaigns:read` | Lire les campagnes. |
| `campaigns:write` | Gérer les campagnes. |
| `webhooks:manage` | Gérer les webhooks. |
| `integrations:read` | Lire les connecteurs. |
| `integrations:manage` | Gérer les connecteurs. |

Une clé ne peut pas être utilisée sur une autre entreprise, même avec le bon scope.

## Routes

| Méthode | Route | Scope |
| --- | --- | --- |
| `GET` | `/` | Public |
| `GET` | `/health` | Public |
| `GET` | `/openapi.json` | Public |
| `GET` | `/docs` | Public (Swagger UI) |
| `GET` | `/me` | Aucun scope supplémentaire |
| `GET` | `/companies/:companyId` | `companies:read` |
| `GET` | `/companies/:companyId/customers` | `customers:read` |
| `POST` | `/companies/:companyId/customers` | `customers:write` |
| `GET` | `/companies/:companyId/orders` | `orders:read` |
| `GET` | `/companies/:companyId/rewards` | `rewards:read` |

## Exemple curl

```bash
curl "https://api.goon.app/api/v1/companies/COMPANY_ID/customers?page=1&limit=20" \
  -H "X-API-Key: $GOON_API_KEY"
```

## Exemple SDK JavaScript

```js
const { GoOnClient } = require('./sdk/goon-api-client');

const goon = new GoOnClient({
  apiKey: process.env.GOON_API_KEY,
  baseUrl: 'https://api.goon.app/api/v1',
});

const customers = await goon.listCustomers('COMPANY_ID', { page: 1, limit: 20 });
console.log(customers.data);
```

## Pagination

Les listes acceptent `page` (défaut 1) et `limit` (1 à 100, défaut 20).

```json
{
  "success": true,
  "data": [],
  "pagination": { "page": 1, "limit": 20, "total": 0, "pages": 0 }
}
```

## Erreurs

```json
{
  "error": "Scope insuffisant pour cette ressource.",
  "code": "INSUFFICIENT_SCOPE",
  "request_id": "..."
}
```

| Code HTTP | Signification |
| --- | --- |
| `401` | Clé absente, invalide, expirée ou révoquée. |
| `403` | Scope ou entreprise non autorisé. |
| `404` | Ressource absente. |
| `429` | Quota par minute ou mensuel dépassé. |
| `503` | Base ou service temporairement indisponible. |

## Quotas et rotation

- Limite par minute et quota mensuel sont définis sur l’application.
- Les réponses indiquent `X-RateLimit-Limit`.
- Une clé peut avoir une date d’expiration.
- La rotation crée une nouvelle clé et révoque l’ancienne.
- Les requêtes sont journalisées 90 jours dans `IntegrationRequestLog`.

## Versionnement

Le préfixe `/api/v1` est stable. Une rupture de contrat impose `/api/v2`. Les ajouts de champs sont autorisés dans `v1`.
