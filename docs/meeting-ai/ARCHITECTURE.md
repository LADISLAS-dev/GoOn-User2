# GoOn AI Meeting Assistant — Architecture (Phases 1 à 2.5)

> État : Phases 1 à 2.5 livrées. La Phase 2.5 ajoute le Meeting Intelligence Engine après `meeting.transcription.completed`.

## Pipeline d'intelligence (Phase 2.5)

```mermaid
flowchart TD
  E[meeting.transcription.completed<br/>Event Outbox] --> L[Listener<br/>intelligenceEventListeners]
  L --> J0[Job SUMMARY_GENERATION]
  J0 --> A[Phase A — Preprocessing<br/>langue, nettoyage, segments fusionnés, locuteurs, sujets]
  A --> B[Phase B — Meeting Understanding]
  B --> C[Phase C — Smart Summary x7]
  C --> J1[Job ACTION_EXTRACTION]
  J1 --> D[Phase D — Actions]
  D --> J2[Job DECISION_EXTRACTION]
  J2 --> E2[Phase E — Décisions]
  E2 --> J3[Job RISK_ANALYSIS]
  J3 --> F[Phase F — Risques]
  F --> J4[Job OPPORTUNITY_ANALYSIS]
  J4 --> G[Phase G — Opportunités + Phase H — Follow-up drafts]
  G --> J5[Job CRM_UPDATE]
  J5 --> I[Phase I — Proposition CRM<br/>application seulement si mode auto activé]
  I --> J6[Job MEMORY_UPDATE]
  J6 --> J[Phase J — Mémoire chiffrée]
  J --> J7[Job MEETING_COACH]
  J7 --> K[Phase K — Coach suggestions<br/>Phase L — Insights/Analytics + notification brouillon]
  K --> R[MeetingIntelligence.status = ready]
```

### Architecture avant / après

| Avant Phase 2.5 | Après Phase 2.5 |
|---|---|
| Transcription et locuteurs disponibles, aucun résumé métier | Pipeline asynchrone complet déclenché par l'événement de transcription |
| `meetingJobWorker` ne traitait que `TRANSCRIPTION` | 8 types de jobs chaînés et idempotents exécutés par le même worker |
| Pas de synthèse, actions, décisions, risques, opportunités | Agrégat `MeetingIntelligence` unique par `companyId + meetingId` |
| Mémoire manuelle uniquement | Constructeur de mémoire automatique, dédupliqué par hash et chiffré |
| Pas de suivi ni de CRM | Brouillons de suivi + proposition CRM à valider (ou mode auto explicite) |
| 5 types d'événements de réunion | 8 nouveaux événements publiés via Event Outbox |

### Services Phase 2.5 (`backend/services/meetingIntelligence/`)

