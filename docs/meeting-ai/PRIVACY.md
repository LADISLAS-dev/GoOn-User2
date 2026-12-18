# Phase M — Privacy & Compliance Layer

GoOn fournit des mécanismes techniques de confidentialité configurables par entreprise et par réunion.
Ils aident à respecter les politiques internes et les obligations applicables, sans certifier automatiquement
la conformité à une réglementation particulière. Chaque organisation doit configurer, vérifier et valider
ses propres obligations.

## Privacy profiles

Profils disponibles : `standard`, `medical`, `legal`, `financial`, `hr`, `government`, `custom`.

Chaque profil définit :

- la durée de conservation (transcriptions, audio, mémoire) ;
- le chiffrement obligatoire ou non et son périmètre ;
- le masquage des données et les catégories concernées ;
- les rôles et utilisateurs autorisés ;
- l'autorisation d'export et de partage (dont le partage public) ;
- l'autorisation des appels IA externes et la liste des fournisseurs autorisés ;
- les exigences de consentement.

La politique effective combine : profil Standard par défaut → profil entreprise (`PrivacyProfile`, portée `company:<id>`) → surcharge réunion (`PrivacyProfile`, portée `meeting:<id>`). Une surcharge réunion peut être supprimée pour réhériter de la politique entreprise.

## Medical Privacy Strategy

Le profil `medical` applique des garde-fous non désactivables :

- chiffrement AES-256-GCM obligatoire des transcriptions, résumés, mémoires et métadonnées audio ;
- journalisation complète des accès ;
- accès limité aux rôles/utilisateurs autorisés ;
- partage et partage public interdits ;
- fournisseurs IA externes désactivés par défaut (`local_only`, fournisseur `local`) ;
- mode local/privé disponible lorsqu'un modèle local est configuré ;
- suppression automatique selon la rétention de la politique (`retentionExpiresAt` + TTL existants) ;
- export contrôlé et journalisé (version masquée par défaut).

Si `MEETING_ENCRYPTION_KEY` manque alors qu'une politique exige le chiffrement, les traitements audio/IA échouent explicitement (`PRIVACY_ENCRYPTION_CONFIGURATION_MISSING`).

## AI privacy modes

- `local_only` : seul un fournisseur local/privé est autorisé.
- `private_cloud` : fournisseurs autorisés par la politique uniquement.
- `approved_providers` : fournisseurs explicitement listés dans `allowedAiProviders`.
- `standard` : fournisseurs autorisés par les réglages, sauf si `externalAllowed=false`.

Une tentative d'appel vers un fournisseur non autorisé est bloquée avant le coût guard et tout appel réseau, avec événement d'audit `privacy.ai.blocked`.

## Sensitive data detection

`backend/services/privacy/sensitiveDataService.js` détecte avec un niveau de confiance et un niveau de gravité :

- `medical` : diagnostics, traitements, ordonnances, termes médicaux ;
- `financial` : montants, comptes bancaires, RIB/BIC ;
- `personal_identifiers` : NIR/sécurité sociale, identifiants ;
- `contact` : e-mails, téléphones, adresses ;
- `documents` : passeports, CNI, SIRET/SIREN/TVA ;
- `account` : IBAN, cartes bancaires ;
- `names` : noms connus, civilités, noms complets ;
- catégories personnalisées (`customCategories` : mots-clés et expressions régulières).

Traitements configurables : `report`, `mask`, `tokenize`, `encrypt`, `ignore`. Les valeurs brutes ne sont pas exposées par défaut dans les rapports.

## Data redaction

`backend/services/privacy/dataRedactionService.js` :

- masque noms, téléphones, e-mails, identifiants, comptes, données médicales/financières, documents, adresses et champs personnalisés ;
- produit des jetons stables (`[EMAIL_1]`, `[NAME_1]`, …) ;
- ne modifie jamais les segments sources ;
- conserve l'original chiffré (`encryptOriginalText` / `decryptOriginalText`, `goonenc:vN:...`) ;
- fournit une version masquée aux traitements IA lorsque `useRedactedTextForAi=true` ;
- stocke la version originale chiffrée dans `MeetingIntelligence.privacy.encryptedOriginal` et n'utilise que la version masquée dans le pipeline d'intelligence.

## Consent verification

Avant tout traitement audio/transcription/IA, `backend/services/privacy/privacyConsentService.js` vérifie :

1. consentement actif (`MeetingConsent`, non révoqué, non expiré) ;
2. participants autorisés et, si requis, consentement de tous les participants ;
3. profil de confidentialité applicable ;
4. autorisation du fournisseur externe si nécessaire.

