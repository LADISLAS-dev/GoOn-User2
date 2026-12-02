# Verification de la decouverte GoOn

## Separation du fil et des recommandations

Le fil "Pour vous" (promotions, evenements et actualites) est affiche uniquement
sur Home pour les utilisateurs connectes. Son doublon a ete retire de Discover.
Les recommandations de boutiques restent dans Discover, avec masquage, annulation
et action Reessayer. Les liens du fil sur Home ne sont pas modifies.

Verification : 61 tests frontend de decouverte/carrousel reussis. Les routes
distantes `/companies/discover` et `/recommendations/businesses` ont toutes deux
renvoye HTTP 503 lors du controle sans authentification. Cela confirme leur
indisponibilite au moment du test, pas une cause interne precise. Aucun deploiement
ni changement du serveur distant n'a ete effectue.

## Lisibilite de Discover et etats de requete

La recherche precede maintenant Mes boutiques. Les noms des boutiques suivies
restent sur une ligne et leur rangee est plus compacte. Les rubriques sans
resultat conservent leurs acces, avec un espacement reduit et des separateurs.
Une erreur de chargement est distinguee d'une liste vide : les tendances ne sont
plus annoncees comme "a venir" lorsqu'une requete echoue, et un bouton Reessayer
permet de relancer les rubriques.

Un resultat de proximite vide permet d'elargir directement au rayon suivant :
5, 10, 25, 50 puis 100 km. Les recommandations conservent aussi une action de
reprise en cas d'erreur. Le contenu Home, le classement et le carrousel ne sont
pas modifies par cette retouche.

Verification : 61 tests frontend de decouverte/carrousel reussis. Le rendu sombre
a ete controle a 390 et 320 pixels sur le web avec des reponses simulees. Le bouton
Reessayer a remplace une erreur simulee par des resultats valides.

Lors du diagnostic, l'API distante a renvoye HTTP 503 pour les nouveautes avec
et sans filtre de localisation. Cette indisponibilite n'a pas ete corrigee par
la retouche UI ; aucun deploiement ni changement de base n'a ete effectue.

## Classement des cercles sur Home

La rangee de cercles utilise `/companies/discover?section=trending&limit=20`,
sans coordonnees ni filtre territorial. Elle conserve l'ordre serveur par nombre
d'abonnes et utilise un cache distinct des nouveautes. Il s'agit d'un classement
de popularite, pas d'une note de qualite fondee sur les avis clients. Le service
existant utilise les nouveautes en repli lorsqu'aucun candidat suivi n'est disponible.
La localisation reste utilisee dans les rubriques geographiques de Discover.

## Commande du carrousel Home

La boucle utilise maintenant trois copies au lieu de cinq : 40 % d'instances
d'avatars en moins a nombre de boutiques et largeur identiques. Les limites de
recentrage et d'inertie ont ete adaptees ensemble. La couverture des jonctions est
testee de 320 a 1440 pixels avec 2 a 20 boutiques. La vitesse reste a 64 points par
seconde. Le gain reel de fluidite et de consommation sur appareil n'a pas ete mesure.

Le bouton pause/reprise a ete retire a la demande de l'utilisateur. La rangee
occupe toute la largeur disponible. Le glissement manuel, les liens des boutiques
et les pauses temporaires au toucher ou au survol restent disponibles.

Sur iOS/Android, le mouvement automatique utilise une translation Reanimated sur
le thread UI, a 64 points/seconde, et non des commandes ScrollView par image.
VoiceOver/TalkBack et la reduction des animations gardent une rangee manuelle
sans copies. Sur web, la detection fictive de lecteur d'ecran de react-native-web
n'est pas utilisee ; la reduction des mouvements et la pause temporaire au focus
clavier restent disponibles.

Verification : 49 tests de decouverte/carrousel reussis, dont l'absence de commande
pause et le maintien des interactions. La fluidite sur un vrai
telephone reste a mesurer ; les tests automatises ne la garantissent pas.

## Rubriques centralisees dans Discover

