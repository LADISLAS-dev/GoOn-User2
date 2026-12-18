# GoOn AI — Guide utilisateur (Phase 3)

Ce guide décrit l'expérience de l'assistant exécutif GoOn : avant, pendant et après chaque réunion.
Les suggestions de l'IA sont indicatives et clairement signalées. Aucune action externe (email, SMS,
CRM, calendrier externe) n'est déclenchée automatiquement sans votre validation.

## Parcours global

```mermaid
flowchart TD
  A[Connexion GoOn Pro] --> B[AI Home]
  B --> C[Briefing du jour]
  B --> D[Préparer ma réunion]
  B --> E[Business Brain]
  B --> F[Recherche IA]
  B --> G[Tâches]
  B --> H[Suivi & relances]
  B --> I[Mémoire]
  B --> J[Dashboard exécutif]
  B --> K[Notifications]
  C --> C1[Agenda, réunions, clients à contacter]
  C --> C2[Tâches critiques, suivis, opportunités, risques]
  C --> C3[Recommandations IA + historique des briefings]
  D --> D1[Résumé client, historique, décisions]
  D --> D2[Ordre du jour recommandé, questions, documents]
  D --> E1[Question en langage naturel]
  E1 --> E2[Réponse + sources + niveau de complétude]
  H --> H1[Brouillons email/SMS]
  H1 --> H2{Validation explicite}
  H2 -- Valider --> H3[Validation enregistrée, aucun envoi automatique]
  H2 -- Refuser --> H4[Brouillon refusé, aucun envoi]
```

## 1. AI Home

L'écran **GoOn AI** affiche le résumé de la journée, le score de productivité, les prochaines réunions,
les tâches urgentes, les promesses à tenir, les décisions en attente, les clients prioritaires,
les opportunités, les risques, les rappels et les documents récents.

- Les widgets sont configurables : touchez un widget pour l'activer ou le désactiver. L'ordre et la
  visibilité sont enregistrés pour votre utilisateur.
- Les boutons d'accès rapide ouvrent le briefing, le Business Brain, la recherche, la préparation de
  réunion, les tâches, le suivi, la mémoire, le dashboard exécutif et les notifications.
- Le score de productivité est indicatif et calculé à partir des données GoOn accessibles.

## 2. Briefing du jour (Today's Brief)

Chaque matin, GoOn génère un briefing consultable et conservé dans l'historique :

- agenda du jour et réunions ;
- clients à contacter et tâches critiques ;
- suivis à effectuer, opportunités commerciales et risques ;
- documents utiles et recommandations IA.

Utilisez **Régénérer** pour actualiser le briefing du jour et **Consulter l'historique** pour revenir
à un briefing précédent. Si des données manquent, un bandeau signale que le briefing est partiel.

## 3. Assistant réunion (Meeting Assistant)

Trois onglets :

- **Préparer** : saisissez l'identifiant de la réunion ou arrivez depuis une réunion. GoOn prépare le
  résumé client, l'historique, les dernières décisions, les tâches ouvertes, les opportunités, les
  risques, les documents, les notes précédentes, un ordre du jour recommandé et des questions à poser.
- **Après réunion** : générez le résumé, les actions, les décisions, les brouillons email et SMS, les
  rappels, la checklist et la proposition CRM. Les brouillons restent des brouillons : **Valider**
  enregistre votre décision dans GoOn sans envoyer de message ; **Refuser** rejette le brouillon.
- **Coach IA** : désactivé par défaut. Confirmez le consentement des participants, ajoutez
  éventuellement un extrait de transcription, puis affichez des suggestions discrètes (informations
  client, rappels, objections, points oubliés). Chaque suggestion est marquée « Recommandation IA ».

## 4. Business Brain

Posez une question en langage naturel, par exemple :

- « Que savons-nous sur ce client ? »
- « Résume toutes les réunions avec cette entreprise. »
- « Qui devait envoyer le devis ? »
- « Quelles décisions ont été prises en novembre ? »
- « Quels projets sont bloqués ? »

La réponse cite ses sources (client, réunion, mémoire, tâche, document) et indique si elle repose sur
des informations incomplètes. GoOn utilise la recherche sémantique si des embeddings sont disponibles,
sinon une recherche par mots-clés expliquée dans la réponse. Une mention précise si un fournisseur IA
externe a été utilisé ou si la réponse est construite localement.

