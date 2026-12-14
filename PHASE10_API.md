# PHASE 10 — API ENTERPRISE

Base : `/enterprise`  
Authentification : `Authorization: Bearer <Firebase ID token>`  
Réponse : `{ "success": true, "data": ... }` ou `{ "error": "..." }`

## 1. Sécurité et limites

| Protection | Valeur |
|---|---|
| Admin | `superAdminMiddleware` |
| Merchant | `resolveCompanyAccess`, permission `analytics:read` ou `modules:manage` |
| Client | utilisateur Firebase courant uniquement |
| Copilote | 20 requêtes/minute par UID, mémoire du processus |
| Exécution workflow | 10 requêtes/minute par UID |
| Corps JSON | limite globale Express 1 Mo |
| Idempotence | clé obligatoire pour exécuter un workflow |
| Cache HTTP | `Cache-Control: private, no-store` sur les vues sensibles |

La limite du copilote est locale au processus. Elle n’est pas distribuée entre plusieurs instances.

## 2. Admin

### GET `/enterprise/admin/overview`

Paramètres : `days=7|30|90|365`, `force=1` optionnel.

Retourne : période, KPI, séries quotidiennes, funnel, heatmap, prévisions, ROI disponibles ou indisponibles, geo, tops, sources et `health`.

```json
{
  "success": true,
  "data": {
    "period": { "days": 30, "start": "...", "end": "..." },
    "kpis": { "revenueMinor": 0, "mrrMinor": 0, "arrMinor": 0, "dau": 3, "mau": 6 },
    "series": { "daily": [], "appointments": 0, "notifications": 0 },
    "funnel": [],
    "heatmap": { "weekdays": [], "hours": [], "cells": [] },
    "forecasts": { "revenue": { "points": [] }, "accuracy": { "value": null } },
    "roi": { "campaigns": { "value": null, "available": false, "reason": "..." } },
    "top": {},
    "health": { "score": 0, "grade": {}, "factors": [] },
    "cached": false
  }
}
```

### GET `/enterprise/admin/health`

Retourne `platform`, `campaigns`, `rewards`, `ai`. Chaque score contient `score`, `grade`, `factors`, `explanation`.

### GET `/enterprise/admin/export`

Paramètres : `format=pdf|xls|csv|json`, `days=...`.

Réponse : fichier téléchargeable avec `Content-Disposition`. Le JSON contient la vue complète. CSV et Excel contiennent les lignes KPI/ROI/top. PDF est généré sans bibliothèque externe.

### POST `/enterprise/admin/copilot`

Corps :

```json
{ "question": "Pourquoi le revenu baisse ?", "days": 30 }
```

Retourne `answer`, `why`, `evidence`, `proposals`, `requiresConfirmation: true`, `autoExecute: false`. Aucune action n’est exécutée.

### GET `/enterprise/admin/customers/:userId/360`

Paramètres : `userId` MongoDB valide, `force=1` optionnel.

Retourne identité, résumé, préférences, segmentation, scores, prévisions, achats, paiements, rendez-vous, récompenses, gamification, notifications, feedback, tickets, campagnes, favoris, suggestions et timeline.

Accès : super-admin seulement. Les données sont aussi visibles par le client concerné via `/me/360`.

### GET `/enterprise/admin/customers/:userId/export`

Paramètres : `format`. Exporte la fiche 360.

### GET `/enterprise/admin/goals`

Paramètres : `status=active|completed|paused|cancelled` optionnel.

### POST `/enterprise/admin/goals`

```json
{
  "title": "Atteindre 100 commerces actifs",
  "description": "",
  "metric": "customers",
  "targetValue": 100,
  "unit": "number",
  "deadline": "2027-01-31",
  "rewardPoints": 0,
  "notifyOnComplete": true
}
```

Métriques acceptées : `revenue`, `orders`, `customers`, `retention`, `health_score`, `rewards`, `campaigns`, `appointments`, `lifetime_value`, `custom`.

### PATCH `/enterprise/admin/goals/:goalId`

Corps partiel : `title`, `description`, `metric`, `targetValue`, `unit`, `deadline`, `status`, `rewardPoints`, `notifyOnComplete`.

### POST `/enterprise/admin/goals/sync`

Corps optionnel : `{ "days": 30 }`.

Recalcule la progression des objectifs actifs depuis la vue exécutive. Retourne `updated`, `completed`, `goals`.

### GET `/enterprise/admin/monitoring`

Retourne : base de données, workers, files IA, runs de workflow, snapshots, performance HTTP, audit récent, alertes et niveau global de santé.

## 3. Merchant

