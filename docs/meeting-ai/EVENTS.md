# GoOn AI Meeting Assistant — Événements

## Bus d'événements

Fichier : `backend/services/eventBusService.js`
Modèle : `backend/models/MeetingEvent.js`

L'API expose :

```js
const {
  publishMeetingEvent,
  subscribeMeetingEvent,
  registerEventTransport,
  listMeetingEventTypes,
} = require('../services/eventBusService');
```

- `publishMeetingEvent(type, { companyId, meetingId, actorId, traceId, payload }, { persist })`
  - valide le type ;
  - appelle les abonnés locaux (`type` et `*`) sans jamais propager leurs erreurs ;
  - transmet l'événement aux transports enregistrés ;
  - persiste dans `MeetingEvent` (par défaut, TTL 90 jours).
  - retourne l'événement construit.
- `subscribeMeetingEvent(type, listener)` retourne une fonction de désabonnement. `type` peut être `'*'`.
- `registerEventTransport(name, { publish(event) })` branche un transport (Redis, BullMQ, SQS) et retourne une fonction de retrait.

## Types d'événements

| Événement | Déclencheur actuel | Payload utile |
|---|---|---|
| `meeting.created` | Création de séance | `status`, `title` |
| `meeting.started` | Démarrage | `status`, `startedAt` |
| `meeting.paused` | Pause | `status`, `pausedAt` |
| `meeting.resumed` | Reprise | `status`, `pausedSec` |
| `meeting.completed` | Arrêt de la séance | `status`, `durationSec` |
| `meeting.transcript.ready` | Phase 2 (transcription) | `meetingId`, `segmentCount` |
| `meeting.summary.ready` | Phase 2 (résumé) | `reportVersion` |
| `meeting.tasks.generated` | Phase 2 (actions) | `count` |
| `meeting.memory.updated` | Phase 2 (mémoire) | `factsUpdated` |
| `meeting.ai.failed` | Erreur fournisseur / job IA | `task`, `code`, `provider` |
| `meeting.recording.ready` | Enregistrement prêt (Phase 2) | `recordingId`, `durationSec` |
| `meeting.transcription.started` | Début de transcription (Phase 2) | `recordingId`, `provider` |
| `meeting.transcription.completed` | Transcription terminée | `transcriptId`, `segmentCount` |
| `meeting.transcription.failed` | Échec de transcription | `transcriptId`, `code` |
| `meeting.summary.ready` | Fin de l'étape `SUMMARY_GENERATION` (Phase 2.5) | `summary`, `understanding`, `confidence`, `readiness` |
| `meeting.actions.generated` | Fin de `ACTION_EXTRACTION` | `count`, `actions` |
| `meeting.decisions.generated` | Fin de `DECISION_EXTRACTION` | `count`, `decisions` |
| `meeting.risks.detected` | Fin de `RISK_ANALYSIS` | `count`, `risks` |
| `meeting.opportunities.detected` | Fin de `OPPORTUNITY_ANALYSIS` | `count`, `opportunities`, `followUpsReady` |
| `meeting.crm.updated` | Fin de `CRM_UPDATE` ou apply/reject manuel | `status`, `autoApplied`, `customerId`, `proposalId`, `tasks`, `opportunities` |
| `meeting.memory.updated` | Fin de `MEMORY_UPDATE` | `memoryCount`, `created`, `existing`, `encrypted`, `memoryIds` |
| `meeting.coach.ready` | Fin de `MEETING_COACH` | `coach`, `insights`, `notifications` (brouillon) |

## Événements Phase 2.5 — Outbox uniquement

