# GoOn AI Meeting Assistant — API Intelligence (Phase 2.5)

Toutes les routes sont montées sous `/meetings` et `/v1/meetings`, derrière `authMiddleware`.
Chaque route résout d'abord la séance via `sessionId`, puis vérifie l'accès entreprise et la permission RBAC demandée.

## Permissions

| Permission | Routes |
|---|---|
| `meetings:read` | `GET intelligence`, `summaries`, `actions`, `decisions`, `risks`, `opportunities`, `follow-ups`, `coach`, `analytics`, `memory`, `timeline` |
| `meetings:manage` | `POST intelligence/run`, `POST crm/apply`, `POST crm/reject` |

## Lecture

| Méthode | Route | Réponse `data` |
|---|---|---|
| GET | `/sessions/:sessionId/intelligence` | Agrégat complet `MeetingIntelligence` ou squelette `status: "pending"` |
| GET | `/sessions/:sessionId/summaries` | `{ meetingId, status, language, understanding, summaries{executive, detailed, chronological, sales, client, technical, quick}, confidence, provider, model, generatedAt, completedAt }` |
| GET | `/sessions/:sessionId/actions` | `{ meetingId, status, actions[] }` |
| GET | `/sessions/:sessionId/decisions` | `{ meetingId, status, decisions[] }` |
| GET | `/sessions/:sessionId/risks` | `{ meetingId, status, risks[] }` |
| GET | `/sessions/:sessionId/opportunities` | `{ meetingId, status, opportunities[] }` |
| GET | `/sessions/:sessionId/follow-ups` | `{ meetingId, status, followUps, requiresValidation: true }` |
| GET | `/sessions/:sessionId/coach` | `{ meetingId, status, coach, certainty: "suggestion" }` |
| GET | `/sessions/:sessionId/analytics` | `{ meetingId, status, insights, generatedAt }` |
| GET | `/sessions/:sessionId/memory?scope=meeting\|customer` | `{ meetingId, customerId, scope, status, memory[], count }` (contenu déchiffré côté serveur) |
| GET | `/sessions/:sessionId/timeline?order=desc\|asc` | `{ meetingId, status, timeline[] }` |

### Champs utiles

- Action : `actionId`, `task`, `owner`, `deadline`, `dueAt`, `priority`, `status`, `confidence`, `evidence`.
- Décision : `decisionId`, `decision`, `date`, `confidence`, `participants[]`, `evidence`.
- Risque : `riskId`, `category` (`budget`, `retard`, `conflit`, `juridique`, `insatisfaction_client`, `blocage_technique`, `dependance`, `risque_financier`, `autre`), `description`, `severity`, `impact`, `confidence`, `evidence`.
- Opportunité : `opportunityId`, `type` (`vente`, `upsell`, `partenariat`, `nouveau_projet`, `fidelisation`, `recommandation`, `expansion`, `autre`), `description`, `potentialValue`, `confidence`, `evidence`.
- Suivi : `email`, `sms`, `notification`, `reminder`, `nextMeeting`, `checklist[]` — tous en brouillon avec `validated: false`, `requiresValidation: true`, `autoSend: false`.
- Insights : `durationSec`, `speakingRateWpm`, `speakingTime[]`, `participationLevel`, `topics[]`, `decisionsCount`, `actionsCount`, `risksCount`, `opportunitiesCount`, `meetingScore`.
- Coach : `certainty: "suggestion"`, `disclaimer`, `summary`, `strengths[]`, `mistakes[]`, `improvements[]`, `missedObjections[]`, `questionsToAsk[]`, `recommendations[]`.
- Timeline : éléments `{ id, type, title, description, at, status, meta }` (étapes, actions, décisions, risques, opportunités, prochaine réunion, CRM).

## Écriture contrôlée

### `POST /sessions/:sessionId/intelligence/run`

Permission : `meetings:manage`.