## 5. Recherche IA

- **Recherche globale** : recherche dans les réunions, tâches, mémoire, CRM, documents, clients,
  entreprises et notes. Filtres disponibles : sources, date de début/fin, projet, client, utilisateur
  et priorité. L'isolation multi-entreprise est appliquée : seule l'entreprise active est interrogée.
- **Langage naturel** : exemples « Montre-moi les réunions de lundi », « Qui a promis de rappeler ce
  client ? », « Quels sont mes dossiers urgents ? », « Quels clients n'ont pas répondu depuis deux
  semaines ? ». La réponse explique son niveau de complétude.

## 6. Tâches, suivi et notifications

- **Tâches** réutilise l'écran Tâches de l'entreprise (création, priorité, échéance, statut).
- **Suivi & relances** génère les propositions post-réunion et ne valide rien sans votre confirmation.
- **Notifications** réutilise le centre de notifications existant.

## 7. Mémoire d'entreprise

La mémoire est organisée en quatre niveaux :

- **personnelle** : visible uniquement par vous ;
- **équipe** : visible par votre équipe selon vos droits ;
- **entreprise** : visible par les utilisateurs autorisés de l'entreprise ;
- **client** : rattachée à un client, selon vos droits.

Pour ajouter une mémoire, renseignez un titre, un contenu et un niveau. Une mémoire d'équipe demande
un identifiant d'équipe ; une mémoire client demande un identifiant client. Activez **Sensible** pour
chiffrer le contenu au repos : le badge « Chiffrée » confirme le chiffrement. Les mémoires peuvent
être archivées (suppression logique).

## 8. Dashboard exécutif

Choisissez une portée (**Moi**, **Équipe**, **Entreprise**) et une période (7, 30 ou 90 jours).
Le dashboard présente :

