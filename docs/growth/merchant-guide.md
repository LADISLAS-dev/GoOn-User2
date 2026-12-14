# Guide commerçant — GoOn Merchant

## 1. Lancer son commerce en 12 étapes

La page **Onboarding** affiche une checklist calculée à partir des données réelles du commerce.

1. **Créer le commerce** : nom, catégorie, adresse.
2. **Importer le logo**.
3. **Importer les photos**.
4. **Ajouter les horaires**.
5. **Créer les services**.
6. **Créer le catalogue**.
7. **Créer la première récompense**.
8. **Créer la première campagne**.
9. **Configurer les notifications**.
10. **Configurer les paiements** : Stripe ou PayPal.
11. **Créer le premier employé**.
12. **Vérifier et lancer**.

Une étape est validée automatiquement quand la donnée existe. Vous pouvez aussi la marquer terminée ou l’ignorer. La progression est sauvegardée.

## 2. Tableau de bord Growth

La page **Growth** affiche :

- clients et nouveaux clients ;
- commandes ;
- revenus encaissés ;
- récompenses ;
- campagnes ;
- comparaison avec la période précédente ;
- avancement de l’onboarding.

Les montants sont en centimes dans l’API. L’interface les convertit en devise.

## 3. Marketing automation

Types disponibles :

- clients inactifs ;
- anniversaire ;
- clients VIP ;
- panier abandonné ;
- promotion déjeuner ;
- promotion week-end ;
- nouveau client ;
- personnalisé.

Canaux :

- **push** : notification dans l’application ;
- **email** : envoi par le service e-mail configuré ;
- **SMS** : architecture prévue, aucun fournisseur SMS n’est branché dans cette phase.

### Validation obligatoire

Une campagne suit ce cycle :

1. **Brouillon** : création et modification.
2. **Approbation** : action explicite du commerçant.
3. **Programmée** ou **prête** : si une date est fournie.
4. **Envoi** : manuel ou par le worker après approbation.
5. **Annulée** : possible avant l’envoi.

Aucun message n’est envoyé sans approbation. Un envoi direct sur un brouillon est refusé.

### Canal SMS

Le canal accepte la configuration et conserve le statut, mais aucun message SMS n’est envoyé sans fournisseur. La campagne est marquée en échec avec un message explicite. Cela évite de fausses confirmations.

## 4. Import

Formats acceptés : **CSV** et **JSON**.

Données importables :

- produits ;
- clients ;
- services.

Limite : 1 000 lignes par import.

Produits : le SKU sert de clé. Un produit existant avec le même SKU est mis à jour. Sans SKU, GoOn génère une référence.

Clients : un nom est obligatoire. Les doublons ne sont pas fusionnés automatiquement.

Services : les services valides sont ajoutés au commerce.

L’API reçoit le contenu du fichier dans un champ `content`. L’interface lit le fichier puis l’envoie en texte.

## 5. Export

Formats disponibles : **CSV**, **JSON**, **XLS** et **PDF**.

Données exportables :

- produits ;
- clients ;
- services ;
- commandes ;
- récompenses ;
- campagnes ;
- analytics ;
- CRM.

Le PDF est un export texte simple, limité aux 80 premières lignes. Le fichier XLS est un tableau HTML compatible avec les tableurs.

## 6. Invitations commerçant

Créez un code depuis **Growth > Parrainage** :

- limite d’utilisation ;
- date d’expiration facultative ;
- points pour le parrain et l’invité ;
- description de la récompense.

Partagez le lien `goon://invite/CODE` ou le QR affiché dans la liste des codes (`/growth/invite/CODE/qr`). Le suivi affiche les codes, les invitations en attente, qualifiées et récompensées.

## 7. Feedback

Envoyez depuis la page Growth :

- note ;
- suggestion ;
- bug ;
- NPS ;
- vote de fonctionnalité.

Ces retours aident l’équipe à prioriser le lancement.

## 8. Aide

Le centre d’aide contient des guides pour :

- créer un commerce ;
- préparer une campagne ;
- comprendre les récompenses ;
- configurer les paiements ;
- utiliser l’IA.

## 9. Bonnes pratiques avant publication

- Vérifiez le logo et les photos.
- Ajoutez au moins un produit ou service.
- Créez une récompense active.
- Testez une campagne en brouillon.
- Vérifiez le moyen de paiement.
- Invitez un employé et contrôlez ses permissions.
- Terminez la checklist de lancement.
