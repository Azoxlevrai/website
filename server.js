require('dotenv').config();

const express = require('express');
const https = require('https');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY;
const WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET; // Optionnel pour le moment

if (!STRIPE_SECRET_KEY) {
    console.error("❌ ERREUR: STRIPE_SECRET_KEY est manquante. Créez un fichier .env (voir .env.example).");
    process.exit(1);
}

const stripe = require('stripe')(STRIPE_SECRET_KEY);

const app = express();
const PORT = process.env.PORT || 8443;

// --- DÉFINITION DES CHEMINS (Les lignes qui manquaient) ---
const publicDir = path.join(__dirname, 'public');
const sslDir = path.join(__dirname, 'ssl');
// ----------------------------------------------------------

const keyPath = path.join(sslDir, 'key.pem');
const certPath = path.join(sslDir, 'cert.pem');

// S'assurer que le dossier public et ssl existent
if (!fs.existsSync(publicDir)) {
    fs.mkdirSync(publicDir, { recursive: true });
}
if (!fs.existsSync(sslDir)) {
    fs.mkdirSync(sslDir, { recursive: true });
}

// Vérification et génération des certificats auto-signés si absents
if (!fs.existsSync(keyPath) || !fs.existsSync(certPath)) {
    console.log("🔒 Certificats SSL introuvables. Génération en cours via OpenSSL...");
    try {
        // Exécute la commande OpenSSL pour générer un certificat valide 365 jours pour localhost
        execSync(`openssl req -nodes -new -x509 -keyout "${keyPath}" -out "${certPath}" -days 365 -subj "/CN=localhost"`);
        console.log("✅ Certificats SSL générés avec succès dans le dossier /ssl");
    } catch (err) {
        console.error("❌ ERREUR: Impossible de générer les certificats SSL.");
        console.error("Assurez-vous qu'OpenSSL est installé sur votre système (Linux/Mac l'ont par défaut).");
        process.exit(1);
    }
}

// Le serveur met en ligne UNIQUEMENT le dossier public
app.use(express.static(publicDir));

// Le Webhook DOIT être placé avant express.json()
app.post('/webhook', express.raw({type: 'application/json'}), (request, response) => {
    const sig = request.headers['stripe-signature'];
    let event;

    if (!WEBHOOK_SECRET) {
        console.error("❌ Erreur Webhook: STRIPE_WEBHOOK_SECRET est manquante dans .env");
        return response.status(500).send("Webhook Error: STRIPE_WEBHOOK_SECRET manquante");
    }

    try {
        // Vérifie que la requête vient bien de Stripe
        event = stripe.webhooks.constructEvent(request.body, sig, WEBHOOK_SECRET);
    } catch (err) {
        console.error(`❌ Erreur Webhook: ${err.message}`);
        return response.status(400).send(`Webhook Error: ${err.message}`);
    }

    // Gestion du paiement réussi
    if (event.type === 'checkout.session.completed') {
        const session = event.data.object;
        console.log(`\n💰 PAIEMENT REÇU AVEC SUCCÈS !`);
        console.log(`Montant: ${session.amount_total / 100}€ | Client: ${session.customer_details.email}`);
        
        // C'EST ICI QUE VOUS POURREZ DÉDUIRE LE STOCK DANS VOS FICHIERS .txt PLUS TARD
    }

    // Confirme à Stripe qu'on a bien reçu le message
    response.send();
});

// Pour les autres routes (comme la création du panier), on autorise la lecture du JSON
app.use(express.json());

// Cette fonction empêche le piratage: on ne fait pas confiance au prix envoyé par le navigateur
function getPrixBijou(id) {
    const dossierPath = path.join(assetsDir, id);
    if (!fs.existsSync(dossierPath)) return null;
    
    const fichiers = fs.readdirSync(dossierPath);
    const txtFile = fichiers.find(f => f.endsWith('.txt'));
    if (!txtFile) return null;

    const txtContent = fs.readFileSync(path.join(dossierPath, txtFile), 'utf-8');
    const lines = txtContent.split(/\r?\n/).map(l => l.trim()).filter(l => l);
    // On ajoute 'reduction' et 'réduction' aux mots-clés nettoyés
    const cleanVal = (index) => lines[index] ? lines[index].replace(/^(nom|prix|type|stock|en stock|reduction|réduction)\s*:\s*/i, '').trim() : '';

    const nom = cleanVal(0) || 'Bijou';
    const prixDeBase = parseInt(cleanVal(1).replace(/[^\d]/g, '')) || 0;
    const stock = parseInt(cleanVal(3).replace(/[^\d]/g, '')) || 0;
    
    // Récupération de la réduction (ligne 5)
    let reduction = 0;
    if (lines[4]) {
        reduction = parseInt(cleanVal(4).replace(/[^\d]/g, '')) || 0;
    }

    // Calcul du vrai prix final côté serveur
    let prixFinal = prixDeBase;
    if (reduction > 0 && reduction <= 100) {
        prixFinal = Math.round(prixDeBase * (1 - (reduction / 100)));
    }

    return { nom, prix: prixFinal, stock };
}