- l'activité (réunions, réunions analysées, heures, tâches, décisions, mémoires, clients actifs) ;
- la performance commerciale (opportunités, réunions commerciales, clients prioritaires, suivis) ;
- la qualité des réunions (score moyen, confiance d'extraction, risques élevés) ;
- le suivi des engagements (actions, retards, taux de complétion) ;
- les tendances et, pour chaque indicateur, sa définition, son calcul et ses limites.

Les indicateurs sont indicatifs et ne remplacent pas une analyse financière ou juridique.

## Automatisations intelligentes (API / configuration)

Les automatisations (`task_creation`, `next_meeting_prep`, `follow_up_reminder`, `smart_reminder`,
`agenda_organization`, `agenda_generation`) restent désactivées tant que vous ne les approuvez pas
explicitement, sauf configuration explicite de l'entreprise. Elles ne déclenchent jamais d'envoi
externe automatique.

## Mode hors ligne et reprise

- Les écrans se rafraîchissent à chaque retour au premier plan (focus) et proposent un tirer-pour-
  actualiser.
- Les lectures (`GET`) bénéficient du cache hors ligne du client API existant ; en cas de coupure,
  les dernières données disponibles restent affichées avec un message d'erreur contrôlé.
- Les actions d'écriture (génération, validation, création de mémoire) nécessitent une connexion et
  affichent un message clair en cas d'échec, sans perdre la saisie en cours.

```mermaid
sequenceDiagram
  participant U as Utilisateur
  participant App as GoOn Expo
  participant API as Backend /ai
  participant Outbox as Event Outbox
  participant Audit as Audit
  U->>App: Ouvre AI Home
  App->>API: GET /ai/home
  API->>Audit: ai_home.read
  API->>Outbox: ai.home.viewed
  API-->>App: Dashboard + widgets + complétude
  U->>App: Prépare une réunion
  App->>API: POST /ai/meetings/:id/prepare
  API-->>App: Résumé client, décisions, risques, agenda
  U->>App: Valide un brouillon de suivi
  App->>API: POST /ai/meetings/:id/follow-up/validate { approved: true }
  API-->>App: Validation enregistrée, externalSendPerformed: false
```

## Limites et transparence

- Les réponses du Business Brain, les briefings, le coach et les propositions de suivi sont des
  recommandations indicatives ; vérifiez les sources avant toute décision importante.
- Les automatisations et le coach temps réel sont désactivés par défaut.
- Les données absentes ou non autorisées ne sont pas inventées : GoOn signale les informations
  incomplètes.

## 9. Actions IA et centre de validation (Phase 4)

GoOn ne se limite plus à informer : il prépare des actions que vous validez.

### Exemple : « Envoyer un devis au client vendredi »

1. Après une réunion, GoOn analyse les actions et décisions et propose par exemple : créer la tâche « Envoyer le devis », préparer l'email de suivi, créer un rappel, ajouter une note CRM, générer le compte rendu.
2. Ouvrez **Centre de validation** depuis l'écran GoOn AI (ou **Actions en attente**).
3. Pour chaque recommandation « GoOn recommande : », vous pouvez :
   - **Approuver** : l'action passe en `approved` et le worker l'exécute.
   - **Modifier** : changez le titre/résumé avant validation (le contenu est revalidé).
   - **Refuser** : l'action est annulée et le refus est conservé.
   - **Reporter** : choisissez une nouvelle échéance (report d'un jour proposé par défaut).
4. Une fois exécutée, l'action apparaît dans **Historique des actions** avec son statut et la possibilité d'annuler si elle est réversible.

### Écrans disponibles

- **Actions en attente** : file des actions à traiter, avec exécution manuelle possible d'une action approuvée.
- **Centre de validation** : synthèse (proposées, acceptées, refusées, temps gagné) et actions recommandées.
- **Historique des actions** : filtres par statut, statistiques (temps estimé gagné, erreurs, coût IA) et rollback.
- **Brouillons de communication** : générez un email de suivi, une réponse, une adaptation de ton, un SMS ou une notification interne. Aucun message externe n'est envoyé sans validation ; le consentement SMS est contrôlé.
- **Règles d'automatisation** : activez des modèles (réunion terminée, client créé, facture en attente) ou créez vos workflows. Un workflow doit être approuvé et ne crée que des propositions d'actions.
- **Workflow Builder** : choisissez un événement déclencheur, ajoutez jusqu'à 12 étapes, enregistrez et approuvez.

### Bonnes pratiques

- Vérifiez toujours l'email/SMS avant d'approuver : le rollback d'un message déjà remis au fournisseur est logique, pas physique.
- Le mode CRM automatique est réservé au propriétaire de l'entreprise et exige un accord explicite.
- Les actions reportées restent dans le centre de validation.
- Les erreurs temporaires sont réessayées automatiquement (retry) ; les refus de consentement ou permissions ne sont pas rejoués.

## Phase 5 — Guide utilisateur

Depuis l'écran **GoOn AI**, de nouveaux raccourcis donnent accès aux fonctionnalités Phase 5 :

- **Business Brain 2.0** (`AIBusinessBrain`) : posez une question sur votre entreprise, consultez les sources et les insights récents. Accès direct au Copilot exécutif, à la recherche entreprise et au graphe mémoire.
- **Recherche entreprise** (`EnterpriseSearch`) : interrogez vos réunions, documents et clients. Chaque réponse cite ses sources internes avec un niveau de confiance. Vous pouvez aussi indexer un document (titre + contenu). Sans fournisseur IA, la recherche par mots-clés prend le relais automatiquement.
- **Copilot exécutif** (`ExecutiveCopilot`) : consultez le **Daily CEO Brief** : revenus, clients importants, problèmes, opportunités, actions urgentes et risques. Choisissez la période (7, 30 ou 90 jours) et ouvrez le centre de validation pour traiter les actions.
- **Graphe mémoire** (`MemoryGraph`) : visualisez les nœuds (client, réunion, décision, tâche, document, action, résultat, préférence, insight) et leurs relations, filtrez par type, créez un nœud (standard ou sensible/chiffré) et archivez les nœuds obsolètes.
- **Analyses IA & ROI** (`AIAnalytics`) : suivez le temps gagné, les actions IA, les coûts, le ROI estimé, l'adoption et la qualité IA. Évaluez la qualité, lancez l'apprentissage des retours et donnez un feedback rapide (utile / peu utile).
- **Workflows autonomes** (`WorkflowAutomation`) : listez vos workflows, approuvez-les, planifiez-les (heure/jour/semaine), testez un déclenchement ou la détection d'anomalies. Aucune action externe (email, SMS, notification) n'est envoyée sans permission, consentement et validation humaine.

Notes : les fonctionnalités Phase 5 sont soumises à des feature flags (activation par entreprise/utilisateur). Les actions proposées restent toujours sous votre contrôle.
