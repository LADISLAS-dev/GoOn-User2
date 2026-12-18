# GoOn AI Meeting Assistant — Base de données

Base : MongoDB (Mongoose), même cluster que GoOn. Toutes les collections de réunion sont scopées par `companyId`.

## Collections

| Collection | Modèle | Rôle | Index clés / TTL |
|---|---|---|---|
| `MeetingSession` | `backend/models/MeetingSession.js` | Séance, statut, objectifs, rétention | `companyId + startedAt`, `companyId + scheduledAt`, `companyId + customerId + createdAt`, TTL `retentionExpiresAt` |
| `MeetingParticipant` | `backend/models/MeetingParticipant.js` | Participants, locuteur, statut de consentement | unique `meetingId + participantKey` |
| `MeetingConsent` | `backend/models/MeetingConsent.js` | Preuve de consentement versionnée | `meetingId + participantKey + grantedAt`, TTL `retentionExpiresAt` |
| `MeetingUsage` | `backend/models/MeetingUsage.js` | Quota mensuel de minutes | unique `companyId + periodKey` |
| `MeetingSettings` | `backend/models/MeetingSettings.js` | Préférences : suggestions, coach, rétention, `provider`, `model`, `fallbackProvider`, `fallbackModel`, `temperature`, `maxTokens`, `language` | unique `companyId` |
| `MeetingFeatureFlag` | `backend/models/MeetingFeatureFlag.js` | Flags globaux/entreprise/utilisateur | unique `key + scope + companyId + userId` |
| `MeetingEvent` | `backend/models/MeetingEvent.js` | Journal des événements internes | `type + occurredAt`, TTL 90 jours |
| `MeetingJob` | `backend/models/MeetingJob.js` | Jobs asynchrones (transcription, résumé, etc.) | `status + runAt`, `meetingId + type`, TTL 180 jours |
| `MeetingMemory` | `backend/models/MeetingMemory.js` | Mémoire intelligente (résumés, décisions, tâches, préférences, relations) | `companyId + customerId + status`, `companyId + contentHash`, TTL `retentionExpiresAt` |
| `MeetingFile` | `backend/models/MeetingFile.js` | Fichiers audio/vidéo/transcription/PDF/documents/images | `companyId + meetingId + type`, TTL `retentionExpiresAt` |
| `MeetingAnalytics` | `backend/models/MeetingAnalytics.js` | Agrégats réunions, durée, minutes IA, tokens, coût, erreurs, latence | unique `companyId + periodType + periodKey` |

## Statuts de `MeetingSession`

Valeur par défaut : `scheduled`.

- Existants (Phase 1) : `scheduled`, `consent_pending`, `recording`, `paused`, `processing`, `ready`, `failed`, `cancelled`.
- Ajoutés (Phase 1.5) : `running`, `completed`, `transcribing`, `analyzing`, `summarizing`, `archived`, `expired`.
- Compatibilité : `recording` ≈ `running`, `ready` ≈ `completed`. Aucun statut supprimé, aucune route modifiée.

## Champs clés

### `MeetingFeatureFlag`
`key` (ex. `liveTranscription`, `aiSummary`, `meetingCoach`, `memory`, `smartBrief`, `speakerRecognition`, `voiceCommands`, `translation`, `enterpriseFeatures`), `scope` (`global`, `company`, `user`), `companyId`, `userId`, `enabled`, `beta`, `metadata`, `updatedBy`.
Résolution : défaut du code < global < entreprise < utilisateur.

### `MeetingJob`
`type` (`TRANSCRIPTION`, `SPEAKER_ANALYSIS`, `SUMMARY_GENERATION`, `TASK_EXTRACTION`, `ACTION_EXTRACTION`, `DECISION_EXTRACTION`, `RISK_ANALYSIS`, `OPPORTUNITY_ANALYSIS`, `CRM_UPDATE`, `MEETING_COACH`, `AI_ANALYSIS`, `MEMORY_UPDATE`, `NOTIFICATION`), `status` (`queued`, `processing`, `completed`, `failed`, `retrying`), `attempts`, `maxAttempts`, `runAt`, `startedAt`, `finishedAt`, `durationMs`, `error`, `errorCode`, `logs`.