En cas d'échec : traitement bloqué, événement `privacy.consent.blocked` ou `privacy.ai.blocked` (PrivacyEvent + AuditLog), message explicite avec code (`PRIVACY_CONSENT_REQUIRED`, `PRIVACY_PARTICIPANT_CONSENT_MISSING`, `PRIVACY_PARTICIPANT_NOT_AUTHORIZED`, `PRIVACY_EXTERNAL_AI_FORBIDDEN`, `PRIVACY_AI_PROVIDER_NOT_ALLOWED`).

## Access control & audit

Permissions RBAC ajoutées :

- `meetings:transcript:read`
- `meetings:summary:read`
- `meetings:recording:read`
- `meetings:share`
- `meetings:export`
- `meetings:delete`
- `meetings:restore`
- `meetings:anonymize`
- `meetings:privacy:manage`

Chaque action passe par `privacyAccessService.authorizePrivacyAccess`, qui cumule RBAC, restrictions du profil (`allowedRoles`, `authorizedUserIds`, `restrictToAuthorized`, `exportAllowed`, `sharingAllowed`) et journalisation.

Modèle `PrivacyEvent` : type d'événement, action, résultat (`allowed`, `blocked`, `recorded`, `failed`), code raison, profil, mode IA, fournisseur, ressource, métadonnées, IP/User-Agent. Les événements sont aussi reflétés dans `AuditLog` pour les actions autorisées par la whitelist.

## Compliance report

`GET /meetings/privacy/compliance-report?companyId=&from=&to=&meetingId=`

Le rapport agrège : accès autorisés/refusés, exports, suppressions, restaurations, anonymisations, mises à jour de politique, événements de consentement, événements IA, analyses de données sensibles et masquages. Il contient `complianceClaim: false` et un avertissement explicite : il ne constitue pas une certification réglementaire.

## API endpoints

- `GET /meetings/privacy/profiles`
- `GET /meetings/privacy/profile?companyId=`
- `PATCH /meetings/privacy/profile` — `meetings:privacy:manage`
- `GET /meetings/privacy/compliance-report` — `meetings:privacy:manage`
- `GET /meetings/sessions/:sessionId/privacy`
- `PATCH /meetings/sessions/:sessionId/privacy` — surcharge réunion (`reset: true` ou `DELETE` pour réinitialiser)
- `DELETE /meetings/sessions/:sessionId/privacy`
- `POST /meetings/sessions/:sessionId/privacy/verify`
- `POST /meetings/sessions/:sessionId/privacy/scan`
- `POST /meetings/sessions/:sessionId/privacy/redact-preview`
- `GET /meetings/sessions/:sessionId/transcript` — `meetings:transcript:read`
- `GET /meetings/sessions/:sessionId/summaries` — `meetings:summary:read`
- `POST /meetings/sessions/:sessionId/export` — `meetings:export`
- `DELETE /meetings/sessions/:sessionId/data` — `meetings:delete`
- `POST /meetings/sessions/:sessionId/restore` — `meetings:restore`
- `POST /meetings/sessions/:sessionId/anonymize` — `meetings:anonymize`

## Tests

`backend/tests/meeting-ai-phaseM.test.js` couvre profils, modes IA, politiques entreprise/réunion, détection sensible, masquage, chiffrement, consentement, contrôle d'accès, journalisation, rapport de conformité, blocage IA et routes.

## Limites

- Les mécanismes techniques ne remplacent pas une validation juridique par l'organisation.
- Le chiffrement au repos des fichiers audio dépend du fournisseur de stockage ; GoOn transmet les métadonnées d'exigence (`encryptionVersion`, `audioEncryption`, `serverSideEncryption`) et exige la clé applicative.
- Les profils intégrés fournissent des valeurs par défaut ; toute adaptation doit être validée par l'organisation.

---

## Phase 3 — Confidentialité de l'AI Experience & Business Brain

### Niveaux de mémoire d'entreprise

`MeetingMemory` porte désormais `memoryLevel` :

- `personal` : visible uniquement par `ownerId` (propriétaire), jamais par les autres membres.
- `team` : visible par les membres de l'équipe (`teamId`) selon les droits et le rôle.
- `company` : visible par les utilisateurs autorisés de l'entreprise.
- `client` : rattachée à un `customerId`, visible selon les droits et le Privacy Layer.

Les filtres d'accès sont construits par `enterpriseMemoryService` à partir de l'identité, de l'équipe, du rôle manager et des niveaux autorisés. Une tentative d'accès hors périmètre renvoie `403 MEMORY_ACCESS_DENIED` ; une mémoire absente de l'entreprise renvoie `404 MEMORY_NOT_FOUND`.

### Chiffrement

