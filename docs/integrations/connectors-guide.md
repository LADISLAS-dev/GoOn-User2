# Guide Connecteurs

## Catalogue

| Catégorie | Connecteurs |
| --- | --- |
| `pos` | Square, Stripe Terminal, Toast, Clover, Lightspeed |
| `local` | Google Business Profile, Apple Business Connect, Google Maps, Apple Maps |
| `calendar` | Google Calendar, Microsoft Outlook, Apple Calendar |
| `email` | Resend, SendGrid, Amazon SES |
| `sms` | Twilio, Vonage, MessageBird |

## Cycle de vie

Chaque installation possède : configuration chiffrée, activation, permissions, journal, test, désactivation et version.

```http
GET    /integrations/companies/:companyId/connectors
POST   /integrations/companies/:companyId/connectors
PATCH  /integrations/companies/:companyId/connectors/:connectorKey
DELETE /integrations/companies/:companyId/connectors/:connectorKey
POST   /integrations/companies/:companyId/connectors/:connectorKey/test
POST   /integrations/companies/:companyId/connectors/:connectorKey/sync
GET    /integrations/companies/:companyId/connectors/:connectorKey/sync-runs
```

Exemple d’installation :

```json
{
  "connectorKey": "square",
  "config": {
    "accessToken": "secret",
    "locationId": "LOC-1"
  }
}
```

La réponse masque les secrets : `••••••oken`.

## POS

La couche POS est une abstraction. Aucune connexion réelle Square, Toast, Clover, Lightspeed ou Stripe Terminal n’est activée sans identifiants et validation du fournisseur.

Une synchronisation POS lit les produits et commandes GoOn et écrit un rapport `ConnectorSyncRun`. Le branchement réel doit remplacer l’adaptateur, sans changer le contrat API.

## Google et Apple

Les connecteurs locaux préparent :

- horaires (`Company.openingHours`) ;
- photos (`carouselImages`, `galleryImages`) ;
- avis, uniquement si l’API et les conditions du fournisseur l’autorisent.

Aucun appel externe n’est effectué par la simulation. Respectez les conditions Google Business Profile, Apple Business Connect, Google Maps et Apple Maps avant toute activation.

## Calendriers

Les connecteurs calendrier créent un lien `CalendarLink` par rendez-vous.

- Google Calendar ;
- Microsoft Outlook ;
- Apple Calendar.

La détection de conflit est préparée. Les rendez-vous GoOn n’ont pas toujours une heure de début et de fin structurée ; un branchement réel doit fournir ces champs avant de bloquer un créneau.

## Test et désactivation

`POST .../test` vérifie que la configuration obligatoire est présente. La réponse indique `simulated: true`. Un test ne prouve pas qu’un fournisseur externe répond.

`PATCH .../:key` avec `{ "enabled": false }` désactive le connecteur. Les synchronisations suivantes sont refusées avec `409`.
