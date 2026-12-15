# 📱 Guide Production - Notifications Push

## Architecture

Le système supporte:
- ✅ **Expo Go** (développement) - ExponentPushToken[...]
- ✅ **EAS Builds** (production) - ExpoPushToken[...]
  - iOS (TestFlight & App Store)
  - Android (Play Store)

## Securite du frontend avant publication

- Les fichiers de signature Apple et `frontend/credentials.json` sont exclus de Git et des archives EAS. Les copies locales sont conservees. Leur retrait du suivi Git ne nettoie pas les anciens commits : si ces secrets ont ete partages, renouveler les cles/certificats concernes dans Apple Developer et App Store Connect, mettre a jour les credentials EAS et organiser le nettoyage de l'historique avant de republier le depot.
- Les profils EAS `preview` et `production` de `frontend/eas.json` utilisent les credentials distants et l'API HTTPS Render. Ne jamais ajouter de secret dans une variable `EXPO_PUBLIC_*`.
- Le profil utilisateur, la persistence Firebase native et le cache API sont chiffres avec AES-GCM ; la cle reste dans SecureStore et les enregistrements sont lies a leur cle de stockage. Le cache prive est supprime a la deconnexion et a la suppression du compte. Sur le web, le profil et le cache API prives restent uniquement en memoire ; Firebase Web conserve son propre mecanisme de session.
- Les sauvegardes automatiques Android sont desactivees. Les donnees privees d'une ancienne installation ne sont pas garanties apres restauration sur un nouveau telephone ; une nouvelle connexion peut etre necessaire.
- Les appels `console` sont retires du bundle de production. Les diagnostics restent disponibles en developpement.
- Les appels video/audio autorisent uniquement HTTPS vers `meet.systemli.org` (instance par defaut), ainsi que les anciens liens Framatalk/Talky/`meet.jit.si`/`meet.ffmuc.net` qui sont rediriges vers `meet.systemli.org`. Pour un autre fournisseur de confiance, configurer `EXPO_PUBLIC_VIDEO_CALL_ORIGINS` comme tableau JSON d'origines HTTPS, par exemple `["https://calls.example.com"]`. Les redirections vers des origines non autorisees et les schemas externes sont refuses dans la WebView.
- Un build Android release local exige `GOON_UPLOAD_STORE_FILE`, `GOON_UPLOAD_STORE_PASSWORD`, `GOON_UPLOAD_KEY_ALIAS` et `GOON_UPLOAD_KEY_PASSWORD` dans l'environnement, ou la configuration de signature injectee par EAS. Ne pas enregistrer ces valeurs dans Git. La cle de debug ne signe plus les builds release locaux.
- Les nouveaux modules natifs `expo-secure-store` et `expo-crypto` necessitent un nouveau build pour les clients de developpement deja installes ; une mise a jour JavaScript seule ne les ajoute pas. Mettre a jour les projets natifs lors du build et verifier connexion, deconnexion hors ligne, redemarrage, cache et lecture video sur un appareil reel avant publication.

Verification des dependances : `npm --prefix frontend audit --omit=dev`. Des alertes peuvent encore demander une migration de React Navigation ou des correctifs des outils Expo. Ne pas utiliser `npm audit fix --force` sans analyser et tester les changements majeurs. L'export JavaScript verifie ne remplace pas la verification des permissions et de la signature d'un IPA/AAB final.

## Configuration Production

### 1. Backend (.env)

```env
PORT=3000
MONGODB_URI=your_mongodb_uri
NODE_ENV=production
JWT_SECRET=your_jwt_secret
FIREBASE_SERVICE_ACCOUNT_PATH=./firebase-service.json
CLOUDINARY_CLOUD_NAME=your_cloud_name
CLOUDINARY_API_KEY=your_api_key
CLOUDINARY_API_SECRET=your_api_secret
```

