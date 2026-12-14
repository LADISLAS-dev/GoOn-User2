# Guide utilisateur — GoOn

## 1. Créer son compte

1. Ouvrez l’application GoOn.
2. Inscrivez-vous avec votre adresse e-mail ou votre compte Firebase.
3. Acceptez les conditions et la politique de confidentialité.
4. Choisissez votre langue.

## 2. Parcours d’accueil

Le parcours « Personnaliser mon accueil » contient sept étapes :

1. **Bienvenue** : présentation de GoOn.
2. **Centres d’intérêt** : commerces, restaurants, services, récompenses, événements.
3. **Catégories favorites** : catégories que vous voulez voir en priorité.
4. **Localisation** : autorisation facultative pour les commerces proches.
5. **Notifications** : autorisation facultative pour les offres et rappels.
6. **Profil** : import de votre nom, bio et photo.
7. **Tutoriel** : gestes essentiels de l’application.

Chaque étape peut être ignorée. La progression est enregistrée sur le serveur. Vous pouvez reprendre plus tard.

## 3. Page « Pour vous »

La page « Pour vous » affiche des recommandations explicables :

- commerces et restaurants ;
- récompenses et promotions ;
- produits et services ;
- événements ;
- tendances.

Pour chaque suggestion, GoOn affiche la raison, les données utilisées, la date du calcul et le niveau de confiance. Vous pouvez masquer une suggestion. Elle ne revient pas dans la même période de cache.

## 4. Centre d’aide

Ouvrez **Aide** pour :

- rechercher un article ;
- lire les questions fréquentes ;
- suivre un guide pas à pas ;
- regarder une vidéo quand elle existe ;
- contacter le support ;
- signaler un bug.

Le centre d’aide utilise l’API `/growth/help`. Les articles publics sont accessibles sans compte.

## 5. Invitations et parrainage

1. Ouvrez **Invitations**.
2. Créez un code ou utilisez votre code existant.
3. Partagez le lien `goon://invite/VOTRE_CODE`.
4. Suivez les invitations acceptées, qualifiées et récompensées.

Règles :

- un code a une limite d’utilisation ;
- un code peut expirer ;
- vous ne pouvez pas utiliser votre propre code ;
- les adresses jetables et les tentatives répétées sont signalées ;
- un parrainage peut rester en attente de vérification.

## 6. Feedback

Vous pouvez envoyer :

- une note ;
- un avis ;
- une suggestion ;
- un signalement de bug ;
- une réponse NPS ;
- un vote pour une future fonctionnalité.

Vos retours sont visibles dans **Mes retours**. L’équipe peut changer leur statut : nouveau, en revue, prévu, résolu ou fermé.

## 7. Confidentialité

- La localisation et les notifications sont facultatives.
- GoOn ne demande pas l’accès aux messages privés, aux mots de passe ou aux données de carte.
- Les recommandations utilisent des catégories, favoris, visites et récompenses.
- Aucun entraînement de modèle n’est effectué sur vos données.
- Vous pouvez masquer une recommandation à tout moment.

## 8. Problèmes courants

**Le code d’invitation ne fonctionne pas**  
Vérifiez qu’il est actif, non expiré et qu’il reste des utilisations.

**La page « Pour vous » est vide**  
Choisissez quelques centres d’intérêt, puis actualisez. Un module peut aussi être désactivé par l’administration.

**Je ne reçois pas de notification**  
Vérifiez l’autorisation dans les réglages du téléphone et dans GoOn.

**Un article d’aide manque**  
Utilisez la recherche, puis contactez le support depuis le centre d’aide.