- `preprocessingService.js` : conversation brute → vue enrichie (sans modifier le transcript original).
- `meetingUnderstandingService.js`, `meetingSummaryService.js` : compréhension et 7 résumés.
- `meetingActionService.js`, `meetingDecisionService.js`, `meetingRiskService.js`, `meetingOpportunityService.js` : extractions avec confiance.
- `meetingFollowUpService.js` : brouillons email, SMS, notification, rappel, prochaine réunion, checklist.
- `meetingCRMService.js` : proposition et application CRM idempotente.
- `meetingMemoryBuilder.js` : mémoire client/historique/décisions/promesses/préférences/contraintes.
- `meetingCoachService.js` : suggestions formulées comme hypothèses, jamais comme certitudes.
- `meetingInsightService.js` : temps de parole, participation, débit, sujets, score.
- `aiIntelligenceService.js` : seul point d'entrée IA — `aiCostGuardService` → `aiProviderService` → `MeetingAIRequestLog` + `MeetingAIMetrics` + `MeetingAnalytics`. Fallback déterministe si fournisseur indisponible ; blocage coût respecté.
- `intelligencePipelineService.js` : orchestration des 8 étapes, outbox, chaînage des jobs.
- `intelligenceEventListeners.js` : écoute `meeting.transcription.completed` et enfile `SUMMARY_GENERATION`.
- `utils.js` : helpers déterministes (hash d'identifiants, confiance bornée, parsing JSON).

### Flux d'exécution

1. `transcriptionService` termine et écrit `meeting.transcription.completed` dans l'Outbox.
2. L'outbox worker publie l'événement ; le listener enfile le job `SUMMARY_GENERATION` (clé `intel:SUMMARY_GENERATION:<meetingId>`).
3. `meetingJobWorker` exécute chaque job via `intelligencePipelineService.processIntelligenceJob` et enfile l'étape suivante.
4. Chaque étape met à jour `MeetingIntelligence`, émet son événement Outbox (id déterministe, une seule fois) et reste rejouable sans doublon.
5. À la fin : `status=ready`, événements `meeting.summary.ready`, `meeting.actions.generated`, `meeting.decisions.generated`, `meeting.risks.detected`, `meeting.opportunities.detected`, `meeting.crm.updated`, `meeting.memory.updated`, `meeting.coach.ready`.
6. L'API expose les résultats en lecture ; seules les actions `intelligence/run`, `crm/apply` et `crm/reject` écrivent, avec RBAC `meetings:manage`, audit et Outbox.

## Vue d'ensemble

```mermaid
flowchart LR
  subgraph API["API Express /meetings et /v1/meetings"]
    R[meetingAiRoutes.js]
  end

  subgraph Services["Services Meeting AI"]
    S1[meetingAiService.js<br/>validation, états, quotas, brief]
    S2[meetingFeatureFlagService.js]
    S3[eventBusService.js]
    S4[meetingJobService.js]
    S5[meetingMemoryService.js]
    S6[meetingAnalyticsService.js]
    S7[ai/aiProviderService.js]
    S8[ai/providers/*]
  end

  subgraph Models["Modèles MongoDB"]
    M1[MeetingSession]
    M2[MeetingParticipant]
    M3[MeetingConsent]
    M4[MeetingSettings]
    M5[MeetingUsage]
    M6[MeetingFeatureFlag]
    M7[MeetingEvent]
    M8[MeetingJob]
    M9[MeetingMemory]
    M10[MeetingFile]
    M11[MeetingAnalytics]
  end

  R --> S1
  R --> S2
  R --> S3
  R --> S4
  R --> S5
  R --> S6
  R --> S7
  S7 --> S8
  S1 --> M1
  S2 --> M6
  S3 --> M7
  S4 --> M8
  S5 --> M9
  S6 --> M11
  R --> M1
  R --> M2
  R --> M3
  R --> M4
  R --> M5
  R --> M10
```

## Couches

### 1. Routes (`backend/routes/meetingAiRoutes.js`)

- Authentification Firebase (`authMiddleware`).
- Accès entreprise et permissions via `resolveCompanyAccess` (`backend/services/rbacService.js`).
- Validation des entrées via `meetingAiService` et `meetingAiRoutes` ne contient pas de règle métier lourde.
- Montage dans `backend/server.js` : `/meetings` et `/v1/meetings` (même routeur, compatibilité ascendante).
- Chaque action sensible écrit dans `AuditLog` (`logAuditEvent`).
- Événements métier publiés via `eventBusService` après sauvegarde.

### 2. Services

| Service | Fichier | Rôle |
|---|---|---|
| Meeting core | `backend/services/meetingAiService.js` | Normalisation séances/consentement/réglages, rétention, quotas, machine d'états, brief v1 |
| Feature flags | `backend/services/meetingFeatureFlagService.js` | Résolution globale → entreprise → utilisateur, mise à jour des flags |
| Event bus | `backend/services/eventBusService.js` | Emission locale, persistance `MeetingEvent`, transports branchables (Redis/BullMQ/SQS) |
| Jobs | `backend/services/meetingJobService.js` | File `MeetingJob`, retries exponentiels, logs, durée, erreurs |
| Mémoire | `backend/services/meetingMemoryService.js` | Socle mémoire : validation, hash, tags, embedding différé, liste, archivage |
| Analytics | `backend/services/meetingAnalyticsService.js` | Agrégats mensuels/jour, coûts IA, tokens, latence, plans |
| Fournisseurs IA | `backend/services/ai/aiProviderService.js` + `providers/` | Abstraction multi-fournisseurs, routage par tâche, fallback |

### 3. Fournisseurs IA

- Les fournisseurs existants (`backend/services/aiProviderService.js`, routes `/ai`) ne sont **pas modifiés**.
- La nouvelle couche `backend/services/ai/` est dédiée au Meeting Assistant.
- En Phase 1.5, l'exécution réseau est **volontairement désactivée** (`AI_PROVIDER_DISABLED`). Seules la configuration, la construction des requêtes, le fallback et les erreurs sont actifs.
- Détail dans [AI_PROVIDER.md](./AI_PROVIDER.md).

## Flux principaux

### Cycle de vie d'une séance

1. `POST /meetings/sessions` crée la séance (`scheduled`) et publie `meeting.created`.
2. `POST /meetings/sessions/:id/consent` enregistre la preuve de consentement.
3. `POST /meetings/sessions/:id/start` vérifie l'état, le consentement actif et le quota mensuel, puis passe en `recording` et publie `meeting.started`.
4. `pause` / `resume` publient `meeting.paused` / `meeting.resumed`.
5. `stop` calcule la durée, passe en `processing`, incrémente `MeetingUsage` et publie `meeting.completed`.
6. Les étapes IA suivantes (`transcribing`, `analyzing`, `summarizing`, etc.) seront orchestrées par les jobs en Phase 2.

### Flags de fonctionnalités

- Lecture : `GET /meetings/features?companyId=...` (`meetings:read`).
- Mise à jour : `PATCH /meetings/features` (`meetings:settings:manage`), portée `company` par défaut, `user` pour l'utilisateur courant, `global` réservé au Super Admin.
- Priorité : défaut du code < global < entreprise < utilisateur.

### Événements et jobs

- Les événements sont persistés dans `MeetingEvent` (TTL 90 jours) et distribués aux abonnés locaux + transports enregistrés. Détail dans [EVENTS.md](./EVENTS.md).
- Les jobs `MeetingJob` sont un socle : `enqueueMeetingJob`, `processMeetingJob`, `processNextQueuedMeetingJob`. Aucun worker n'est démarré automatiquement en Phase 1.5.

## Décisions techniques

- **Compatibilité** : aucun statut existant supprimé. Ajout de `running`, `completed`, `transcribing`, `analyzing`, `summarizing`, `archived`, `expired`. Mapping futur : `recording` ≈ `running`, `ready` ≈ `completed`.
- **Idempotence** : index uniques sur `MeetingFeatureFlag`, `MeetingUsage`, `MeetingAnalytics`. Jobs prévus pour clé `jobKey`.
- **Best-effort events** : la publication ne bloque jamais la requête HTTP ; la persistance et les transports échouent silencieusement. Une boîte d'envoi transactionnelle pourra être ajoutée si la garantie "exactly once" devient requise.
- **Scalabilité** : services sans état, bus et jobs découplés, prêts pour Redis/BullMQ/SQS. Aucun couplage à un fournisseur cloud de stockage.
- **Sécurité** : toutes les requêtes sont scopées `companyId`; les actions sont auditées ; les flags globaux sont protégés.

## Documentation API Phase 2.5

Voir [API.md](./API.md) pour les endpoints d'intelligence, les schémas de réponse et les règles RBAC.

## Phase 1.6 — Production hardening

### Event Outbox

```mermaid
flowchart LR
  A[Action utilisateur] --> B[(Mongo Transaction)]
  B --> C[Modification métier]
  B --> D[MeetingEventOutbox<br/>status pending]
  D --> E[Worker<br/>processPendingEvents]
  E --> F[Event Bus<br/>publishMeetingEvent]
  F --> G[Services abonnés]
  E --> H[completed]
  E --> I[failed puis retry]
  I --> E
  I --> J[dead_letter]
```

- `backend/services/eventOutboxService.js` : `createEvent()` accepte une session MongoDB pour écrire l'événement dans la même transaction que la modification métier. `processPendingEvents()` réclame les événements dus, appelle le bus et met à jour le statut.
- Statuts : `pending`, `processing`, `completed`, `failed` (retry planifié via `runAt`), `dead_letter` (tentatives épuisées).
- `retryEvent()` remet un événement en file avec `attempts = 0`.
- Les routes Phase 1/1.5 continuent d'utiliser `publishMeetingEvent` (compatibilité). La migration vers l'outbox transactionnel se fera avec les transactions MongoDB de la Phase 2.

### Chiffrement applicatif

```mermaid
flowchart LR
  A[Texte clair] --> B[encryptionService.encrypt]
  K[MEETING_ENCRYPTION_KEY<br/>MEETING_ENCRYPTION_VERSION] --> B
  B --> C[goonenc:v1:iv:tag:ciphertext<br/>AES-256-GCM]
  C --> D[(Base / stockage)]
  D --> E[encryptionService.decrypt]
  E --> F[Texte clair]
  G[MEETING_ENCRYPTION_KEY_V1] -.-> E
```

- `backend/config/encryption.js` + `backend/services/encryptionService.js`.
- AES-256-GCM, IV aléatoire de 12 octets, AAD lié à la version, tag d'authentification.
- Enveloppe versionnée `goonenc:v<version>:<iv>:<tag>:<ciphertext>` (base64url).
- Rotation : `MEETING_ENCRYPTION_KEY_V1`, `_V2`, ... permettent de déchiffrer les anciennes versions pendant que la version active change.
- Intégration : `createEncryptedMeetingMemoryEntry()` et `decryptMeetingMemoryEntry()` dans `meetingMemoryService`; les segments de transcription acceptent `encrypt: true`.

### Flux IA et contrôle des coûts

```mermaid
flowchart LR
  A[Opération IA demandée] --> B[aiCostGuardService<br/>blockExpensiveOperation]
  B -->|durée, tokens, rate limit, provider, quota OK| C[aiProviderService<br/>executeTask]
  B -->|bloqué| X[Erreur 400/403/429]
  C --> D[MeetingAIRequestLog]
  C --> E[meetingMetricsService<br/>MeetingAIMetrics]
  C --> F[meetingAnalyticsService<br/>MeetingAnalytics]
  E --> G[Snapshot Prometheus/Grafana/Datadog]
```

- `aiCostGuardService` : `checkQuota`, `checkProviderLimit`, `checkRateLimit`, `estimateCost`, `blockExpensiveOperation`.
- Limites : `AI_USAGE_LIMIT`, `AI_COST_LIMIT`, `MAX_MEETING_DURATION`, `MAX_TRANSCRIPTION_MINUTES`, `AI_RATE_LIMIT_PER_USER`, `AI_RATE_LIMIT_PER_COMPANY`, `MEETING_AI_PROVIDER_DAILY_LIMIT`.
- `MeetingAIRequestLog` : provider, model, operation, tokens, durée, coût, statut, erreur.
- `MeetingAIMetrics` : compteurs et durées par période, taux de succès, coût journalier.
- `meetingMetricsService.renderPrometheusMetrics()` produit un texte prêt pour un scrape Prometheus/Grafana/Datadog.

### Transcript Foundation

- `MeetingTranscript` + `meetingTranscriptService` : `createTranscript`, `appendSegment`, `completeTranscript`, `failTranscript`, `getTranscript`.
- Aucun moteur STT n'est branché. Le modèle est prêt pour la Phase 2 (segments locuteur/début/fin/texte/confiance).

### Monitoring

- Métriques disponibles par entreprise et par jour/mois dans `MeetingAIMetrics`.
- Aucun endpoint HTTP public n'est exposé en Phase 1.6 ; le rendu Prometheus est prêt pour une route protégée ou un collecteur.

## Phase 1.7 — Final production bridge

### Migration complète vers l'Event Outbox

Les routes `/meetings` n'appellent plus `publishMeetingEvent()` directement. Chaque action critique crée un document `MeetingEventOutbox` en attente (`await eventOutboxService.createEvent(...)`) avant de répondre.

Événements créés par les routes :

- `meeting.created` (création de séance) ;
- `meeting.started`, `meeting.paused`, `meeting.resumed`, `meeting.completed` (cycle de vie) ;
- `meeting.cancelled` (annulation) ;
- `meeting.settings.updated` (réglages) ;
- `meeting.feature.updated` (feature flags).

```mermaid
flowchart LR
  A[Requête API] --> B[Action métier]
  B --> C[MeetingEventOutbox<br/>pending]
  C --> D[Worker meetingEventOutbox]
  D --> E[Event Bus]
  E --> F[Services abonnés]
  D --> G[completed / failed / dead_letter]
```

- `createEvent()` accepte une session MongoDB (`{ session }`) pour une écriture dans la même transaction que l'action métier ; l'API est prête pour les transactions replica set.
- `lockEvent()`, `publishEvent()`, `markCompleted()`, `markFailed()`, `moveToDeadLetter()`, `retryEvent()` couvrent le cycle complet.
- Aucune route ne dépend plus du best-effort.

### Architecture Workers

```mermaid
flowchart TB
  M[workerManager.js] --> O[eventOutboxWorker.js]
  M --> J[meetingJobWorker.js]
  M --> R[retentionWorker.js]
  O --> OS[eventOutboxService]
  J --> JS[meetingJobService]
  R --> RS[retentionService]
  O --> H[(MeetingWorkerHealth)]
  J --> H
  R --> H
```

- `workerRuntime.js` : boucle par intervalle, heartbeat, comptage des succès/erreurs, durée moyenne, arrêt propre (`timer.unref()`).
- `workerManager.js` : `startWorkers()`, `stopWorkers()`, `workerHealth()`, `registerWorker()`, `ensureDefaultWorkers()`.
- `eventOutboxWorker.js` : traite les événements en attente (défaut 15 s).
- `meetingJobWorker.js` : traite les `MeetingJob` en attente ; gestionnaire par défaut refusant l'exécution IA (`AI_EXECUTION_DISABLED`) tant que la Phase 2 n'est pas active.
- `retentionWorker.js` : applique la rétention automatique (défaut 1 h).
- Démarrage dans `server.js` uniquement si `WORKERS_ENABLED=true` ; arrêt dans `shutdown()`.
- Santé : `GET /health/workers` (état des workers, dernier heartbeat, dernier succès, erreurs, durées).

### Meeting Recording Foundation

- Modèle `MeetingRecording` : `companyId`, `meetingId`, `storageProvider`, `storageKey`, `fileType`, `mimeType`, `size`, `duration`, `encryptionVersion`, statut, `createdAt`, `retentionExpiresAt`.
- Cycle : `pending` → `uploading` → `uploaded` → `processing` → `completed` → `deleted` (ou `failed`).
- `meetingRecordingService` : `createRecording`, `startUpload`, `completeUpload`, `deleteRecording`, `getRecording`, `getStorageAdapter`.
- Adaptateurs S3, R2, GCS, local préparés sans aucun appel réseau.

### Rétention automatique

- `retentionService` : `findExpiredData`, `deleteExpiredData`, `anonymizeData`, `generateRetentionReport`, `getRetentionPolicy`.
- Collections : `MeetingSession`, `MeetingTranscript`, `MeetingMemory`, `MeetingFile`, `MeetingRecording`.
- Portée entreprise (`companyId`) et politiques par défaut ou `MeetingSettings` (`retentionDays`, `recordingRetentionDays`).
- Les enregistrements expirés sont marqués `deleted` et les clés de stockage à purger sont listées pour la Phase 2.

### Métriques opérationnelles

- `meetingOperationsService` agrège jobs, événements, erreurs, coût IA, minutes utilisées, latence, workers.
- `GET /v1/meetings/metrics` (et `/meetings/metrics`) : permission `meetings:settings:manage`, format JSON par défaut ou `?format=prometheus`.

## Phase 1.8 — Transaction Integrity & Storage Readiness

### Transactions MongoDB + Event Outbox

`backend/services/meetingTransactionService.js` fournit :

- `withMeetingTransaction(work, options)` : ouvre une session (`mongoose.startSession()`), démarre la transaction, exécute `work(session, context)`, commit ou abort, puis ferme la session. Si aucune connexion MongoDB active n'existe, le travail s'exécute en mode non transactionnel (sauf `requireTransactions: true`, qui renvoie `MEETING_TRANSACTION_UNAVAILABLE`). `options.startSession` permet d'injecter une session (tests).
- `executeMeetingAction({ action, work, event, options })` : exécute l'écriture métier puis crée l'événement `MeetingEventOutbox` avec la même session avant le commit. `event` peut être un objet ou une fonction `(result) => event`. Retourne `{ action, result, event, transactional }`.

Actions migrées dans `meetingAiRoutes.js` : `meeting.session.create`, `start`, `pause`, `resume`, `stop`, `cancel`, `meeting.settings.update`, `meeting.features.update`. L'audit est écrit après le commit.

```mermaid
sequenceDiagram
  participant R as Route /meetings
  participant T as meetingTransactionService
  participant DB as MongoDB (session)
  participant O as MeetingEventOutbox
  R->>T: executeMeetingAction(action, work, event)
  T->>DB: startTransaction
  T->>DB: écriture métier (session)
  T->>O: createEvent({ session })
  alt succès
    T->>DB: commitTransaction
  else erreur
    T->>DB: abortTransaction
  end
  T->>DB: endSession
```

### Storage Provider Architecture

```text
backend/services/storage/
  storageService.js
  providers/
    localStorageProvider.js
    s3StorageProvider.js
    r2StorageProvider.js
    gcsStorageProvider.js
    providerUtils.js
```

- Interface commune : `upload`, `delete`, `exists`, `getMetadata`, `createSignedUrl`.
- `storageService` : `selectProvider`, `uploadFile`, `deleteFile`, `getFileMetadata`, `getSignedUrl`, `fileExists`.
- `STORAGE_PROVIDER=local` par défaut. Provider local fonctionnel (`MEETING_LOCAL_STORAGE_DIR`, URLs signées HMAC-SHA256 avec `MEETING_STORAGE_SIGNING_SECRET`).
- Fournisseurs `s3`, `r2`, `gcs` : stubs prêts (`AWS_BUCKET`, `R2_BUCKET`, `GCS_BUCKET`), aucun appel réseau en Phase 1.8 (`STORAGE_PROVIDER_NOT_ENABLED`).
- Les clés de stockage sont validées : pas de chemin absolu, pas de `..`, pas d'antislash.

### Storage Cleanup Pipeline

- `MeetingRecording.storageCleanupStatus` : `pending`, `processing`, `completed`, `failed` (défaut `null`).
- Champs : `storageCleanupAttempts`, `storageCleanupLastError`, `storageCleanupQueuedAt`, `storageCleanupStartedAt`, `storageCleanedAt`, `storageCleanupNextAttemptAt`.
- `backend/services/storageCleanupService.js` : `deleteExpiredFiles({ dryRun })` détecte les enregistrements expirés et les met en file ; `queueFileDeletion` marque l'enregistrement `deleted` + `pending` ; `processPendingDeletion` réclame, appelle le provider et met à jour le statut.
- Retry exponentiel : 30 s, 60 s, 120 s, plafonné à 1 h ; après 3 tentatives par défaut, statut `failed` sans nouvelle planification.
- `retentionWorker` exécute chaque cycle : `deleteExpiredData` → `deleteExpiredFiles` → `processPendingDeletion`.

### Meeting Speaker Foundation

- Modèle `MeetingSpeaker` : `companyId`, `meetingId`, `speakerId`, `displayName`, `type` (`unknown`, `participant`, `customer`, `employee`, `assistant`), `confidence`, `metadata`, `participantKey`, `participantId`.
- `meetingSpeakerService` : `createSpeaker`, `updateSpeaker`, `assignParticipant`, `listSpeakers`; toutes les requêtes sont scopées par `companyId` + `meetingId`.
- Aucune reconnaissance vocale ou faciale : socle prêt pour la diarisation Phase 2.

### Préparation transcription

- `MeetingTranscript` : ajout de `recordingId`, `speakerMapping`, `processingMetadata`.
- Flux cible : `Audio` → `Transcription` → `Segments` → `Speaker Assignment`.
- Nouveaux événements : `meeting.recording.ready`, `meeting.transcription.started`, `meeting.transcription.completed`, `meeting.transcription.failed`.
- Jobs : `TRANSCRIPTION` et `SPEAKER_ANALYSIS` (sans exécution IA réelle).

## Phase 2.0 — Audio Capture, Recording Infrastructure & STT Foundation

### Architecture Audio

```mermaid
flowchart LR
  M[App Expo<br/>frontend/features/meetingAudio] -->|AES-256-GCM local| T[Fichier temporaire chiffré]
  T -->|URL signée PUT| S[(R2 / S3 privé)]
  S -->|complete upload| R[MeetingRecording uploaded]
  R --> O[Outbox meeting.recording.ready]
  R --> J[MeetingJob TRANSCRIPTION]
  J --> W[meetingJobWorker]
  W --> G[aiCostGuardService]
  G --> STT[speechToTextProviderService]
  STT --> P[OpenAI Whisper / Google STT / Deepgram]
  STT --> TR[MeetingTranscript + segments]
  TR --> SP[speakerAnalysisService]
  SP --> E[Outbox transcription.completed + speaker.detected]
  TR --> L[MeetingAIRequestLog + MeetingAIMetrics + MeetingAnalytics]
```

### Recording API

| Méthode | Route | Permission | Effet |
|---|---|---|---|
| `POST` | `/meetings/:meetingId/recordings/start` | `meetings:manage` | Crée `MeetingRecording` (`pending`), outbox `meeting.recording.started`, audit |
| `POST` | `/meetings/:meetingId/recordings/upload-url` | `meetings:manage` | Valide format/limites, retourne `{ uploadUrl, recordingId, expiresAt }` (URL PUT signée, 900 s par défaut), passe en `uploading`, audit |
| `POST` | `/meetings/:meetingId/recordings/:recordingId/complete` | `meetings:manage` | Vérifie le fichier stocké, passe en `uploaded`, crée les outbox `meeting.recording.uploaded` et `meeting.recording.ready`, enfile un job `TRANSCRIPTION`, audit |
| `GET` | `/meetings/:meetingId/recordings` | `meetings:read` | Liste les enregistrements non supprimés (métadonnées, statut, durée, taille) |
| `DELETE` | `/meetings/:meetingId/recordings/:recordingId` | `meetings:manage` | Marque `deleted`, planifie le nettoyage stockage (`storageCleanupStatus: pending`), audit |

Toutes les routes sont scopées par le `companyId` de la séance et passent par `resolveCompanyAccess`. Aucune route n'appelle directement un provider de stockage ou STT.

### Flux Recording et Storage

1. `startRecording` crée l'enregistrement (`pending`, provider `STORAGE_PROVIDER` ou `local`, MIME `audio/mp4`).
2. `createUploadUrl` valide l'extension/MIME (`m4a`, `aac`, `wav`, `mp3`), la taille (`MEETING_MAX_AUDIO_SIZE_BYTES`, 200 Mo par défaut) et la durée (`MEETING_MAX_AUDIO_DURATION_SEC`, 4 h par défaut), puis génère une URL PUT signée avec clé `recordings/<companyId>/<meetingId>/<recordingId>.<ext>`.
3. `completeRecordingUpload` vérifie l'existence de l'objet (`exists`), récupère la taille si besoin (`getMetadata`), revalide les limites et passe en `uploaded`.
4. `deleteRecording` marque `deleted` et alimente le pipeline `storageCleanupService` / `retentionWorker`.

Providers réels :

- `s3StorageProvider.js` : AWS S3, Signature V4, bucket privé, URLs présignées PUT/GET, chiffrement serveur `AES256`.
- `r2StorageProvider.js` : Cloudflare R2 (API compatible S3), endpoint `https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com`, région `auto`, pas de header SSE (chiffrement au repos R2).
- `s3CompatibleClient.js` : signature V4, upload, delete, exists, metadata, download, signed URL ; aucun SDK externe.
- `localStorageProvider.js` : provider local de développement (URLs signées HMAC, `download`).
- `storageService.downloadFile()` permet au worker de récupérer l'audio pour la transcription.

### Mobile Audio Capture (`frontend/features/meetingAudio/`)

| Fichier | Rôle |
|---|---|
| `permissions.js` | `requestMicrophonePermission`, `getMicrophonePermission`, message d'aide |
| `recorderService.js` | Contrôleur d'enregistrement : `startRecording`, `pauseRecording`, `resumeRecording`, `stopRecording`, `handleInterruption`, `handleLowBattery`, `handleAppBackground` ; états `idle/requesting/recording/paused/stopped/error` |
| `audioUploadService.js` | Chiffrement AES-256-GCM local (`encryptRecordingFile`, `decryptRecordingFile`), `uploadWithRetry`, `uploadRecording` (upload-url → PUT → complete), `clearTemporaryFiles` |
| `hooks/useMeetingRecorder.js` | Hook React (état, actions, arrêt propre au démontage) |
| `index.js` | Exports publics |

- Permission refusée → erreur `MICROPHONE_PERMISSION_DENIED` sans démarrer le recorder.
- Appel entrant / interruption → pause automatique puis reprise à `interruption_end` si l'utilisateur n'avait pas mis en pause manuellement.
- Batterie faible (`level <= 0.1`) → arrêt automatique `low_battery`.
- Arrière-plan → mode audio configuré (`allowsRecording`, `playsInSilentMode`, `shouldPlayInBackground`) et événement `app_background` ; plugin `expo-audio` configuré dans `frontend/app.json` (`microphonePermission`, `enableBackgroundRecording: true`).
- Réseau interrompu → retry exponentiel (3 tentatives par défaut) ; le fichier chiffré temporaire est conservé en cas d'échec (`error.pendingUpload`) et supprimé après succès.
- Flux local : `Device → fichier temporaire chiffré AES-256-GCM → déchiffrement temporaire → upload signé → Cloud Storage`.

### Flux Transcription

1. `complete` enfile un job `TRANSCRIPTION` (`jobKey: transcription:<recordingId>`, `maxAttempts: 3`).
2. `meetingJobWorker.defaultMeetingJobHandler` route les jobs `TRANSCRIPTION` valides vers `transcriptionService.processTranscriptionJob` ; les jobs sans payload valide conservent `AI_EXECUTION_DISABLED` (compatibilité).
3. `transcriptionService` : validation des IDs, chargement `MeetingRecording` scopé entreprise/réunion (statuts `uploaded`, `processing`, `failed`), résolution config STT, `aiCostGuardService.blockExpensiveOperation` avant tout appel STT, création/réinitialisation du transcript, outbox `meeting.transcription.started`, téléchargement audio (`options.audioBuffer`, `options.downloadAudio` ou `storageService.downloadFile`), appel `speechToTextProviderService.transcribe`.
4. Succès : `speakerAnalysisService.detectSpeakers` + `mapParticipants` + `assignSegments`, mise à jour transactionnelle `MeetingTranscript` (`completed`, `provider`, `duration`, `processingTime`, `segments`, `speakerMapping`, `processingMetadata`) et `MeetingRecording` (`completed`), outbox `meeting.transcription.completed` (+ `meeting.speaker.detected` si locuteurs), puis `MeetingAIRequestLog`, `MeetingAIMetrics`, `MeetingAnalytics`.
5. Échec provider/STT : `failTranscript`, erreur sur l'enregistrement, outbox `meeting.transcription.failed`, log `failed`, métrique en échec, puis rethrow pour retry du job (`retrying` → `failed`).
6. Coût bloqué : log `blocked`, métrique en échec, outbox `meeting.transcription.failed`, aucun appel STT.

### Architecture STT

```text
backend/services/transcription/
  transcriptionService.js
  speechToTextProviderService.js
  providers/
    providerUtils.js
    openaiWhisperProvider.js
    googleSTTProvider.js
    deepgramProvider.js
    index.js
```

- Interface commune : `transcribe()`, `getStatus()`, `cancel()`, `buildRequest()`, `parseResponse()`, `isConfigured()`.
- `speechToTextProviderService` : `resolveSTTConfig`, `buildProviderChain`, `transcribe`, `getStatus`, `cancel`, `listSTTProviders`.
- Configuration : `STT_PROVIDER` (`openai`, `google`, `deepgram`), `STT_MODEL`, `STT_LANGUAGE`, `STT_FALLBACK_PROVIDER`, `STT_FALLBACK_MODEL`.
- Clés : `OPENAI_API_KEY`, `GOOGLE_STT_API_KEY`/`GOOGLE_API_KEY`, `DEEPGRAM_API_KEY`.
- Chaîne primaire + fallback ; si tous échouent : `STT_PROVIDER_UNAVAILABLE` (503) avec détail des échecs.
- Réseau désactivé par défaut : sans exécuteur injecté, il faut `STT_NETWORK_ENABLED=true` (sinon `STT_PROVIDER_DISABLED` / `STT_PROVIDER_NOT_CONFIGURED`).
- Aucune route n'appelle un provider STT directement.

### Contrôle des coûts

- Avant STT : `aiCostGuardService.blockExpensiveOperation({ operation: 'transcription', provider, model, durationSec, plan })` vérifie durée, minutes de transcription, quota entreprise, plafond de coût, rate limits et limite fournisseur.
- Tarifs audio ajoutés : `google` 0,016 USD/min, `deepgram` 0,0059 USD/min (nova-2), OpenAI Whisper 0,006 USD/min.
- Après STT : `MeetingAIRequestLog` (statut `success`/`failed`/`blocked`, coût, durée), `MeetingAIMetrics` (compteurs transcription, coût, succès/échec), `MeetingAnalytics` (minutes IA, coût, latence).

## Fichiers Phase 1, 1.5, 1.6, 1.7, 1.8 et 2.0

Voir [DATABASE.md](./DATABASE.md), [EVENTS.md](./EVENTS.md), [AI_PROVIDER.md](./AI_PROVIDER.md), [SECURITY.md](./SECURITY.md), [ROADMAP.md](./ROADMAP.md).

## Phase 3 — GoOn AI Experience & Business Brain (livrée)

### Avant / après

```mermaid
flowchart LR
  subgraph AVANT[Avant Phase 3]
    A1[Meeting Intelligence] --> A2[Écrans réunion dédiés]
    A3[MeetingMemory] --> A4[Mémoire par réunion]
    A5[API /meetings et /ai existantes]
  end
  subgraph APRES[Après Phase 3]
    B1[aiHomeService] --> B2[AI Home + widgets]
    B3[dailyBriefService] --> B4[Briefing quotidien + historique]
    B5[businessBrainService] --> B6[Business Brain + sources]
    B7[conversationalSearchService] --> B8[Recherche langage naturel]
    B9[enterpriseSearchService] --> B10[Recherche globale filtrée]
    B11[preMeetingAssistantService] --> B12[Préparer ma réunion]
    B13[postMeetingAssistantService] --> B14[Suivi + validation obligatoire]
    B15[realTimeCoachService] --> B16[Coach temps réel avec consentement]
    B17[enterpriseMemoryService] --> B18[Mémoire personnelle/équipe/entreprise/client]
    B19[smartAutomationService] --> B20[Automatisations approuvées]
    B21[executiveAnalyticsService] --> B22[Dashboards exécutifs]
  end
  A1 -.réutilisé.-> B11
  A1 -.réutilisé.-> B13
  A1 -.réutilisé.-> B21
  A3 -.étendu.-> B17
  A3 -.réutilisé.-> B5
  B1 & B3 & B5 & B7 & B9 & B11 & B13 & B15 & B17 & B19 & B21 & B22 --> C[Event Outbox + RBAC + Audit + Privacy + Feature Flags]
```

### Architecture cible

- Tous les nouveaux services sont sous `backend/services/` et partagent `aiExperience/experienceCore.js` (constantes, modèles résolus, requêtes lean, dates, privacy, sérialisation mémoire) et `aiExperience/routeHelpers.js` (contexte route, permissions, flags, audit, réponses d'erreur).
- Routes montées sur `/ai` et `/v1/ai` via `backend/routes/aiExperienceRoutes.js`, après les routes `/ai` existantes ; aucune route `/meetings` n'est modifiée.
- `MeetingIntelligence`, `MeetingMemory`, `BusinessTask`, `Customer`, `BusinessDocument`, `Appointment`, `Notification`, `MeetingSession`, `AIConversation`/`AIMessage`, `eventOutboxService`, `meetingTransactionService`, `privacy*`, `aiIntelligenceService` et `aiCostGuardService` sont réutilisés sans duplication.
- Le worker `aiExperienceWorker` balaye les briefings du matin et les automatisations approuvées ; il est enregistré dans `server.js` avant `meetingWorkerManager.startWorkers({ autoRegisterDefaults: true })` afin de préserver les 3 workers par défaut existants.
- Les enrichissements IA externes sont optionnels (`useAi === true`) et passent par le fournisseur IA et le garde de coûts existants. Sans IA, les réponses sont déterministes et affichent une divulgation.
- Aucune écriture externe (email, SMS, CRM) n'est effectuée automatiquement : les brouillons et propositions restent `requiresValidation: true`.
- Frontend Expo : composants partagés `AIExperienceUI` + `MeetingIntelligenceUI`, écrans `AIHomeScreen`, `TodayBriefScreen`, `MeetingAssistantScreen`, `BusinessBrainScreen`, `AISearchScreen`, `AITasksScreen`, `AIFollowUpScreen`, `AINotificationsScreen`, `AIMemoryScreen`, `ExecutiveDashboardScreen`. Rafraîchissement au focus, mode hors ligne via le cache GET existant et reprise après interruption.

Voir [USER_GUIDE.md](./USER_GUIDE.md) pour les parcours et diagrammes UX.

## Phase 4 — AI Action Layer & Intelligent Automation (livrée)

### Avant / après

| Domaine | Avant Phase 4 | Après Phase 4 |
| --- | --- | --- |
| Suggestions IA | Informations, résumés, tâches proposées sans exécution métier unifiée | `AIAgentAction` : planification, validation humaine, exécution, historique et rollback |
| Automatisation | `AIAutomationRule` / `AIAutomationRun` et `smartAutomationService` (briefs, suivis) |Réutilisation de l'existant + `AIWorkflow`, `AIWorkflowRun` et `AIWorkflowEngine` (SI événement ALORS proposer action) |
| Communication | Infrastructure email/SMS/notification existante | Assistants email, SMS, notification et rappels internes avec consentement et validation obligatoire |
| CRM | Mise à jour via services métier | `crmAssistantService` : suggestion par défaut, mode automatique uniquement avec accord explicite propriétaire + réglage entreprise |
| Exécution | Workers existants (`aiExperience`, outbox, meetings) | Worker `aiAction` : sweep des actions approuvées, retry, timeout, rollback, monitoring, Event Outbox |
| Traçabilité | Audit et outbox par domaine | Audit `ai_action.*`, `ai_workflow.*`, `ai_*`, outbox `ai.action.*`, analytics dédiées |

Aucune fonctionnalité existante n'a été supprimée. `AIActionProposal` et `aiActionProposalService` (flux historique) restent intacts.

### Architecture cible

```
Réunion / Client / Facture / Événement / Manuel
        │
        ▼
actionPlannerService ──► AIAgentAction (waiting_approval, confiance, payload normalisé, idempotencyKey)
        │                         │
        │                         ├── Approval Center (approve / modify / reject / postpone / cancel)
        │                         ▼
        │                 actionApprovalService (revalidation du payload)
        │                         │
        ▼                         ▼
AIWorkflowEngine        aiActionWorker (tick + runApprovedActionSweep)
(événements → runs)               │
                                  ├── actionExecutionService (claim, execute, retry, timeout)
                                  │      ├── email/SMS (transports, consentement SMS)
                                  │      ├── task / reminder / notification / appointment
                                  │      ├── CRM (update_crm) / document / préparation réunion
                                  │      └── audit + Event Outbox (ai.action.*)
                                  └── actionHistoryService / actionRollbackService
                                         ├── analytics (proposées, acceptées, refusées, temps, coûts)
                                         └── rollback interne ou compensation externe tracée
```

### Flux d'une action

1. **Détection** : `planMeetingActions` transforme les actions/décisions d'une réunion en suggestions ; les assistants email/SMS/CRM/document/calendrier et les workflows produisent aussi des suggestions.
2. **Planification** : `actionPlannerService` normalise et valide chaque payload, calcule une empreinte d'idempotence et crée une `AIAgentAction` en `waiting_approval`. Seul un mode automatique explicitement autorisé (CRM) peut créer une action `approved`.
3. **Validation** : le centre de validation permet approuver, modifier, refuser, reporter ou annuler. Toute modification revalide le payload via le planner.
4. **Exécution** : `aiActionWorker` appelle `runApprovedActionSweep` (récupération des timeouts, exécution des actions approuvées et des échecs rejouables arrivés à échéance). `executeAction` réclame l'action de façon atomique, exécute le handler, journalise et émet les événements outbox.
5. **Rollback** : `actionRollbackService` annule les effets internes (tâche/rappel/notification/rendez-vous annulé, document archivé, CRM restauré ou contact supprimé). Pour un email/SMS déjà remis au fournisseur, un rollback logique est tracé (compensation, note d'irréversibilité).
6. **Observation** : `actionHistoryService` expose l'historique, la timeline et les analytics (actions proposées, acceptées, refusées, temps estimé gagné, erreurs, coût IA).

### Worker et outbox

- `backend/workers/aiActionWorker.js` : enregistré dans `server.js` avant `meetingWorkerManager.startWorkers({ autoRegisterDefaults: true })`.
- Variables : `AI_ACTION_WORKER_ENABLED`, `AI_ACTION_WORKER_INTERVAL_MS` (défaut 30 s), `AI_ACTION_WORKER_LIMIT`, `AI_ACTION_TIMEOUT_MS`.
- Chaque tick traite les actions en attente, les retries arrivés à échéance et les timeouts, puis crée des événements outbox `ai.action.completed` / `ai.action.failed`.
- `registerAIWorkflowEventListeners()` abonne `AIWorkflowEngine` aux événements déclencheurs (`meeting.completed`, `customer.created`, `invoice.pending`, `appointment.created`, etc.).

### Limites connues

- Un email/SMS déjà remis au fournisseur ne peut pas toujours être supprimé physiquement : le rollback est alors logique, tracé et audité.
- Le temps économisé est une estimation par type d'action (`ACTION_TIME_SAVED_MINUTES`), pas une mesure chronométrée.
- Les workflows créent uniquement des propositions d'actions (validation humaine obligatoire) ; ils ne contournent jamais le centre de validation.
- Le mode CRM automatique exige le rôle propriétaire, l'accord explicite entreprise et le feature flag `aiCrmAutopilot`.

## Phase 5 — GoOn Autonomous Business AI Platform

### Vue d'ensemble

Phase 5 ajoute une couche d'autonomie contrôlée au-dessus des phases 1–4 :
- **Memory Graph 2.0** (`backend/models/BusinessMemoryNode.js`, `BusinessMemoryRelation.js`, `MemoryEmbedding.js`, `MemoryAccessPolicy.js`) : graphe `Client → Réunion → Décision → Tâche → Document → Action → Résultat`, niveaux `short_term`, `long_term`, `strategic`, `operational`, `client`, politiques d'accès, chiffrement au repos des contenus sensibles, isolation multi-entreprise.
- **Services mémoire** : `businessMemoryGraphService`, `memoryRetrievalService` (hybride lexical + sémantique, politiques d'accès), `memoryLearningService` (apprentissage réunion/action/client, consolidation), `memoryQualityService` (qualité, doublons, nœuds faibles/obsolètes, purge).
- **RAG d'entreprise** (`KnowledgeDocument`, `KnowledgeChunk`, `KnowledgeEmbedding`) : `embeddingService` (cache local déterministe 64 dimensions en repli, fournisseur distant optionnel), `knowledgeIndexService` (découpage, indexation idempotente), `vectorSearchService` (hybride + repli mots-clés), `ragAnswerService` (sources, citations, confiance, recommandations, scan sécurité, garde-fou coûts, comptage analytics).
- **Copilot exécutif** : `executiveCopilotService` réutilise `executiveAnalyticsService`, `businessBrainService`, `actionHistoryService`, le graphe mémoire et construit le **Daily CEO Brief** (revenus, clients importants, problèmes, opportunités, actions urgentes, risques).
- **Workflows 2.0** : `workflowConditionEngine` (conditions et anomalies métier), `workflowExecutionPolicy` (workflow approuvé/actif, permission + consentement pour actions externes, jamais d'exécution externe automatique), `workflowScheduler` (temps/intervalle/quotidien/hebdomadaire, conditions, idempotence), `aiWorkflowSchedulerWorker`.
- **Qualité & apprentissage** (`AIQualityScore`, `AIFeedback`) : `aiEvaluationService` (précision résumés, qualité actions, erreurs, refus, corrections humaines, score global/grade), `aiLearningService` (signaux de feedback, préférences mémoire, insights).
- **AI Security Gateway** : `aiSecurityService` (injection de prompt, extraction sensible, fuite de données, secrets en sortie, usage anormal, politique d'exécution).
- **Business analytics & ROI** (`AIUsageAnalytics`, `BusinessInsight`) : `aiBusinessAnalyticsService` (temps gagné, actions IA, coûts, ROI, adoption, insights persistés).
- **Routes** : `backend/routes/aiBusinessRoutes.js` monté sur `/ai` et `/v1/ai` après `aiActionRoutes`. **Worker** : `aiWorkflowSchedulerWorker` enregistré avant `meetingWorkerManager.startWorkers({ autoRegisterDefaults: true })`.
- **Frontend** : `AIBusinessBrainScreen`, `EnterpriseSearchScreen`, `ExecutiveCopilotScreen`, `MemoryGraphScreen`, `AIAnalyticsScreen`, `WorkflowAutomationScreen` réutilisant `AIExperienceUI`.

### Flux clés

1. **Recherche RAG** : question → scan entrée → garde-fou coût → recherche hybride (repli mots-clés) → réponse sourcée/citée → scan sortie/redaction → audit, événement outbox, analytics.
2. **Mémoire** : création nœud/relation → chiffrement si sensible/politique → politiques d'accès → récupération filtrée → qualité/apprentissage.
3. **Copilot** : agrégation factures/clients/tâches/actions/mémoire → sections du brief → recommandations → audit/outbox/analytics.
4. **Workflows** : planification → échéance → politique d'exécution → moteur Phase 4 (actions en attente de validation) → idempotence → outbox. Aucune exécution externe automatique.
5. **Qualité** : feedback → apprentissage (nœud préférence) → évaluation → score/grade persisté.

### Limites connues

- Sans fournisseur d'embeddings/LLM configuré, la recherche utilise les embeddings locaux et une réponse extractive locale.
- Le ROI et le temps gagné sont des estimations indicatives (taux horaire configurable).
- Les actions externes restent bloquées par défaut (permission entreprise + consentement + validation humaine).