L'accueil utilisateur conserve la rangee horizontale de boutiques en cercles,
la barre de recherche et le fil "Pour vous". Les cercles affichent les boutiques
populaires, avec logo ou initiale, contour colore et acces a la fiche.
Les recommandations ont ete retirees de Home et restent dans Discover, avec
Mes boutiques, Pres de vous, le rayon, Tendances, National & international et Nouveautes. La recherche de
l'accueil ouvre Discover ; les categories et les autres acces restent disponibles.

Discover ouvre par defaut une vue d'ensemble defilante avec toutes ces rubriques.
Les actions Tout voir, Explorer et Carte ouvrent les listes ou la carte existantes.
Le bouton retour revient a la vue d'ensemble lorsqu'une liste a ete ouverte depuis
celle-ci ; les raccourcis directs vers une liste conservent leur retour habituel.
Le masquage des recommandations, son annulation et les liens d'evenements/promotions
restent disponibles. Les rubriques utilisent les couleurs du theme clair/sombre.

Verification : 48 tests frontend cibles reussis, composants JSX verifies et parcours
web Accueil -> Discover -> carte/liste -> vue d'ensemble confirme. Le rendu natif
et les donnees des nouvelles listes sur le backend deploye restent a confirmer.

## Concept : suivi, proximite et couverture

La vue d'ensemble Discover distingue maintenant :

- Lieu choisi : conserve pour les resultats ; le bloc "Ma zone" a ete retire
   de l'accueil. Le lieu reste modifiable depuis le profil et la decouverte.
- Mes boutiques : cercles des boutiques suivies par le compte, independamment du
   GPS. Les invites ne chargent pas de liste privee. La liste respecte la visibilite
   publique, l'archivage et les boutiques masquees.
- Pres de vous : commerces physiques tries par distance, avec un rayon choisi
   explicitement entre 5 et 100 km. Les erreurs des autres rubriques ne vident pas
   les resultats de proximite.
- Nouveautes : cartes distinctes, conservees a cote des tendances/recommandations.
- National & international : couverture de service, pas une preuve de proximite
   ou de vente en ligne. Les boutiques internationales sont incluses ; les boutiques
   nationales doivent correspondre au pays renseigne. Sans pays, seuls les modes
   internationaux sont inclus dans cette rubrique.

Les nouvelles sections `followed` et `remote` de `/companies/discover` sont
paginees. `followed` exige un utilisateur authentifie et interroge ses suivis ;
`remote` applique les filtres serveur de couverture. Elles doivent etre deployees
sur le backend utilise par les clients. Aucun deploiement ni migration n'a ete fait.

La carte explore les etablissements physiques autour de son centre courant,
independamment de la ville enregistree. Les listes de suivi et de couverture ne
sont pas presentees comme des cartes de proximite. Une recherche textuelle globale
reste independante de la zone et ne remplace pas le lieu memorise.

Le composant ajoute est
[frontend/components/FollowedBusinessStrip.js](frontend/components/FollowedBusinessStrip.js).
Les ecrans et API existants ont ete conserves. L'accueil professionnel garde sa
liste globale operationnelle ; les rubriques utilisateur sont centralisees dans Discover.
Une rubrique "En ligne" distincte necessiterait un indicateur de mode de vente,
qui ne peut pas etre deduit de la seule couverture nationale/internationale.

Tests web avec donnees simulees : changement de rayon, ouverture de la couverture
elargie, carte desactivee pour cette liste et recherche Dallas sans transmettre le
GPS enregistre ni modifier Fort Worth. Les captures de la page partagee en
arriere-plan ne suffisent pas a valider le rendu final : recette iPhone et
verification MongoDB reelle restent necessaires, notamment pour le suivi pagine.

## Reglages et profil

Les reglages utilisateur et professionnels partagent une presentation organisee :
Compte (Profil), Preferences (Langue et Apparence), puis Application (Version).
Les choix de langue et de theme sont accessibles dans des panneaux repliables ;
toutes les langues existantes, le mode langue systeme et tous les themes restent
disponibles. Les restrictions invitees existantes sont conservees.