Le middleware vérifie toujours la signature, le projet destinataire et l'expiration des jetons Firebase. Le contrôle supplémentaire de révocation est optionnel (`FIREBASE_CHECK_REVOKED_TOKENS=true`) car il requiert que Firebase Admin puisse consulter les utilisateurs Firebase Auth ; un ID de projet seul ne suffit pas. Pour l'activer, configurer un fichier de compte de service monté via `FIREBASE_SERVICE_ACCOUNT_PATH`, les variables serveur `FIREBASE_PROJECT_ID` / `FIREBASE_CLIENT_EMAIL` / `FIREBASE_PRIVATE_KEY`, `FIREBASE_SERVICE_ACCOUNT_JSON`, ou des Application Default Credentials valides. Ne jamais placer ces secrets dans le frontend, Git ou une conversation.

Les jetons invalides ou expirés sont refusés avec HTTP 401. Si le contrôle de révocation est activé, une panne de vérification refuse l'accès avec HTTP 503 et sans diagnostic interne dans la réponse. Avant de l'activer en production, vérifier une requête authentifiée avec les identifiants du serveur cible ainsi que le refus d'un jeton révoqué ; les tests unitaires simulés ne remplacent pas cette vérification.

### Stockage média S3 (déploiement progressif)

Le nouveau service d'intentions `/media/upload-intents` accepte les images et vidéos publiques après authentification et contrôle de permission de l'entreprise. Il crée un objet privé sous `quarantine/`, vérifie l'upload puis place un job dans SQS. Un worker séparé (`backend/Dockerfile.media-worker`) exécute ClamAV et FFmpeg ; seules les images et vidéos passées en état `READY` sont livrées via ImageKit ou CloudFront. Les variables de configuration sont listées sans valeurs dans `backend/.env.example`.

Avant d'activer `MEDIA_PIPELINE_ENABLED=true`, créer un bucket S3 privé (Block Public Access activé, chiffrement et lifecycle de quarantaine), une file SQS avec DLQ, un rôle IAM limité au bucket/file et un worker Render séparé. Configurer ImageKit en origine S3 et CloudFront avec Origin Access Control ; ne pas rendre le bucket public. Sur Render, renseigner `MONGODB_URI`, `MEDIA_PIPELINE_ENABLED=true`, `MEDIA_STORAGE_PROVIDER=s3`, `AWS_REGION`, `AWS_S3_BUCKET`, `MEDIA_PROCESSING_QUEUE_URL`, `IMAGEKIT_URL_ENDPOINT` et `AWS_CLOUDFRONT_DOMAIN` dans les services API et worker ; fournir les identifiants AWS via le mécanisme de secrets Render, jamais dans Git.

Cette intégration est en phase initiale : les anciens points d'upload de l'application continuent d'utiliser le stockage existant jusqu'à leur migration explicite. Ne pas supprimer Cloudinary ni les anciens fichiers `/uploads` avant inventaire, sauvegarde MongoDB, migration vérifiée et test de restauration.

Les candidatures aux offres d'emploi nécessitent le stockage Cloudinary privé configuré côté backend. Les CV PDF ou TXT sont conservés comme documents authentifiés ; seuls les propriétaires et membres disposant de `marketplace:manage` peuvent les consulter via un lien temporaire. Les candidatures et CV associés sont supprimés lors de la suppression du compte candidat ou de l'entreprise. Les changements de statut sont internes à l'entreprise et n'envoient pas de notification au candidat.

### 2. Frontend (eas.json - Production)

```json
{
  "build": {
    "production": {
      "autoIncrement": true,
      "channel": "production",
      "ios": {
        "image": "latest"
      }
    }
  }
}
```

### 3. API URL en Production

Dans `app.json` > `extra`:
```json
{
  "extra": {
    "apiUrl": "https://your-production-api.com"
  }
}
```

## Déploiement

### Étape 1: Build EAS

```bash
# Build pour TestFlight/Preview
eas build --platform ios --profile preview

# Build pour App Store/Play Store
eas build --platform ios --profile production
eas build --platform android --profile production
```

### Étape 2: Soumettre à l'App Store

```bash
# iOS
eas submit --platform ios

# Android
eas submit --platform android
```

### Étape 3: Vérifier les tokens

Après installation de la build production:
- L'app devrait enregistrer un token `ExpoPushToken[...]`
- Le token sera stocké en base de données