Corps : `{ "force": false }` (optionnel). Sans `force`, une réunion déjà `ready` est ignorée (`skipped: true`, `reason: "ALREADY_READY"`).

Réponse `202` (ou `200` si ignoré) :

```json
{
  "success": true,
  "data": {
    "meetingId": "…",
    "skipped": false,
    "reason": null,
    "jobId": "…",
    "jobType": "SUMMARY_GENERATION",
    "enqueued": true
  }
}
```

Le job est chaîné par le worker existant ; aucune exécution synchrone dans la requête HTTP.

### `POST /sessions/:sessionId/crm/apply`

Permission : `meetings:manage`. Applique la proposition `MeetingIntelligence.crm.proposal` (client, tâches `BusinessTask`, interactions `MeetingCRMInteraction`).
Corps optionnel : `{ "proposalId": "…" }` — un identifiant différent renvoie `409 MEETING_CRM_PROPOSAL_CONFLICT`.

Réponse : `{ meetingId, alreadyApplied, status, proposalId, customerId, customerCreated, customerUpdated, tasksCreated[], tasksExisting[], tasksSkipped[], opportunities, interactions[] }`.
L'opération passe par `meetingTransactionService.executeMeetingAction`, écrit `meeting.crm.updated` dans l'Outbox et audite `meeting_crm.apply`. Elle est idempotente.

### `POST /sessions/:sessionId/crm/reject`

Permission : `meetings:manage`. Passe la proposition en `rejected` (impossible si déjà appliquée : `409 MEETING_CRM_ALREADY_APPLIED`), audite `meeting_crm.reject` et émet `meeting.crm.updated`.

## Codes d'erreur principaux