Tous les événements du pipeline d'intelligence passent par `eventOutboxService.createEvent` avec un `eventId` déterministe `intel_<eventType>_<meetingId>`. `MeetingIntelligence.eventsSent` empêche toute duplication lors d'un rejeu. Le déclencheur initial est `meeting.transcription.completed` (lui-même écrit dans l'Outbox par la transcription).

```mermaid
sequenceDiagram
  participant O as Outbox Worker
  participant L as intelligenceEventListeners
  participant Q as MeetingJob
  participant W as meetingJobWorker
  participant I as MeetingIntelligence
  participant OB as Event Outbox
  O->>L: meeting.transcription.completed
  L->>Q: enqueue SUMMARY_GENERATION
  loop 8 étapes chaînées
    W->>I: exécute et sauvegarde l'étape
    W->>OB: createEvent(eventId déterministe)
    W->>Q: enqueue étape suivante
  end
```

## Modèle `MeetingEvent`

- `type`, `companyId`, `meetingId`, `actorId`, `traceId`
- `payload` (objet JSON borné par les appelants)
- `status` : `recorded` (défaut), `dispatched`, `consumed`, `failed`
- `occurredAt`, `createdAt`, `updatedAt`
- Index : `type + occurredAt`, `companyId + meetingId + occurredAt`, TTL `createdAt` 90 jours.

## Intégration future (Redis Queue, BullMQ, AWS SQS)

```js
const { registerEventTransport } = require('../services/eventBusService');

// Exemple BullMQ (à activer en Phase 2 quand Redis sera disponible)
registerEventTransport('bullmq', {
  async publish(event) {
    await meetingEventsQueue.add(event.type, event, {
      jobId: `${event.type}:${event.meetingId}:${event.occurredAt.getTime()}`,
      removeOnComplete: 1000,
      attempts: 3,
    });
  },
});
```

Même principe pour SQS (`SendMessageCommand`) ou Redis Pub/Sub. Le code appelant n'a pas à changer.

## Event Outbox (Phase 1.6)

Pour ne plus dépendre du best-effort, un modèle `MeetingEventOutbox` et un service `eventOutboxService` ajoutent un motif outbox transactionnel.

```mermaid
sequenceDiagram
  participant U as Action utilisateur
  participant DB as MongoDB
  participant W as Worker outbox
  participant B as Event Bus
  participant S as Services abonnés
  U->>DB: Transaction (modification métier + outbox pending)
  W->>DB: processPendingEvents (réclame pending/failed dus)
  W->>B: dispatchOutboxEvent
  B->>S: événement
  alt succès
    W->>DB: markCompleted (completed)
  else échec
    W->>DB: markFailed (failed + runAt, ou dead_letter)
  end
```

### API (`backend/services/eventOutboxService.js`)

| Fonction | Rôle |
|---|---|
| `createEvent({ eventType, aggregateId, aggregateType, payload, session })` | Crée un événement `pending`. Passe `{ session }` pour l'inclure dans une transaction MongoDB. |
| `processPendingEvents({ limit, now, dispatcher })` | Réclame atomiquement les événements `pending`/`failed` dus, les envoie au bus, met à jour le statut. |
| `markCompleted(ref, processedAt)` | Passe en `completed` et remplit `processedAt`. |
| `markFailed(ref, error, { now })` | Planifie un retry (`failed` + `runAt`) ou passe en `dead_letter` après `maxAttempts`. |
| `retryEvent(ref, { now })` | Remet manuellement un événement en `pending` (`attempts = 0`). |

### Champs `MeetingEventOutbox`

`eventId` (unique), `eventType`, `aggregateId`, `aggregateType`, `payload`, `status` (`pending`, `processing`, `completed`, `failed`, `dead_letter`), `attempts`, `maxAttempts` (défaut 5), `lastError`, `runAt`, `processedAt`, `createdAt`/`updatedAt`.

### Retry

- Backoff exponentiel : 30 s, 60 s, 120 s, ... plafonné à 1 heure.
- Après `maxAttempts` : `dead_letter`, conservé pour analyse.
- Index : `status + runAt`, `aggregateType + aggregateId + createdAt`, TTL 180 jours.
- Le worker `processPendingEvents()` devra être planifié par un cron/worker dédié en Phase 2. En Phase 1.6, aucun worker n'est démarré automatiquement.

## Migration complète des routes (Phase 1.7)

Toutes les routes critiques créent maintenant un événement outbox via `await eventOutboxService.createEvent(...)`. `publishMeetingEvent()` n'est plus appelé directement par les routes `/meetings`.

| Événement | Déclencheur route |
|---|---|
| `meeting.created` | `POST /meetings/sessions` |
| `meeting.started` | `POST /meetings/sessions/:id/start` |
| `meeting.paused` | `POST /meetings/sessions/:id/pause` |
| `meeting.resumed` | `POST /meetings/sessions/:id/resume` |
| `meeting.completed` | `POST /meetings/sessions/:id/stop` |
| `meeting.cancelled` | `DELETE /meetings/sessions/:id` (première annulation) |
| `meeting.settings.updated` | `PATCH /meetings/settings` |
| `meeting.feature.updated` | `PATCH /meetings/features` |

### API outbox complète

```js
createEvent()          // écrit l'événement pending (accepte { session } pour une transaction)
lockEvent()            // réclame atomiquement un événement dû ou un verrou expiré
publishEvent()         // publie vers le bus puis completed / failed / dead_letter
processPendingEvents() // boucle de traitement par lot
markCompleted()
markFailed()
moveToDeadLetter()
retryEvent()
```

- `lockEvent()` exclut les événements `completed` et reprend les événements `processing` dont le verrou (`lockedAt`) est plus vieux que `STALE_LOCK_MS` (5 min).
- `publishEvent()` est atomique du point de vue du worker : un seul appel au bus par événement verrouillé.
- `eventOutboxWorker` appelle `processPendingEvents()` toutes les 15 s (`MEETING_OUTBOX_INTERVAL_MS`).
- Worker santé : `GET /health/workers`.

## Transaction complète des routes (Phase 1.8)

`backend/services/meetingTransactionService.js` :

- `withMeetingTransaction(work, options)` : `mongoose.startSession()`, `startTransaction()`, `commitTransaction()`, `abortTransaction()`, `endSession()`. Fallback non transactionnel si MongoDB n'est pas connecté ; `requireTransactions: true` échoue avec `MEETING_TRANSACTION_UNAVAILABLE` (503).
- `executeMeetingAction({ action, work, event, options })` : l'écriture métier et `eventOutboxService.createEvent({ session })` partagent la même session. En cas d'erreur : abort, aucun événement n'est conservé.
- Routes migrées : `POST /meetings/sessions` (`meeting.created`), `start` (`meeting.started`), `pause` (`meeting.paused`), `resume` (`meeting.resumed`), `stop` (`meeting.completed`), `DELETE /sessions/:id` (`meeting.cancelled`), `PATCH /settings` (`meeting.settings.updated`), `PATCH /features` (`meeting.feature.updated`).
- L'audit (`logAuditEvent`) est écrit après le commit.
- Tests : commit, rollback, échec outbox, événement absent après échec, fallback et vérification statique des actions.

## Événements Phase 2.0

Tous les événements passent par l'Event Outbox (`MeetingEventOutbox`) et sont publiés par `eventOutboxWorker` via `eventBusService.publishMeetingEvent`.

| Événement | Déclencheur | Agrégat | Payload utile (`payload.data`) |
|---|---|---|---|
| `meeting.recording.started` | `POST /meetings/:meetingId/recordings/start` | `meeting_recording` | `recordingId`, `status`, `storageProvider` |
| `meeting.recording.uploaded` | `POST /meetings/:meetingId/recordings/:recordingId/complete` | `meeting_recording` | `recordingId`, `status`, `size`, `duration` |
| `meeting.recording.ready` | Même route `complete` (après vérification du fichier) | `meeting_recording` | `recordingId`, `storageProvider`, `durationSec` |
| `meeting.transcription.started` | `transcriptionService.processTranscriptionJob` après préparation du transcript | `meeting_recording` | `recordingId`, `transcriptId`, `provider`, `model` |
| `meeting.transcription.completed` | Fin réussie de la transcription (transaction avec transcript + enregistrement) | `meeting_recording` | `recordingId`, `transcriptId`, `provider`, `model`, `segmentCount`, `durationSec`, `processingTimeMs` |
| `meeting.transcription.failed` | Coût bloqué ou erreur STT/transcription | `meeting_recording` | `recordingId`, `transcriptId`, `provider`, `model`, `code`, `message` (tronqué) |
| `meeting.speaker.detected` | Locuteurs détectés (émis avec `completed` dans la même transaction) | `meeting_recording` | `recordingId`, `transcriptId`, `speakerCount`, `speakerIds`, `speakerMapping` |

- `executeMeetingAction` accepte désormais `event` comme objet, fonction retournant un objet ou fonction retournant un tableau d'événements (`action.events`). La route `complete` crée ainsi `uploaded` + `ready` dans la même transaction que le passage en `uploaded` et l'enfilement du job.
- `meeting.transcription.started` et `meeting.transcription.failed` sont émis par le service de transcription (hors transaction métier) ; `completed` et `speaker.detected` sont écrits dans la transaction de finalisation.
- Les événements de transcription contiennent des identifiants, compteurs et codes d'erreur ; jamais le contenu audio ni le texte du transcript.

## Limites connues

- Les transactions MongoDB multi-documents nécessitent un replica set. En développement sans replica set, le helper bascule en écriture non transactionnelle (les tests de route restent valides).
- Pas d'ordre garanti entre événements d'une même séance en cas de montée en charge multi-instances.
- `meetingJobWorker` exécute les jobs `TRANSCRIPTION` valides ; les autres types conservent le garde `AI_EXECUTION_DISABLED` jusqu'à la Phase 2.5.

---

## Événements Phase 3 — GoOn AI Experience & Business Brain

Tous les événements passent par l'Event Outbox existant (`MeetingEventOutbox` + `eventOutboxService`) dans la transaction de l'action. Le bus d'événements déclare les types `ai.*` suivants :

| Événement | Déclencheur | Agrégat | Données principales |
|---|---|---|---|
| `ai.home.viewed` | `GET /ai/home` | `business_company` | action, date, widgets |
| `ai.widgets.updated` | `PATCH /ai/home/widgets` | `business_company` | nombre/visibilité des widgets |
| `ai.brief.generated` | `POST /ai/brief/generate` / worker | `daily_brief` | dateKey, statut, métriques |
| `ai.brain.queried` | `POST /ai/brain/query` | `business_company` | intention, mode recherche, nombre de sources (sans question complète) |
| `ai.search.executed` | `POST /ai/search/natural` | `business_company` | intention, nombre de résultats |
| `ai.search.global_executed` | `GET|POST /ai/search/global` | `business_company` | filtres, compteurs par type |
| `ai.meeting.prepared` | `GET|POST /ai/meetings/:id/prepare` | `meeting_session` | meetingId, complétude |
| `ai.followup.generated` | `POST /ai/meetings/:id/post-meeting` | `meeting_session` | meetingId, canaux brouillons, `externalSendPerformed: false` |
| `ai.followup.validated` | `POST /ai/meetings/:id/follow-up/validate` | `meeting_session` | channel, approved, `externalSendPerformed: false` |
| `ai.coach.suggestion` | `POST /ai/meetings/:id/coach/suggestions` | `meeting_session` | meetingId, sections, consentement vérifié |
| `ai.memory.created` | `POST /ai/memory` | `business_memory` | memoryLevel, sensitive, encrypted |
| `ai.memory.updated` | `PATCH /ai/memory/:id` | `business_memory` | champs modifiés, niveau |
| `ai.memory.archived` | `DELETE /ai/memory/:id` | `business_memory` | memoryId, niveau |
| `ai.automation.configured` | `POST /ai/automations` / `company-config` | `ai_automation` | type, source, enabled |
| `ai.automation.approved` | `POST /ai/automations/:type/approve` | `ai_automation` | type, active |
| `ai.automation.rejected` | `POST /ai/automations/:type/reject` | `ai_automation` | type, active |
| `ai.automation.executed` | `POST /ai/automations/:type/run` | `ai_automation` | type, executed, requiresApproval, appliedCount |
| `ai.analytics.viewed` | `GET /ai/analytics/executive` | `business_company` | scope, periodDays |

### Worker `aiExperience`

- Enregistré dans `server.js` avant le démarrage des workers par défaut ; balaye périodiquement les briefings quotidiens manquants (`runMorningBriefSweep`) et les automatisations approuvées (`runAutomationSweep`).
- Les traces d'événements ne contiennent que des identifiants, compteurs, codes et métadonnées ; jamais le contenu des mémoires, questions ou brouillons.

## Événements Phase 4 — AI Action Layer & Intelligent Automation

Tous les événements sont déclarés dans `eventBusService.MEETING_EVENT_TYPES` et peuvent être persistés dans l'Event Outbox via `meetingTransactionService.executeMeetingAction`.

### Actions

- `ai.action.planned`
- `ai.action.approved`
- `ai.action.modified`
- `ai.action.rejected`
- `ai.action.postponed`
- `ai.action.cancelled`
- `ai.action.execution_started`
- `ai.action.completed`
- `ai.action.failed`
- `ai.action.retried`
- `ai.action.rolled_back`

### Workflows et assistants

- `ai.workflow.created`, `ai.workflow.updated`, `ai.workflow.triggered`, `ai.workflow.run_completed`, `ai.workflow.run_failed`
- `ai.communication.drafted`, `ai.communication.sent`
- `ai.calendar.suggested`, `ai.crm.suggested`, `ai.crm.autopilot_configured`
- `ai.document.generated`

### Déclencheurs de workflows

- `meeting.completed` (déjà émis)
- `customer.created`
- `invoice.pending`
- `appointment.created`
- `meeting.summary.ready`, `meeting.actions.generated`, `meeting.crm.updated`, `ai.followup.generated` (existants)

### Worker `aiAction`

- Enregistré sous le nom `aiAction` dans `workerManager`.
- Tick : `runApprovedActionSweep` → récupération des timeouts, exécution des actions `approved` et des `failed` rejouables à échéance, puis création d'événements outbox `ai.action.completed` ou `ai.action.failed` (sauf résultats déjà réutilisés/idempotents).
- Les événements de décision (`approved`, `rolled_back`, etc.) sont émis par les routes via `executeMeetingAction` ; un événement par action non réutilisée.
- `AIWorkflowEngine.registerAIWorkflowEventListeners()` consomme les événements déclencheurs pour créer des propositions d'actions (`AIWorkflowRun` idempotent par `idempotencyKey`).

## Phase 5 — Nouveaux événements

Ajoutés à `MEETING_EVENT_TYPES` (`eventBusService`) et utilisables dans l'outbox :
- Mémoire : `ai.memory.node_created`, `ai.memory.node_archived`, `ai.memory.policy_created`.
- RAG : `ai.knowledge.indexed`, `ai.rag.queried`.
- Copilot : `ai.copilot.viewed`.
- Workflows : `ai.workflow.scheduled`, `ai.workflow.condition_evaluated` ; déclencheurs `condition.met`, `anomaly.detected` (ajoutés aussi à `AIWorkflow.WORKFLOW_TRIGGERS` avec `time.scheduled`). Les runs déclenchés émettent `ai.workflow.triggered`.
- Sécurité : `ai.security.input_blocked`, `ai.security.output_redacted`, `ai.security.policy_enforced`.
- Qualité/apprentissage : `ai.quality.evaluated`, `ai.feedback.recorded`, `ai.learning.applied`.
- Analytics : `ai.analytics.business_viewed`, `ai.insight.generated`.

Le worker `aiWorkflowScheduler` consomme les workflows `time.scheduled` dus, applique la politique d'exécution et émet `ai.workflow.triggered` pour chaque run déclenché.
