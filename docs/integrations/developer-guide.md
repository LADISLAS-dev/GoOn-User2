# Guide Développeur

## 1. Créer une application

Dans **Admin → Integrations → Applications** :

- nom ;
- identifiant entreprise ;
- site web HTTPS ;
- scopes ;
- quota mensuel ;
- environnement `sandbox` ou `live`.

Une application est liée à une entreprise. Elle ne peut pas lire les données d’une autre entreprise.

## 2. Créer une clé

`POST /integrations/admin/applications/:id/keys`

```json
{
  "name": "Production",
  "environment": "live",
  "expiresAt": "2027-12-31T00:00:00.000Z",
  "scopes": ["companies:read", "customers:read"]
}
```

La réponse contient `rawKey` une seule fois. Conservez-la dans un coffre de secrets, jamais dans Git.

## 3. Tester

```bash
export GOON_API_KEY="goon_sandbox_..."
curl "$GOON_API_URL/me" -H "X-API-Key: $GOON_API_KEY"
```

Le SDK est dans `sdk/goon-api-client.js`.

## 4. Webhooks

Créez une URL HTTPS, choisissez les événements, vérifiez la signature HMAC. Voir `webhooks-guide.md`.

## 5. Rotation et révocation

- Rotation : nouvelle clé + ancienne révoquée immédiatement.
- Révocation d’application : toutes les clés et tous les webhooks sont désactivés.
- Une clé expirée retourne `401`.

## 6. Sandbox

L’environnement `sandbox` est une clé et un marqueur d’application. Il ne crée pas de base séparée. Utilisez une entreprise de test et des webhooks de test.

## 7. Limites

- Quota par minute : 1 à 10 000.
- Quota mensuel : 100 à 100 000 000.
- Journal API : 90 jours.
- Les webhooks ne doivent pas contenir de secret dans l’URL.

## 8. Support

Les erreurs contiennent `request_id`. Donnez cet identifiant au support GoOn pour retrouver la requête dans les journaux.