Toutes les routes exigent `companyId` valide et une autorisation sur cette entreprise.

### GET `/enterprise/merchant/:companyId/overview`

`force=1` optionnel. Retourne `company`, `performance`, `series`, `categories`, `hours`, `weekdays`, `comparison`, `growth`, `health`, `insights`, `opportunities`, `campaigns`, `rewards`, `forecasts`, `goals`.

### GET `/enterprise/merchant/:companyId/goals`

Permission : `analytics:read`.

### POST `/enterprise/merchant/:companyId/goals`

Permission : `modules:manage`. Même corps que les objectifs admin.

### PATCH `/enterprise/merchant/:companyId/goals/:goalId`

Permission : `modules:manage`.

### POST `/enterprise/merchant/:companyId/goals/sync`

Permission : `modules:manage`. Utilise les métriques Merchant 360.

### GET `/enterprise/merchant/:companyId/export`

`format=pdf|xls|csv|json`. Exporte performance, comparaison, santé et opportunités.

### POST `/enterprise/merchant/:companyId/copilot`

```json
{ "question": "Quelles récompenses fonctionnent ?" }
```

Réponse avec preuves et propositions non exécutables.

### GET `/enterprise/merchant/:companyId/workflows`

Paramètre : `status=draft|active|paused`.

### POST `/enterprise/merchant/:companyId/workflows`

```json
{
  "name": "Relance Gold",
  "description": "Relancer les clients Gold inactifs",
  "status": "draft",
  "trigger": { "type": "inactivity", "config": { "days": 30 } },
  "conditions": [
    { "field": "segment", "operator": "eq", "value": "gold" },
    { "field": "days_since_purchase", "operator": "gte", "value": 30 }
  ],
  "actions": [
    { "type": "create_task", "title": "Appeler le client", "delayMinutes": 0 },
    { "type": "send_email", "title": "Réactivation", "message": "..." }
  ]
}
```

Un workflow `active` doit avoir au moins une action. Maximum 20 conditions et 20 actions.

### PATCH `/enterprise/merchant/:companyId/workflows/:workflowId`

Mise à jour partielle. Incrémente `version`. `updatedBy` est enregistré.

### DELETE `/enterprise/merchant/:companyId/workflows/:workflowId`

Archive et met en pause. Ne supprime pas l’historique.

### POST `/enterprise/merchant/:companyId/workflows/:workflowId/simulate`

```json
{ "context": { "segment": "gold", "days_since_purchase": 35 } }
```

Retourne `matched`, `conditions`, `actions`, `executed: false`. Crée un run de simulation.

### POST `/enterprise/merchant/:companyId/workflows/:workflowId/run`

```json
{
  "confirm": true,
  "idempotencyKey": "merchant-123-workflow-456-20261212",
  "context": { "segment": "gold", "days_since_purchase": 45, "customerUserId": "..." }
}
```

Sans `confirm: true` : 409. Sans clé : 400. Même clé : retourne le run existant avec `replayed: true`.

Actions internes exécutées : tâche, notification commerçant, notification client. Actions externes : `queued_adapter_required`, aucun envoi.

### GET `/enterprise/merchant/:companyId/workflows/:workflowId/runs`

Paramètre : `limit` de 1 à 200, défaut 50.

## 4. Client

### GET `/enterprise/me/360`

`force=1` optionnel. Retourne le résumé, le score, les prévisions, les achats, les récompenses, les badges, les notifications, les tickets, les suggestions et la timeline du client connecté.

### POST `/enterprise/me/copilot`

```json
{ "question": "Est-ce que je risque de partir ?" }
```

Réponse pédagogique, sans action automatique.

### GET `/enterprise/me/goals`

Liste les objectifs du client connecté.

### POST `/enterprise/me/goals`

Crée un objectif personnel. La métrique par défaut est `orders`.

### POST `/enterprise/me/goals/sync`

Recalcule la progression avec le résumé Customer 360.

### GET `/enterprise/me/export`

`format=json|csv|pdf`. Exporte les données de la fiche personnelle.

## 5. Erreurs courantes

| Code | Cas |
|---|---|
| 400 | identifiant, fenêtre, format, condition ou action invalide |
| 401 | token absent ou invalide |
| 403 | non super-admin, entreprise non autorisée, permission manquante |
| 404 | utilisateur, commerce, objectif ou workflow introuvable |
| 409 | workflow non actif ou confirmation absente |
| 429 | limite du copilote ou des exécutions atteinte |

## 6. Compatibilité

Les routes existantes ne sont pas modifiées. Les routes Enterprise sont additives. Aucune réponse d’une API existante n’est remplacée.