### `MeetingMemory`
`kind` (`summary`, `decision`, `task`, `preference`, `important_info`, `relation`, `other`), `status` (`active`, `resolved`, `stale`, `archived`), `content`, `contentHash` (SHA-256), `tags`, `sourceSegmentIds`, `embedding` (sélectif, réservé au futur RAG), `embeddingModel`, `importance`, `confidence`.

### `MeetingFile`
`type` (`audio`, `video`, `transcript`, `summary_pdf`, `document`, `image`, `other`), `storageProvider` (`s3`, `r2`, `gcs`, `cloudinary`, `local`), `bucket`, `objectKey`, `url`, `size`, `durationSec`, `checksum`, `metadata`.

### `MeetingAnalytics`
`periodType` (`day`, `month`), `periodKey`, `plan` (`free`, `pro`, `business`, `enterprise`), compteurs incrémentaux : `meetingsCount`, `totalDurationSec`, `aiMinutesUsed`, `tokensInput`, `tokensOutput`, `aiCostUsd`, `errorsCount`, `latencyMsTotal`, `latencySamples`.

## Rétention

- `retentionDays = 0` : pas d'expiration automatique (suppression explicite uniquement).
- Valeur positive : TTL via `retentionExpiresAt`.
- Audio : `MeetingFile.retentionExpiresAt` (à définir via les réglages ; 30 jours par défaut côté séance).
- Événements : 90 jours. Jobs : 180 jours. Analytics : conservation agrégée longue durée (backup séparé recommandé).

## Nouvelles collections Phase 1.6

| Collection | Modèle | Rôle | Index clés / TTL |
|---|---|---|---|
| `MeetingEventOutbox` | `backend/models/MeetingEventOutbox.js` | Événements fiables à traiter par le worker | unique `eventId`, `status + runAt`, `aggregateType + aggregateId + createdAt`, TTL 180 jours |
| `MeetingTranscript` | `backend/models/MeetingTranscript.js` | Transcription d'une réunion et segments | unique `meetingId`, `companyId + meetingId`, `companyId + status + createdAt`, TTL `retentionExpiresAt` |
| `MeetingAIRequestLog` | `backend/models/MeetingAIRequestLog.js` | Journal des appels IA : coût, tokens, durée, erreurs | `companyId + createdAt`, `provider + createdAt`, `companyId + userId + createdAt`, TTL 180 jours |
| `MeetingAIMetrics` | `backend/models/MeetingAIMetrics.js` | Métriques agrégées par entreprise et période | unique `companyId + periodType + periodKey`, `periodKey` |

### `MeetingEventOutbox`

`eventId` (unique), `eventType`, `aggregateId`, `aggregateType`, `payload`, `status` (`pending`, `processing`, `completed`, `failed`, `dead_letter`), `attempts`, `maxAttempts` (défaut 5), `lastError`, `runAt`, `processedAt`, `createdAt`.

### `MeetingTranscript`

`companyId`, `meetingId`, `status` (`pending`, `processing`, `completed`, `failed`), `language`, `provider`, `segments` (`speakerId`, `startTime`, `endTime`, `text`, `confidence`, `encrypted`), `metadata`, `errorMessage`, `failedAt`, `completedAt`, `retentionExpiresAt`.

### `MeetingAIRequestLog`

`companyId`, `meetingId`, `userId`, `provider`, `model`, `operation`, `tokensInput`, `tokensOutput`, `duration` (ms), `cost` (USD), `status` (`success`, `failed`, `blocked`), `error`, `createdAt`.

### `MeetingAIMetrics`

`companyId`, `periodType` (`day`, `month`), `periodKey`, `requestsTotal`, `requestsSucceeded`, `requestsFailed`, `providerErrors`, `transcriptionCount`, `transcriptionTotalMs`, `summaryCount`, `summaryTotalMs`, `analysisCount`, `analysisTotalMs`, `latencyMsTotal`, `latencySamples`, `dailyCostUsd`.

### Chiffrement dans `MeetingMemory`

Ajout de `encrypted` (booléen, défaut `false`) et `encryptionVersion` (entier). Le champ `content` accepte jusqu'à 12 000 caractères pour contenir le texte chiffré. `contentHash` reste le hash SHA-256 du texte en clair pour l'idempotence et la recherche future.

