# GoOn AI Meeting Assistant — Feuille de route

## Fait

### Phase 1 — Socle
- Modèles : `MeetingSession`, `MeetingParticipant`, `MeetingConsent`, `MeetingUsage`, `MeetingSettings`.
- RBAC : `meetings:read`, `meetings:manage`, `meetings:memory:manage`, `meetings:settings:manage` (rôle manager, version 19).
- API : agenda du jour, séances (CRUD + cycle de vie), consentement, réglages, brief client v1.
- Audit, quotas de minutes mensuelles, tests.

### Phase 1.5 — Renforcement enterprise
- Couche fournisseurs IA (`backend/services/ai/aiProviderService.js` + `providers/`) : OpenAI, Gemini, Claude, DeepSeek, local ; configuration `provider`, `model`, `fallbackProvider`, `fallbackModel`, `temperature`, `maxTokens`, `language` ; fallback et erreurs typées ; exécution réseau désactivée.
- Feature flags `MeetingFeatureFlag` + API `GET/PATCH /meetings/features` (global, entreprise, utilisateur, bêta).
- Bus d'événements `eventBusService` + persistance `MeetingEvent` + transports branchables.
- Jobs `MeetingJob` + `meetingJobService` (file, retries exponentiels, logs, durée, erreurs).
- Mémoire `MeetingMemory` + `meetingMemoryService` (socle RAG/embeddings).
- Fichiers `MeetingFile` (S3/R2/GCS/Cloudinary/local).
- Analytics `MeetingAnalytics` + `meetingAnalyticsService` + plans Free/Pro/Business/Enterprise.
- Statuts de séance étendus sans casser les existants.
- Tests et documentation.

### Phase 1.6 — Production hardening
- Event Outbox (`MeetingEventOutbox`, `eventOutboxService`) : création transactionnelle, worker, retries, dead letter, retry manuel.
- Chiffrement AES-256-GCM versionné (`config/encryption.js`, `encryptionService`) : rotation de clés, intégration mémoire et segments.
- Socle transcription (`MeetingTranscript`, `meetingTranscriptService`) : création, ajout de segments, finalisation, échec.
- Contrôle des coûts IA (`aiCostGuardService`) : durée maximale, minutes de transcription, tokens, quota par plan, plafond de coût, limite fournisseur, rate limit utilisateur/entreprise.
- Journalisation (`MeetingAIRequestLog`, `aiRequestLogService`) et métriques (`MeetingAIMetrics`, `meetingMetricsService`) avec rendu Prometheus prêt pour Grafana/Datadog.
- Durcissement sécurité : validation, séparation multi-tenant, audit, protection injection de prompt.

### Phase 1.7 — Final production bridge
- Migration complète des routes vers l'Event Outbox : `meeting.created`, `started`, `paused`, `resumed`, `completed`, `cancelled`, `settings.updated`, `feature.updated`.
- Outbox : `lockEvent`, `publishEvent`, `moveToDeadLetter`, `createEvent({ session })`, verrouillage et reprise des verrous expirés.
- Worker Engine : `workerManager.js`, `eventOutboxWorker.js`, `meetingJobWorker.js`, `retentionWorker.js`, `workerRuntime.js`.
- Santé des workers persistée dans `MeetingWorkerHealth` + endpoint `GET /health/workers`.
- Meeting Recording Foundation : `MeetingRecording` + `meetingRecordingService` (S3/R2/GCS/local préparés, cycle de vie complet).
- Rétention automatique : `retentionService` (recherche, suppression, anonymisation, rapport, politique MeetingSettings) + `retentionWorker`.
- Endpoint sécurisé `GET /v1/meetings/metrics` (JSON + Prometheus).

