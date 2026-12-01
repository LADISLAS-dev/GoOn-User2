# GoOn — Architecture générale

> **Document maître de référence**  
> Version du document : 1.0  
> Dernière vérification du dépôt : 22 novembre 2026  
> Audience : équipe produit, développement, opérations, sécurité et assistants IA travaillant sur GoOn.

---

## Statut et règles de lecture

Ce document décrit l’architecture observée dans le dépôt GoOn au moment de sa rédaction. Le code est la source de vérité lorsqu’un guide, une capture ou un commentaire diverge du comportement implémenté.

Les mentions **Implémenté** décrivent un comportement trouvé dans le code ou ses tests. Les mentions **Cible** ou **À confirmer** ne doivent pas être présentées comme des fonctions opérationnelles sans vérification supplémentaire. Les guides spécialisés conservent leurs détails propres; ce document les indexe au lieu de les recopier intégralement.

Avant une modification :

1. Identifier le flux existant et son composant propriétaire.
2. Réutiliser les services, modèles, routes, permissions et conventions existants.
3. Vérifier les usages User et Pro, ainsi que les secteurs concernés.
4. Ne créer une collection, route, abstraction ou dépendance que si le besoin ne peut pas être traité par un contrat existant.
5. Préserver les données et changements non liés à la tâche.
6. Valider le comportement touché, pas seulement la compilation.

## Sommaire