## Nouvelles collections Phase 2.5

| Collection | Modèle | Rôle | Index clés / TTL |
|---|---|---|---|
| `MeetingIntelligence` | `backend/models/MeetingIntelligence.js` | Agrégat unique de l'intelligence d'une réunion : preprocessing, understanding, summaries, actions, decisions, risks, opportunities, followUps, crm, coach, insights, memoryIds, stages, eventsSent | unique `companyId + meetingId`, `companyId + status + updatedAt`, `companyId + customerId + createdAt` |
| `MeetingCRMInteraction` | `backend/models/MeetingCRMInteraction.js` | Journal idempotent des interactions/tâches CRM issues des réunions | unique `companyId + interactionKey`, `companyId + customerId + createdAt`, `companyId + meetingId + createdAt` |

### `MeetingIntelligence`

- `companyId`, `meetingId`, `customerId`, `sourceTranscriptId`, `sourceRecordingId`.
- `status` (`pending`, `processing`, `ready`, `failed`), `language`, `confidence`, `provider`, `model`, `errorMessage`, `generatedAt`, `completedAt`.
- `preprocessing` : `{ language, languages, cleanedText, segments[], topics[], speakerNames, originalSegmentCount, segmentsMerged, noiseRemoved, wordCount }` — version enrichie uniquement, le transcript original n'est jamais modifié.
- `understanding` : `{ mainTopic, context, objective, outcome, confidence, tone, sentiment, urgency, meetingType, keywords, topics }`.
- `summaries` : `{ executive, detailed, chronological, sales, client, technical, quick }`.
- `actions` : `{ actionId, task, owner, deadline, dueAt, priority, status, confidence, evidence }`.
- `decisions` : `{ decisionId, decision, date, confidence, participants, evidence }`.
- `risks` : `{ riskId, category, description, severity, impact, confidence, evidence }`.
- `opportunities` : `{ opportunityId, type, description, potentialValue, confidence, evidence }`.
- `followUps` : `{ validated, requiresValidation, autoSend, email, sms, notification, reminder, nextMeeting, checklist }`.
- `crm` : `{ status, autoApplied, requireValidation, proposal, applied, appliedAt, error }`.
- `coach` : `{ certainty: 'suggestion', disclaimer, summary, strengths[], mistakes[], improvements[], missedObjections[], questionsToAsk[], recommendations[] }`.
- `insights` : `{ durationSec, speakingTime[], participationLevel, speakingRateWpm, topics[], decisionsCount, actionsCount, risksCount, opportunitiesCount, meetingScore }`.
- `memoryIds[]`, `stages{}` (statut/coût/fallback par étape), `eventsSent[]`.

### `MeetingCRMInteraction`

- `companyId`, `customerId`, `meetingId`, `interactionKey` (unique par entreprise), `type` (`meeting_summary`, `action`, `decision`, `opportunity`, `risk`, `follow_up`, `note`), `title`, `content`, `status` (`proposed`, `applied`, `rejected`), `metadata` (`taskId`, `actionId`, `proposalId`), `createdBy`, `autoApplied`.
- Idempotence : `interactionKey` pour chaque interaction et `task:<meetingId>:<actionId>` pour chaque tâche créée. Un rejeu ne recrée ni interaction ni `BusinessTask`.

### `MeetingSettings.crmAutoApply`

Nouveau booléen (défaut `false`) : l'application automatique des modifications CRM n'a lieu que si explicitement activée. Sinon la proposition reste en statut `proposed` jusqu'à validation via `POST /sessions/:sessionId/crm/apply`.

## Limites Phase 1.5 / 1.6

- Pas encore d'index vectoriel Atlas : `embedding` est un tableau de nombres réservé.
- Pas de migration de données (nouvelles collections uniquement).
- `MeetingUsage` et `MeetingAnalytics` sont deux compteurs distincts : `MeetingUsage` sert au quota bloquant, `MeetingAnalytics` aux statistiques et coûts.
- `MeetingAIMetrics` est un agrégat de monitoring ; il ne remplace pas `MeetingAnalytics` (facturation/quotas).
- Les workers meeting sont démarrés par `server.js` quand `WORKERS_ENABLED=true` (`meetingEventOutbox`, `meetingJobWorker`, `meetingRetention`).