Le profil utilisateur et le profil professionnel incluent le selecteur de
localisation, un bouton retour et des champs adaptes au theme clair/sombre.
La localisation reste la preference locale de decouverte : elle n'est pas ajoutee
aux sauvegardes du profil. Les sauvegardes JSON, les envois d'avatar multipart et
les routes existantes restent inchanges. Aucun raccourci de profil existant n'a
ete supprime.

Fichiers concernes : SettingsScreen, ProSettingsScreen, ProfileScreen,
ProProfileScreen, ThemePicker et
[frontend/tests/settings-profile.test.js](frontend/tests/settings-profile.test.js).
La session web etant invitee, les nouveaux parcours connectes n'ont pas ete
valides visuellement sur un compte reel. Recette sur iPhone : ouvrir Reglages,
puis Profil, modifier la localisation, revenir aux Reglages, tester les panneaux
Langue et Apparence et verifier une sauvegarde du profil avec avatar.

## Localisation choisie par l'utilisateur

Une entree "Ma localisation" est disponible dans les profils et dans
l'ecran de decouverte, mais pas sur l'accueil. Elle ouvre un selecteur proposant la position GPS ou la
saisie d'une adresse, d'une ville ou d'un code postal. L'utilisateur confirme un
resultat avant qu'il soit applique aux rubriques et a la carte.

Le lieu manuel est memorise localement avec AsyncStorage et peut etre efface dans
le meme selecteur. Le GPS n'est pas memorise dans cette preference. Aucun champ
de profil utilisateur ni stockage d'adresse en base n'a ete ajoute. Les API de
suggestions recoivent les coordonnees et la zone, pas le libelle de l'adresse.
La recherche d'adresse communique la saisie au fournisseur de geocodage.

Sur iPhone, la saisie utilise le geocodage natif Expo/iOS sans demander de permission
GPS pour une adresse manuelle. Android et web utilisent la nouvelle route publique
`POST /companies/discovery-location`, qui valide la saisie, limite les appels et
consulte OpenStreetMap ou le Census pour une adresse US avec etat/code postal.
Cette route doit etre deployee sur le backend utilise par le client Android/web.
Aucun deploiement distant n'a ete effectue.

Fichiers ajoutes :

- [frontend/components/UserLocationSelector.js](frontend/components/UserLocationSelector.js)
- [frontend/context/DiscoveryLocationContext.js](frontend/context/DiscoveryLocationContext.js)
- [frontend/utils/discoveryLocation.js](frontend/utils/discoveryLocation.js)
- [backend/services/discoveryLocationService.js](backend/services/discoveryLocationService.js)
- [backend/tests/discovery-location.test.js](backend/tests/discovery-location.test.js)

Integration dans App, les composants d'accueil/decouverte et le service API existants.
Le service Census a trouve l'adresse 9012 Sunridge Cir, Fort Worth, TX 76120 lors
d'une verification reelle sans ecriture en base. Le test web a confirme la saisie,
la selection, la conservation apres rechargement, le recentrage et l'effacement
avec des reponses API simulees. Le parcours natif iPhone reste a verifier sur appareil.

Recette : ouvrir "Ma localisation", saisir une adresse, choisir le resultat,
recharger l'application et verifier le lieu affiche. Tester ensuite "Utiliser ma
position GPS", un refus de permission, une adresse inconnue et "Effacer le lieu
enregistre". Aucun suivi GPS en arriere-plan n'a ete ajoute.

Commande de test supplementaire, depuis backend :

```sh
node --test tests/discovery-location.test.js
```

## Refonte de l'ecran de decouverte

- Rangee de categories bornee a 60 points : plus de colonnes etirees sur iOS.
- Entete sobre, couleurs des themes GoOn et barre d'etat adaptee au theme.
- Commandes a icones avec infobulles web et cibles tactiles de 44 points minimum.
- Onglets compacts, rayon defilant et espace de carte conserve sur petits ecrans.
- Logos existants, categories lisibles, distances alignees et noms sur deux lignes.
- Etats distincts pour position absente, chargement, erreur et recherche vide.
- Actions de reessai et de remise a zero des filtres ; message de statut sur la carte.