### Phase 1.8 — Transaction Integrity & Storage Readiness
- Transactions MongoDB + Outbox : `meetingTransactionService` (`withMeetingTransaction`, `executeMeetingAction`) appliqué à create/start/pause/resume/stop/cancel, settings et features ; audit après commit.
- Architecture Storage Provider : `storage/storageService.js` + providers `local` (fonctionnel), `s3`, `r2`, `gcs` (stubs prêts), configuration `STORAGE_PROVIDER`, `AWS_BUCKET`, `R2_BUCKET`, `GCS_BUCKET`.
- Storage Cleanup Pipeline : `storageCleanupService` (`queueFileDeletion`, `deleteExpiredFiles`, `processPendingDeletion`), statut `MeetingRecording.storageCleanupStatus`, retry exponentiel, intégration `retentionWorker`.
- Meeting Speaker Foundation : `MeetingSpeaker` + `meetingSpeakerService` (`createSpeaker`, `updateSpeaker`, `assignParticipant`, `listSpeakers`).
- Préparation transcription : `MeetingTranscript.recordingId`, `speakerMapping`, `processingMetadata` ; événements `meeting.recording.ready`, `meeting.transcription.started`, `meeting.transcription.completed`, `meeting.transcription.failed` ; job `SPEAKER_ANALYSIS`.

### Phase 2.0 — Audio Capture, Recording Infrastructure & STT Foundation (faite)
- Recording API : `start`, `upload-url`, `complete`, `GET recordings`, `DELETE recording` avec RBAC, audit, isolation entreprise et outbox transactionnel.
- Storage réel : providers S3 et R2 (Signature V4, URLs présignées PUT/GET, buckets privés, SSE S3, download), provider local conservé.
- Sécurité audio : formats `m4a/aac/wav/mp3`, validation MIME/extension, limites taille (200 Mo) et durée (4 h), chiffrement local AES-256-GCM avant upload.
- Mobile Expo : `frontend/features/meetingAudio/` (`permissions`, `recorderService`, `audioUploadService`, `hooks/useMeetingRecorder`) ; gestion permission refusée, appel entrant, arrière-plan, batterie faible, réseau interrompu.
- Transcription : job `TRANSCRIPTION` exécuté par `meetingJobWorker`, `transcriptionService`, `speechToTextProviderService` + providers OpenAI Whisper, Google Speech, Deepgram (fallback, réseau désactivé par défaut).
- Transcript pipeline : `recordingId`, `provider`, `duration`, `processingTime`, segments, `speakerMapping`, `processingMetadata` ; événements `started/completed/failed`.
- Diarisation foundation : `speakerAnalysisService` (`detectSpeakers`, `assignSegments`, `mapParticipants`), sans biométrie.
- Cost control : `aiCostGuardService` avant STT, `MeetingAIRequestLog`, `MeetingAIMetrics`, `MeetingAnalytics` après.
- 7 événements outbox : `meeting.recording.started`, `meeting.recording.uploaded`, `meeting.recording.ready`, `meeting.transcription.started`, `meeting.transcription.completed`, `meeting.transcription.failed`, `meeting.speaker.detected`.
- Tests : `backend/tests/meeting-ai-phase20.test.js` (59 tests ciblés avec Phase 1.8) ; suite backend complète 1055 tests, 0 échec.

### Phase 2.5 — Meeting Intelligence Engine (faite)
- Pipeline complet : preprocessing, understanding, 7 résumés, actions, décisions, risques, opportunités, suivis, CRM, mémoire, coach, analytics.
- 2 nouveaux modèles : `MeetingIntelligence` (agrégat unique par entreprise/réunion), `MeetingCRMInteraction` (journal CRM idempotent).
- 8 jobs : `SUMMARY_GENERATION`, `ACTION_EXTRACTION`, `DECISION_EXTRACTION`, `RISK_ANALYSIS`, `OPPORTUNITY_ANALYSIS`, `CRM_UPDATE`, `MEMORY_UPDATE`, `MEETING_COACH`, chaînés par le worker existant, clés `intel:<stage>:<meetingId>`.
- 8 événements Outbox : `meeting.summary.ready`, `meeting.actions.generated`, `meeting.decisions.generated`, `meeting.risks.detected`, `meeting.opportunities.detected`, `meeting.crm.updated`, `meeting.memory.updated`, `meeting.coach.ready`.
- API lecture : intelligence, résumés, actions, décisions, risques, opportunités, suivis, coach, analytics, mémoire, timeline ; écritures contrôlées : lancement manuel, application/refus CRM.
- Frontend : 8 écrans (`MeetingSummary`, `MeetingActions`, `MeetingDecisions`, `MeetingCoach`, `MeetingAnalytics`, `MeetingMemory`, `MeetingTimeline`, `MeetingFollowUp`) + helper UI partagé et fonctions API.
- IA : tous les appels passent par `aiCostGuardService`, `aiProviderService`, `MeetingAIRequestLog`, `MeetingAIMetrics`, `MeetingAnalytics` ; fallback déterministe si indisponible ou bloqué.
- Tests : `backend/tests/meeting-ai-phase25.test.js` (27 tests) + suite complète 1082 tests, 1071 pass, 11 skipped, 0 échec.