## Test des Notifications

### Test Local (Expo Go)

```bash
# Vérifier les tokens
node diagnosePush.js

# Envoyer une notification de test
node testProductionPush.js ram3
```

### Test Production (EAS Build)

Après l'installation d'une build EAS:

```bash
# Testez depuis le backend
node testProductionPush.js ram3

# Vérifiez que le token commence par ExpoPushToken[
node diagnosePush.js
```

## Monitoring en Production

### Vérifier le statut des notifications

```bash
# Connectez-vous à MongoDB
# Vérifiez que les notifications ont le statut "sent"
db.notifications.find({ status: "sent" }).count()
db.notifications.find({ status: "pending" }).count()
db.notifications.find({ status: "failed" }).count()
```

### Logs du Backend

Les logs vous montreront:

```
[PUSH] Notification status updated: {
  notificationId: "...",
  status: "sent",  // ✅ Succès
  error: null
}
```

Si vous voyez `status: "failed"`, vérifiez:
- Le token est valide
- L'utilisateur a les permissions de notification
- Expo Push API est accessible

## Troubleshooting

### 1. Notifications "pending" mais pas reçues

**Cause**: Token invalide ou non enregistré

**Solution**:
```bash
# Vérifiez les tokens en BD
node diagnosePush.js

# Si vide: relancez l'app et acceptez les permissions
```

### 2. Erreur "DeviceNotRegistered"

**Cause**: Token obsolète (l'app a été désinstallée/réinstallée)

**Solution**:
- Automatique: Le système supprime les tokens obsolètes
- Manuel: Redémarrez l'app

### 3. Pas de notification push reçue

**Vérifications**:
```bash
1. Tokens enregistrés?
   → node diagnosePush.js

2. Notification a le statut "sent"?
   → MongoDB: db.notifications.findOne({_id: ObjectId("...")})

3. Permissions de notification OK?
   → Paramètres du téléphone > Notifications > App

4. Expo Push API accessible?
   → Backend logs pour erreur HTTP
```

## Format des Données Push

### Notification (API)

```json
{
  "receiverId": "user_id",
  "message": "Contenu de la notification",
  "title": "Titre",
  "type": "appointment|message|custom",
  "data": { }
}
```

### Structure Push (vers Expo)

```json
{
  "to": "ExpoPushToken[...]",
  "title": "Titre",
  "body": "Message",
  "sound": "default",
  "priority": "high",
  "channelId": "default",
  "data": {
    "type": "appointment",
    "appointmentId": "...",
    "notificationId": "...",
    "senderId": "..."
  }
}
```

## Performance & Scalabilité

### Batch Processing (À Implémenter)

Pour >1000 notifications/jour:

```javascript
// À venir: Queue (Redis/BullMQ)
// - Reessais automatiques
// - Limitation de débit
// - Priorités
```

### Rate Limits

Expo Push API:
- ~1000 notifications/seconde
- 100 requêtes/minute sans token d'authentification

## Checklist Production ✅

- [ ] Backend déployé sur production
- [ ] Variables d'environnement configurées
- [ ] Firebase Admin SDK configuré
- [ ] MongoDB connecté
- [ ] Builds EAS générées et testées
- [ ] Tokens production enregistrés en BD
- [ ] Test avec `node testProductionPush.js`
- [ ] Notifications reçues sur le téléphone
- [ ] Status "sent" visible en BD
- [ ] Logs du backend sans erreur

## Support & Debugging

### Activer les logs détaillés

Dans `notificationService.js`:
```javascript
const DEBUG_PUSH = true; // Set to true for detailed logs
```

### Contacter Expo Support

Si les notifications ne passent toujours pas:
1. Vérifiez la validité de votre token (format ExpoPushToken[...])
2. Testez sur https://expo.dev/notifications
3. Contactez support Expo

## Liens Utiles

- [Expo Push Notifications](https://docs.expo.dev/push-notifications/overview/)
- [EAS Build](https://docs.expo.dev/build/introduction/)
- [Firebase Admin SDK](https://firebase.google.com/docs/admin/setup)