Verification web sur viewports de 320, 390 et 1440 pixels, avec donnees simulees,
en themes clair et sombre. Aucune donnee de demonstration ajoutee a la base.
La verification des appareils iOS et Android reels reste necessaire.

## Changements de cette reprise

- La carte reste interactive lorsqu'une zone ne contient aucune boutique.
- Le bouton Explorer des tendances ouvre maintenant la liste des tendances.
- Les recherches explicites de categories et les filtres de categories utilisent
  le signal CATEGORY_SEARCHED existant, seulement pour les utilisateurs connectes.
- Ni le texte d'une recherche de ville ni les coordonnees GPS ne sont ajoutes a
  ces signaux d'interet.
- La carte iOS de decouverte conserve son instance quand les marqueurs changent.
- La carte web utilise la zone demandee au lieu d'un zoom fixe.
- Les marqueurs web sont mis a jour dans une iframe stable, sans recreer la carte.
- Le JavaScript genere pour les cartes Leaflet web et Android est corrige.
- Un filtre de zone de service est disponible pour les nouveautes, tendances,
  recommandations et le fil personnalise avec `respectServiceArea=true`.
- L'accueil partage le contexte de localisation deja consenti avec ses rubriques.

## Compatibilite

Les routes et les fonctionnalites existantes sont conservees. Aucun changement
de base, aucune migration, aucune suppression et aucun deploiement distant n'ont
ete effectues pendant cette reprise.

Le filtre de couverture des suggestions est optionnel dans les API : les appels
historiques restent disponibles sans ce parametre. La recherche globale reste
independante de la position courante, meme si ce parametre est fourni.

Le filtrage local utilise un prefiltre geographique MongoDB borne a 500 km,
puis compare la distance au rayon de service propre a la boutique. Les modes
ville, plusieurs villes, etat, pays et international ne sont pas limites a la
distance du siege dans ces suggestions. Le mode carte/proximite reste une
recherche des etablissements physiquement proches de son centre.

Sans position, le comportement existant reste disponible. Les modes territoriaux
necessitent les noms de ville, etat ou pays correspondants ; sur le web, la
geolocalisation actuelle fournit seulement les coordonnees, pas ces noms.

## Fichiers concernes

### Frontend

- [frontend/screens/BusinessDiscoveryScreen.js](frontend/screens/BusinessDiscoveryScreen.js)
- [frontend/screens/HomeScreen.js](frontend/screens/HomeScreen.js)
- [frontend/components/BusinessDiscoveryHomeSection.js](frontend/components/BusinessDiscoveryHomeSection.js)
- [frontend/components/BusinessDiscoveryFeed.js](frontend/components/BusinessDiscoveryFeed.js)
- [frontend/components/MarketplaceMapView.native.js](frontend/components/MarketplaceMapView.native.js)
- [frontend/components/MarketplaceMapView.web.js](frontend/components/MarketplaceMapView.web.js)
- [frontend/tests/business-discovery.test.js](frontend/tests/business-discovery.test.js)

### Backend

- [backend/utils/serviceAreaFilter.js](backend/utils/serviceAreaFilter.js)
- [backend/services/companyDiscoveryService.js](backend/services/companyDiscoveryService.js)
- [backend/services/recommendationService.js](backend/services/recommendationService.js)
- [backend/services/businessDiscoveryFeedService.js](backend/services/businessDiscoveryFeedService.js)
- [backend/routes/companyRoutes.js](backend/routes/companyRoutes.js)
- [backend/routes/recommendationRoutes.js](backend/routes/recommendationRoutes.js)
- [backend/routes/businessActivityRoutes.js](backend/routes/businessActivityRoutes.js)
- [backend/tests/company-discovery-service.test.js](backend/tests/company-discovery-service.test.js)
- [backend/tests/recommendations.test.js](backend/tests/recommendations.test.js)
- [backend/tests/business-discovery-feed.test.js](backend/tests/business-discovery-feed.test.js)

## Tests executes

Depuis `frontend` :

```sh
node --test tests/business-discovery.test.js tests/about-location.test.js tests/settings-profile.test.js
```

Depuis `backend` :