## Nouvelles collections Phase 1.7

| Collection | Modèle | Rôle | Index clés / TTL |
|---|---|---|---|
| `MeetingRecording` | `backend/models/MeetingRecording.js` | Enregistrement audio/vidéo préparé pour S3/R2/GCS | `companyId + meetingId + status`, `companyId + storageProvider + storageKey`, TTL `retentionExpiresAt` |
| `MeetingWorkerHealth` | `backend/models/MeetingWorkerHealth.js` | Heartbeat et santé des workers | unique `workerName`, `status + lastHeartbeatAt` |

### `MeetingRecording`

`companyId`, `meetingId`, `storageProvider` (`s3`, `r2`, `gcs`, `local`), `storageKey`, `fileType` (`audio`, `video`, `other`), `mimeType`, `size`, `duration`, `encryptionVersion`, `status` (`pending`, `uploading`, `uploaded`, `processing`, `completed`, `failed`, `deleted`), `error`, `metadata`, `startedUploadAt`, `uploadedAt`, `deletedAt`, `retentionExpiresAt`, `createdAt`/`updatedAt`.

### `MeetingWorkerHealth`

`workerName` (unique), `running`, `status` (`running`, `idle`, `degraded`, `stopped`, `error`), `lastHeartbeatAt`, `lastRunAt`, `lastSuccessAt`, `lastErrorAt`, `lastError`, `totalRuns`, `totalErrors`, `lastDurationMs`, `averageDurationMs`, `startedAt`, `stoppedAt`.

### `MeetingEventOutbox`
Ajout de `lockedAt` (Date, défaut `null`) pour le verrouillage des événements en cours de traitement et la reprise des verrous expirés.

### Rétention

`retentionService` supprime les documents dont `retentionExpiresAt <= now` dans `MeetingSession`, `MeetingTranscript`, `MeetingMemory`, `MeetingFile`. Les `MeetingRecording` expirés passent en `status: deleted` et leurs clés de stockage sont listées dans `storageCleanupPending` pour la suppression physique en Phase 2. `anonymizeData()` remplace les champs sensibles des enregistrements expirés.

## Nouvelles collections et champs Phase 1.8

### `MeetingSpeaker`

| Champ | Type | Rôle |
|---|---|---|
| `companyId` | ObjectId (requis, index) | Isolation multi-tenant |
| `meetingId` | ObjectId (requis, index) | Séance |
| `speakerId` | String (requis) | Identifiant du locuteur (diarisation) |
| `displayName` | String | Nom affiché |
| `type` | Enum `unknown`, `participant`, `customer`, `employee`, `assistant` | Rôle du locuteur |
| `confidence` | Number 0–1 | Confiance de l'identification |
| `metadata` | Mixed | Données futures (modèle, source, etc.) |
| `participantKey`, `participantId` | String / ObjectId | Lien vers `MeetingParticipant` |

Index : unique `meetingId + speakerId`, `companyId + meetingId + createdAt`, `companyId + type`.

### `MeetingTranscript`

Ajout de champs :

- `recordingId` : ObjectId ref `MeetingRecording` (défaut `null`, index) ;
- `speakerMapping` : objet (défaut `{}`) — correspondance `speakerId` → participant ;
- `processingMetadata` : objet (défaut `{}`) — langue, nombre de segments, provider, etc.

### `MeetingRecording`

Ajout des champs de nettoyage stockage : `storageCleanupStatus` (`pending`, `processing`, `completed`, `failed`, défaut `null`), `storageCleanupAttempts`, `storageCleanupLastError` (max 500), `storageCleanupQueuedAt`, `storageCleanupStartedAt`, `storageCleanedAt`, `storageCleanupNextAttemptAt`. Index : `status + storageCleanupStatus + storageCleanupNextAttemptAt`.

### `MeetingJob`

Ajout du type `SPEAKER_ANALYSIS` (avec `TRANSCRIPTION` déjà présent).

## Mise à jour Phase 2.0

Aucune nouvelle collection. Champs et usages ajoutés :

### `MeetingRecording`

