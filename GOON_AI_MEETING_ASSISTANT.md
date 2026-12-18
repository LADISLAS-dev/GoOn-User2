# GoOn AI Meeting Assistant — Spécification Enterprise

> Version du document : 1.0
> Date : 17 décembre 2026
> Statut : **Conception / spécification**. Aucun code de cette fonctionnalité n'est encore implémenté.
> Audience : produit, design, mobile, backend, IA, sécurité, exploitation, direction commerciale.

Ce document décrit la conception complète de **GoOn AI Meeting Assistant** : un assistant de réunion personnel (avant, pendant, après), intégré nativement dans GoOn.

Règle de lecture : ce qui existe déjà dans GoOn est cité avec son chemin de fichier. Le reste est une **cible** à construire. Les montants financiers sont des **estimations indicatives** : les tarifs des fournisseurs doivent être vérifiés avant tout engagement.

---

## Sommaire

1. [Résumé exécutif](#1-résumé-exécutif)
2. [Vision, principes et périmètre](#2-vision-principes-et-périmètre)
3. [Architecture complète](#3-architecture-complète)
4. [UX/UI détaillée](#4-uxui-détaillée)
5. [Parcours utilisateur](#5-parcours-utilisateur)
6. [Base de données](#6-base-de-données)
7. [APIs](#7-apis)
8. [Diagrammes d'architecture et de flux](#8-diagrammes-darchitecture-et-de-flux)
9. [Structure Frontend](#9-structure-frontend)
10. [Structure Backend](#10-structure-backend)
11. [Plan de développement par phases](#11-plan-de-développement-par-phases)
12. [Estimation des coûts cloud](#12-estimation-des-coûts-cloud)
13. [Estimation des coûts IA](#13-estimation-des-coûts-ia)
14. [Plan de montée en charge](#14-plan-de-montée-en-charge)
15. [Analyse des risques](#15-analyse-des-risques)
16. [Plan de sécurité et conformité](#16-plan-de-sécurité-et-conformité)
17. [Plan de tests](#17-plan-de-tests)
18. [Recommandations d'amélioration](#18-recommandations-damélioration)
19. [Décisions ouvertes](#19-décisions-ouvertes)
20. [Références dépôt](#20-références-dépôt)

---

## 1. Résumé exécutif

**GoOn AI Meeting Assistant** transforme GoOn d'un outil de gestion de rendez-vous en un **assistant de direction personnel**. Il prépare chaque rendez-vous avec le contexte client, écoute la réunion avec le consentement des participants, produit un compte rendu structuré, crée les tâches et relances, enrichit une mémoire relationnelle à long terme et fournit un coaching après coup.

Positionnement : « Chief of Staff IA » pour les propriétaires d'entreprise et les équipes Pro de GoOn (artisans, agences, commerces, prestataires de services, conseil). Ce n'est pas un simple enregistreur vocal.

Différenciateurs :

- **Intégré aux données GoOn** : rendez-vous, clients, messages, devis/factures, tâches, documents et calendrier sont déjà dans la même base. Aucun export n'est nécessaire.
- **Boucle complète** : préparation → assistant en direct → compte rendu → actions → suivi → mémoire → coaching → dashboard.
- **Souveraineté et choix du modèle** : couche d'abstraction pour OpenAI, Gemini, Claude, DeepSeek, modèles locaux (Ollama) et auto-hébergement entreprise.
- **Sécurité par défaut** : consentement explicite, chiffrement, rétention configurable, suppression à la demande, permissions par entreprise héritées du RBAC GoOn.
- **Premium et natif** : expérience mobile soignée, fonctionne écran verrouillé quand l'OS le permet, mode clair/sombre, tablette et web.

Livraison recommandée en 4 vagues : **MVP privé (8–10 semaines)**, **Beta Pro (6–8 semaines)**, **GA commercial (6–8 semaines)**, puis **Enterprise (8–12 semaines)**. Détail en [section 11](#11-plan-de-développement-par-phases).

---

## 2. Vision, principes et périmètre

### 2.1 Principes produit

1. **L'IA propose, l'utilisateur valide.** Aucune action externe (e-mail, SMS, devis, facture, invitation calendrier, nouvelle tâche) n'est envoyée ou exécutée sans validation explicite, sauf règle d'automatisation activée par l'utilisateur et limitée dans le temps.
2. **GoOn reste la source de vérité.** La mémoire de réunion s'ajoute aux collections existantes (`Appointment`, `Customer`, `BusinessTask`, `BusinessDocument`, `Message`, `CalendarLink`) et ne les duplique pas.
3. **Consentement et transparence.** L'enregistrement démarre uniquement après confirmation explicite, avec une bannière visible et un signal sonore. Les participants sont informés. Les lois locales sur l'enregistrement sont rappelées.
4. **Incertitude affichée.** Le coach, les suggestions et les résumés sont marqués comme **estimations IA**. Chaque fait important pointe vers un extrait de transcription.
5. **Offline et dégradation propre.** Une réunion peut être enregistrée hors ligne et traitée plus tard. L'interface distingue « texto prêt », « en cours », « échec » et « en attente de synchronisation ».
6. **Coût maîtrisé.** Quotas par plan, modèles économiques pour le temps réel, modèles avancés pour la synthèse finale.
7. **Multi-tenant.** Chaque objet est scopé par `companyId` et `ownerId`; les droits passent par `resolveCompanyAccess` et les permissions existantes (`backend/services/rbacService.js`).

### 2.2 Ce que GoOn fournit déjà (à réutiliser)

| Brique existante | Fichier / service | Usage Meeting Assistant |
|---|---|---|
| Auth Firebase + middleware | `backend/middleware/authMiddleware.js` | Authentification des API et des WebSockets |
| RBAC entreprise | `backend/services/rbacService.js` | Accès aux réunions, à la mémoire, au dashboard |
| Rendez-vous | `backend/models/Appointment.js` | Rendez-vous du jour, liens réunion |
| Clients | `backend/models/Customer.js` | Fiche client, historique, notes |
| Tâches | `backend/models/BusinessTask.js`, `backend/routes/taskRoutes.js` | Actions issues d'une réunion |
| Documents | `backend/models/BusinessDocument.js` | Documents associés, export du compte rendu |
| Calendrier | `backend/models/CalendarLink.js`, `backend/routes/callRoutes.js`, `teamCallRoutes.js` | Événements et appels |
| Messagerie | `backend/routes/messageRoutes.js`, `models/Message` | Fil de suivi client |
| Notifications | `backend/services/notificationEngine.js`, Expo Push | Rappels intelligents, relances |
| IA existante | `backend/services/aiProviderService.js`, `backend/routes/aiAssistantRoutes.js`, `aiBusinessSuiteRoutes.js`, `aiIntelligenceRoutes.js` | Fournisseur IA, assistant, brouillons |
| Modèles IA | `AIConversation`, `AIMessage`, `AIActionProposal`, `AIUsageLedger`, `AIJob`, `AIEvent` | Conversations, propositions, usage, jobs |
| Médias privés | `backend/services/mediaStorage.js`, `mediaUploadService.js`, S3/SQS, Cloudinary | Stockage audio chiffré |
| Chiffrement | `backend/services/integrationCrypto.js` (AES-256-GCM) | Chiffrement des champs sensibles |
| Audit | `backend/services/auditLogService.js`, `AuditLog` | Traçabilité des accès et suppressions |
| Emails / SMS | `emailTransportService.js`, `services/phoneAuthService.js` (Twilio) | Suivi post-réunion |
| Appels | LiveKit (`services/livekitTokenService.js`) | Capture des appels GoOn en ligne (phase ultérieure) |
| Frontend | `frontend/` (Expo RN), `AppNavigator.js`, `LanguageContext`, `ThemeContext` | Écrans, i18n, thème, navigation |
| Abonnements | `AccountSubscription`, `CompanySubscription`, Stripe | Quotas et paliers Pro |
| Observabilité | `backend/middleware/observability.js` | Logs, métriques, requestId |

### 2.3 Périmètre par version

| Capacité | MVP | Beta | GA | Enterprise |
|---|---|---|---|---|
| Agenda du jour + brief IA pré-réunion | ✅ | ✅ | ✅ | ✅ |
| Enregistrement + consentement + indicateur actif | ✅ | ✅ | ✅ | ✅ |
| Transcription avec locuteurs (cloud) | ✅ | ✅ | ✅ | ✅ |
| Compte rendu structuré (résumé, décisions, actions, questions, opportunités, risques, prochaines étapes) | ✅ | ✅ | ✅ | ✅ |
| Extraction chiffres / dates / échéances + chronologie | ✅ | ✅ | ✅ | ✅ |
| Suggestions temps réel désactivables | ❌ | ✅ | ✅ | ✅ |
| Mémoire client longue durée | ✅ (v1) | ✅ | ✅ | ✅ |
| Suivi (tâches, rappels, e-mail/SMS brouillon) | ✅ | ✅ | ✅ | ✅ |
| Coach IA post-réunion | ❌ | ✅ | ✅ | ✅ |
| Dashboard IA | ❌ | ✅ | ✅ | ✅ |
| Automatisations déclenchées | ❌ | ❌ | ✅ | ✅ |
| Fournisseurs IA multiples + modèle local | OpenAI-compatible | ✅ | ✅ | ✅ (Ollama privé) |
| Mode souverain / auto-hébergé | ❌ | ❌ | ❌ | ✅ |
| Web / tablette complète | Consultation | ✅ | ✅ | ✅ |

### 2.4 Hors périmètre initial

- Traduction simultanée en direct (peut être ajoutée plus tard).
- Génération de code ou agent autonome sans supervision.
- Enregistrement de réunions sans consentement (strictement bloqué).
- Reconnaissance biométrique des voix (identification uniquement par auto-déclaration / participation confirmée).

---

## 3. Architecture complète

### 3.1 Vue d'ensemble

```mermaid
flowchart LR
  subgraph Client["Application GoOn (Expo RN / Web)"]
    UI[Écrans Meeting Assistant]
    REC[Capture micro + consentement]
    WSClient[WS / SSE client]
    QUEUE[File locale hors ligne]
  end

  subgraph Edge["Edge / API"]
    API[API Express]
    WS[Gateway WebSocket]
    AUTH[Firebase Auth + RBAC]
  end

  subgraph Core["Services GoOn"]
    MEET[Meeting Service]
    CONSENT[Consent Service]
    INGEST[Transcript Ingest]
    RTA[Realtime Analyzer]
    POST[Post-Meeting Pipeline]
    MEM[Memory Service]
    FOLLOW[Follow-up / Automation]
    COACH[Coach Service]
    DASH[Dashboard Service]
  end

  subgraph AI["Couche IA abstraite"]
    ORCH[AI Orchestrator]
    LLM[LLM Adapters: OpenAI, Gemini, Claude, DeepSeek, Ollama]
    STT[STT + Diarization Adapters]
    EMB[Embeddings / Retrieval]
  end

  subgraph Data["Données"]
    MONGO[(MongoDB Atlas)]
    REDIS[(Redis / BullMQ)]
    S3[(Stockage objet privé chiffré)]
  end

  subgraph Ext["Intégrations"]
    PUSH[Expo Push]
    MAIL[Email / SMTP]
    SMS[Twilio SMS]
    CAL[Calendrier / ICS]
    STRIPE[Stripe]
  end

  UI --> API
  REC --> INGEST
  INGEST --> WSClient
  API --> AUTH
  API --> MEET
  API --> CONSENT
  API --> MEM
  API --> FOLLOW
  API --> DASH
  UI <--> WS
  WS --> WSClient
  MEET --> MONGO
  CONSENT --> MONGO
  REC --> QUEUE
  QUEUE -->|sync différée| INGEST
  INGEST -->|segments| REDIS
  REDIS --> RTA
  RTA --> ORCH
  RTA --> WS
  INGEST --> S3
  RTA --> MONGO
  POST --> ORCH
  POST --> MONGO
  MEM --> EMB
  MEM --> MONGO
  ORCH --> LLM
  ORCH --> STT
  ORCH --> EMB
  FOLLOW --> PUSH
  FOLLOW --> MAIL
  FOLLOW --> SMS
  FOLLOW --> CAL
  FOLLOW --> MONGO
  DASH --> MONGO
  POST --> REDIS
```

### 3.2 Composants et responsabilités

| Composant | Rôle | Ne doit pas faire |
|---|---|---|
| **Meeting Service** | CRUD séances, participants, état (`scheduled`, `consented`, `recording`, `processing`, `ready`, `failed`), liens rendez-vous | Stocker la logique de permissions (déléguée au RBAC) |
| **Consent Service** | Recueil, preuve, révocation du consentement, rappel légal | Se substituer au conseil juridique |
| **Audio Capture (client)** | Micro, pause/reprise, chiffrement local éventuel, reprise hors ligne, indicateur permanent | Transcrire côté client par défaut (sauf mode on-device opt-in) |
| **Transcript Ingest** | Réception des chunks audio/segments, stockage privé, diffusion au moteur temps réel | Exécuter des prompts LLM lourds |
| **Realtime Analyzer** | Détection décisions, objections, questions, promesses, chiffres, dates, échéances, thèmes, suggestions | Modifier les données métier |
| **Post-Meeting Pipeline** | Génération résumé, actions, mémoire, coach, propositions de suivi, indexation | Envoyer automatiquement sans règle validée |
| **Memory Service** | Extraction et fusion des faits relationnels, recherche, brief pré-réunion | Stocker des faits sans source ni date |
| **Follow-up / Automation** | Propositions d'actions, exécution après validation, planificateur de rappels | Contourner le RBAC ou les quotas |
| **Dashboard Service** | Agrégats serveur (temps réunion, taux de suivi, opportunités, valeur estimée) | Laisser le LLM calculer des totaux |
| **AI Orchestrator** | Sélection du modèle par tâche, prompts versionnés, sorties typées, retries, fallback, quotas, journal d'usage | Exposer les erreurs fournisseur brutes |
| **STT Adapter** | Transcription + diarisation, streaming, langue, horodatage | Identifier biométriquement une personne |
| **Embeddings / Retrieval** | Indexation sémantique de la mémoire et des documents | Mélanger les données entre entreprises |

### 3.3 Couche d'abstraction IA

Le service existant `backend/services/aiProviderService.js` résout déjà NVIDIA puis un fournisseur compatible OpenAI, avec fallback et timeout. La cible étend ce contrat sans casser les usages actuels.

Contrat interne unique :

```js
// backend/services/ai/contracts.js (cible)
interface ChatProvider {
  name: string;
  chat({ messages, tools, responseFormat, temperature, maxTokens, timeoutMs, signal }) -> ChatResult;
  stream({ messages, tools, ... }) -> AsyncIterable<Chunk>;
}
interface EmbeddingProvider {
  embed({ texts, inputType }) -> { vectors, model, usage };
}
interface SpeechProvider {
  transcribeStream({ audioChunks, language, diarize, sampleRate }) -> AsyncIterable<TranscriptSegment>;
  transcribeBatch({ audioUrlOrStream, language, diarize }) -> TranscriptResult;
}
```

Adaptateurs prévus :

| Fournisseur | Protocole | Usage recommandé |
|---|---|---|
| OpenAI | API OpenAI (chat, tools, embeddings, realtime/whisper) | Référence MVP |
| NVIDIA (existant) | OpenAI-compatible | Modèles économiques / fallback actuel |
| Google Gemini | API Gemini | Synthèse longue, multimodal |
| Anthropic Claude | Messages API | Synthèse, coach, rédaction sensible |
| DeepSeek | OpenAI-compatible | Coût réduit |
| Ollama / Llama local | API locale OpenAI-compatible | Enterprise privé, offline |

Politique de routage par tâche (configurable par plan et par entreprise) :

```js
// Exemple de politique (cible)
{
  realtimeAnalysis: ['openai:gpt-4o-mini', 'nvidia:qwen4-35b', 'ollama:llama3.1:8b'],
  finalSummary:    ['claude:sonnet', 'openai:gpt-4o', 'gemini:flash'],
  coach:           ['claude:sonnet', 'openai:gpt-4o'],
  embeddings:      ['openai:text-embedding-3-small', 'nvidia:nemotron-3.5-embed-8b'],
  customerFacing:  ['claude:sonnet', 'openai:gpt-4o']
}
```

Le routeur applique : ordre de préférence, timeout par tâche, fallback, plafond de tokens, validation JSON Schema, détection de contenu sensible, enregistrement dans `AIUsageLedger` (tokens et coût estimé), et `traceId` transmis au client.

### 3.4 Pipeline temps réel

1. Le client capture l'audio (PCM/Opus, 16 kHz mono, chunks de 250–500 ms) et ouvre un WebSocket authentifié.
2. `Transcript Ingest` transmet au fournisseur STT (streaming) et reçoit des segments horodatés avec `speakerLabel`.
3. Les segments sont :
   - persistés (`MeetingTranscriptSegment`),
   - poussés sur un flux de travail (`BullMQ` ou file MongoDB existante),
   - regroupés par fenêtres de 15–30 s ou par événements (changement de thème, chiffre détecté).
4. `Realtime Analyzer` envoie au LLM un prompt court (dernier contexte + heuristiques déterministes : regex de dates, montants, pourcentages, mots d'engagement). La sortie est un JSON typé : `decision`, `question`, `objection`, `promise`, `figure`, `deadline`, `topic`, `suggestion`.
5. Les événements sont diffusés au client via WebSocket (`insight.created`, `suggestion.created`). L'affichage des suggestions est local et désactivable.
6. Un score de confiance est joint. En dessous d'un seuil, l'élément est marqué « à vérifier » ou ignoré.

Notes de performance :
- Objectif : premier segment affiché < 1,5 s ; suggestion < 4 s ; fonctionnement avec réseau instable (buffer local).
- Le temps réel n'attend jamais le LLM pour afficher la transcription.
- Pause/reprise et perte réseau conservent les segments non synchronisés.

### 3.5 Pipeline post-réunion

À l'arrêt de l'enregistrement :

1. Finalisation audio (concaténation, durée, checksum, upload S3 privé chiffré — suppression optionnelle selon rétention).
2. Transcription finale (si le streaming a été coupé ou pour les segments hors ligne).
3. Exécution d'une chaîne de tâches idempotentes (clé `meetingId:jobType:version`) :
   - `summary.generate` (objectif, contexte, synthèse, décisions, questions, opportunités, risques, prochaines étapes),
   - `actions.extract` (responsable, échéance, priorité ; mapping avec participants/équipe),
   - `memory.update` (faits durables, promesses ouvertes, décisions),
   - `coach.generate` (points forts/faibles, objections, temps de parole estimé),
   - `followup.propose` (brouillons e-mail/SMS, rappels, tâches, devis/facture, événement calendrier),
   - `usage.record` + notifications « Compte rendu prêt ».
4. Chaque étape est validée par schéma, stockée avec sa source (`segmentIds`) et son statut (`pending`, `ready`, `failed`, `needs-review`).
5. L'utilisateur relit, ajuste, puis approuve les actions (même modèle que `AIActionProposal`, avec `payloadHash`).

### 3.6 Files d'attente, événements, stockage

| Besoin | Aujourd'hui | Cible |
|---|---|---|
| Jobs | `AIJob` (MongoDB), workers in-process, SQS pour médias (`mediaUploadService.js`) | **Redis + BullMQ** pour la latence et la montée en charge ; conservation de `AIJob` comme journal métier. Si Redis indisponible, fallback sur la file MongoDB |
| Diffusion temps réel | REST + polling | WebSocket (rooms par séance, auth Firebase) avec fallback SSE |
| Audio | Cloudinary/S3 | S3 privé (SSE-KMS ou chiffrement applicatif), URLs signées courtes |
| Transcript | — | MongoDB chiffré au niveau champ pour les segments si option « confidentialité renforcée » |
| Cache | `AICacheEntry` | Redis + cache Mongo existant |
| Recherche | Mots-clés + embeddings NVIDIA | Atlas Vector Search pour la mémoire ; adaptation index jeton (`$match` + `$search` éventuel) |

### 3.7 Notifications, monitoring, journalisation

- **Notifications** : réutilise `notificationEngine` et Expo Push. Types : `MEETING_REMINDER`, `MEETING_BRIEF_READY`, `MEETING_PROCESSING`, `MEETING_REPORT_READY`, `TASK_DUE`, `FOLLOWUP_DUE`. Chaque utilisateur contrôle ses types (préférences existantes).
- **Monitoring** : endpoint `/health` existant + métriques Prometheus (`/metrics`) ; ajouter jauges : sessions actives, latence STT, taille du backlog, taux d'échec post-réunion, coût IA par réunion, taux de suggestions acceptées.
- **Tracing** : OpenTelemetry (HTTP + jobs + appels fournisseurs), `traceId` propagé de bout en bout.
- **Journalisation** : logs JSON structurés avec `requestId`, `companyId`, `meetingId`, `userId` hachés. **Jamais** de contenu audio/transcript complet dans les logs, jamais de secret, jamais de token.
- **Erreurs** : Sentry (mobile + API) avec filtrage PII.
- **Audit** : `AuditLog` pour : démarrer/arrêter un enregistrement, accéder à un compte rendu, télécharger/export, supprimer, modifier la mémoire, approuver une action.

### 3.8 Scalabilité

Voir [section 14](#14-plan-de-montée-en-charge). Points structurants :

- API sans état (plusieurs instances derrière un load balancer).
- Travailleurs de jobs scalables horizontalement (par type : ingestion, analyse temps réel, post-traitement).
- WebSocket avec routage par `meetingId` (sticky ou bus Redis pub/sub).
- MongoDB : index composés `companyId + date`, sharding par `companyId` quand nécessaire.
- Stockage audio en classes S3 avec cycle de vie (suppression/archivage automatique selon rétention).
- Isolation entreprise garantie par `companyId` dans chaque requête et chaque job.

---

## 4. UX/UI détaillée

### 4.1 Direction artistique

- **Identité GoOn** : violet `#8B2FC9` comme accent principal, fonds neutres clairs/sombres, typographie système (SF/Roboto), coins arrondis généreux, ombres douces.
- **Style** : minimaliste, premium, futuriste, inspiré d'Apple (clarté et hiérarchie), Notion (silence visuel, listes), Linear (précision, raccourcis), OpenAI (blocs de synthèse lisibles). Pas de décor gratuit : l'information d'abord.
- **Thèmes** : clair et sombre via `ThemeContext` existant ; contrastes WCAG AA (4,5:1 texte, 3:1 composants) ; violet ajusté en sombre pour conserver le contraste.
- **Animations** : Reanimated 3 ; micro-transitions (200–250 ms), onde audio, apparition progressive des sections, réduction des animations si l'option système est active.
- **Responsive** : mobile 1 colonne ; tablette 2 colonnes (liste des réunions + détail) ; web 3 zones (navigation, liste, détail) avec largeur maximale de lecture 720 px pour les comptes rendus.

### 4.2 Composants clés

- `MeetingCard` : heure, client, entreprise, statut, durée estimée, trajet estimé, pastille de priorité.
- `BriefCard` : rappel de la dernière rencontre, promesses ouvertes, documents, tâches ouvertes.
- `LiveIndicator` : bandeau permanent « GoOn AI Assistant actif », durée, bouton Pause/Arrêter, rapide et discret.
- `TranscriptStream` : bulles par locuteur, horodatage, surlignage des décisions/promesses/chiffres.
- `InsightChip` : puce discrète (« Décision », « Question ouverte », « Risque ») avec source.
- `SuggestionTray` : suggestions optionnelles en bas, glissable, bouton « Masquer » permanent.
- `ReportSections` : blocs Résumé, Décisions, Actions, Questions, Opportunités, Risques, Prochaines étapes.
- `ActionRow` : responsable, échéance, priorité, bouton « Créer », état.
- `FollowUpCard` : propositions (e-mail, SMS, rappel, appel, tâche, CRM, devis, facture, calendrier).
- `CoachPanel` : points forts, points faibles, objections, temps de parole **estimé**, recommandations.
- `MemoryTimeline` : chronologie relationnelle (réunions, décisions, promesses, documents).
- `DashboardTiles` : KPI avec comparaison semaine/mois.
- `ConsentSheet` : autorisations micro/notifications, rappel légal, confirmation explicite, langue.

### 4.3 Écrans

| # | Écran | Contenu principal | Actions |
|---|---|---|---|
| 1 | **AI Meeting Hub** | Agenda du jour, trajets estimés, rappels, tâches urgentes, clients prioritaires | Ouvrir un brief, lancer l'assistant, filtrer Aujourd'hui/Semaine |
| 2 | **Brief pré-réunion** | Client, entreprise, historique, notes précédentes, documents, tâches ouvertes, promesses non tenues, objectifs du rendez-vous, questions sans réponse, opportunités | Dicter ou saisir les objectifs, ajouter un document, démarrer, ouvrir la mémoire |
| 3 | **Consentement & permissions** | Statut micro/notifications, texte de consentement, rappel des lois locales | Autoriser, refuser, lire la politique de rétention |
| 4 | **Réunion en direct** | Indicateur actif, durée, onglets Transcription / Insights / Suggestions, bouton Pause/Arrêter | Pause, reprendre, marquer un moment, masquer les suggestions, arrêter |
| 5 | **Traitement** | Étapes en cours, progression, possibilité de quitter l'écran | Notification quand le compte rendu est prêt |
| 6 | **Compte rendu** | Sections structurées avec sources, édition, confiance | Partager, exporter PDF, créer les actions, ouvrir le coach |
| 7 | **Suivi** | Propositions d'actions et messages | Approuver, modifier, planifier, ignorer |
| 8 | **Mémoire client** | Synthèse relationnelle, chronologie, promesses ouvertes, documents | Rechercher, corriger, supprimer un élément |
| 9 | **Coach IA** | Points forts/faibles, objections, temps de parole estimé, recommandations | Rejouer les extraits, désactiver le coach |
| 10 | **Dashboard IA** | KPI, séries hebdomadaires/mensuelles, opportunités, valeur estimée, taux de suivi | Changer la période, exporter |
| 11 | **Réglages Meeting AI** | Suggestions on/off, coach on/off, rétention (7/30/90/365 jours), mode confidentialité, fournisseur IA, automatisations, suppression | Modifier, supprimer toutes les données |

### 4.4 Accessibilité

- Labels explicites (`accessibilityLabel`, `accessibilityRole`) sur tous les boutons critiques, y compris la barre latérale.
- Support Dynamic Type ; pas de texte tronqué critique ; zones tactiles ≥ 44 pt.
- Contraste AA ; indicateur actif non basé uniquement sur la couleur (icône + texte + motif).
- Compatibilité VoiceOver/TalkBack pour l'indicateur actif, la pause et l'arrêt.
- Respect de `prefers-reduced-motion`.
- Alternative clavier/web : tabulation, raccourcis pause/arrêt, transcript lisible.
- Messages d'erreur en clair, sans jargon, traduits (règle i18n GoOn : aucun texte français en dur dans les écrans).

### 4.5 Indicateur d'assistant actif et verrouillage

- **Écran** : bandeau persistant en haut + notification système persistante (Android) ou Live Activity si disponible (iOS 16.1+) dans les versions ultérieures.
- **iOS** : `UIBackgroundModes: audio`, session audio active ; l'enregistrement continue écran verrouillé. Bouton Arrêter accessible depuis la notification/centre de contrôle si implémenté.
- **Android** : service au premier plan de type `microphone` (Android 14+ : permission `FOREGROUND_SERVICE_MICROPHONE` + démarrage depuis l'application visible), notification permanente avec Pause/Arrêter.
- **Web** : l'enregistrement s'arrête ou se dégrade si l'onglet est caché ; message explicite.
- **Arrêt automatique** : limite de durée paramétrable (ex. 4 h par défaut) + alerte avant coupure.

---

## 5. Parcours utilisateur

### 5.1 Parcours « Avant le rendez-vous »

```mermaid
flowchart TD
  A[Ouverture GoOn] --> B[AI Meeting Hub]
  B --> C{Rendez-vous aujourd'hui ?}
  C -->|Non| Z[Agenda vide + prochaines réunions]
  C -->|Oui| D[Sélection d'un rendez-vous]
  D --> E[Brief IA pré-réunion]
  E --> F[Historique client + mémoire + documents + tâches + promesses]
  F --> G[Objectifs : dicter ou saisir]
  G --> H[Bouton Start GoOn AI Assistant]
  H --> I{Consentement + permissions ?}
  I -->|Non| J[Écran Consentement]
  I -->|Oui| K[Réunion en direct]
```

Contenu du brief :

- rendez-vous du jour, horaires, trajet estimé (via géolocalisation/itinéraire existant ou estimation distance) ;
- rappel des promesses faites et non tenues ;
- devis en attente, factures impayées liées au client ;
- questions restées sans réponse ;
- opportunités détectées par la mémoire ;
- notes et documents précédents ;
- tâches ouvertes assignées ;
- objectifs suggérés par l'IA (modifiables).

### 5.2 Parcours « Pendant le rendez-vous »

```mermaid
flowchart LR
  A[Consentement confirmé] --> B[Démarrage capture]
  B --> C[Indicateur actif + signal sonore]
  C --> D[Transcription en direct]
  D --> E[Analyse temps réel]
  E --> F[Insights: décisions, questions, objections, promesses, chiffres, dates]
  F --> G{Suggestions activées ?}
  G -->|Oui| H[Chips discrètes: sujet oublié, question non répondue, opportunité, risque]
  G -->|Non| I[Transcription seulement]
  H --> J[Pause / marquer un moment / Arrêter]
  I --> J
  J --> K[Fin de réunion]
```

Règles UX :
- L'utilisateur peut **mettre en pause** sans arrêter la séance.
- Un bouton **Marquer** crée un repère horodaté (utile pour le compte rendu).
- Les suggestions sont **discrètes** (bas d'écran, sans vibration ni son) et **désactivables** en un geste.
- En cas de perte réseau : bandeau « Hors ligne — les segments seront synchronisés ».
- En cas d'appel entrant ou d'interruption OS : reprise avec confirmation.

### 5.3 Parcours « Fin du rendez-vous »

```mermaid
flowchart TD
  A[Arrêt de l'enregistrement] --> B[Upload / finalisation audio]
  B --> C[Transcription finale]
  C --> D[Compte rendu structuré]
  D --> E[Extraction des actions]
  E --> F[Mise à jour de la mémoire client]
  F --> G[Coach IA]
  G --> H[Propositions de suivi]
  H --> I[Notification: compte rendu prêt]
  I --> J[Revue utilisateur]
  J --> K[Approbation des actions]
  K --> L[Exécution: tâches, rappels, e-mails, événements, devis, factures]
```

Garanties :
- Le compte rendu est disponible **avant** tout envoi externe.
- Chaque action est un brouillon avec source (extrait de transcript).
- Les échecs de génération sont visibles et relançables sans perdre l'audio.

### 5.4 Parcours « Mémoire longue durée »

1. À la fin de la réunion, l'IA extrait des faits durables : préférences, décisions, promesses, montants, échéances, contacts clés.
2. Chaque fait est stocké avec `sourceMeetingId`, `sourceSegmentIds`, date, confiance, statut (`active`, `resolved`, `stale`, `rejected`).
3. Lors d'un nouveau rendez-vous avec le même client/entreprise, le brief agrège : résumé des rencontres précédentes, décisions passées, promesses encore ouvertes, historique, documents, actions terminées, éléments en attente.
4. L'utilisateur peut corriger ou supprimer un fait (mise à jour de la mémoire).
5. Un fait contredit par une réunion plus récente est marqué `stale` (pas supprimé silencieusement).

### 5.5 Automatisation et suivi

- Règles activables par l'utilisateur (ex. « Après chaque réunion avec un lead : créer un rappel J+3 et un brouillon d'e-mail de suivi »).
- Mode par défaut : **proposition à valider**.
- Les actions automatiques sont limitées, journalisées, réversibles et désactivables par entreprise.
- Canaux : notification push, e-mail (service existant `emailTransportService.js`), SMS (Twilio existant), tâche `BusinessTask`, événement `CalendarLink`/ICS, devis/facture (routes existantes), fiche CRM (`Customer` notes/tâches).

---

## 6. Base de données

Base : MongoDB (Mongoose), même cluster que GoOn. Toutes les nouvelles collections sont scopées par `companyId` et, pour l'ownership, `ownerId` (utilisateur Mongo), avec références aux collections existantes. Rétention via index TTL ou purge programmée.

### 6.1 Nouvelles collections

| Collection | Rôle | Rétention par défaut |
|---|---|---|
| `MeetingSession` | Séance de réunion (planifiée ou improvisée), état, participants, liens | 365 jours (configurable) |
| `MeetingParticipant` | Participants (nom, locuteur assigné, rôle, consentement) | Liée à la séance |
| `MeetingConsent` | Preuve de consentement (qui, quand, version du texte, canal, IP tronquée) | 365 jours (obligation de preuve) |
| `MeetingTranscriptSegment` | Segments horodatés (locuteur, texte, confiance, fin/début) | 30–90 jours par défaut (configurable) |
| `MeetingInsight` | Décisions, questions, objections, promesses, chiffres, dates, risques, opportunités, suggestions | Liée à la séance |
| `MeetingReport` | Compte rendu structuré versionné + sources + statut de revue | 365 jours |
| `MeetingMemoryFact` | Mémoire longue durée (faits, promesses, décisions, préférences) | Jusqu'à suppression/demande |
| `MeetingCoachReport` | Analyse de coaching | 365 jours |
| `MeetingFollowUp` | Propositions et actions de suivi (statut, canal, payload, approbation) | 365 jours |
| `MeetingAutomationRule` | Règles d'automatisation par entreprise/utilisateur | Jusqu'à suppression |
| `MeetingRecording` | Métadonnées audio (objet S3, durée, checksum, chiffrement) | Audio : 30 jours par défaut, 0 jour possible |
| `MeetingSettings` | Préférences par entreprise : suggestions, coach, rétention, `provider`, `model`, `fallbackProvider`, `fallbackModel`, `temperature`, `maxTokens`, `language` | Jusqu'à suppression |
| `MeetingUsage` | Quotas et compteurs par période (minutes, tokens, coût estimé) | 24 mois (agrégats) |

Collections existantes réutilisées : `Appointment`, `Customer`, `BusinessTask`, `BusinessDocument`, `Message`, `CalendarLink`, `AIActionProposal`, `AIUsageLedger`, `AIJob`, `AIEvent`, `AuditLog`.

### 6.2 Schémas clés (cible, extraits)

```js
// backend/models/MeetingSession.js (cible)
const meetingSessionSchema = new mongoose.Schema({
  companyId: { type: ObjectId, ref: 'Company', required: true, index: true },
  ownerId: { type: ObjectId, ref: 'User', required: true, index: true },
  createdBy: { type: ObjectId, ref: 'User', required: true },
  appointmentId: { type: ObjectId, ref: 'Appointment', default: null, index: true },
  customerId: { type: ObjectId, ref: 'Customer', default: null, index: true },
  title: { type: String, trim: true, maxlength: 160, default: '' },
  kind: { type: String, enum: ['in_person', 'call', 'online_goon', 'other'], default: 'in_person' },
  status: {
    type: String,
    enum: ['scheduled', 'consent_pending', 'recording', 'paused', 'processing', 'ready', 'failed', 'cancelled'],
    default: 'scheduled', index: true,
  },
  startedAt: { type: Date, default: null },
  endedAt: { type: Date, default: null },
  durationSec: { type: Number, default: 0, min: 0 },
  language: { type: String, default: 'fr', maxlength: 8 },
  objectives: { type: String, default: '', maxlength: 2000 },
  objectivesSource: { type: String, enum: ['user', 'dictated', 'ai_suggested', ''], default: '' },
  retentionDays: { type: Number, default: 30, min: 0, max: 3650 },
  recordingRetentionDays: { type: Number, default: 30, min: 0, max: 3650 },
  providerPolicy: { type: String, default: 'default', maxlength: 60 },
  traceId: { type: String, default: '', maxlength: 80, index: true },
  retentionExpiresAt: { type: Date, default: null, index: true },
}, { timestamps: true });

meetingSessionSchema.index({ companyId: 1, startedAt: -1 });
meetingSessionSchema.index({ companyId: 1, status: 1, startedAt: -1 });
meetingSessionSchema.index({ retentionExpiresAt: 1 }, { expireAfterSeconds: 0 });
```

```js
// backend/models/MeetingTranscriptSegment.js (cible)
const segmentSchema = new mongoose.Schema({
  companyId: { type: ObjectId, ref: 'Company', required: true, index: true },
  meetingId: { type: ObjectId, ref: 'MeetingSession', required: true, index: true },
  seq: { type: Number, required: true, min: 0 },
  startMs: { type: Number, required: true, min: 0 },
  endMs: { type: Number, required: true, min: 0 },
  speakerKey: { type: String, default: '', maxlength: 40 },
  speakerName: { type: String, default: '', maxlength: 80 },
  text: { type: String, required: true, maxlength: 4000 },
  textEncrypted: { type: String, default: '', select: false },
  confidence: { type: Number, default: null, min: 0, max: 1 },
  isFinal: { type: Boolean, default: true },
  retentionExpiresAt: { type: Date, default: null, index: true },
}, { timestamps: true });

segmentSchema.index({ meetingId: 1, seq: 1 }, { unique: true });
segmentSchema.index({ retentionExpiresAt: 1 }, { expireAfterSeconds: 0 });
```

```js
// backend/models/MeetingMemoryFact.js (cible)
const memoryFactSchema = new mongoose.Schema({
  companyId: { type: ObjectId, ref: 'Company', required: true, index: true },
  customerId: { type: ObjectId, ref: 'Customer', default: null, index: true },
  meetingId: { type: ObjectId, ref: 'MeetingSession', default: null, index: true },
  kind: {
    type: String,
    enum: ['preference', 'decision', 'promise', 'contact', 'amount', 'deadline', 'objection', 'opportunity', 'risk', 'other'],
    required: true, index: true,
  },
  text: { type: String, required: true, maxlength: 1000 },
  status: { type: String, enum: ['active', 'resolved', 'stale', 'rejected'], default: 'active', index: true },
  dueAt: { type: Date, default: null },
  amountMinor: { type: Number, default: null },
  currency: { type: String, default: '', maxlength: 8 },
  confidence: { type: Number, default: null, min: 0, max: 1 },
  sourceSegmentIds: [{ type: ObjectId, ref: 'MeetingTranscriptSegment' }],
  embedding: { type: [Number], default: undefined, select: false },
  validFrom: { type: Date, default: null },
  supersededBy: { type: ObjectId, ref: 'MeetingMemoryFact', default: null },
}, { timestamps: true });

memoryFactSchema.index({ companyId: 1, customerId: 1, status: 1, updatedAt: -1 });
memoryFactSchema.index({ companyId: 1, kind: 1, dueAt: 1, status: 1 });
```

```js
// backend/models/MeetingConsent.js (cible)
const consentSchema = new mongoose.Schema({
  companyId: { type: ObjectId, ref: 'Company', required: true, index: true },
  meetingId: { type: ObjectId, ref: 'MeetingSession', required: true, index: true },
  userId: { type: ObjectId, ref: 'User', required: true }, // utilisateur GoOn qui enregistre
  participantKey: { type: String, default: '', maxlength: 40 },
  participantName: { type: String, default: '', maxlength: 160 },
  consentVersion: { type: String, required: true, maxlength: 20 },
  consentTextHash: { type: String, required: true, maxlength: 64 },
  method: { type: String, enum: ['explicit_confirmation', 'verbal_on_recording', 'written'], default: 'explicit_confirmation' },
  grantedAt: { type: Date, required: true },
  revokedAt: { type: Date, default: null },
  ipHash: { type: String, default: '', maxlength: 64 },
  deviceInfo: { type: String, default: '', maxlength: 200 },
  retentionExpiresAt: { type: Date, default: null, index: true },
}, { timestamps: true });

consentSchema.index({ meetingId: 1, participantKey: 1 });
```

Autres modèles : `MeetingReport` (sections JSON typées + `version` + `reviewStatus` + `sources`), `MeetingInsight` (type, payload, confiance, segmentIds, `dismissed`), `MeetingFollowUp` (channel, payload, status `proposed|approved|executed|rejected|failed`, `payloadHash`, `approvedBy`, `executedAt`), `MeetingCoachReport`, `MeetingSettings`, `MeetingAutomationRule`, `MeetingUsage`, `MeetingRecording`.

### 6.3 Chiffrement, index et rétention

- **Chiffrement au repos** : MongoDB Atlas encryption at rest (disque) + chiffrement applicatif des champs très sensibles (`textEncrypted`, transcripts si option renforcée, contenu audio et transcriptions S3 avec SSE-KMS). Clé gérée via secret manager ; rotation annuelle ; la clé de développement `integrationCrypto.js` n'est pas réutilisée pour les données clients en production.
- **Clés d'idempotence** : `meetingId + jobType + version`.
- **Index** : `companyId + startedAt`, `companyId + customerId`, `meetingId + seq`, `companyId + status`.
- **TTL** : index `retentionExpiresAt` sur séances, segments, consentements, mémoires révoquées. Un worker de purge supprime aussi les objets S3 orphelins (journal `MeetingRecording.deletedAt`).
- **Suppression à la demande** : suppression logique immédiate, puis purge physique sous 24 h (audio, transcripts, mémoire) et entrée `AuditLog`. Les preuves de consentement peuvent être conservées si une obligation légale l'exige et la politique l'indique.

---

## 7. APIs

### 7.1 Conventions

- Base : `/meetings` (REST) + WebSocket `/ws/meetings`.
- Auth : `Authorization: Bearer <Firebase ID token>` (comme le reste de GoOn).
- Contexte entreprise : `companyId` dans le corps/la requête, résolu via `resolveCompanyAccess` avec permission dédiée (`meetings:read`, `meetings:manage`, `meetings:memory:manage`, `meetings:settings:manage`).
- Réponses : `{ success, data, traceId }` ; erreurs : `{ error, code, requestId }`.
- Limites de débit : démarrage 10/min/utilisateur, ingestion 120 req/min/séance, génération 20/min, export 5/min, API IA héritée conservée.
- Idempotence : en-tête `Idempotency-Key` sur les créations et actions.
- Versionnement : `/v1/meetings/...` dès le départ (le reste de GoOn pourra migrer progressivement).
- Aucune donnée audio brute dans les URL ou les logs. URL S3 signées (TTL ≤ 5 min).

### 7.2 Endpoints REST (cible)

| Méthode | Route | Rôle | Permission |
|---|---|---|---|
| GET | `/meetings/today` | Agenda du jour : réunions, trajets estimés, rappels, tâches urgentes, clients prioritaires | `meetings:read` |
| POST | `/meetings/sessions` | Créer une séance planifiée ou liée à un rendez-vous | `meetings:manage` |
| GET | `/meetings/sessions/:id` | Détails + participants + état | `meetings:read` |
| PATCH | `/meetings/sessions/:id` | Modifier titre, objectifs, participants, rétention | `meetings:manage` |
| POST | `/meetings/sessions/:id/consent` | Enregistrer un consentement explicite (version, hash) | `meetings:manage` |
| DELETE | `/meetings/sessions/:id/consent/:participantKey` | Révoquer un consentement | `meetings:manage` |
| POST | `/meetings/sessions/:id/start` | Démarrer l'enregistrement (vérifie consentement + quota) | `meetings:manage` |
| POST | `/meetings/sessions/:id/pause` | Mettre en pause | `meetings:manage` |
| POST | `/meetings/sessions/:id/resume` | Reprendre | `meetings:manage` |
| POST | `/meetings/sessions/:id/stop` | Arrêter et lancer le pipeline | `meetings:manage` |
| POST | `/meetings/sessions/:id/segments` | Ingestion de secours (hors ligne / batch) | `meetings:manage` |
| GET | `/meetings/sessions/:id/transcript` | Transcription paginée | `meetings:read` |
| GET | `/meetings/sessions/:id/insights` | Insights temps réel | `meetings:read` |
| GET | `/meetings/sessions/:id/report` | Compte rendu structuré | `meetings:read` |
| PATCH | `/meetings/sessions/:id/report` | Corriger un compte rendu | `meetings:manage` |
| POST | `/meetings/sessions/:id/report/regenerate` | Relancer la génération | `meetings:manage` |
| GET | `/meetings/sessions/:id/followups` | Propositions de suivi | `meetings:read` |
| POST | `/meetings/followups/:followUpId/approve` | Approuver et exécuter une proposition | `meetings:manage` |
| POST | `/meetings/followups/:followUpId/reject` | Rejeter | `meetings:manage` |
| GET | `/meetings/customers/:customerId/brief` | Brief pré-réunion (mémoire, promesses, documents, tâches) | `meetings:read` |
| GET | `/meetings/customers/:customerId/memory` | Mémoire relationnelle | `meetings:read` |
| PATCH | `/meetings/memory/:factId` | Corriger un fait | `meetings:memory:manage` |
| DELETE | `/meetings/memory/:factId` | Supprimer un fait | `meetings:memory:manage` |
| GET | `/meetings/sessions/:id/coach` | Rapport de coaching | `meetings:read` |
| GET | `/meetings/dashboard` | KPI et séries ; `?period=week|month|quarter|year` | `meetings:read` |
| GET | `/meetings/settings` | Réglages utilisateur/entreprise | `meetings:read` |
| PATCH | `/meetings/settings` | Modifier suggestions, coach, rétention, automatisations | `meetings:settings:manage` |
| GET | `/meetings/automations` | Lister les règles | `meetings:settings:manage` |
| POST | `/meetings/automations` | Créer une règle | `meetings:settings:manage` |
| PATCH | `/meetings/automations/:id` | Modifier/activer/désactiver | `meetings:settings:manage` |
| DELETE | `/meetings/automations/:id` | Supprimer | `meetings:settings:manage` |
| POST | `/meetings/sessions/:id/export` | Export PDF/TXT/Markdown (signé, éphémère) | `meetings:read` |
| DELETE | `/meetings/data` | Suppression RGPD des données de réunion (séance, client ou compte) | `meetings:manage` + confirmation |

### 7.3 WebSocket

Connexion : `wss://<api>/ws/meetings?token=<Firebase ID token>&companyId=...`
Auth : vérification ID token à la connexion, vérification RBAC par room (`meeting:<id>`), expiration de session.

Événements serveur → client :

| Événement | Payload | Fréquence |
|---|---|---|
| `session.state` | `{ meetingId, status, startedAt, durationSec }` | Changement d'état |
| `transcript.segment` | `{ meetingId, seq, startMs, endMs, speakerKey, speakerName, text, isFinal }` | Flux continu |
| `insight.created` | `{ type, label, text, confidence, segmentIds }` | Dès détection |
| `suggestion.created` | `{ kind, text, confidence, ttlSec }` | Optionnel, désactivable |
| `session.error` | `{ code, message }` | Erreur (réseau STT, quota, etc.) |
| `report.ready` | `{ meetingId, reportVersion }` | Fin du pipeline |

Événements client → serveur : `audio.chunk` (binaire/opus), `session.pause`, `session.resume`, `session.stop`, `marker.create`, `suggestions.toggle` (ou géré localement).
Fallback SSE : `/meetings/sessions/:id/events/stream`.

### 7.4 Exemples de payload

Créer une séance :

```json
POST /v1/meetings/sessions
{
  "companyId": "65f...",
  "appointmentId": "66a...",
  "customerId": "66c...",
  "title": "Visite chantier — Villa Nzeng",
  "kind": "in_person",
  "language": "fr",
  "objectives": "Valider le devis, fixer la date de démarrage, clarifier les finitions.",
  "retentionDays": 90,
  "recordingRetentionDays": 0
}
```

Consentement :

```json
POST /v1/meetings/sessions/:id/consent
{
  "participantKey": "speaker_1",
  "participantName": "Mme Nzeng",
  "consentVersion": "2026-12-01",
  "method": "explicit_confirmation"
}
```

Compte rendu (extrait) :

```json
{
  "success": true,
  "data": {
    "meetingId": "67b...",
    "version": 1,
    "summary": { "objective": "...", "context": "...", "synthesis": "..." },
    "decisions": [{ "text": "Démarrage le 5 janvier", "segmentIds": ["..."] }],
    "actions": [{
      "title": "Envoyer le devis révisé",
      "assigneeName": "Ladislas",
      "assigneeUserId": "64a...",
      "dueAt": "2026-12-20T17:00:00Z",
      "priority": "high",
      "confidence": 0.86,
      "segmentIds": ["..."]
    }],
    "openQuestions": ["Finition des murs ?"],
    "opportunities": [{ "text": "Extension terrasse", "estimatedValueMinor": 450000, "currency": "EUR", "confidence": 0.6 }],
    "risks": [{ "text": "Budget non confirmé", "severity": "medium" }],
    "nextSteps": ["Relancer M. Nzeng le 22/12"],
    "disclaimer": "Éléments générés par IA — à vérifier."
  },
  "traceId": "..."
}
```

### 7.5 Erreurs et codes

| HTTP / code | Cas |
|---|---|
| 400 `INVALID_INPUT` | Payload invalide |
| 401 `UNAUTHENTICATED` | Token manquant/expiré |
| 403 `FORBIDDEN` | Permission entreprise insuffisante |
| 404 `NOT_FOUND` | Séance/introuvable dans le périmètre |
| 409 `CONSENT_REQUIRED` | Démarrage sans consentement complet |
| 409 `SESSION_STATE_CONFLICT` | Pause/reprise impossible dans l'état courant |
| 429 `QUOTA_EXCEEDED` | Minutes ou tokens du plan épuisés |
| 503 `AI_PROVIDER_UNAVAILABLE` | Tous les fournisseurs en échec |
| 503 `STT_UNAVAILABLE` | Transcription indisponible (le mode hors ligne reste possible) |

---

## 8. Diagrammes d'architecture et de flux

### 8.1 Séquence — réunion en direct

```mermaid
sequenceDiagram
  autonumber
  participant App as App GoOn
  participant WS as Gateway WS
  participant Ingest as Transcript Ingest
  participant STT as STT Adapter
  participant Bus as Bus d'événements
  participant RTA as Realtime Analyzer
  participant AI as AI Orchestrator
  participant DB as MongoDB
  App->>WS: Connect (token Firebase)
  App->>WS: session.start (consent ok)
  WS->>DB: MeetingSession.status = recording
  loop Chunks audio 250–500 ms
    App->>WS: audio.chunk (opus)
    WS->>Ingest: relais
    Ingest->>STT: flux audio
    STT-->>Ingest: segments horodatés + locuteur
    Ingest->>DB: MeetingTranscriptSegment
    Ingest->>WS: transcript.segment
    Ingest->>Bus: segment.created
    Bus->>RTA: fenêtre de contexte (15–30 s)
    RTA->>AI: analyse (JSON typé, prompt court)
    AI-->>RTA: insights + suggestions
    RTA->>DB: MeetingInsight
    RTA->>WS: insight.created / suggestion.created
  end
  App->>WS: session.stop
  WS->>Bus: meeting.finalize
  Bus->>DB: MeetingSession.status = processing
  Note over Bus,AI: Pipeline post-réunion (résumé, actions, mémoire, coach, suivi)
```

### 8.2 Pipeline post-réunion

```mermaid
flowchart LR
  STOP[Stop enregistrement] --> FIN[Finalisation audio]
  FIN --> UP[Upload S3 chiffré]
  FIN --> STT[Transcription finale]
  STT --> SUM[summary.generate]
  STT --> ACT[actions.extract]
  STT --> MEM[memory.update]
  STT --> COACH[coach.generate]
  SUM --> REP[MeetingReport]
  ACT --> FU[followup.propose]
  MEM --> FACTS[MeetingMemoryFact]
  COACH --> CR[MeetingCoachReport]
  FU --> PROPS[MeetingFollowUp proposés]
  REP --> NOTIF[Notification + WS report.ready]
  PROPS --> REVIEW[Revue utilisateur]
  REVIEW --> EXEC[Exécution approuvée]
  EXEC --> TASK[BusinessTask]
  EXEC --> CAL[CalendarLink / ICS]
  EXEC --> MAIL[Email]
  EXEC --> SMS[SMS]
  EXEC --> DEVIS[Devis / Facture]
  EXEC --> CRM[Customer / Message]
```

### 8.3 Modèle de déploiement cible

```mermaid
flowchart TB
  CDN[App Store / TestFlight / Web] --> LB[Load balancer TLS]
  LB --> API1[API Express #1..n]
  LB --> WSG[Gateway WebSocket #1..n]
  API1 --> MONGO[(MongoDB Atlas replica set / sharded)]
  WSG --> REDIS[(Redis cluster)]
  API1 --> REDIS
  REDIS --> W1[Workers STT / Real-time]
  REDIS --> W2[Workers post-réunion]
  REDIS --> W3[Workers mémoire / embeddings]
  REDIS --> W4[Workers notifications / automatisations]
  API1 --> S3[(S3 privé SSE-KMS)]
  W1 --> S3
  W1 --> AI[Fournisseurs IA / STT]
  W2 --> AI
  W3 --> AI
  API1 --> OTEL[OpenTelemetry / Sentry / Prometheus]
  W1 --> OTEL
  W2 --> OTEL
```

---

## 9. Structure Frontend

Application Expo RN existante (`frontend/`), navigation `AppNavigator.js`, contexte langue `LanguageContext`, thème `ThemeContext`, client API `frontend/services/api.js`.

### 9.1 Arborescence cible

```text
frontend/
  screens/
    MeetAiHubScreen.js              # Écran 1 — agenda IA du jour
    MeetAiBriefScreen.js            # Écran 2 — brief pré-réunion
    MeetAiConsentScreen.js          # Écran 3 — consentement/permissions
    MeetAiLiveScreen.js             # Écran 4 — réunion en direct
    MeetAiProcessingScreen.js       # Écran 5 — traitement
    MeetAiReportScreen.js           # Écran 6 — compte rendu
    MeetAiFollowUpScreen.js         # Écran 7 — suivi
    MeetAiMemoryScreen.js           # Écran 8 — mémoire client
    MeetAiCoachScreen.js            # Écran 9 — coach IA
    MeetAiDashboardScreen.js        # Écran 10 — dashboard
    MeetAiSettingsScreen.js         # Écran 11 — réglages/confidentialité
  components/meetAi/
    MeetingCard.js
    BriefCard.js
    LiveIndicator.js
    TranscriptStream.js
    InsightChip.js
    SuggestionTray.js
    ReportSections.js
    ActionRow.js
    FollowUpCard.js
    CoachPanel.js
    MemoryTimeline.js
    DashboardTiles.js
    ConsentSheet.js
    UncertaintyBadge.js
  services/
    meetingAiService.js             # REST /v1/meetings
    meetingAiSocket.js              # WebSocket + reconnexion + file hors ligne
    meetingAiAudio.js               # capture micro, pause/reprise, encodeur
    meetingAiOfflineQueue.js        # stockage local chiffré des segments
  hooks/
    useMeetingCapture.js
    useLiveTranscript.js
    useMeetingBrief.js
    useMeetingReport.js
  constants/
    meetAiTheme.js
    meetAiCopy.js                   # via i18n, aucun texte en dur
```

### 9.2 Intégration native

- **iOS** : `NSMicrophoneUsageDescription`, `UIBackgroundModes: audio`, `AVAudioSession` catégorie `record`/`playAndRecord`, Live Activity (phase ultérieure), permission notifications.
- **Android** : `RECORD_AUDIO`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MICROPHONE`, `POST_NOTIFICATIONS` ; service au premier plan avec notification Pause/Arrêter ; gestion des optimisations de batterie.
- **Expo** : modules natifs requis → build de développement/production, pas Expo Go. Vérifier la compatibilité avec les plugins existants (`app.json` : `@livekit/react-native-expo-plugin`, etc.) et ajouter les plugins/config plugins nécessaires.
- **Web** : `MediaRecorder`, permission micro, avertissement si onglet caché ; pas d'enregistrement en arrière-plan.

### 9.3 État et navigation

- Routes racine ajoutées à `AppNavigator.js` : `MeetAiHub`, `MeetAiBrief`, `MeetAiConsent`, `MeetAiLive`, `MeetAiProcessing`, `MeetAiReport`, `MeetAiFollowUp`, `MeetAiMemory`, `MeetAiCoach`, `MeetAiDashboard`, `MeetAiSettings`.
- Entrées : écran Pro (tuile « AI Meeting Assistant »), fiche rendez-vous, fiche client (mémoire), notifications.
- `MeetingSession` est l'objet central partagé ; un contexte ou store léger (Context + reducer, ou Zustand si déjà adopté) évite les re-rendus du flux transcript.
- Le transcript en direct est limité en mémoire (fenêtre glissante + pagination).
- Textes : toutes les chaînes passent par `LanguageContext` (fr/en à égalité ; audit `frontend/scripts/i18nAudit.js` à zéro).
- Thème : tokens clair/sombre dans `ThemeContext`.

---

## 10. Structure Backend

```text
backend/
  routes/
    meetingAiRoutes.js              # REST /v1/meetings + WebSocket upgrade
  models/
    MeetingSession.js
    MeetingParticipant.js
    MeetingConsent.js
    MeetingTranscriptSegment.js
    MeetingInsight.js
    MeetingReport.js
    MeetingMemoryFact.js
    MeetingCoachReport.js
    MeetingFollowUp.js
    MeetingAutomationRule.js
    MeetingRecording.js
    MeetingSettings.js
    MeetingUsage.js
  services/
    meetingAi/
      meetingService.js             # CRUD, états, quotas
      consentService.js             # recueil, preuve, révocation
      transcriptIngestService.js    # réception, stockage, diffusion
      realtimeAnalyzer.js           # heuristiques + LLM court
      postMeetingPipeline.js        # orchestration idempotente
      summaryService.js
      actionExtractionService.js
      memoryService.js              # faits, retrieval, brief
      coachService.js
      followUpService.js            # propositions + exécution approuvée
      automationService.js          # règles et planificateur
      dashboardService.js           # agrégats serveur
      usageService.js               # quotas, coût estimé
      retentionService.js           # purge TTL + S3
      promptRegistry.js             # prompts versionnés
      schemas.js                    # JSON Schema des sorties
  services/ai/
    contracts.js                    # interfaces Chat/Embedding/Speech
    orchestrator.js                 # routage, fallback, validation, usage
    adapters/openaiAdapter.js
    adapters/nvidiaAdapter.js
    adapters/geminiAdapter.js
    adapters/claudeAdapter.js
    adapters/deepseekAdapter.js
    adapters/ollamaAdapter.js
    adapters/sttDeepgramAdapter.js
    adapters/sttWhisperAdapter.js
    adapters/sttAssemblyAdapter.js
  workers/
    meetingRealtimeWorker.js
    meetingPostPipelineWorker.js
    meetingMemoryIndexWorker.js
    meetingRetentionWorker.js
    meetingAutomationWorker.js
  middleware/
    meetingRateLimit.js
    meetingAccess.js                # resolveCompanyAccess + permissions
```

Points d'intégration :

- `server.js` : monter `/v1/meetings`, initialiser le WebSocket gateway, enregistrer les workers si `WORKERS_ENABLED`.
- `rbacService.js` : ajouter les permissions `meetings:read`, `meetings:manage`, `meetings:memory:manage`, `meetings:settings:manage` aux rôles par défaut (owner, manager) — l'audit des rôles (`DEFAULT_ROLE_VERSION`) doit être incrémenté pour propager la mise à jour.
- `aiProviderService.js` : conserver l'existant (NVIDIA/OpenAI-compatible) et brancher le nouvel orchestrateur pour les tâches réunion ; ne pas casser les routes IA actuelles.
- `notificationEngine.js` : ajouter les types de notification et leurs préférences.
- `auditLogService.js` : tracer toutes les actions sensibles.
- Variables d'environnement à documenter dans `backend/.env.example` : fournisseurs IA/STT, `MEETINGS_*` (rétention par défaut, durée max, quotas par plan), `MEETINGS_ENCRYPTION_KEY`, `REDIS_URL`, `S3_*`, feature flags.

Feature flags : `meetings_ai_enabled` (global), `meetings_realtime_suggestions`, `meetings_coach`, `meetings_automation`, `meetings_enterprise_local_ai`. Réutiliser `FeatureFlag` existant.

---

## 11. Plan de développement par phases

Hypothèse d'équipe : 2 dev RN, 1–2 dev backend, 1 ingénieur IA/ML, 1 designer produit, 1 QA, 0,5 sécurité/compliance. Durées indicatives, chemin critique = mobile natif + STT temps réel + validation juridique.

### Phase 0 — Cadrage & preuves (2 semaines)

- Choix des fournisseurs STT/LLM (benchmark qualité FR/EN, latence, coût).
- Validation juridique du consentement (marchés cibles : Gabon/CEMAC, France/UE, US selon déploiement).
- Prototype interne : capture micro, streaming STT, transcript.
- Définition des prompts v0 et JSON Schema.
- Livrables : note de décision, POC, critères d'acceptation.

### Phase 1 — Socle données & API (3 semaines)

- Modèles Mongoose, migrations/index/TTL, permissions RBAC, feature flags.
- CRUD séances, consentement, brief pré-réunion v1 (données GoOn existantes + règles simples).
- Audit log, quotas de base.
- Livrables : API REST testée, tests unitaires/intégration, documentation.

### Phase 2 — Capture mobile & transcription (4 semaines)

- Écrans Hub, Brief, Consentement, Live (version transcription).
- Capture audio native iOS/Android, arrière-plan, reprise hors ligne.
- Transcript Ingest + WebSocket + STT streaming.
- Livrables : réunion enregistrée et transcrite de bout en bout sur appareil.

### Phase 3 — Temps réel & fin de réunion (4 semaines)

- Realtime Analyzer (heuristiques + LLM), insights et suggestions désactivables.
- Pipeline post-réunion : résumé, décisions, actions, questions, opportunités, risques, prochaines étapes.
- Écrans Traitement et Compte rendu.
- Livrables : compte rendu structuré en < 2 min après arrêt (objectif), sources cliquables.

### Phase 4 — Mémoire, suivi, coach (3 semaines) — **Beta Pro**

- Mémoire longue durée + brief enrichi + écran Mémoire.
- Propositions de suivi + approbation + création réelle (tâches, rappel, e-mail/SMS brouillon, événement calendrier).
- Coach IA (marqué « estimations IA »).
- Livrables : beta privée avec 10–30 entreprises pilotes.

### Phase 5 — Dashboard, automatisations, multi-fournisseurs (3 semaines) — **GA**

- Dashboard KPI et séries.
- Automatisations paramétrables, notifications intelligentes.
- Adaptateurs Gemini/Claude/DeepSeek/Ollama + routage par tâche + réglages fournisseur.
- Optimisation coûts, hardening, documentation, store listings (micro, arrière-plan, confidentialité).
- Livrables : version commerciale, App Store/Play Store conformes.

### Phase 6 — Enterprise & souveraineté (8–12 semaines)

- Déploiement dédié / auto-hébergé (Ollama, stockage client, clés client).
- SSO/SCIM (selon demande), journaux exportables, DPA, résidence des données, audits.
- SLA, support prioritaire, tests de charge enterprise.

### Phase 7 — Améliorations produit (continu)

- LiveKit pour réunions en ligne GoOn ; app imports (Zoom/Teams/Meet) selon demande ; intégrations CRM externes ; multi-langue avancée ; détection de signaux commerciaux ; mobile Live Activity / watch.

---

## 12. Estimation des coûts cloud

Hypothèses (à valider) : réunion moyenne 45 min, 2–3 participants, 12 réunions/utilisateur Pro/mois ; stockage audio optionnel 30 jours ; MongoDB Atlas ; API Node conteneurisée ; Redis géré ; S3 ; observabilité SaaS. **Hors coûts IA** (voir section 13). Montants en USD/mois, indicatifs.

| Poste | Pilote (≈100 entreprises, 2k réunions/mois) | Croissance (≈1k entreprises, 25k réunions/mois) | Échelle (≈10k entreprises, 250k réunions/mois) |
|---|---|---|---|
| API + workers (compute) | 80–200 | 400–900 | 2 500–6 000 |
| MongoDB Atlas | 60–150 | 300–600 | 1 800–5 000 |
| Redis / files | 10–30 | 50–120 | 300–900 |
| Stockage objet S3 (audio + exports) | 5–20 | 50–200 | 400–1 500 |
| CDN / bande passante | 5–20 | 30–100 | 200–800 |
| Observabilité (logs, traces, Sentry) | 30–80 | 150–350 | 800–2 000 |
| Secrets / KMS | 5–15 | 15–40 | 50–150 |
| Backups / divers | 10–30 | 50–150 | 300–800 |
| **Total hors IA** | **≈ 200–550** | **≈ 1 050–2 400** | **≈ 6 500–17 000** |

Notes :
- Les paliers MongoDB Atlas et S3 doivent être chiffrés avec les tarifs réels du fournisseur retenu.
- L'audio n'est pas facturé chez Expo Push ; les e-mails/SMS dépendent du volume (Twilio/SMTP existants).
- Un déploiement Enterprise dédié ajoute un coût fixe par client (nœuds dédiés, base dédiée, support) à définir au contrat.

---

## 13. Estimation des coûts IA

### 13.1 Hypothèses par réunion (45 min)

| Élément | Volume estimé |
|---|---|
| STT streaming + final | 45 min audio |
| LLM temps réel | ~15–25 appels courts, contexte borné (≈ 60–100k tokens en entrée cumulés, 8–15k en sortie) |
| LLM synthèse + actions + coach + mémoire | ≈ 20–35k tokens en entrée, 4–8k en sortie |
| Embeddings mémoire | ≈ 2–5k tokens |

### 13.2 Fourchettes par réunion

Tarifs indicatifs (à vérifier avant contrat) :

| Poste | Économique | Équilibré | Premium |
|---|---|---|---|
| STT (Deepgram/Whisper) | 0,004–0,006 $/min → **0,18–0,27 $** | **0,18–0,27 $** | **0,27–0,35 $** |
| LLM temps réel (mini/flash) | 0,01–0,03 $ | 0,02–0,05 $ | 0,05–0,15 $ |
| LLM synthèse/coach (fournisseur avancé) | 0,05–0,15 $ | 0,15–0,35 $ | 0,35–0,70 $ |
| Embeddings + retrieval | 0,001–0,005 $ | 0,002–0,008 $ | 0,005–0,015 $ |
| **Total AI / réunion** | **≈ 0,24–0,46 $** | **≈ 0,35–0,68 $** | **≈ 0,68–1,21 $** |

Recommandation de départ : STT standard + modèle mini en temps réel + modèle avancé uniquement pour la synthèse/le coach → **≈ 0,35–0,50 $ réunion**. Si un mode « sur mesure » ou un modèle local est activé, le coût marginal baisse (compute fixe) mais la qualité/latence doit être mesurée.

### 13.3 Volumes mensuels (à titre indicatif)

| Volume réunions / mois | Coût IA (équilibré ≈ 0,45 $) | Coût IA (premium ≈ 0,9 $) |
|---|---|---|
| 2 000 | ≈ 900 $ | ≈ 1 800 $ |
| 25 000 | ≈ 11 250 $ | ≈ 22 500 $ |
| 250 000 | ≈ 112 500 $ | ≈ 225 000 $ |

### 13.4 Leviers de réduction

- Modèles économiques pour le temps réel ; résumé long uniquement sur modèle avancé.
- Fenêtres de contexte bornées et dédupliquées ; cache de prompts stables ; éviter les appels par segment (batch de 15–30 s).
- Désactivation du coach/suggestions par défaut sur plans basiques ; transcription seule sur option « économie ».
- Quotas mensuels inclus par plan (minutes, réunions, tokens) + paiement à l'usage au-delà.
- Modèles locaux/Ollama pour Enterprise (coût matériel, pas de facturation au token).
- Compression audio (Opus 16–32 kbps) et purge agressive de l'audio.

---

## 14. Plan de montée en charge

| Palier | Objectif | Architecture | Points de vigilance |
|---|---|---|---|
| P0 — Pilote | ≤ 50 séances simultanées | 1 API + 1 worker, Mongo replica set, SQS/Redis simple | Qualité STT, coût, consentement |
| P1 — Beta | ≤ 300 simultanées | API auto-scalée (2–4), workers séparés par type, Redis, WebSocket sticky | Backlog post-réunion, latence WS |
| P2 — GA | ≤ 2 000 simultanées | Redis cluster + pub/sub WS, workers autoscalés par métrique (CPU, profondeur file), Mongo indexé | Coût STT, quotas, isolation multi-tenant |
| P3 — Échelle | ≤ 10 000 simultanées | Sharding Mongo par `companyId`, S3 lifecycle, régions multiples, cache lecture dashboard, pré-agrégats horaires | Résidence des données, coût observabilité |

Mesures et objectifs :

- **Latence** : premier transcript < 1,5 s (p95) ; rapport prêt < 2 min (p95) pour 45 min d'audio.
- **Fiabilité** : 99,9 % sur le démarrage de séance ; reprise automatique des jobs ; zéro perte de transcript (file locale + idempotence).
- **Capacité** : charge testée à 2× le pic prévu ; test de dégradation fournisseur (bascule modèle).
- **Coûts** : alerte budget par entreprise et par jour ; plafond dur en cas d'abus.
- **Isolation** : tests d'accès croisé inter-entreprises ; index et requêtes toujours préfixés `companyId`.

---

## 15. Analyse des risques

| Risque | Probabilité | Impact | Mitigation |
|---|---|---|---|
| Non-conformité consentement/enregistrement (lois locales) | Moyenne | Critique | Consentement explicite multi-participants, rappel légal, revue juridique par marché, signal visible/sonore, suppression facile, journal de preuve |
| Rejet App Store / Play Store (micro, arrière-plan, données sensibles) | Moyenne | Élevé | Textes de permission clairs, justification d'usage, politique de confidentialité, formulaires Data Safety/Privacy, tests de revue précoce |
| Transcription inexacte / hallucinations dans le compte rendu | Élevée | Élevé | Sources obligatoires, marquage « estimation IA », seuils de confiance, revue utilisateur avant action, évaluation sur jeux de test |
| Fuite de données audio/transcript | Faible | Critique | Chiffrement au repos/en transit, S3 privé, URLs signées, isolation `companyId`, RBAC, logs sans contenu, tests sécu, rotation des clés |
| Coût IA non maîtrisé | Moyenne | Élevé | Quotas par plan, modèles économiques, cache, alertes budget, plafonds durs, suivi `AIUsageLedger` |
| Limites OS (arrière-plan, verrouillage, batterie) | Élevée | Moyen | Foreground service Android, background audio iOS, indicateur permanent, tests appareils réels, mode dégradé explicite |
| Dépendance à un fournisseur IA/STT | Moyenne | Moyen | Orchestrateur multi-fournisseurs, fallback, contrats internes, tests de bascule |
| Perte de transcript en cas de coupure réseau | Moyenne | Moyen | File locale chiffrée, renvoi idempotent, reprise de séance |
| Dérive de la mémoire (faits obsolètes/contradictoires) | Moyenne | Moyen | Statut `stale`, source et date, correction/suppression, revue avant brief |
| Saturation des workers post-réunion | Moyenne | Moyen | Files séparées, priorité, autoscaling, retries exponentiels, backpressure |
| Accès croisé entre entreprises | Faible | Critique | RBAC `resolveCompanyAccess`, requêtes scopées `companyId`, tests d'isolation, revue de code sécurité |
| Qualité faible en environnement bruyant / langues multiples | Élevée | Moyen | Choix STT adapté, langue configurable, mode « à vérifier », fallback transcription manuelle |

---

## 16. Plan de sécurité et conformité

### 16.1 Modèle de menaces (STRIDE, résumé)

- **Spoofing** : Firebase ID tokens vérifiés côté serveur ; WebSocket authentifié ; expiration de session ; aucune confiance aux IDs fournis par le client.
- **Tampering** : validation stricte des payloads (schéma), idempotence, approbation liée au `payloadHash`.
- **Repudiation** : `AuditLog` pour chaque action sensible ; `traceId` bout en bout.
- **Information disclosure** : RBAC, isolation `companyId`, chiffrement, logs sans PII, URLs signées éphémères, suppression des données.
- **Denial of service** : rate limiting, quotas, limites de taille audio/transcript, timeouts fournisseurs, backpressure des files.
- **Elevation of privilege** : permissions vérifiées à chaque requête/job ; aucun rôle implicite ; tests d'accès.

### 16.2 Contrôles

- **AuthZ** : nouvelles permissions `meetings:read`, `meetings:manage`, `meetings:memory:manage`, `meetings:settings:manage` ; rôles par défaut mis à jour via `DEFAULT_ROLE_VERSION`.
- **Chiffrement** : TLS 1.2+ en transit ; chiffrement au repos (Atlas + S3 SSE-KMS) ; chiffrement applicatif des champs sensibles ; clés dans un secret manager, rotation annuelle, séparation par environnement.
- **Secrets** : aucune clé dans le dépôt ni dans les logs ; variables d'environnement/secret manager ; accès minimal.
- **Consentement** : texte versionné, hash, horodatage, participant, méthode ; révocation possible ; conservation de la preuve selon la loi applicable.
- **Rétention** : valeurs par défaut (audio 30 j, transcript 90 j, compte rendu 365 j, mémoire jusqu'à suppression), configurables par entreprise ; TTL + purge S3 ; suppression à la demande (séance, client, compte) sous 24 h avec preuve d'audit.
- **RGPD / vie privée** : bases légales documentées, DPA avec sous-traitants (IA, STT, cloud, e-mail/SMS), transferts internationaux encadrés, droits d'accès/rectification/effacement/portabilité, registre des traitements, minimisation (pas de copie de bases entières dans les prompts), aucune identification biométrique.
- **Fournisseurs IA** : opt-out d'entraînement quand disponible, région/zone de traitement, conservation nulle ou minimale, contrat et DPA, évaluation de risque, mode entreprise auto-hébergé.
- **Journalisation** : logs structurés sans PII ; accès aux logs restreint ; rétention logs 30–90 j.
- **Sécurité applicative** : validation d'entrée, protection injection/NoSQL, en-têtes de sécurité, dépendances à jour, scans SCA, revue de code, test d'intrusion avant GA.
- **Incident response** : runbook, contacts, délais de notification (ex. 72 h RGPD), notification aux clients concernés, post-mortem.
- **Sous-traitants** : liste publiée (cloud, base, stockage, STT, LLM, push, e-mail, SMS), évaluations et contrats.

> Avertissement : l'application doit afficher que l'utilisateur reste responsable du respect des lois d'enregistrement applicables dans sa juridiction. Les pays à consentement de tous les participants exigent que chaque personne soit informée et d'accord avant l'enregistrement.

---

## 17. Plan de tests

| Niveau | Cible | Exemples |
|---|---|---|
| **Unitaires** | Services backend, extraction, schémas, quotas, rétention | Validation des sorties JSON typées, mapping actions→`BusinessTask`, calculs dashboard, TTL/purge |
| **Contrat** | Orchestrateur et adaptateurs IA/STT | Réponses simulées OpenAI/Gemini/Claude/Ollama, fallback, timeout, erreurs, coût |
| **Intégration** | API + Mongo (testcontainers/mémoire) + RBAC | Consentement requis, accès inter-entreprises refusé, idempotence, suppression RGPD |
| **Temps réel** | WebSocket + flux audio simulé | Ordre des segments, reconnexion, reprise hors ligne, pause/reprise, débit |
| **E2E mobile** | Maestro/Detox sur appareils réels | Parcours avant→pendant→après, verrouillage écran, refus micro, perte réseau |
| **Performance/charge** | k6/artillery | 2× pic simultané, backlog post-réunion, latence p95, saturation Redis |
| **Sécurité** | OWASP, IDOR, rate limit, secrets | Accès croisé, rejeu, injection, URLs signées, logs sans PII, test d'intrusion |
| **Évaluation IA** | Jeux de données de réunions FR/EN annotées | Précision des décisions/actions/dates/montants, taux de faux positifs, hallucinations, latence, coût ; notation humaine + métriques |
| **Accessibilité** | Maestro/a11y + audits manuels | Contrastes, Dynamic Type, VoiceOver/TalkBack, reduced motion |
| **Conformité** | Checklist juridique et privacy | Consentement, rétention, suppression, DPA, formulaires store |
| **Résilience** | Chaos contrôlé | Panne fournisseur IA, panne Redis, coupure réseau, redémarrage worker |

Critères de sortie avant GA : zéro bug critique/haut ouvert, tests d'accès croisés verts, audit i18n à zéro, évaluation IA au-dessus des seuils définis (ex. ≥ 85 % de précision sur les décisions/actions sur le corpus de référence), test de charge 2× pic validé, avis juridique documenté.

---

## 18. Recommandations d'amélioration

1. **Packaging clair** : inclure un quota mensuel de minutes et de réunions dans les plans Pro/Enterprise (ex. Starter/Growth/Business + option minutes supplémentaires), avec consommation visible dans Réglages. Positionner le Meeting Assistant comme argument commercial principal du plan Pro.
2. **Time-to-value** : onboarding en 3 étapes (connecter calendrier/rendez-vous, autoriser le micro, faire une première réunion test). La première valeur doit arriver en < 10 minutes.
3. **Confiance** : afficher systématiquement les sources, permettre la correction du transcript, et noter les suggestions utiles/inutiles pour améliorer les prompts.
4. **Verticalisation** : packs de prompts et de briefs par secteur (immobilier/car rental, beauté, restauration, conseil, bâtiment) avec champs métier (devis, caution, créneaux, livrables).
5. **Intégrations** : Outlook/Google Calendar (ICS first), WhatsApp Business/e-mail pour le suivi, Stripe pour devis/factures, LiveKit pour les appels GoOn, connecteurs CRM externes en Enterprise.
6. **Mode entreprise** : offre « souveraine » auto-hébergée (Ollama + stockage client), journal d'audit exportable, DPA, rétention personnalisée, SSO plus tard.
7. **Boucle d'apprentissage** : utilisateur peut accepter/corriger les faits mémorisés ; les corrections servent d'exemples few-shot par entreprise (opt-in), sans entraîner de modèle global sur des données privées.
8. **KPIs produit** : taux d'activation (1re réunion dans les 7 jours), réunions/semaine/utilisateur actif, taux d'actions approuvées, taux de tâches terminées issues des réunions, temps gagné déclaré, rétention à 30/90 jours, coût IA par utilisateur actif, marge par plan.
9. **Mobile** : Live Activity iOS / notification Android avec boutons Pause/Arrêter, widgets « Prochaine réunion », Siri/Assistant shortcuts (phase ultérieure).
10. **Qualité IA** : registre de prompts versionnés, évaluations automatiques en CI sur corpus synthétique + réel anonymisé, boucle de feedback, seuils de confiance et refus propre quand le contexte est insuffisant.

---

## 19. Décisions ouvertes

1. **Fournisseur STT principal** (Deepgram/AssemblyAI/Whisper/Google) et langue de départ : à trancher après benchmark (phase 0).
2. **Modèle économique** : minutes incluses par plan, tarification à l'usage, remise annuelle.
3. **Juridictions de lancement** et texte de consentement validé par un juriste local.
4. **Résidence des données** (UE/US/Afrique) et région des fournisseurs IA.
5. **Audio conservé ou supprimé par défaut** (recommandation : supprimé par défaut, conservation opt-in 30 jours).
6. **Mode web** : consultation seule au lancement ou enregistrement navigateur (limité).
7. **Capture des appels GoOn via LiveKit** : phase 3 ou phase 7.
8. **Permissions RBAC** : qui, dans une entreprise, peut consulter les réunions (owner/manager par défaut ; rôle personnalisable).
9. **Cibles de précision IA** pour la sortie de beta (à fixer avec le corpus d'évaluation).

---

## 20. Références dépôt

- `GOON_MASTER_ARCHITECTURE.md` — architecture générale GoOn.
- `GOON_AI_ARCHITECTURE.md` — assistant IA métier, propositions d'actions, usage ledger.
- `GOON_DESIGN_SYSTEM.md` — design system et règles UI.
- `GOON_SECURITY_REPORT.md`, `GOON_PRODUCTION_READY.md`, `GOON_SCALABILITY_REPORT.md` — sécurité, production, scalabilité.
- `backend/services/aiProviderService.js` — fournisseurs IA existants (NVIDIA/OpenAI-compatible).
- `backend/services/rbacService.js` — permissions et accès entreprise.
- `backend/models/AI*.js`, `backend/models/BusinessTask.js`, `backend/models/Customer.js`, `backend/models/CalendarLink.js`.
- `frontend/navigation/AppNavigator.js`, `frontend/context/LanguageContext.js` — navigation et i18n.
