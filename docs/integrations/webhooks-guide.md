# Guide Webhooks

## Événements

| Événement | Moment |
| --- | --- |
| `order.created` | Une commande est créée. |
| `order.paid` | Un paiement en ligne est capturé et la commande devient payée. |
| `reward.redeemed` | Une récompense est validée par le commerce. |
| `customer.created` | Un client est créé. |
| `customer.updated` | Un client est modifié. |
| `campaign.sent` | Une campagne approuvée est envoyée. |
| `badge.earned` | Badge obtenu (catalogue prêt, contexte entreprise à brancher). |
| `level.changed` | Niveau changé (catalogue prêt, contexte entreprise à brancher). |
| `mission.completed` | Mission terminée (catalogue prêt, contexte entreprise à brancher). |
| `payment.failed` | Stripe signale un paiement échoué. |
| `connector.sync.completed` | Une synchronisation connecteur est terminée. |

## Créer un endpoint

Administration GoOn : `POST /integrations/admin/applications/:id/webhooks`

```json
{
  "url": "https://merchant.example.com/webhooks/goon",
  "description": "Production",
  "eventTypes": ["order.created", "order.paid"]
}
```

Le secret `whsec_...` est retourné une seule fois. Il est chiffré en AES-256-GCM dans MongoDB.

## Enveloppe

```json
{
  "id": "7df1f6a0-...",
  "type": "order.created",
  "api_version": "v1",
  "created_at": "2026-12-12T10:00:00.000Z",
  "data": { "order_id": "...", "total_minor": 2500 }
}
```

## Signature HMAC

En-têtes :

```http
X-GoOn-Signature: t=1765533600,v1=<hex>
X-GoOn-Event: order.created
X-GoOn-Delivery: <delivery id>
```

Formule :

```text
v1 = HMAC_SHA256(secret, timestamp + "." + raw_body)
```

Vérification Node.js :

```js
const crypto = require('crypto');

function verifyGoonWebhook(secret, header, rawBody, toleranceSeconds = 300) {
  const match = String(header).match(/^t=(\d+),v1=([a-f0-9]{64})$/);
  if (!match) return false;
  const timestamp = Number(match[1]);
  if (Math.abs(Math.floor(Date.now() / 1000) - timestamp) > toleranceSeconds) return false;
  const expected = crypto.createHmac('sha256', secret)
    .update(`${timestamp}.`)
    .update(rawBody)
    .digest('hex');
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(match[2]));
}
```

Vérifiez toujours la signature **avant** de parser le JSON.

## Retry

- 6 tentatives maximum.
- Délais exponentiels : 15 s, 30 s, 1 min, 2 min, 4 min, puis plafond 1 h.
- Retry pour `408`, `425`, `429`, `5xx` et erreur réseau.
- `4xx` permanent ou tentatives épuisées : statut `dead`.
- Le worker tourne toutes les 15 secondes.
- Les statuts sont `pending`, `delivering`, `retry`, `delivered`, `dead`.

## Historique et relecture

- `GET /integrations/admin/deliveries?status=dead`
- `POST /integrations/admin/deliveries/:deliveryId/replay`

Le replay crée une nouvelle livraison avec le même payload. Il ne rejoue pas l’action métier.

## Sécurité

- HTTPS obligatoire.
- Adresses locales et privées bloquées par défaut.
- `WEBHOOK_ALLOW_INSECURE=true` est réservé au développement.
- Secret renouvelable : `POST /integrations/admin/webhooks/:id/rotate`.
- Le secret n’est jamais renvoyé par les routes de lecture.