- Mémoire `sensitive: true` ou politique de confidentialité exigeant le chiffrement : contenu chiffré AES-256-GCM au repos via `privacyEncryptionService` / `encryptionService` versionné.
- Sans clé configurée : `503 MEMORY_ENCRYPTION_CONFIGURATION_MISSING`, aucune donnée en clair n'est enregistrée.
- Les réponses API ne renvoient que le contenu déchiffré aux utilisateurs autorisés ; les journaux d'audit et événements n'incluent jamais le contenu.

### Coach, suivi et automatisations

- Coach temps réel : consentement obligatoire (`consentGranted` ou `consentConfirmed`), sinon `403 PRIVACY_CONSENT_REQUIRED`. Les suggestions sont étiquetées recommandations IA et peuvent être rédigées selon le profil de confidentialité.
- Préparation et post-réunion : rédaction des contenus sensibles par `applyRedactionIfNeeded` ; aucune donnée hors entreprise.
- Brouillons email/SMS et proposition CRM : jamais envoyés ou appliqués automatiquement ; validation explicite de l'utilisateur requise et tracée.
- Automatisations : désactivées par défaut ; approbation utilisateur ou configuration explicite entreprise obligatoire ; aucun envoi externe automatique.
- Business Brain, recherche conversationnelle et recherche globale : réponses basées uniquement sur les données accessibles à l'utilisateur, avec mention explicite de complétude et de sources ; la recherche sémantique utilise les embeddings existants et bascule en mots-clés avec explication du repli.

## Phase 4 — Confidentialité de l'AI Action Layer

### Principes

- Chaque route d'action, d'assistant et de workflow vérifie la politique de confidentialité d'entreprise via `privacyPolicyService.resolveRuntimePolicy` puis `privacyAccessService.authorizePrivacyAccess` avant tout traitement.
- Les données métier ne sortent que par des actions explicitement validées ; les brouillons email/SMS/notification restent internes (`requiresValidation: true`, `externalSendPerformed: false`).
- Le contenu envoyé au fournisseur est limité au payload normalisé de l'action approuvée.
- Les actions utilisent `companyId` + `userId` pour l'isolation multi-tenant ; une action d'une autre entreprise renvoie 404.

### Consentement et canaux

- SMS : consentement vérifié au brouillon (avertissement si absent) et bloquant à l'exécution (`SMS_CONSENT_REQUIRED`) sauf consentement opt-in ou `consentGranted` approuvé.
- Email : aucune transmission externe sans approbation ; résumé avant envoi disponible.
- Notifications/push et rappels internes : contenu limité, métadonnées d'action tracées, pas d'envoi externe.

### Données sensibles et documents

- Les documents générés conservent l'auteur IA, la date, la source et la version dans un en-tête de métadonnées.
- Le rollback CRM restaure uniquement les champs précédemment modifiés et supprime les contacts créés par l'IA.
- Les journaux d'audit et historiques ne stockent ni secrets ni pièces jointes ; les motifs sont tronqués.

### Limites

- Les messages email/SMS déjà remis à un fournisseur ne peuvent pas toujours être supprimés physiquement ; l'annulation logique est tracée.
- La politique de confidentialité doit être configurée par entreprise pour restreindre davantage les actions ; par défaut les contrôles RBAC/validation/audit restent actifs.

## Phase 5 — Confidentialité

- **Isolation multi-entreprise** : tous les modèles Phase 5 portent `companyId` et toutes les requêtes filtrent dessus (testé : graphe, RAG, feedback, analytics, workflows).
- **Politiques d'accès mémoire** : `MemoryAccessPolicy` (scope company/role/user/client/meeting ; tiers, types de nœuds, rôles autorisés, lecture/écriture/partage/export, rétention). `memoryRetrievalService` applique les politiques applicables (refus si une politique applicable interdit ou restreint le rôle).
- **Chiffrement** : contenu des nœuds sensibles ou soumis à une politique `requireEncryption` stocké chiffré (`goonenc:v1:...`) via `encryptionService` ; le contenu en clair n'est jamais archivé ni renvoyé sans lecture autorisée.
- **RAG & confidentialité** : chaque document porte `sensitivity` et `privacyProfileKey` ; le routeur applique la politique runtime via `authorizePrivacyAccess` ; les valeurs sensibles connues et PII sont redactées en sortie.
- **Accès routier** : RBAC + feature flag + politique de confidentialité + audit pour chaque endpoint Phase 5.
- **Rétention/purge** : `pruneExpiredMemoryNodes` archive les nœuds expirés ou de faible qualité ; les nœuds peuvent porter `expiresAt`.
- **Moindre privilège** : aucune action externe automatique ; consentement et permission explicites requis pour les étapes externes des workflows.