- Cycle de vie : `pending` → `uploading` → `uploaded` → `processing` → `completed` → `deleted` (ou `failed`).
- `storageProvider` : `s3`, `r2`, `gcs`, `local` ; `storageKey` : `recordings/<companyId>/<meetingId>/<recordingId>.<ext>`.
- `mimeType` : `audio/mp4`, `audio/x-m4a`, `audio/aac`, `audio/wav`, `audio/mpeg` (formats `m4a`, `aac`, `wav`, `mp3`).
- `size` (octets), `duration` (secondes), `metadata.originalFileName`, `metadata.fileExtension`, `metadata.transcription` (transcriptId, provider, model, processingTime, completedAt).
- `uploadedAt`, `startedUploadAt`, `deletedAt`, `error`, `retentionExpiresAt`.
- Nettoyage : `storageCleanupStatus` (`pending`, `processing`, `completed`, `failed`), `storageCleanupQueuedAt`, `storageCleanupNextAttemptAt`, `storageCleanupAttempts`, `storageCleanupLastError`, `storageCleanupStartedAt`, `storageCleanedAt`.

### `MeetingTranscript`

- `recordingId` (ObjectId ref `MeetingRecording`), `provider` (ex. `openai`, `google`, `deepgram`), `duration` (secondes), `processingTime` (ms), `language`.
- `segments[]` : `{ speakerId, startTime, endTime, text, confidence, encrypted }`.
- `speakerMapping` (`speakerId` → `participantKey`), `processingMetadata` (provider, model, langue, durée, temps de traitement, nombre de segments, tentatives, échecs, `completedAt`).
- `status` : `pending`, `processing`, `completed`, `failed` ; `errorMessage`, `failedAt`, `completedAt`, `retentionExpiresAt`.

### `MeetingSpeaker`

Utilisé par `speakerAnalysisService.detectSpeakers` (upsert par `companyId + meetingId + speakerId`, `metadata.source: 'stt'`, `metadata.segmentCount`, `confidence`) et `mapParticipants` (`participantKey`, `participantId`, `displayName`, `type: participant`). Aucune donnée biométrique stockée.

### `MeetingJob`

Le type `TRANSCRIPTION` est exécuté par `meetingJobWorker` : `queued` → `processing` → `completed`, ou `retrying` (backoff 30 s, 60 s, …) → `failed` après `maxAttempts` (3 par défaut). `payload` contient `recordingId`, `storageKey`, `storageProvider`, `mimeType`, `durationSec`, `language`, `userId`.

### `MeetingAIRequestLog` / `MeetingAIMetrics` / `MeetingAnalytics`

- `MeetingAIRequestLog` : opération `transcription`, statut `success`, `failed` ou `blocked`, provider/modèle, durée, coût estimé.
- `MeetingAIMetrics` : compteurs `transcriptionCount`, `transcriptionTotalMs`, `requestsSucceeded`, `requestsFailed`, `providerErrors`, `dailyCostUsd`.
- `MeetingAnalytics` : incréments `aiMinutesUsed`, `aiCostUsd`, `latencyMsTotal`, `latencySamples`.

### Rétention et suppression

- `DELETE /meetings/:meetingId/recordings/:recordingId` passe `status: deleted` et `storageCleanupStatus: pending` ; le worker de rétention / `storageCleanupService` supprime l'objet réel via le provider (S3/R2/local).
- `retentionExpiresAt` de l'enregistrement est calculé depuis `recordingRetentionDays` de la séance (30 jours par défaut).

---

## Phase 3 — GoOn AI Experience & Business Brain

Aucun modèle existant n'est dupliqué. Quatre collections sont ajoutées et `MeetingMemory` est étendue.

### `DailyBrief`

- Clés : `companyId`, `userId`, `dateKey`, `timezoneOffsetMinutes`, `status` (`ready`/`partial`), `trigger` (`worker`/`api`/`manual`), `summary`, `sections` (agenda, meetings, clientsToContact, criticalTasks, followUps, opportunities, risks, usefulDocuments, recommendations), `metrics`, `productivityScore`, `completeness`, `idempotencyKey`, `generatedAt`, `expiresAt`.
- Index unique entreprise/utilisateur/date pour éviter les doublons de briefing.

### `AIAutomationRule`