## Phase 2.5 — Travaux initiaux (archivés)

> Cette section historique listait les travaux préparatoires ; ils sont livrés ci-dessus.

### Ordre de travail suggéré
1. **Résumé IA final** : job `SUMMARY_GENERATION` à partir du transcript, `aiCostGuardService` avant appel, sortie structurée validée, publication `meeting.summary.ready`.
2. **Extraction de tâches et décisions** : job `TASK_EXTRACTION` / `AI_ANALYSIS`, création des entités métier, publication `meeting.tasks.generated`.
3. **Mémoire intelligente** : job `MEMORY_UPDATE`, alimentation `MeetingMemory` (déduplication par `contentHash`, chiffrement optionnel), publication `meeting.memory.updated`.
4. **Coach IA** : suggestions en réunion à partir des événements et du transcript, feature flag `meetingCoach`.
5. **Activation IA** : implémenter l'exécution réelle des providers de résumé/analyse avec timeout, clés serveur, validation de sortie et journalisation `MeetingAIRequestLog` / `MeetingAIMetrics`.
6. **Feature flags** : brancher `aiSummary`, `memory`, `smartBrief`, `liveTranscription` sur les routes et écrans.
7. **Monitoring** : exposer un endpoint protégé Prometheus et configurer Grafana/Datadog.
8. **Nettoyage RGPD** : suppression entreprise/client/séance avec purge des collections et des objets S3/R2.

### Recommandations
- Démarrer avec un seul fournisseur STT en production, mesurer coût/latence, garder l'abstraction et le fallback.
- Activer `STT_NETWORK_ENABLED=true` uniquement après configuration des clés et validation DPA/opt-out d'entraînement.
- Tester les jobs avec des pannes simulées et vérifier les retries.
- Ne jamais journaliser le contenu des transcriptions.
- Prévoir la suppression RGPD (séance, client, compte) avec purge S3/R2.

### Risques restants Phase 2.0 / 2.5
- Contraintes d'arrière-plan iOS/Android et batterie.
- Qualité STT en environnement bruyant / multi-langues.
- Coûts IA par réunion (quotas nécessaires).
- Consentement et revue App Store/Play Store.
- Latence des pipelines et saturation des workers.
- Déploiement Render à redéployer manuellement pour activer le code Phase 2.0.

### Phase 3 — GoOn AI Experience & Business Brain (faite)
- AI Home et widgets configurables ; briefing quotidien persistant avec historique ; Business Brain avec recherche sémantique optionnelle et repli mots-clés.
- Recherche conversationnelle et recherche globale multi-sources avec filtres date/utilisateur/client/entreprise/projet/priorité.
- Assistant pré-réunion (« Préparer ma réunion »), assistant post-réunion avec brouillons email/SMS, rappels, checklist et proposition CRM, toujours sous validation utilisateur.
- Coach temps réel conditionné au consentement et étiqueté comme recommandation IA ; mémoire d'entreprise à 4 niveaux avec chiffrement des mémoires sensibles.
- Automatisations intelligentes désactivées par défaut, activées par approbation utilisateur ou configuration explicite d'entreprise.
- Analytics exécutifs (utilisateur/équipe/entreprise) avec explications et limites ; 4 nouveaux modèles, 11 services, 27 endpoints, 22 tests.
- Frontend Expo : 10 écrans/entrées de navigation, helper UI partagé, synchronisation au focus et cache hors ligne GET.
- Suite backend : 1123 tests, 1112 pass, 11 skipped, 0 échec.

## Phases suivantes
- **Phase 4** : enrichissement temps réel avancé, exécuteurs d'automatisation externes contrôlés, personnalisation et expansion enterprise.
- **Phase 5** : Enterprise (modèles locaux, souveraineté, multi-région).

## Phase 4 — AI Action Layer & Intelligent Automation (faite)

