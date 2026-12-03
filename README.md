# Bijoux Store

Petite boutique de bijoux en ligne (projet de démonstration) : catalogue de produits, panier, vérification des stocks et paiement sécurisé via **Stripe Checkout**.

Le serveur recalcule lui-même les prix côté serveur (les prix envoyés par le navigateur ne sont jamais dignes de confiance) et valide le stock avant chaque paiement.

## Fonctionnalités

- Catalogue lu depuis des dossiers (`public/assets/bijoux-X/`) : chaque produit a un fichier `infos.txt` (nom, prix, type, stock, réduction) et ses images
- Panier côté client (localStorage)
- Vérification des stocks avant le paiement (front + back)
- Redirection vers une page de paiement Stripe sécurisée (montant calculé côté serveur uniquement)
- Webhook Stripe `/webhook` pour détecter les paiements réussis
- Serveur HTTPS local avec certificats auto-signés (générés automatiquement au premier lancement)

## Prérequis

- [Node.js](https://nodejs.org/) (v18+ recommandé)
- Un compte [Stripe](https://stripe.com/) (les clés de test suffisent)
- OpenSSL (inclus avec Git Bash / Linux / macOS) pour générer les certificats SSL

## Installation

```bash
npm install
```

Créez un fichier `.env` à la racine (vous pouvez copier `.env.example`) et remplissez vos clés :

```env
STRIPE_SECRET_KEY=sk_test_votre_cle_secrete_ici
STRIPE_WEBHOOK_SECRET=whsec_votre_secret_webhook_ici
PORT=8443
```

- `STRIPE_SECRET_KEY` : votre clé secrète Stripe (visible dans le [dashboard Stripe](https://dashboard.stripe.com/apikeys), mode test pour développer)
- `STRIPE_WEBHOOK_SECRET` : optionnel pour le moment, sert à vérifier les webhooks
- `PORT` : port du serveur HTTPS (8443 par défaut)

## Lancement

```bash
npm start
```

Puis ouvrez https://localhost:8443 — comme le certificat est auto-signé pour le développement, votre navigateur affichera un avertissement de sécurité : cliquez sur « Avancé » puis « Continuer vers localhost ».

## Ajouter un produit

1. Créez un dossier `public/assets/bijoux-N` (N = numéro suivant)
2. Ajoutez-y un fichier `infos.txt` avec ce format (une info par ligne) :

```
Nom du bijou
Prix (en euros)
Type (bague, collier...)
Stock
Réduction en % (0 si aucune)
```

3. Ajoutez les images du produit dans le même dossier (jpg, png, webp, gif)

## Tester les webhooks en local

Avec la [CLI Stripe](https://stripe.com/docs/stripe-cli), transférez les événements Stripe vers votre serveur :

```bash
stripe listen --forward-to localhost:8443/webhook
```

Copiez le `whsec_...` affiché par la CLI dans `STRIPE_WEBHOOK_SECRET` de votre `.env`.

## Contact

For any questions, bugs, or issues related to the app, contact me at azoxlevrai@gmail.com
