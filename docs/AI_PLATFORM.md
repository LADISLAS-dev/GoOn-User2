# GoOn AI Business Intelligence Platform

## Positionnement

Le moteur IA de GoOn est un moteur déterministe, local et explicable. Il ne dépend d’aucun fournisseur externe et ne réalise aucun entraînement sur les données utilisateur. Il produit des recommandations, des prévisions et des brouillons à partir d’agrégats déjà présents dans MongoDB.

Chaque module peut être désactivé depuis l’administration sans bloquer les autres modules ni les parcours GoOn existants.

## Architecture

```mermaid
flowchart LR
  API[Routes /ai] --> Engine[AI Engine]
  Engine --> Config[AIModuleConfig]
  Engine --> Cache[AI Cache]
  Engine --> Jobs[AI Jobs]
  Engine --> History[AI History]
  Engine --> Events[AI Events]
  Engine --> Metrics[AI Metrics]
  Engine --> User[Recommandations utilisateur]
  Engine --> Merchant[Assistant commerçant]
  Engine --> Campaign[Générateur de campagnes]
  Engine --> Forecast[Prévisions analytics]
  Engine --> Gamification[Suggestions gamification]
  User --> Mongo[(MongoDB)]
  Merchant --> Mongo
  Forecast --> Mongo
  Gamification --> Mongo
```

## Modules

| Clé | Rôle | Cache | Désactivable |
|---|---|---:|---|
| `user_recommendations` | Page « Pour vous » : commerces, récompenses, promotions, produits, événements, services, restaurants, nouveaux commerçants, tendances. | 15 min | Oui |
| `merchant_assistant` | Ventes, heures rentables, clients fidèles/perdus, produits populaires, récompenses efficaces, moment de campagne. | 15 min | Oui |
| `campaign_generator` | Brouillons de campagnes (inactifs, déjeuner, week-end, anniversaire, nouveaux, VIP). | 5 min | Oui |
| `analytics_forecast` | Ventes, fréquentation, utilisation des récompenses, risque de perte client, croissance. | 30 min | Oui |
| `gamification_suggestions` | Missions, défis, bonus, badges, paliers. | 24 h | Oui |

## Modèles

- `AIModuleConfig` : activation par module.
- `AIRecommendation` : recommandation utilisateur, score, confiance, sources, date de calcul, masquage, clic, acceptation. TTL 7 jours.
- `AIInsight` : constat commerçant ou suggestion gamification. TTL 7 jours.
- `AIForecast` : dernière prévision par entreprise et métrique. TTL 30 minutes.
- `AIJob` : exécution d’un module, durée, statut, erreur. TTL 90 jours.
- `AIEvent` : événement du moteur. TTL 90 jours.
- `AIHistory` : décision ou exécution importante. TTL 180 jours.
- `AICacheEntry` : cache persistant, TTL MongoDB.

## APIs

Toutes les routes sont sous `/ai`.

| Méthode | Route | Accès |
|---|---|---|
| GET | `/ai/health` | Public, noms des modules seulement |
| GET | `/ai/for-you` | Utilisateur authentifié |
| POST | `/ai/for-you/:id/hide` | Propriétaire de la recommandation |
| POST | `/ai/for-you/:id/click` | Propriétaire de la recommandation |
| POST | `/ai/for-you/:id/accept` | Propriétaire de la recommandation |
| GET | `/ai/merchant/:companyId/assistant` | `analytics:read` |
| POST | `/ai/merchant/:companyId/campaigns/generate` | `promotions:manage` |
| GET | `/ai/merchant/:companyId/forecasts` | `analytics:read` |
| GET | `/ai/merchant/:companyId/gamification-suggestions` | `customers:read` ou `analytics:read` |
| GET | `/ai/admin/dashboard` | Super Admin |
| PATCH | `/ai/admin/modules/:key` | Super Admin |
| POST | `/ai/admin/recompute` | Super Admin |

## Explicabilité

Chaque recommandation contient :

- `reason` : pourquoi elle est proposée ;
- `dataSources` : données utilisées ;
- `computedAt` / `expiresAt` : date du calcul et validité ;
- `score` : classement interne ;
- `confidence` : niveau de confiance entre 0 et 1.

Chaque constat commerçant contient en plus `explanation`, `metric` et `value`.

## Sécurité et confidentialité

- Aucune donnée de paiement, aucun message privé, aucun token et aucun mot de passe n’est utilisé.
- Les recommandations utilisateur reposent sur les catégories, favoris, signaux d’intérêt, récompenses et catalogues publics.
- Les analyses commerçant sont des agrégats : compteurs, montants, heures, produits, récompenses. Les noms et e-mails clients ne sont pas renvoyés.
- Les campagnes générées restent des brouillons. L’interface IA crée toujours un brouillon non programmé ; la programmation et l’annulation passent par l’écran Campagnes existant.
- Le module `campaign_generator` ne peut pas envoyer de message.
- Les routes admin sont protégées par `superAdminMiddleware`.
- Les modules en échec renvoient un état `degraded` sans bloquer les autres modules.

## Exploitation

1. Déployer le code.
2. Exécuter `npm run db:indexes` pour créer les index et TTL.
3. Vérifier `GET /ai/health`.
4. Vérifier les cinq modules dans l’admin.
5. Surveiller `AIJob`, `AIHistory`, `AIEvent` et les métriques `/metrics`.
6. En cas d’incident, désactiver le module concerné depuis l’admin, puis utiliser « Recalculer le cache ».

## Limites

- Le moteur est heuristique et statistique, pas un grand modèle de langage.
- Le premier appel après expiration du cache exécute le calcul dans la requête, avec un timeout de 8 à 12 secondes.
- Les scores et la « précision estimée » sont des proxys internes, pas une validation métier.
- Aucun test de charge à grande échelle, aucun test appareil/navigateur et aucun test Firebase authentifié n’a été exécuté.