- [x] Action Engine : planification, validation, exécution, historique, rollback
- [x] Modèles `AIAgentAction`, `AIWorkflow`, `AIWorkflowRun`, `AIActionSetting`
- [x] Centre de validation et API complète (planifier, approuver, modifier, refuser, reporter, annuler, exécuter, rollback)
- [x] Assistants email, SMS/notifications, calendrier, CRM autopilot, documents
- [x] `AIWorkflowEngine` événementiel (réunion terminée, client créé, facture en attente) avec runs idempotents
- [x] Worker `aiAction` (retry, timeout, rollback, monitoring, outbox)
- [x] RBAC v22, feature flags, audit/outbox, Privacy Layer
- [x] Écrans mobiles : Pending Actions, Approval Center, Action History, Automation Rules, Workflow Builder, Communication Drafts
- [x] Analytics actions (proposées, acceptées, refusées, temps estimé gagné, erreurs, coût IA)
- [x] Tests Phase 4 et suite existante verte

### Risques restants Phase 4

- Le rollback d'un email/SMS déjà remis au fournisseur reste logique (compensation tracée) selon les capacités du fournisseur.
- Les transports par défaut réutilisent l'infrastructure existante ; les tests valident les contrats via transports injectés.
- Le temps économisé est estimé par type d'action et les coûts IA dépendent des métadonnées fournies.
- Les workflows sont volontairement limités à des propositions d'actions (pas d'exécution automatique).

### Recommandations Phase 5

1. **Exécution planifiée avancée** : calendrier de déclenchement (cron/fuseaux) et file de jobs distribuée pour les actions différées et les workflows multi-étapes.
2. **Connecteurs externes réels** : CRM, calendriers, signatures/devis avec compensation fournisseur (annulation d'envoi, synchronisation bidirectionnelle) et idempotence côté fournisseur.
3. **Apprentissage des préférences** : taux d'acceptation par type d'action et suggestion de règles d'approbation déléguée par entreprise, avec garde-fous et audit.
4. **Observabilité IA** : tableau de bord coût/latence/qualité par action, alertes sur taux d'échec et dérives de consentement.
5. **Conformité avancée** : politiques de rétention par action, export/effacement des historiques, gestion fine des consentements SMS/email par canal et par pays.

## Phase 5 — GoOn Autonomous Business AI Platform (livrée)

- [x] Memory Graph 2.0 (nœuds, relations, embeddings, politiques d'accès, chiffrement, audit, isolation).
- [x] RAG entreprise (indexation, découpage, embeddings locaux/distant, recherche hybride + repli mots-clés, réponses citées, confiance, recommandations, garde-fou coût).
- [x] Copilot exécutif + Daily CEO Brief (revenus, clients importants, problèmes, opportunités, actions urgentes, risques).
- [x] Workflows 2.0 (déclencheurs temps/conditions/anomalies, politique d'exécution, planificateur, worker, idempotence, aucun envoi externe automatique).
- [x] Qualité & apprentissage (feedback, score qualité, corrections, préférences mémoire, insights).
- [x] AI Security Gateway (scan entrée/sortie, injection, fuite, extraction sensible, usage anormal, politique).
- [x] Business analytics & ROI (temps gagné, actions IA, coûts, ROI, adoption, insights).
- [x] 6 écrans Expo (`AIBusinessBrain`, `EnterpriseSearch`, `ExecutiveCopilot`, `MemoryGraph`, `AIAnalytics`, `WorkflowAutomation`).
- [x] Tests `meeting-ai-phase5.test.js` (11 tests) et docs.

### Recommandations Phase 6
1. Brancher un fournisseur d'embeddings/LLM réel avec budget par entreprise et suivi de coûts par requête.
2. Enrichir le graphe mémoire (relations automatiques inter-entités, détection d'obsolescence continue, consolidation planifiée).
3. Ajouter un planificateur distribué avec verrous multi-instances et reprise après incident.
4. Étendre l'évaluation qualité (A/B prompts, jeux de tests de non-régression, agents évaluateurs).
5. Industrialiser la sécurité IA (rate limiting par utilisateur/entreprise, quotas, journalisation SIEM, rotation de clés).
6. Connecteurs métiers externes (CRM, facturation) avec consentement et traçabilité renforcés.