```sh
node --test tests/company-discovery-service.test.js tests/business-discovery-feed.test.js tests/recommendations.test.js tests/business-recommendation-explanations.test.js
```

Resultat : 48 tests frontend et 37 tests backend reussis. Les routes modifiees
passent `node --check` et les composants adjacents passent la compilation Babel.
Les tests backend utilisent des dependances simulees : ils ne prouvent pas les
plans d'execution ni les resultats des nouvelles expressions sur MongoDB reel.

Une verification Playwright a confirme la navigation des tendances, le rendu
d'une carte vide, ses tuiles et le chargement d'une nouvelle zone apres deplacement,
ainsi que l'apparition d'un marqueur sans remplacer le document de la carte,
sur des viewports de 390 x 844 et 1440 x 900. Les reponses de l'API de decouverte
etaient simulees pour isoler le rendu. Les autres requetes de l'API distante
rencontraient des erreurs CORS ; ce test ne valide pas le backend de production.

## Avant de deployer

1. Verifier que le frontend utilise le backend contenant ces changements.
2. Sur une copie de preproduction, verifier les coordonnees et l'index
   `company_location_point_2dsphere`, puis l'index `company_discovery_text`.
3. Si les anciennes boutiques n'ont pas de `locationPoint`, sauvegarder la base
   et examiner le script existant
   [backend/scripts/backfillCompanyLocationPoint.js](backend/scripts/backfillCompanyLocationPoint.js).
   Il transforme les anciennes coordonnees et cree les index ; il ne renseigne
   pas les villes, etats ou pays manquants. Ne pas l'executer sur une base non
   identifiee ou sans sauvegarde.
4. Apres validation sur la copie, executer la migration sur la base choisie selon
   la procedure de deploiement du projet. La commande, depuis `backend`, est :

```sh
node scripts/backfillCompanyLocationPoint.js
```

5. Verifier les resultats de chaque mode sur MongoDB reel, ainsi que les plans
   `explain`, avant de declarer le filtrage et les performances valides.
6. Redemarrer/deployer le backend et recharger le client. Si Metro sert encore
   un ancien bundle, l'arreter puis lancer `npx expo start --clear` dans `frontend`.

## Recette manuelle

1. Accepter puis refuser la localisation : la recherche doit rester accessible.
2. Depuis Arlington, rechercher Dallas : la position ne doit pas imposer Arlington.
3. Creer des boutiques locales a 2, 8 et 100 km avec un rayon de 10 km : verifier
   leur presence ou exclusion dans les suggestions geographiques.
4. Tester les six modes de visibilite avec des villes, etats et pays concordants
   puis differents ; inclure un siege eloigne dans une ville desservie.
5. Deplacer une carte vers une zone vide puis vers une zone peuplee ; verifier les
   requetes, les marqueurs et l'ouverture d'une fiche.
6. Tester les cartes sur de vrais appareils iOS et Android : le navigateur et les
   tests de rendu ne remplacent pas cette verification.
7. Verifier qu'un invite n'enregistre pas de signal de recherche, et qu'une
   recherche de categorie connectee utilise l'API existante sans bloquer l'ecran.
8. Verifier les parcours existants : creation/modification de boutique, commandes,
   rendez-vous, abonnements aux boutiques et notifications.

## Limites et prochaines ameliorations

- La montee a plusieurs millions de boutiques n'est pas validee. Materialiser les
  compteurs de popularite et mesurer les filtres de couverture sous charge.
- Ajouter des champs territoriaux normalises et les index adaptes aux plans reels.
- Ajouter le regroupement des marqueurs et une pagination propre a la carte :
  actuellement elle affiche une page bornee, pas toutes les boutiques de la zone.
- Etendre a Android la mise a jour incrementale des marqueurs deja ajoutee sur
   web pour eviter le rechargement du document Leaflet lorsque les donnees changent.
- Completer le contexte ville/etat/pays pour la geolocalisation web et les anciennes
  boutiques, sans collecter de GPS en arriere-plan.
- Conserver les notifications intelligentes futures hors de cette reprise : aucun
  nouveau mecanisme de notification de proximite n'a ete ajoute.