- Clés : `companyId`, `userId`, `type`, `label`, `enabled`, `approvalStatus` (`pending`/`approved`/`rejected`), `source` (`default`/`user`/`company`), `configuredByCompany`, `settings`, `approvedAt`, `approvedBy`, `rejectedAt`, `lastRunAt`, `runCount`.
- Une règle n'est active que si `enabled` et (`approvalStatus = approved` ou configuration explicite entreprise).

### `AIAutomationRun`

- Clés : `companyId`, `userId`, `type`, `status`, `active`, `requiresApproval`, `reason`, `input`, `output`, `proposals`, `appliedCount`, `idempotencyKey`, `executedAt`.
- Journalise chaque exécution ou tentative désactivée ; idempotence par `companyId` + `userId` + `type` + `idempotencyKey`.

### `AIExperiencePreference`

- Clés : `companyId`, `userId`, `widgets` (`[{ key, enabled, order, size }]`), `updatedBy`, `version`.
- Stocke l'ordre et la visibilité des widgets AI Home.

### `MeetingMemory` (étendue)

- Champs ajoutés : `memoryLevel` (`personal`/`team`/`company`/`client`), `ownerId`, `teamId`, `sensitive`, `source` (`meeting`/`manual`/`automation`/`import`).
- Champs existants réutilisés : `companyId`, `customerId`, `title`, `content`, `contentHash`, `kind`, `status`, `encrypted`, `encryptionVersion`, `embedding`, `searchScore`.
- Les mémoires sensibles sont chiffrées AES-256-GCM au repos ; les mémoires personnelles sont filtrées par `ownerId`.

## Phase 4 — Modèles AI Action Layer & Intelligent Automation

### `AIAgentAction` (`backend/models/AIAgentAction.js`)

| Champ | Rôle |
| --- | --- |
| `companyId`, `userId` | Périmètre multi-tenant et propriétaire de l'action |
| `actionType` | `send_email`, `send_sms`, `create_task`, `create_reminder`, `schedule_appointment`, `update_crm`, `generate_document`, `send_notification`, `prepare_meeting` |
| `source`, `sourceId` | Origine (`meeting`, `workflow`, `crm`, `email_assistant`, `manual`…) |
| `title`, `summary`, `confidence` | Présentation et indice de confiance (0–1) |
| `status` | `pending`, `waiting_approval`, `approved`, `executing`, `completed`, `failed`, `cancelled`, `rolled_back` |
| `approvalRequired`, `approvedBy`, `approvedAt` | Validation humaine |
| `payload`, `result`, `rollbackData` | Données normalisées, résultat d'exécution, données de rollback |
| `executedAt`, `executionStartedAt`, `rollbackAvailable`, `rolledBackAt`, `rollbackBy` | Cycle d'exécution et de rollback |
| `attempts`, `maxAttempts`, `nextRetryAt`, `lastError` | Retry, timeout, diagnostic |
| `postponedUntil`, `cancelledAt`, `rejectedBy`, `rejectedAt` | Décisions utilisateur |
| `customerId`, `meetingId`, `workflowId`, `scheduledAt` | Liens métier |
| `idempotencyKey` | Unicité par entreprise pour éviter les doublons |
| `metadata`, `history` | Canal, coût IA, motifs, journal horodaté des transitions |

Index : entreprise + statut + date, entreprise + type, entreprise + `idempotencyKey` unique, utilisateur.

### `AIWorkflow` (`backend/models/AIWorkflow.js`)

Définition : `companyId`, `userId`, `name`, `description`, `triggerEvent`, `steps` (1 à 12, chaque étape `actionType`, `title`, `payload`), `enabled`, `approvalStatus` (`pending`, `approved`, `rejected`), `approvedBy`, `approvedAt`, `rejectedAt`, `source`, `settings`, `lastRunAt`, `runCount`.

### `AIWorkflowRun` (`backend/models/AIWorkflowRun.js`)

Exécution : `companyId`, `userId`, `workflowId`, `triggerEvent`, `aggregateId`, `status` (`proposed`, `completed`, `failed`, `skipped`), `actionsCreated`, `input`, `output`, `errorMessage`, `idempotencyKey` unique par entreprise, `executedAt`.

### `AIActionSetting` (`backend/models/AIActionSetting.js`)

