# Intégrations GoOn

- [Guide API](api-guide.md)
- [Guide Webhooks](webhooks-guide.md)
- [Guide Connecteurs](connectors-guide.md)
- [Guide Développeur](developer-guide.md)
- [Guide Marketplace](marketplace-guide.md)
- [Guide E-mail et SMS](integrations-guide.md)
- [OpenAPI](openapi.json)
- [Exemples](examples/)

## Démarrage local

```bash
cd backend
INTEGRATIONS_ENCRYPTION_KEY="$(openssl rand -hex 32)" npm start
```

L’API publique est servie sur `http://localhost:3000/api/v1`.

Swagger : `http://localhost:3000/api/v1/docs`

## Limites de cette phase

- Les connecteurs POS, Google/Apple et calendrier sont des adaptateurs et des simulations. Aucun appel fournisseur réel n’est activé.
- Les webhooks exigent HTTPS, sauf `WEBHOOK_ALLOW_INSECURE=true`.
- Les événements badge, niveau et mission sont dans le catalogue. Leur émission réelle dépend d’un contexte entreprise, qui n’existe pas encore dans le profil de gamification global.