- `400` : identifiant invalide, aucune proposition CRM (`MEETING_CRM_PROPOSAL_MISSING`).
- `401/403` : token ou permission RBAC insuffisante.
- `404` : séance introuvable ou hors entreprise.
- `409` : conflit d'état (`MEETING_CRM_PROPOSAL_CONFLICT`, `MEETING_CRM_ALREADY_APPLIED`).
- `503` : clé de chiffrement manquante lors du déchiffrement mémoire (dégradé : `decryptionFailed: true` dans l'entrée).
- Erreurs de coût IA lors du lancement manuel : le pipeline continue en fallback déterministe et journalise le blocage.

---

## Phase 3 — GoOn AI Experience & Business Brain

Préfixes : `/ai` et `/v1/ai` (mêmes handlers). Toutes les routes exigent authentification, permission RBAC `ai:*`, isolation `companyId`, feature flag, audit et, selon le cas, Privacy Layer, transaction/outbox et idempotence.

### AI Home

- `GET /ai/home` — `ai:home:read`, flag `aiHome` ; paramètres `companyId`, `timezoneOffsetMinutes`. Retourne résumé du jour, réunions, tâches urgentes, promesses, décisions en attente, clients prioritaires, opportunités, risques, rappels, documents récents, score de productivité, widgets, complétude. Émet `ai.home.viewed`, audite.
- `GET /ai/home/widgets` — `ai:home:read` ; préférences de widgets.
- `PATCH /ai/home/widgets` — `ai:home:configure` ; corps `{ companyId, widgets: [{ key, enabled, order, size }] }`. Émet `ai.widgets.updated`, audite.

### Daily Brief

- `GET /ai/brief/today` — `ai:brief:read`, flag `dailyBrief` ; génère ou retourne le briefing du jour.
- `POST /ai/brief/generate` — `ai:brief:generate` ; corps `{ companyId, force?, timezoneOffsetMinutes?, idempotencyKey? }`. Émet `ai.brief.generated`, audite.
- `GET /ai/brief/history` — `ai:brief:read` ; paramètres `companyId`, `limit`.

### Business Brain & recherche

- `POST /ai/brain/query` — `ai:brain:query`, flag `businessBrain`, Privacy Layer ; corps `{ companyId, question, customerId?, conversationId?, allowSemantic?, useAi? }`. Retourne `answer`, `intent`, `sources`, `sourceIds`, `completeness`, `searchMode` (`semantic`/`keyword`), `fallbackReason`, `aiDisclosure`. Émet `ai.brain.queried`, audite sans journaliser la question complète.
- `POST /ai/search/natural` — `ai:search:query`, flag `naturalLanguageSearch` ; corps `{ companyId, query, customerId?, useAi? }`. Explique les informations incomplètes. Émet `ai.search.executed`.
- `GET|POST /ai/search/global` — `ai:search:global`, flag `enterpriseSearch` ; filtres `types` (meetings,tasks,memory,crm,documents,customers,companies,notes), `dateFrom`, `dateTo`, `userId`, `customerId`, `project`, `priority`, `limit`. Émet `ai.search.global_executed`.

### Assistants réunion

- `GET|POST /ai/meetings/:meetingId/prepare` — `ai:premeeting:read`, flag `preMeetingAssistant` ; accès séance scopé entreprise, Privacy Layer. Retourne résumé client, historique, décisions, tâches ouvertes, opportunités, risques, documents, notes, ordre du jour et questions. Émet `ai.meeting.prepared`.
- `POST /ai/meetings/:meetingId/post-meeting` — `ai:postmeeting:generate`, flag `postMeetingAssistant` ; corps `{ companyId, language? }`. Retourne résumé, actions, décisions, brouillons email/SMS, rappels, checklist, proposition CRM (`requiresValidation: true`, `autoSend: false`). Émet `ai.followup.generated`.
- `POST /ai/meetings/:meetingId/follow-up/validate` — `ai:postmeeting:validate` ; corps `{ companyId, channel, approved }` avec `approved` booléen obligatoire (`400 VALIDATION_REQUIRED` sinon). Enregistre la validation, `externalSendPerformed: false`. Émet `ai.followup.validated`.
- `POST /ai/meetings/:meetingId/coach/suggestions` — `ai:coach:use`, flag `realtimeCoach` (désactivé par défaut) ; corps `{ companyId, consentGranted: true|consentConfirmed: true, transcriptExcerpt?, section? }`. Sans consentement : `403 PRIVACY_CONSENT_REQUIRED`. Chaque suggestion porte `label: 'Recommandation IA'`, `isAiRecommendation: true` et une divulgation.

### Enterprise Memory

- `GET /ai/memory` — `ai:memory:read`, flag `enterpriseMemory`, Privacy Layer ; filtres `companyId`, `level`, `customerId`, `kind`, `limit`. Respecte les niveaux personal/team/company/client et les droits.
- `GET /ai/memory/levels` — `ai:memory:read` ; compteurs par niveau et état de chiffrement.
- `POST /ai/memory` — `ai:memory:manage` ; corps `{ companyId, title, content, memoryLevel, sensitive?, teamId?, customerId?, kind? }`. Chiffrement AES-256-GCM si sensible (sinon `503 MEMORY_ENCRYPTION_CONFIGURATION_MISSING`). Émet `ai.memory.created`.
- `PATCH /ai/memory/:memoryId` — `ai:memory:manage` ; mise à jour contrôlée. Émet `ai.memory.updated`.
- `DELETE /ai/memory/:memoryId` — `ai:memory:manage` ; archive logique. Émet `ai.memory.archived`.

### Smart Automation

- `GET /ai/automations` — `ai:automations:manage`, flag `smartAutomation` (désactivé par défaut) ; règles, exécutions et notice de non-envoi externe.
- `POST /ai/automations` — configure une règle utilisateur (`task_creation`, `next_meeting_prep`, `follow_up_reminder`, `smart_reminder`, `agenda_organization`, `agenda_generation`). Émet `ai.automation.configured`.
- `POST /ai/automations/:type/approve` — `ai:automations:manage` ; approbation explicite. Émet `ai.automation.approved`.
- `POST /ai/automations/:type/reject` — refus explicite. Émet `ai.automation.rejected`.
- `POST /ai/automations/company-config` — configuration explicite entreprise (`explicitCompanyApproval: true`). Émet `ai.automation.configured`.
- `POST /ai/automations/:type/run` — `ai:automations:manage` ; exécute si active, sinon `requiresApproval: true` / `AUTOMATION_NOT_APPROVED_OR_DISABLED`. Idempotence par `idempotencyKey`. Émet `ai.automation.executed`.

### Executive Analytics

- `GET /ai/analytics/executive` — `ai:analytics:read`, flag `executiveAnalytics` ; paramètres `companyId`, `scope=user|team|company`, `periodDays=7|30|90`. Retourne activité, performance commerciale, qualité des réunions, engagements, tendances, explications, limites et avertissement. Émet `ai.analytics.viewed`.

### Erreurs Phase 3

- `400` : paramètres/identifiants invalides, validation booléenne manquante, type d'automatisation invalide.
- `401/403` : token, RBAC, feature flag, consentement coach manquant, accès inter-entreprises refusé.
- `404` : réunion, mémoire ou règle introuvable dans l'entreprise.
- `409` : conflit/idempotence métier.
- `503` : clé de chiffrement manquante pour mémoire sensible (`MEMORY_ENCRYPTION_CONFIGURATION_MISSING`).

## Phase 4 — AI Action Layer & Intelligent Automation

Toutes les routes sont montées sur `/ai` et `/v1/ai`, authentifiées (`authMiddleware`), filtrées par entreprise et contrôlées par RBAC, feature flag, Privacy Layer et audit.

### Actions

| Méthode | Route | Permission | Description |
| --- | --- | --- | --- |
| POST | `/ai/actions/plan` | `ai:actions:plan` | Planifier une ou plusieurs actions (suggestions ou action unique) |
| POST | `/ai/meetings/:meetingId/actions/plan` | `ai:actions:plan` | Générer les actions proposées depuis une réunion |
| GET | `/ai/approval-center` | `ai:actions:read` | Centre de validation : actions en attente + compteur |
| GET | `/ai/actions/pending` | `ai:actions:read` | Actions en attente (`all=true` pour toute l'entreprise) |
| GET | `/ai/actions/history` | `ai:actions:read` | Historique filtrable (`status`, `actionType`, `dateFrom`, `dateTo`, `limit`, `offset`) |
| GET | `/ai/actions/analytics` | `ai:actions:read` | Analytics actions (proposées, acceptées, refusées, temps gagné, erreurs, coût IA) |
| GET | `/ai/actions/:actionId` | `ai:actions:read` | Détail d'une action et timeline |
| POST | `/ai/actions/:actionId/approve` | `ai:actions:approve` | Approuver (payload revalidé) |
| POST / PATCH | `/ai/actions/:actionId/modify` / `/ai/actions/:actionId` | `ai:actions:approve` | Modifier titre, résumé, payload ou date |
| POST | `/ai/actions/:actionId/reject` | `ai:actions:approve` | Refuser (statut `cancelled`, motif conservé) |
| POST | `/ai/actions/:actionId/postpone` | `ai:actions:approve` | Reporter (`until` obligatoire) |
| POST | `/ai/actions/:actionId/cancel` | `ai:actions:approve` | Annuler avant exécution |
| POST | `/ai/actions/:actionId/execute` | `ai:actions:execute` | Exécuter manuellement une action approuvée |
| POST | `/ai/actions/:actionId/rollback` | `ai:actions:rollback` | Annuler/compenser une action terminée |

### Assistants

| Méthode | Route | Permission | Description |
| --- | --- | --- | --- |
| POST | `/ai/communications/email/draft` | `ai:communications:draft` | Email de suivi, réponse, adaptation de ton ; crée une action `send_email` à valider |
| POST | `/ai/communications/email/summarize` | `ai:communications:draft` | Résumé avant envoi |
| POST | `/ai/communications/email/adapt` | `ai:communications:draft` | Adaptation ton/langue |
| POST | `/ai/communications/sms/draft` | `ai:communications:draft` | Brouillon SMS avec contrôle de consentement |
| POST | `/ai/communications/notification/draft` | `ai:communications:draft` | Brouillon notification/push interne |
| GET | `/ai/communications/drafts` | `ai:actions:read` | Historique des brouillons/communications |
| POST | `/ai/calendar/suggest-slots` | `ai:calendar:manage` | Proposer des créneaux (fuseaux, disponibilités, préférences) |
| POST | `/ai/calendar/prepare-agenda` | `ai:calendar:manage` | Préparer un ordre du jour |
| POST | `/ai/calendar/conflicts` | `ai:calendar:manage` | Détecter les conflits |
| POST | `/ai/crm/suggest` | `ai:crm:suggest` | Propositions CRM (suggestion par défaut, auto uniquement si autorisé) |
| GET | `/ai/crm/autopilot` | `ai:crm:suggest` | Lire la configuration CRM autopilot |
| POST | `/ai/crm/autopilot-config` | `ai:crm:autopilot` | Configurer le mode auto (propriétaire + accord explicite + flag) |
| POST | `/ai/documents/generate` | `ai:documents:generate` | Générer un document (compte rendu, proposition, devis brouillon, rapport, synthèse) |

### Workflows

| Méthode | Route | Permission | Description |
| --- | --- | --- | --- |
| GET | `/ai/workflows` | `ai:workflows:read` | Lister workflows + modèles + déclencheurs |
| POST | `/ai/workflows` | `ai:workflows:manage` | Créer un workflow (à approuver pour activation) |
| PATCH | `/ai/workflows/:workflowId` | `ai:workflows:manage` | Mettre à jour (toute modification de définition remet en attente) |
| POST | `/ai/workflows/:workflowId/approve` | `ai:workflows:manage` | Approuver et activer |
| POST | `/ai/workflows/:workflowId/reject` | `ai:workflows:manage` | Refuser et désactiver |
| POST | `/ai/workflows/:workflowId/trigger` | `ai:workflows:manage` | Déclencher un workflow actif |
| POST | `/ai/workflows/events/trigger` | `ai:workflows:manage` | Ingérer un événement déclencheur |

### Erreurs Phase 4 principales

- `AI_ACTION_NOT_FOUND` (404), `AI_ACTION_INVALID_STATE` (409), `ACTION_NOT_APPROVED` (403), `ACTION_NOT_ROLLBACKABLE` (409)
- `EMAIL_RECIPIENT_REQUIRED`, `SMS_RECIPIENT_REQUIRED`, `SMS_CONSENT_REQUIRED` (403)
- `AI_WORKFLOW_NOT_APPROVED` (403), `AI_WORKFLOW_NOT_FOUND` (404)
- `CRM_AUTOPILOT_OWNER_REQUIRED` (403), `COMPANY_APPROVAL_REQUIRED` (400)
- `FEATURE_DISABLED` (403), `PRIVACY_ACCESS_DENIED` (403), `ACTION_TIMEOUT`

## Phase 5 — Endpoints (`/ai` et `/v1/ai`)

Toutes les routes exigent `authMiddleware`, la permission RBAC indiquée, un feature flag, la politique de confidentialité et écrivent un audit + événement outbox quand pertinent.

### Mémoire
- `GET /ai/memory/graph` (`ai:memory:read`, `aiBusinessMemoryGraph`) — graphe filtré (`nodeTypes`, `memoryTiers`, `customerId`, `meetingId`, `limit`, `includeContent`).
- `GET /ai/memory/retrieve` (`ai:memory:read`) — récupération hybride selon politiques d'accès (`q`, `customerId`, `meetingId`, `limit`).
- `POST /ai/memory/nodes` (`ai:memory:manage`) — crée un nœud (chiffre si `sensitive` ou politique).
- `POST /ai/memory/relations` (`ai:memory:manage`) — crée une relation typée.
- `POST /ai/memory/nodes/:nodeId/archive` (`ai:memory:manage`) — archive un nœud.
- `GET /ai/memory/policies` / `POST /ai/memory/policies` (`ai:memory:read` / `ai:memory:manage`) — politiques d'accès.
- `GET /ai/memory/quality` (`ai:memory:read`) — qualité mémoire (score, doublons, nœuds faibles/obsolètes).

### RAG
- `POST /ai/rag/query` (`ai:rag:query`, `aiRagEnterpriseSearch`) — `{ question, topK, mode, sensitiveValues }` → `{ answer, sources, citations, confidence, recommendations, mode, fallbackUsed, security, cost, costUsd }`.
- `POST /ai/rag/index` (`ai:knowledge:index`) — indexe un document (`title`, `sourceType`, `sourceId`, `content`, `summary`, `tags`, `sensitivity`).
- `GET /ai/rag/documents` (`ai:rag:query`) — documents indexés.

### Copilot exécutif
- `GET /ai/executive/copilot` (`ai:executive:copilot:read`, `aiExecutiveCopilot`) — `{ sections: { revenue, importantClients, problems, opportunities, urgentActions, risks }, dailyCeoBrief, recommendations, ... }`.
- `GET /ai/business/analytics/overview` (`ai:business:analytics:read`) — analytics + brief CEO condensé.

### Workflows 2.0
- `POST /ai/workflows/:workflowId/schedule` (`ai:workflows:schedule`, `aiAutonomousWorkflows`) — planifie (`schedule.type` interval/daily/weekly/once, `conditions` optionnelles).
- `POST /ai/workflows/conditions/evaluate` (`ai:workflows:manage`) — évalue des conditions et déclenche les workflows `condition.met` / `anomaly.detected` si demandé.
- `POST /ai/workflows/anomalies/detect` (`ai:workflows:manage`) — détecte les anomalies métier prédéfinies (`overdue_invoice`, `high_risk_customer`, `revenue_drop`, `inactive_customer`, `stockout_risk`, `upcoming_appointment`).
- `GET /ai/workflows/scheduler/status` (`ai:workflows:read`) — échéances dues.

### Qualité & apprentissage
- `POST /ai/feedback` (`ai:quality:write`, `aiQualityLearning`) — enregistre un feedback et l'applique (nœud préférence si correction).
- `GET /ai/quality` (`ai:quality:read`) — évaluation courante + historique + feedback + apprentissage.
- `POST /ai/quality/evaluate` (`ai:quality:read`) — calcule et persiste un `AIQualityScore`.
- `POST /ai/learning/process` (`ai:quality:write`) — traite les feedbacks non appris.
- `GET /ai/learning` (`ai:quality:read`) — insights d'apprentissage.

### Sécurité IA
- `POST /ai/security/scan` (`ai:security:scan`, `aiSecurityGateway`) — `{ text, direction: 'input'|'output', sensitiveValues }`.
- `POST /ai/security/enforce` (`ai:security:scan`) — applique la politique (blocage entrée, redaction sortie).

### Business analytics
- `GET /ai/business/analytics` (`ai:business:analytics:read`, `aiBusinessAnalytics`) — `{ timeSavedMinutes, timeSavedHours, aiActions, roi, costs, adoption, usage, insights }`.
- `GET /ai/business/insights` (`ai:business:analytics:read`) — liste les `BusinessInsight`.

Permissions Phase 5 ajoutées au rôle manager (sans changer `DEFAULT_ROLE_VERSION = 22`) : `ai:rag:query`, `ai:knowledge:index`, `ai:executive:copilot:read`, `ai:workflows:schedule`, `ai:quality:read`, `ai:quality:write`, `ai:security:scan`, `ai:business:analytics:read`, `ai:insight:manage`.