Réglage entreprise : `companyId` unique, `crmAutopilotEnabled`, `explicitCompanyApproval`, `crmAutopilotApprovedBy`, `crmAutopilotApprovedAt`, `updatedBy`. Le mode automatique CRM exige ce réglage explicite en plus des contrôles RBAC/propriétaire.

## Phase 5 — Nouveaux modèles

| Modèle | Rôle | Champs clés |
| --- | --- | --- |
| `BusinessMemoryNode` | Nœud du graphe mémoire 2.0 | `companyId`, `nodeType` (client, meeting, decision, task, document, action, outcome, process, preference, insight), `memoryTier` (short_term, long_term, strategic, operational, client), `title`, `summary`, `content`, `contentEncrypted`, `sensitive`, `sourceType/sourceId`, `customerId`, `meetingId`, `taskId`, `documentId`, `actionId`, `outcomeId`, `importance`, `confidence`, `tags`, `status`, `validFrom`, `expiresAt`, `lastAccessedAt`, `accessCount`, `metadata` |
| `BusinessMemoryRelation` | Relation typée entre nœuds | `companyId`, `fromNodeId`, `toNodeId`, `relationType` (client_meeting, meeting_decision, decision_task, meeting_task, meeting_document, task_document, meeting_action, action_outcome, customer_action, references, follows, blocks, mentions), `weight`, `confidence`, `evidence` ; index unique `(companyId, fromNodeId, toNodeId, relationType)` |
| `MemoryEmbedding` | Vecteur mémoire | `companyId`, `nodeId`, `provider`, `model`, `dimensions`, `vector`, `status` |
| `MemoryAccessPolicy` | Politique d'accès mémoire | `companyId`, `name`, `scope` (company, role, user, client, meeting), `roleKey`, `userId`, `customerId`, `meetingId`, `memoryTiers`, `nodeTypes`, `allowedRoles`, `canRead`, `canWrite`, `canShare`, `canExport`, `retentionDays`, `privacyProfileKey`, `isActive` |
| `KnowledgeDocument` | Document indexé RAG | `companyId`, `ownerId`, `title`, `sourceType` (meeting, document, customer, task, email, appointment, action, memory, manual), `sourceId`, `content`, `summary`, `language`, `tags`, `sensitivity` (public, internal, confidential, restricted), `privacyProfileKey`, `status`, `chunkCount`, `contentHash`, `indexedAt` |
| `KnowledgeChunk` | Extrait de document | `companyId`, `documentId`, `chunkIndex`, `content`, `contentHash`, `charCount`, `keywords`, `embeddingStatus` ; index unique `(companyId, documentId, chunkIndex)` |
| `KnowledgeEmbedding` | Vecteur de chunk | `companyId`, `documentId`, `chunkId`, `provider`, `model`, `dimensions`, `vector`, `status` |
| `AIQualityScore` | Score qualité IA | `companyId`, `entityType`, `entityId`, `periodDays`, `summaryPrecision`, `actionQuality`, `errorRate`, `refusalRate`, `humanCorrectionRate`, `overallScore`, `grade`, `sampleSize`, `details`, `evaluatedAt` |
| `AIFeedback` | Retour humain | `companyId`, `userId`, `entityType`, `entityId`, `actionType`, `verdict` (accepted, rejected, corrected, helpful, not_helpful, neutral), `rating`, `reason`, `correction`, `signals`, `learned` |
| `AIUsageAnalytics` | Agrégat d'usage IA | `companyId`, `periodKey`, `feature` (rag, copilot, memory, workflow, quality, analytics, actions, search, security, other), `requests`, `tokensInput`, `tokensOutput`, `costUsd`, `timeSavedMinutes`, `actionsProposed`, `actionsAccepted`, `errors`, `activeUserIds` ; index unique `(companyId, periodKey, feature)` |
| `BusinessInsight` | Insight métier | `companyId`, `category` (risk, opportunity, revenue, client, operation, trend), `severity`, `title`, `summary`, `recommendation`, `confidence`, `evidence`, `fingerprint`, `status`, `expiresAt` |

Extensions : `AIWorkflow.WORKFLOW_TRIGGERS` ajoute `time.scheduled`, `condition.met`, `anomaly.detected`. Chiffrement AES-256-GCM via `encryptionService` (`MEETING_ENCRYPTION_KEY`). Index multi-entreprise sur tous les modèles.