app.post('/api/create-checkout-session', async (req, res) => {
    try {
        const cart = req.body.cart; // Reçoit par ex: [{id: 'bijoux-0', quantite: 1}]
        const line_items = [];

        // On recalcule le prix de chaque article DIRECTEMENT SUR LE SERVEUR
        for (const item of cart) {
            const productInfo = getPrixBijou(item.id);
            if (productInfo && productInfo.prix > 0) {
                
                // VÉRIFICATION DE SÉCURITÉ : Dépassement de stock
                if (item.quantite > productInfo.stock) {
                    return res.status(400).json({ error: `Désolé, le stock pour "${productInfo.nom}" est insuffisant (Max: ${productInfo.stock}).` });
                }

                line_items.push({
                    price_data: {
                        currency: 'eur',
                        product_data: {
                            name: productInfo.nom,
                        },
                        unit_amount: productInfo.prix * 100, // Stripe calcule en centimes
                    },
                    quantity: item.quantite,
                });
            }
        }

        if (line_items.length === 0) {
            return res.status(400).json({ error: "Panier vide ou produits invalides." });
        }

        // Création de la page de paiement sécurisée
        const session = await stripe.checkout.sessions.create({
            payment_method_types: ['card'], // CARTE UNIQUEMENT
            line_items: line_items,
            mode: 'payment',
            success_url: `https://localhost:${PORT}/?success=true`,
            cancel_url: `https://localhost:${PORT}/?canceled=true`,
        });

        // Renvoie l'URL de paiement au navigateur
        res.json({ url: session.url });
    } catch (error) {
        console.error("Erreur création paiement:", error);
        res.status(500).json({ error: error.message });
    }
});

// --- NOUVELLE FONCTIONNALITÉ : API pour lire les bijoux depuis les dossiers ---
const assetsDir = path.join(publicDir, 'assets');

// Si le dossier n'existe pas, on le crée avec un bijou d'exemple
if (!fs.existsSync(assetsDir)) {
    console.log("📁 Création du dossier d'assets et d'un bijou d'exemple...");
    fs.mkdirSync(assetsDir, { recursive: true });
    
    const exempleDir = path.join(assetsDir, 'bijoux-0');
    fs.mkdirSync(exempleDir, { recursive: true });
    // Crée le fichier texte avec les 4 lignes demandées (Nom, Prix, Type, Stock)
    fs.writeFileSync(path.join(exempleDir, 'infos.txt'), "Bague Diamant Exemple\n1500\nBague\n3");
}

// Route API appelée par la page web pour récupérer la liste
app.get('/api/bijoux', (req, res) => {
    let produits = [];
    
    if (fs.existsSync(assetsDir)) {
        // Liste uniquement les dossiers qui commencent par "bijoux-"
        const dossiers = fs.readdirSync(assetsDir, { withFileTypes: true })
            .filter(dirent => dirent.isDirectory() && dirent.name.startsWith('bijoux-'));

        for (const dossier of dossiers) {
            const dossierPath = path.join(assetsDir, dossier.name);
            const fichiers = fs.readdirSync(dossierPath);

            // Trouve le fichier texte
            const txtFile = fichiers.find(f => f.endsWith('.txt'));
            
            // NOUVEAU : Trouve TOUTES les images du dossier
            const imageFiles = fichiers.filter(f => f.match(/\.(jpg|jpeg|png|webp|gif)$/i));
            const imagesPaths = imageFiles.length > 0 
                ? imageFiles.map(img => `/assets/${dossier.name}/${img}`) 
                : ['https://placehold.co/400x400/eee/999?text=Image+Manquante'];

            if (txtFile) {
                const txtContent = fs.readFileSync(path.join(dossierPath, txtFile), 'utf-8');
                const lines = txtContent.split(/\r?\n/).map(l => l.trim()).filter(l => l);
                const cleanVal = (index) => lines[index] ? lines[index].replace(/^(nom|prix|type|stock|en stock|reduction|réduction)\s*:\s*/i, '').trim() : '';

                const prixDeBase = parseInt(cleanVal(1).replace(/[^\d]/g, '')) || 0;
                let reduction = 0;
                if (lines[4]) {
                    reduction = parseInt(cleanVal(4).replace(/[^\d]/g, '')) || 0;
                }

                let prixFinal = prixDeBase;
                if (reduction > 0 && reduction <= 100) {
                    prixFinal = Math.round(prixDeBase * (1 - (reduction / 100)));
                }

                produits.push({
                    id: dossier.name,
                    nom: cleanVal(0) || 'Bijou Inconnu',
                    prixAncien: reduction > 0 ? prixDeBase : null, // Pour affichage barré visuel
                    prix: prixFinal, // C'est le vrai prix payé
                    reduction: reduction > 0 ? reduction : null,
                    type: cleanVal(2) || 'Non spécifié',
                    stock: parseInt(cleanVal(3).replace(/[^\d]/g, '')) || 0,
                    images: imagesPaths // NOUVEAU : On envoie le tableau contenant toutes les images
                });
            }
        }
    }
    res.json(produits);
});
// ------------------------------------------------------------------------------

// Redirection propre si l'utilisateur demande une page inexistante
app.use((req, res) => {
    res.sendFile(path.join(publicDir, 'index.html'));
});

// Lecture des certificats
const httpsOptions = {
    key: fs.readFileSync(keyPath),
    cert: fs.readFileSync(certPath)
};

// Lancement du serveur HTTPS
https.createServer(httpsOptions, app).listen(PORT, () => {
    console.log(`\n=========================================`);
    console.log(`🚀 SERVEUR E-COMMERCE SÉCURISÉ (HTTPS)`);
    console.log(`=========================================`);
    console.log(`📁 Dossier exposé : ${publicDir}`);
    console.log(`🌍 URL d'accès    : https://localhost:${PORT}`);
    console.log(`\nNote : Comme le certificat est auto-signé pour le développement,`);
    console.log(`votre navigateur affichera un avertissement de sécurité.`);
    console.log(`Cliquez sur "Avancé" puis "Continuer vers localhost".`);
    console.log(`=========================================\n`);
});