1. [Vision et périmètre](#1-vision-et-périmètre)
2. [Contexte système](#2-contexte-système)
3. [Structure du dépôt](#3-structure-du-dépôt)
4. [Application mobile et navigation](#4-application-mobile-et-navigation)
5. [Templates métier et vitrines](#5-templates-métier-et-vitrines)
6. [Backend et contrats API](#6-backend-et-contrats-api)
7. [Authentification, propriété et permissions](#7-authentification-propriété-et-permissions)
8. [Données et modèles MongoDB](#8-données-et-modèles-mongodb)
9. [Parcours opérationnels](#9-parcours-opérationnels)
10. [Notifications](#10-notifications)
11. [Paiements](#11-paiements)
12. [Médias et fichiers](#12-médias-et-fichiers)
13. [IA et contenu assisté](#13-ia-et-contenu-assisté)
14. [Design system, thèmes et localisation](#14-design-system-thèmes-et-localisation)
15. [Sécurité et confidentialité](#15-sécurité-et-confidentialité)
16. [Exécution, configuration et déploiement](#16-exécution-configuration-et-déploiement)
17. [Tests, validation et diagnostic](#17-tests-validation-et-diagnostic)
18. [Écarts connus et précautions](#18-écarts-connus-et-précautions)
19. [Procédure d’ajout de fonctionnalité](#19-procédure-dajout-de-fonctionnalité)
20. [Guides spécialisés et références](#20-guides-spécialisés-et-références)

## 1. Vision et périmètre

GoOn est une application mobile/web qui relie des entreprises et leurs clients. Une même entreprise peut publier une vitrine, gérer des prestations ou produits, recevoir des demandes et exploiter un espace professionnel avec des modules activables.

Le système comporte deux expériences liées au même compte et aux mêmes données :

- **User** : découverte d’entreprises, consultation de vitrines, rendez-vous, commandes, messages et notifications.
- **Pro** : gestion d’entreprise, équipe, prestations, produits, commandes, clients, documents, tâches, workflows, facturation, paiements et activité, selon les modules disponibles.

L’entreprise, son propriétaire et ses modules sont la source de vérité. Les composants de vitrine ne doivent pas créer une seconde copie des données métier. Les opérations sensibles sont validées par le backend et les permissions, même si le frontend masque ou désactive un bouton.

### Principes produit

- Conserver un parcours manuel quand une aide IA est proposée.
- Faire d’un brouillon un brouillon : aucune suggestion IA ne doit être publiée ou appliquée silencieusement.
- Afficher les données réellement disponibles; distinguer clairement données manquantes, erreur réseau et aperçu de démonstration.
- Garder les secteurs distincts : une boutique n’est pas un catalogue de services, et un restaurant n’est pas une boutique générique.
- Construire les nouveaux parcours avec les outils de l’entreprise et les rôles existants plutôt que des règles parallèles.

## 2. Contexte système

```mermaid
flowchart LR
  U[Client User] --> Expo[Application Expo]
  P[Propriétaire / employé] --> Expo
  Expo --> FB[Firebase Authentication]
  Expo --> API[API Express]
  FB -->|Firebase ID token| API
  API --> RBAC[Accès entreprise et RBAC]
  API --> Domain[Services métier GoOn]
  Domain --> Mongo[(MongoDB / Mongoose)]
  API --> Push[Expo Push Service]
  API --> Stripe[Stripe Connect]
  API --> PayPal[PayPal Commerce Platform]
  API --> Media[Cloudinary / uploads locaux]
```

La vue mobile est construite avec React Native et Expo. Le client appelle une API Node.js/Express; celle-ci vérifie les tokens Firebase et lit/écrit MongoDB via Mongoose. Des services externes assurent l’identité, les push, les paiements et certains stockages média.

Le serveur Express est lancé par `backend/server.js`. Le `server.js` à la racine délègue à `backend/server.js`; il ne constitue pas un second backend.

### Limites de responsabilité

| Couche | Responsabilité | Ne doit pas devenir |
|---|---|---|
| Écran / composant React Native | Présentation, état local d’interaction, validation ergonomique | Autorité sur les permissions, prix final ou stock final |
| Service frontend (`frontend/services`) | Appels API, sérialisation client, accès Firebase côté client | Stockage d’un secret serveur ou règle métier de sécurité |
| Route Express | Authentification, validation HTTP, résolution d’accès, réponse | Conteneur de logique métier dupliquée dans plusieurs routes |
| Service backend | Règles métier réutilisables, calculs et orchestration | Décision fondée sur une valeur d’identité fournie par le modèle |
| Modèle Mongoose | Contrat persistant, contraintes et index | Remplacement du contrôle d’accès ou du service applicatif |

## 3. Structure du dépôt

### Frontend actif

Le projet Expo actif se trouve sous `frontend/` :

- `frontend/App.js` : racine React, splash, providers, Error Boundary.
- `frontend/navigation/AppNavigator.js` : navigation RootStack, User et Pro.
- `frontend/screens/` : écrans User et Pro, dont certaines paires gardent des responsabilités proches mais des interfaces distinctes.
- `frontend/components/` : composants de vitrine, restaurant, retail, expérience beauté/services et contrôles partagés.
- `frontend/context/` : utilisateur, notifications, langue et thème.
- `frontend/services/api.js` : client Axios et fonctions d’accès à l’API.
- `frontend/services/` et `frontend/utils/` : auth, notifications, devise, médias, tarification et autres fonctions partagées.
- `frontend/android/`, `frontend/ios/` : projets natifs; ne pas modifier leur génération manuelle sans raison et sans vérifier le workflow Expo.

Le dossier racine `GoOn-Pro/` est vide dans l’état vérifié. Les écrans Pro actifs sont des copies/composants `Pro*` dans `frontend/`, sélectionnés par `AppNavigator.js`.

### Backend actif

`backend/` contient :

- `server.js` : initialisation Express, middlewares, routes et services démarrés.
- `config/database.js` : connexion MongoDB et vérification/nettoyage de certains index hérités.
- `middleware/` : auth Firebase, upload, et autres gardes HTTP.
- `models/` : schémas Mongoose.
- `routes/` : endpoints HTTP, répartis par domaine.
- `services/` : RBAC, modules, paiements, devises, commandes, notifications, médias, IA, templates et règles métier.
- `controllers/` : contrôleurs de domaines qui en ont besoin.
- `tests/` : tests `node:test` sur des services et règles isolées.

### Fichiers de documentation existants

Le dépôt conserve plusieurs guides opérationnels orientés notifications et production. Ils restent utiles pour leurs sujets spécifiques, mais ne remplacent pas cette architecture générale. Les documents AI et Design System sont des compléments spécialisés.

## 4. Application mobile et navigation

### Racine React

`frontend/App.js` initialise le conteneur de gestes, le splash animé, la langue, le thème, la session utilisateur, les notifications, le provider de safe area, l’Error Boundary puis `AppNavigator`.

Ordre actuel conceptuel :

1. Splash temporisé.
2. `LanguageProvider` et `ThemeProvider`.
3. `AppErrorBoundary` et `GestureHandlerRootView`.
4. `UserProvider`, `NotificationProvider`, `SafeAreaProvider`.
5. `AppNavigator`.

L’Error Boundary capte une erreur de rendu React et offre une relance locale. Il n’intercepte pas les erreurs API ou les rejets asynchrones qui doivent être traités par les écrans/services.

### Deux modes

`AppNavigator.js` persiste la clé `@goon:app-mode` dans AsyncStorage. Le mode bascule lorsque la route supérieure devient `UserHome` ou `ProHome`.

- User sélectionne `HomeScreen`, `CategoryCompaniesScreen`, `CreateCompanyScreen`, `MyCompanyScreen`, les écrans publics et `CustomTabBar`.
- Pro sélectionne les homologues `Pro*`, `ProCategoryCompaniesScreen`, `ProCompanyDetailScreen`, les dashboards et `ProCustomTabBar`.
- Chaque mode possède son `MainTabs` et son stack entreprise imbriqué.
- `CompanyDetail` / `ProCompanyDetail` reçoit l’identifiant d’entreprise et les paramètres de flux d’onboarding nécessaires.

Ces deux barres d’onglets partagent un objectif mais ne sont pas un composant commun. Une correction visuelle peut ne s’appliquer qu’à un mode; vérifier User et Pro séparément.

### Session utilisateur

`UserContext` écoute Firebase Auth, récupère ou crée le profil MongoDB, met à jour le token push, puis met en cache une copie client dans AsyncStorage. Le profil client contient l’ID MongoDB (`_id`) et l’UID Firebase (`firebaseUid`), qui ne sont pas interchangeables.

Le cache ne remplace pas l’API pour l’autorisation. Le frontend ne doit pas inférer qu’un utilisateur peut modifier une entreprise à partir d’un champ UI ou d’une route seule.

## 5. Templates métier et vitrines

Deux concepts distincts configurent la présentation :

1. **Famille de plateforme (`platformConfig`)** : modèle opérationnel et modules disponibles (`commerce`, `services`, `marketplace`, `back_office`).
2. **Expérience métier (`businessExperience`)** : ordre et titres de sections d’une vitrine, parmi les layouts `restaurant`, `catalog`, `booking`, `portfolio`, `consulting`, `professional`.

Ne pas confondre catégorie métier, famille de plateforme, module activé et layout de vitrine. Les catégories par ID sont réutilisées par le frontend et le backend; leurs ensembles ne sont pas tous identiques, donc toute modification doit mettre à jour et tester les résolveurs concernés.

### Expériences visibles

- Restaurant : `PublicRestaurantMenuExperience` dans le parcours User; expérience/menu restaurant spécifique dans Pro. Le menu réutilise le modèle Product et ses propriétés de disponibilité, prix, promotions et tags.
- Retail/catalogue : `PublicRetailStorefront` affiche le catalogue public, la couverture, recherche, catégories, favoris, détail, tailles/couleurs, panier et checkout. Le mode d’aperçu Tech Galaxy est limité au développement et ne doit pas créer de vraies commandes.
- Services, beauté, location, portfolio, conseil, professionnel : `BeautyFashionProfileExperience` réunit une expérience de réservation, de découverte ou de demandes, avec variations par secteur et layout. En Pro, le composant reçoit `mode="pro"` et les callbacks de gestion.
- Écran entreprise générique : `CompanyDetailScreen` et `ProCompanyDetailScreen` coordonnent les sections et délèguent aux composants spécialisés.
- Marketplace : les annonces disposent de leur propre modèle, endpoints et écrans de découverte; ne pas les traiter comme un simple service ou produit.

Les sections publiques sont filtrées par les secteurs, modules et configuration d’expérience. Une section inadaptée ne doit pas être forcée pour donner une impression de contenu.

### Business Followers (première tranche)

`BusinessFollower` stocke une relation unique par utilisateur et entreprise. La vitrine User propose Follow/Unfollow; les routes `GET /companies/:id/follow-status`, `PUT /companies/:id/follow` et `DELETE /companies/:id/follow` exigent une session et une entreprise publique pour l'abonnement. Le statut et le nombre sont exposés, jamais la liste des abonnés. Les événements `USER_FOLLOWED_BUSINESS` et `USER_UNFOLLOWED_BUSINESS` sont émis de façon idempotente. Le consommateur `PRODUCT_CREATED` notifie les followers actifs pour un produit encore public/disponible, en respectant les préférences générales et digest; il n'utilise pas encore l'Interest Score ni la proximité.

### Médias et contenu propriétaire

Le nom, la description, les médias de couverture/carrousel/galerie et les informations de services ou produits proviennent des données de l’entreprise. Les libellés de navigation restent des chaînes localisées de l’application; ils ne sont pas des champs éditoriaux du propriétaire.

Le propriétaire gère les photos produit depuis l’inventaire retail. Les tailles, couleurs et le statut « produit vedette » sont enregistrés avec le produit et exposés par l’API publique. Les variantes d’une commande sont conservées sur chaque ligne et validées côté backend.

## 6. Backend et contrats API

### Bootstrap

`backend/server.js` configure CORS, parseurs JSON/urlencoded, statique `/uploads`, enregistre les routes, connecte MongoDB puis synchronise les catalogues BusinessType, modules et permissions. Il démarre aussi les services de rappel de rendez-vous, digest de notifications et keep-alive.

Préfixes montés (liste indicative vérifiée dans le bootstrap) :

| Préfixe | Domaine |
|---|---|
| `/users`, `/notifications` | profils, préférences et notifications |
| `/appointments` | rendez-vous et états associés |
| `/companies` | profil entreprise, services, expérience, modules |
| `/products` | produits, inventaire et catalogues public restaurant/retail |
| `/sales-orders`, `/invoices` | commandes, paiements et factures |
| `/payment-accounts`, `/payment-methods`, `/online-payments` | onboarding prestataire, cartes et checkout |
| `/marketplace` | annonces et favoris |
| `/recommendations` | recommandations déterministes de boutiques pour User |
| `/customers`, `/employees`, `/audit-logs` | CRM, équipe et journal d’activité |
| `/business-types`, `/admin` | catalogue secteur et administration |
| `/tasks`, `/workflows`, `/documents` | back-office |
| `/promotions`, `/loyalty`, `/procurement`, `/exchange-rates` | domaines opérationnels complémentaires |
| `/ai` | assistants et fonctionnalités IA |

Les routes ne forment pas toutes une API uniforme historique. Certains endpoints renvoient directement un objet, d’autres un wrapper `{ success, data }`. Vérifier le contrat réel et réutiliser les helpers déjà présents dans `frontend/services/api.js` avant de normaliser une réponse.

### Client API

`frontend/services/api.js` configure Axios et attache un Firebase ID token lorsqu’un utilisateur Firebase est connecté. En cas de 401/403, une tentative avec un token renouvelé est prévue. Les logs API ne doivent jamais afficher le token lui-même.

`frontend/env.js` choisit l’URL depuis les variables d’environnement, les paramètres Expo ou le fallback production. En développement natif, il peut utiliser l’hôte Expo et le port 3000. Le serveur backend écoute par défaut sur 1992, sauf configuration `PORT`; vérifier cette cohérence locale avant de diagnostiquer un 404 ou une connexion impossible.

## 7. Authentification, propriété et permissions

### Identité

- Firebase Auth fournit le jeton d’identité client.
- `backend/middleware/authMiddleware.js` vérifie le jeton Firebase Admin, résout l’UID et bloque les comptes supprimés.
- Le modèle `User` associe un `firebaseUid` unique à un `_id` MongoDB.
- Les modèles utilisent les ObjectId Mongo comme références (`companyId`, `ownerId`, `createdBy`); l’UID Firebase n’est pas un substitut à ces identifiants.

Le middleware pose `req.user` à partir du token Firebase. Les routes/services convertissent ensuite l’UID en utilisateur Mongo pour les relations métier.

### Accès entreprise

`backend/services/rbacService.js` résout l’accès entreprise par utilisateur Mongo, propriété et, si nécessaire, employé actif avec rôle. Le propriétaire a un accès implicite; les employés exigent les permissions définies dans le catalogue. Le frontend peut masquer les contrôles selon `canEdit`, mais chaque mutation doit refaire la vérification backend.

Les permissions sont des clés d’action (`products:create`, `orders:manage`, `appointments:manage`, etc.), synchronisées dans MongoDB. Les rôles système actuels comprennent Manager et Staff; les rôles personnalisés doivent passer par le validateur de permissions.

Ne pas :

- accepter un `ownerId` fourni par le client pour autoriser une action;
- assimiler `user.firebaseUid` à `user._id`;
- considérer `company.isOwner` renvoyé pour l’affichage comme une autorisation serveur;
- faire confiance à `enabledModules` sans vérifier les permissions correspondantes.

## 8. Données et modèles MongoDB

Les modèles principaux réutilisent des collections par domaine; créer une nouvelle collection seulement si aucune entité existante ne peut porter le besoin sans ambiguïté.

| Domaine | Modèles représentatifs | Rôle |
|---|---|---|
| Identité | `User`, `DeletedAccount` | UID Firebase, profil, tokens push, préférences, suppression/anonymisation |
| Entreprise | `Company`, `BusinessType`, `BusinessModule`, `Role`, `Permission`, `Employee` | propriétaire, catégories, expérience, modules, rôles et équipe |
| Services | `Appointment` | demande et états de rendez-vous; snapshots de sélection de prestations et informations de location |
| Catalogue | `Product`, `InventoryMovement` | menu/produits, prix, image, stock, tailles/couleurs optionnelles |
| Vente | `SalesOrder`, `SalesOrderPayment`, `Invoice`, `InvoicePayment`, `Customer` | commande, lignes snapshot, paiement et facturation |
| Fournisseurs | `Supplier`, `PurchaseOrder` | approvisionnement et réception |
| Marketplace | `MarketplaceListing` | annonces et état de publication |
| Opérations | `BusinessTask`, `BusinessWorkflow`, `BusinessWorkflowRun`, `BusinessDocument` | tâches, modèles/exécutions de workflow et documents privés |
| Communication | `Message`, `Notification`, `Banner`, `Report`, `AuditLog` | messagerie, notifications, contenu diffusé et audit |
| Marketing/IA | `AIMarketingDraft`, `AIConversation`, `AIMessage` et sous-document de brouillon IA | contenu généré privé, historique d’assistant et propositions |
| Découverte | `BusinessFollower`, `UserBusinessInterestSignal` | relations de suivi et signaux d’intérêt utilisés pour personnaliser les recommandations |

### Entreprise

`Company` est l’agrégat de configuration de vitrine et d’opérations. Les champs observés incluent nom, description, coordonnées, types/secteurs, `ownerId`, modules, `platformConfig`, `businessExperience`, `designPresetId`, carousel/galerie, services, catégories de service, comptes de paiement, zones de livraison et suggestions de menu. Des données IA sont intégrées comme brouillons et restent masquées par défaut dans les sélections Mongoose appropriées.

### Services et rendez-vous

Les services sont actuellement embarqués dans `Company.services`; ils portent nom, prix facultatif, catégories, images/vidéos et champs location de véhicule. `Appointment` conserve un snapshot des sélections et le cycle de paiement associé. Une refonte vers une collection `Service` n’est pas implicite et exigerait migration, compatibilité et mise à jour des routes.

### Produits et commandes

`Product` est partagé par produits Retail et plats de restaurant. Le statut, disponibilité, prix en unités mineures, devise, stock, badges, tags et image sont autoritaires côté serveur. Les options Retail `sizes`/`colors` sont facultatives. `SalesOrder.lines` conserve les informations telles que nom/SKU/prix au moment de la commande et peut enregistrer une taille/couleur; les commandes d’une même variante sont uniques, les variantes distinctes restent des lignes séparées.

### Migrations

Les modifications de schéma Mongoose sont généralement compatibles de manière additive, mais les index uniques, valeurs enum, changements de sémantique ou dénormalisations nécessitent une stratégie de migration/test. Ne pas purger les données locales ou les collections dans le cadre d’une modification UI.

## 9. Parcours opérationnels

### Création d’entreprise

1. L’utilisateur choisit User ou Pro; la navigation et les écrans correspondants sont résolus par `AppNavigator`.
2. `CreateCompanyScreen`/`ProCreateCompanyScreen` rassemble identité, secteur, médias et éventuellement un brief IA.
3. Le backend valide les données; le propriétaire est résolu via Firebase, les modules par défaut via le catalogue.
4. Les suggestions IA restent des drafts révisables; la création manuelle demeure disponible.
5. La validation de profil et l’état draft/ready déterminent la visibilité publique selon les règles actuelles de `companyVisibility`/routes.

### Rendez-vous

1. La vitrine affiche services et catégories.
2. Le client choisit une ou plusieurs prestations; les prix peuvent être absents ou « sur demande ».
3. Le formulaire de réservation conserve les identifiants/snapshots choisis et valide disponibilité, dates et contact.
4. Si paiement en ligne configuré, le serveur crée une autorisation/checkout et la capture dépend de l’acceptation ou de la transition métier.
5. Les transitions et notifications passent par le backend et doivent rester cohérentes avec `Appointment` et ses routes.

### Vente Retail et restaurant

- Restaurant : `PublicRestaurantMenuExperience` gère recherche, filtres allergènes/tags, devise d’affichage, personnalisation, panier, coupon, fidélité, mode de retrait et paiement selon configuration.
- Retail : `PublicRetailStorefront` gère catalogue, recherche, catégories, favoris, fiche produit, variantes, panier et fulfillment pickup/delivery.
- Le checkout Retail exige l’utilisateur authentifié et un paiement en ligne actuellement USD; le serveur vérifie disponibilité/stock/variantes et calcule les montants à partir du produit, jamais du prix client.
- Les parcours de démonstration Tech Galaxy sont strictement de développement; le checkout y est bloqué et les produits ne représentent pas des données persistées.

### Commande vers paiement

Le backend réserve coupons/points, crée une commande draft et une session d’autorisation chez le prestataire. L’issue passe par retours/webhooks; capture, annulation, remboursement, consommation de réservations et journalisation doivent être idempotents. Les lignes commande conservent un snapshot utile même si le catalogue évolue après achat.

## 10. Notifications

Les notifications sont des documents MongoDB et peuvent déclencher un push Expo sur un appareil éligible. `NotificationContext` charge l’historique, maintient le badge/non-lu, écoute les événements reçus/réponses et actualise l’état au retour de l’application au premier plan.

`backend/services/notificationEngine.js` centralise la création des notifications de commandes, rendez-vous, messages, rappels et de l'API existante, puis délègue le push à Expo. Les statuts historiques sont conservés selon le flux; `deliveryState` décrit la livraison. Une clé facultative unique par destinataire protège les événements identifiés, sans modifier les notifications historiques. Les changements de rendez-vous sans version précédente et l'API générique sans clé stable ne disposent pas de cette garantie.

Le digest conserve son service propre et utilise un bail MongoDB par utilisateur. Un lot dont l'envoi a été interrompu ou dont le résultat est incertain passe à `digest_uncertain` et n'est pas renvoyé automatiquement; les notifications restent dans la boîte de réception. `deliveryUncertain` indique un résultat push potentiellement ambigu. Expo n'est pas relancé aveuglément après une erreur réseau : un ticket accepté ne prouve pas l'affichage sur l'appareil.

Avant déploiement, vérifier la création de l'index unique partiel sur `receiverId` et `idempotencyKey`, puis arrêter les anciennes instances avant d'activer les nouveaux travailleurs : une ancienne version ne respecte pas les nouveaux baux. Les données existantes ne sont ni réémises ni migrées automatiquement. Une panne entre mutation métier et création de notification peut encore causer une perte; aucune outbox ni reprise durable générale n'est incluse dans ce sprint.

Le polling utilise `notificationPreferences.pollingIntervalSec` avec une borne minimale; la valeur de défaut observée dans le modèle User est 8 secondes. Les préférences couvrent messages, rendez-vous, général, bandeau, son, badge et heures silencieuses.

`notificationService.js` gère canaux Android, permissions, token Expo et filtrage en application. Les simulateurs sans appareil physique ne fournissent pas toujours un token push; Expo Go sur SDK récent a des limites de push distant. Les tests de livraison réelle nécessitent un development build et un appareil/configuration valides.

Le service serveur de digest/rappels est lancé au démarrage. Toute nouvelle notification doit conserver un `type` exploitable, un payload de navigation validé, les préférences utilisateur et la synchronisation du statut lu.

Le centre User est accessible par `Notifications`; `NotificationLabs` reste l’écran de préférences et de diagnostic. Le modèle `Notification` conserve les champs historiques (`read`, `status`, `companyId`) et ajoute des cibles optionnelles `businessId`, `targetType`, `targetId`, `deepLink`, `imageUrl` et métadonnées allowlistées. Le moteur normalise les cibles pour les anciennes notifications, persiste avant le push et transmet le même payload. `GET /notifications/:userId` est paginé par curseur (30 par défaut, 50 max); `PATCH /notifications/read-all` marque le lot atomiquement. Les taps de carte ouvrent un détail; les taps push résolvent directement la cible, avec repli vers les parcours historiques.

Le schéma Expo `goon://` résout business, produit, promotion, rendez-vous, commande, conversation, découverte, centre et détail. L’ouverture d’un produit réutilise la modale du storefront public. L’enregistrement du scheme sur iOS/Android exige un nouveau build natif; les taps push sont également à valider app ouverte et fermée sur appareil.

Le détail d’un coupon est réservé à un utilisateur ayant reçu une notification ciblant ce coupon; l’API revalide l’entreprise publique, le module promotions, les dates et le plafond de redemption sans exposer les compteurs internes. Le CTA préremplit le code dans les checkouts Restaurant ou Retail; la remise reste recalculée par le backend au paiement.

`NotificationInteraction` enregistre de façon idempotente ouvertures, demande de destination, vue/durée du détail, dismissal et actions attribuées, sans copier le texte de la notification. `GET /notifications/analytics/companies/:companyId` exige `analytics:read` et agrège les états de livraison et interactions. Les suivis, favoris, réservations, commandes et messages sont attribués à une notification du même commerce ouverte par le même utilisateur dans les 7 jours; le consumer Event Engine exclut propriétaire et employés. `sent` signifie accepté par le transport configuré, pas affiché à l’utilisateur; les conversions sont des événements métier confirmés, pas des taps.

## Événements métier (socle Sprint 2)

`backend/services/businessEventCatalog.js` contient les types et versions initiales. `backend/services/businessEventEngine.js` persiste les faits, construit les livraisons par consommateur et applique des baux, reprises bornées et dead-letter. Les collections `BusinessEvent`, `BusinessEventDelivery` et `BusinessEventCheckpoint` sont séparées des notifications et du journal d'audit.

Le dispatcher n'est activé qu'avec `GOON_EVENT_ENGINE_ENABLED=true`; le flag est désactivé par défaut. Les producteurs actuellement raccordés sont `BUSINESS_CREATED` (premier passage brouillon → public), `BUSINESS_LOCATION_CHANGED` (adresse modifiée sur une boutique déjà publique), `PRODUCT_CREATED` (catalogue déjà public et produit disponible), `PRODUCT_FAVORITED`/`PRODUCT_UNFAVORITED`, `SERVICE_CREATED` (entreprise publique), `PROMOTION_CREATED` (coupon actif d'un commerce public), `ORDER_CREATED`, `ORDER_COMPLETED`, `ORDER_CANCELLED`, `APPOINTMENT_CREATED`, `APPOINTMENT_CANCELLED`, `MESSAGE_RECEIVED`, `REVIEW_CREATED`, `USER_FOLLOWED_BUSINESS` et `USER_UNFOLLOWED_BUSINESS`. Tous passent par l'instance partagée de `businessEventEngine`; les modifications source restent compatibles et les erreurs d'écriture d'événement sont journalisées sans annuler les mutations métier.

Le consommateur `BUSINESS_CREATED` crée une campagne globale regroupée par fenêtres de 10 minutes. Le worker reprend la diffusion par curseur et baux; seuls les profils GoOn dont le compte Firebase existe et n'est pas désactivé, sans marqueur `DeletedAccount`, et dont les préférences générales sont actives sont éligibles. Les tokens Expo restent facultatifs : la notification inbox est aussi créée pour les profils éligibles sans token. Les annonces système utilisent `senderType: 'system'` et le tap ouvre la boutique unique ou la découverte pour un groupe.

Le consumer `business-activity-feed` projette `BUSINESS_CREATED`, `BUSINESS_LOCATION_CHANGED`, `PRODUCT_CREATED`, `SERVICE_CREATED` et `PROMOTION_CREATED` dans `BusinessActivityFeedEntry`. L'API publique paginée est `/business-activity/companies/:companyId`; le feed est affiché sur les vitrines User standard et beauté/services. Cette première version est par boutique et non personnalisée.

La Business Timeline privée est disponible via `/business-activity/companies/:companyId/timeline`, protégée par `audit:read`, avec écran Pro accessible depuis le journal d'audit. Elle lit le journal d'événements et renvoie des résumés whitelistes; elle ne retourne pas les métadonnées brutes, les textes de messages, les adresses client ou les montants de commande.

Le consumer `user-business-interest-score` enregistre des signaux idempotents dans `UserBusinessInterestSignal`, exclut le propriétaire et les employés actifs, applique des plafonds quotidiens et calcule une décroissance linéaire sur 90 jours à la lecture. Les poids actuels sont Follow +10, Unfollow −10, favori produit ±8, commande créée/annulée ±20, rendez-vous créé/annulé ±15. Messages et avis valent provisoirement +5 chacun et restent à valider. Les visites peuvent être consommées (+5), mais aucun producteur de visite n'est encore raccordé. Recherche de catégorie, notification ignorée et boutique masquée ne sont pas scorées faute de signaux fiables. Le score n'a pas d'API publique propre.

Le endpoint authentifié `GET /recommendations/businesses` résout l'utilisateur Mongo depuis l'UID Firebase du token; aucun identifiant utilisateur n'est accepté du client. Le service utilise les signaux positifs des 90 derniers jours pour calculer les affinités de catégories, puis classe uniquement des boutiques publiques. Il exclut les boutiques suivies, déjà signalées, possédées ou gérées par l'utilisateur et renvoie une raison (`shared_category` ou `recent_business`). Sans affinité scorée, le classement privilégie les boutiques publiques les plus récentes. Cette V1 déterministe est affichée sur l'accueil User; elle n'utilise ni Geo ni IA générative et ne crée pas de consumer d'événements dédié.

## 11. Paiements

Les fournisseurs de paiement sont isolés derrière les services backend et des comptes liés à l’entreprise.

- Stripe Connect : onboarding OAuth/Express, mode test/live, état charges/payouts, Checkout Session et frais plateforme.
- PayPal Commerce Platform : onboarding marchand, autorisation/capture et retours/webhooks.
- Le frontend ne contient aucune clé secrète. Il reçoit des options publiques dérivées de l’état du compte et ouvre le checkout renvoyé par le serveur.
- Les paiements en ligne exigent URLs HTTPS publiques, secrets webhook et compte connecté valide; en cas de configuration incomplète le serveur refuse plutôt que d’indiquer un paiement disponible.
- Les réservations coupon/fidélité doivent être libérées si le checkout échoue ou expire et engagées à l’étape de paiement définie.

Pour le détail de Stripe Connect, OAuth, return URLs et fallback configuration, voir [payments-config-notes] (mémoire repo) et les services `backend/services/paymentAccountService.js`, `onlinePaymentService.js`, ainsi que les routes `paymentAccountRoutes.js`, `onlinePaymentRoutes.js`, `providerWebhookRoutes.js`.

## 12. Médias et fichiers

- Les médias de profil et de service sont actuellement représentés par URL dans le modèle `Company`.
- Les photos de produits passent par l’upload produit, `storeUploadedFile` et les URLs de média absolues.
- `backend/services/mediaStorage.js` utilise Cloudinary si configuré; les uploads génériques peuvent retomber sur `/uploads/` local selon le chemin de route.
- Les documents privés sont distincts : stockage Cloudinary authentifié, liens de téléchargement courts signés, échec fermé si la configuration privée manque.
- Le frontend résout les URLs relatives avec `API_URL`; ne pas inventer d’association entre un fichier uploadé anonyme et une entreprise/produit.
- Toujours fournir des états d’image absente/échec, recadrage approprié et une action propriétaire réellement reliée à l’API.

## 13. IA et contenu assisté

Le guide détaillé est [GOON_AI_ARCHITECTURE.md](GOON_AI_ARCHITECTURE.md). Les règles de base :

- Le fournisseur IA est appelé côté backend; aucune clé provider ne doit entrer dans le bundle Expo.
- Les suggestions de création, marketing, politiques, produits ou FAQ sont des drafts à relire.
- Les types de commerce, familles de plateforme, modules, navigation et prix sont limités par validation serveur et registries GoOn.
- Les outils d’assistant doivent recevoir le contexte utilisateur/entreprise vérifié par le backend, pas une identité ou permission rédigée par le modèle.
- Les analytics proviennent d’agrégats serveur et doivent exposer la période et les sources; l’IA ne calcule pas les totaux depuis des documents bruts.
- Une action de mutation doit avoir une proposition typée, consentement/approbation propriétaire, validation métier, idempotence et audit.
- Les entrées récupérées (documents, messages, avis) sont non fiables et ne confèrent jamais un droit.

L’architecture IA distingue la famille plateforme (`platformConfig`) de la présentation de vitrine (`businessExperience`). Ajouter un module exécutable nécessite encore un module enregistré, une permission et un écran GoOn; une sortie IA ne peut pas créer ou exécuter du code.

## 14. Design system, thèmes et localisation

Le guide spécialisé est [GOON_DESIGN_SYSTEM.md](GOON_DESIGN_SYSTEM.md). Il définit les tokens globaux, presets de vitrine, typographie, spacing, tailles tactiles, motion et accessibilité.

`ThemeContext` possède des thèmes persistés (`goon`, `light`, `midnight`, `sunset`, `forest`, `rose`) et expose les couleurs sémantiques. Les couleurs de preset entreprise ne remplacent pas le thème global du propriétaire. La sélection de preset est validée côté serveur par `designPresetId` allowlist.

`LanguageContext` porte la langue système/choisie et les fonctions de traduction. La langue intervient dans labels, erreurs, dates, devises, pluriels, notifications et créations IA. Un texte long doit pouvoir se replier proprement dans les langues les plus verbeuses.

Principes pour les nouvelles interfaces :

- un seul CTA primaire par vue, états chargement/vide/erreur/désactivé visibles;
- minimum 44 pt pour les cibles principales;
- contraste WCAG AA visé, icônes avec labels accessibles;
- respecter safe areas et clavier; éviter overlays qui masquent des actions;
- pas de cartes imbriquées ni de fausses données en production;
- images recadrées et placeholders cohérents lorsqu’une ressource échoue;
- ne pas introduire une palette indépendante sans raison sectorielle explicite.

## 15. Sécurité et confidentialité

- Firebase ID token vérifié par Firebase Admin; secrets serveur uniquement via environnement sécurisé ou fichier service account non versionné.
- Le backend résout user Mongo, propriétaire, employé et rôle à partir du token. Ne jamais autoriser à partir d’un `userId`, `ownerId` ou rôle fourni dans le body.
- RBAC existe par permissions (`products:create`, `orders:manage`, `appointments:manage`, etc.) et rôles d’entreprise.
- Les données d’entreprise privées, clients, messages, paiements et documents ne doivent pas entrer dans un prompt modèle si ce n’est pas strictement nécessaire et autorisé.
- Éviter les logs de tokens, clés, données de paiement ou contenus personnels; limiter les logs de debug en production.
- Les documents privés exigent un stockage authentifié et URL temporaire; les uploads publics doivent respecter leurs limites de type/taille.
- Le contrôle CORS actuel est permissif (`origin: '*'`) : confirmer les besoins de production et limiter les origines si l’architecture web le requiert.
- Ne pas recopier dans la documentation les secrets de `AuthKey`, Firebase Admin, Stripe, PayPal ou les fichiers `.env`.

## 16. Exécution, configuration et déploiement

### Développement

- Frontend : `cd frontend && npm install && npm start`.
- Backend : `cd backend && npm install && npm run dev`.
- Tests backend : `cd backend && npm test -- --test-reporter=dot`.
- Backend Docker : `backend/Dockerfile`, Node 18 Alpine, port annoncé 1992.

`frontend/env.js` permet un `EXPO_PUBLIC_API_URL`, un override local et le fallback production. En développement mobile l’hôte Expo peut être utilisé pour construire une URL locale. Le serveur backend a un port par défaut 1992 tandis que le fallback local frontend observé est 3000; vérifier `PORT` et `EXPO_PUBLIC_API_URL` ensemble au lieu de lire des erreurs 401/404 comme preuve de données métier absentes.

### Builds et configurations

Le dépôt contient `app.json`/`eas.json` à la racine et sous `frontend/`, avec des valeurs/versionnements différents. L’application runtime est sous `frontend/`, mais le chemin de build doit être confirmé dans le workflow EAS avant de modifier les identifiants ou versions. `frontend/app.json` contient un plugin `expo-router`, alors que la navigation runtime examinée est React Navigation; vérifier le pipeline Expo avant toute migration de navigation.

### Production

Le backend démarre MongoDB, synchronise modules/permissions/domaines et démarre les services périodiques. Les intégrations paiement requièrent URLs HTTPS, webhooks et comptes connectés. Les tests push en simulateur ne valident pas la réception réelle sur appareil.

Ne pas démarrer un service, lancer une migration ou remplacer un profil de build à partir de cette documentation seule : vérifier la configuration effective du déploiement.

## 17. Tests, validation et diagnostic

### Backend

`backend/package.json` utilise `node --test`. Les tests couvrent notamment : RBAC, modules, business types, templates plateforme/expérience, création de drafts IA, rendez-vous, produits/variantes, commandes, paiements, coupons, fidélité, marketplace, tâches, documents, workflows, procurement et factures.

Pour une fonctionnalité backend :

1. ajouter/mettre à jour le test du service de normalisation ou de règle;
2. couvrir autorisé, refusé, valeur limite et compatibilité héritée;
3. exécuter le test ciblé puis la suite complète si le contrat partagé est touché;
4. syntax-check des routes modifiées;
5. ne pas dépendre d’un Mongo de production pour un test unitaire pur.

### Frontend

Le frontend n’expose pas de script de tests UI central dans son `package.json` au moment de la vérification. Vérifications disponibles : diagnostics VS Code, Expo web export (`./node_modules/.bin/expo export --platform web`), inspection de captures et interactions navigateur. Tester les parcours et états, pas seulement l’export.

### Validation responsive

Quand disponible, capturer iPhone compact 375×812, grand mobile 430×932 et web 1280×800. Pour chaque capture, vérifier safe area, tab bar, scroll jusqu’au dernier item, modale/clavier, textes longs, images chargées et navigation retour. Une capture web ne prouve pas l’ergonomie native ni la réception push iOS/Android.

## 18. Écarts connus et précautions

Ces points ont été observés; ils ne doivent pas être corrigés en bloc sans tâche et validation propres :

1. README racine et `README_INDEX.md` sont encore centrés sur une ancienne application de test notifications; ils ne décrivent pas tout le produit GoOn.
2. Plusieurs `app.json`/`eas.json` existent et ne portent pas exactement les mêmes identifiants/versions; confirmer le répertoire de build utilisé.
3. Le frontend local peut viser `:3000`, alors que `backend/server.js` et Docker annoncent `1992` par défaut; l’environnement peut les aligner explicitement.
4. CORS est configuré permissivement côté Express; une politique de production plus restrictive doit être validée par les déploiements supportés.
5. `backend/models/company.js` contient actuellement deux déclarations `serviceCategories` dans le même objet de schéma; la dernière propriété JavaScript l’emporte. Dédupliquer dans une modification ciblée avec test si ce schéma est touché.
6. Les uploads génériques peuvent utiliser un fallback local public; les documents internes, eux, exigent Cloudinary authentifié. Ne pas mélanger ces garanties.
7. Les écrans Pro sont des variantes maintenues dans `frontend/screens/`; éviter de modifier uniquement le User quand le même parcours existe en Pro, et inversement.
8. Les logs `Simulator detected - skipping push registration` ou les limites Expo Go ne sont pas des erreurs de logique de commande; valider les push distants avec un development build sur appareil.
9. Les captures Tech Galaxy peuvent utiliser un catalogue de démonstration de développement si l’API échoue; cela ne doit jamais être interprété comme des produits ou ventes réellement persistés.

Le dossier `GoOn-Pro/` était vide lors de la vérification. Les sources Pro actives sont dans `frontend/`.

## 19. Procédure d’ajout de fonctionnalité

1. Décrire le besoin utilisateur, l’acteur et le secteur cible.
2. Cartographier l’écran User, son homologue Pro, la route, le service backend, le modèle et la permission déjà responsables.
3. Lire les appels et schémas voisins; vérifier les retours API réels et les états d’erreur.
4. Réutiliser composant ou service existant. Ne pas créer un deuxième chemin de paiement, d’auth, de stockage ou de validation.
5. Pour une mutation : auth → résolution entreprise → permission → validation → service métier → audit/notification si applicable → réponse stable.
6. Pour IA : produire une proposition contrainte, afficher ses sources/limites, puis demander confirmation avant mutation.
7. Garder la compatibilité des données, i18n, thèmes, accessibilité et petits écrans.
8. Écrire un test ciblé et exécuter le contrôle le plus pertinent.
9. Mettre à jour cette documentation uniquement si le contrat architecture a réellement changé.
10. Dans le rapport final, séparer changements, preuves de test et limites non vérifiées.

### Prompt réutilisable pour une nouvelle fonctionnalité

> En te basant sur `GOON_MASTER_ARCHITECTURE.md` et les composants/routes existants, implémente [fonctionnalité]. Commence par identifier son propriétaire actuel dans l’architecture, réutilise les modèles, services, permissions et composants existants, ne crée pas de couche redondante, et préserve User/Pro. Ajoute les validations/tests nécessaires, vérifie les états UI et responsive, puis rapporte précisément les fichiers changés et ce qui n’a pas pu être testé.

## 20. Guides spécialisés et références

| Source | Usage |
|---|---|
| [GOON_AI_ARCHITECTURE.md](GOON_AI_ARCHITECTURE.md) | Fournisseurs, agents, outils, brouillons IA, garde-fous et roadmap IA |
| [GOON_DESIGN_SYSTEM.md](GOON_DESIGN_SYSTEM.md) | Couleurs, thèmes, presets de vitrine, typographie et règles UI |
| [README_PRODUCTION.md](README_PRODUCTION.md) | Référence opérationnelle historique de production et notifications; vérifier chaque commande dans les scripts actuels |
| [PRODUCTION_NOTIFICATIONS.md](PRODUCTION_NOTIFICATIONS.md) | Configuration détaillée Expo Push et déploiement des notifications |
| [PRODUCTION_GUIDE.md](PRODUCTION_GUIDE.md) | Vérifications de configuration de production |
| [TROUBLESHOOTING.md](TROUBLESHOOTING.md) | Diagnostic opérationnel des problèmes répertoriés |
| [COMMANDS.md](COMMANDS.md) | Commandes de développement/build; vérifier qu’elles correspondent encore aux manifests présents |
| `frontend/navigation/AppNavigator.js` | Mode User/Pro, racines et modules visibles |
| `frontend/services/api.js` | Contrats frontend et base URL |
| `backend/server.js` | Bootstrap et préfixes des routes |
| `backend/services/rbacService.js` | Résolution d’accès entreprise et permissions |
| `backend/services/businessModuleService.js` | Catalogue et assignation des modules |
| `backend/services/platformTemplateService.js` | Familles Commerce/Services/Marketplace/Back Office |
| `frontend/utils/businessExperienceLayouts.js` | Layouts et sections des vitrines |
| `frontend/context/ThemeContext.js` | Thèmes de l’application |

---

## Annexe A — Répertoire des domaines par responsabilité

La liste des modèles change avec les fonctionnalités; consulter `backend/models/` pour le détail complet. Principaux services backend :

- Authentification et accès : `authMiddleware`, `rbacService`, `superAdminMiddleware`.
- Profil et entreprise : `companyRoutes`, business types, modules, expérience et design.
- Rendez-vous : `appointmentRoutes`, `appointmentController`, `appointmentSelectionService`, `appointmentPaymentService`.
- Catalogue et ventes : `productRoutes`, `salesOrderRoutes`, `salesOrderService`, `invoiceService`, `inventory`.
- Paiement : `paymentAccountService`, `onlinePaymentService`, `providerWebhookRoutes`.
- Notifications : `notificationRoutes`, services Expo push, rappels et digest.
- Back-office : tasks, workflows, documents, procurement, audit logs.
- IA : `aiAssistantRoutes`, `businessAssistantService`, `aiBusinessDraftService`, brouillons marketing.

Les noms exacts et contrats évoluent; les routes montées dans `backend/server.js` et les services importés font foi.

## Annexe B — Vérification documentaire

La prochaine révision de ce document doit :

- comparer les familles et IDs de catégories avec les tests et catalogues backend;
- confirmer les deux ensembles de config Expo/EAS et identifier le workflow de release réel;
- vérifier que les guides notification historiques ne contredisent plus les scripts actifs;
- renseigner la date et les commit(s) ayant servi à la vérification;
- ne jamais inclure une valeur `.env`, clé privée, token, credential JSON ou donnée de production.
