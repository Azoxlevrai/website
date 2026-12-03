console.log("✅ payment.js chargé: Prêt à envoyer les données à Stripe.");

window.procederAuPaiement = async function() {
    console.log("▶️ Clic sur le bouton de paiement détecté !");
    const btn = document.getElementById('checkout-button');
    
    // 1. Verrouillage du bouton pour éviter les doubles clics
    if (btn) {
        btn.disabled = true;
        btn.innerText = "Vérification en cours...";
        btn.style.opacity = "0.7";
        btn.style.cursor = "wait";
    }

    try {
        // 2. Récupération du panier depuis la mémoire locale
        const savedCart = localStorage.getItem('eclat_panier');
        const panier = savedCart ? JSON.parse(savedCart) : [];

        if (panier.length === 0) {
            window.afficherMessage("Votre panier est vide.", "error");
            restaurerBouton(btn);
            return;
        }

        console.log("📦 Panier envoyé pour vérification:", panier);

        // 3. VÉRIFICATION FRONT-END DES STOCKS (Optionnel mais améliore l'expérience utilisateur)
        if (btn) btn.innerText = "Vérification des stocks...";
        const resBijoux = await fetch('/api/bijoux');
        const catalogue = await resBijoux.json();

        for (const item of panier) {
            const bijouServeur = catalogue.find(b => b.id === item.id);
            
            if (!bijouServeur) {
                window.afficherMessage(`Le produit "${item.nom}" n'est plus disponible.`, "error");
                restaurerBouton(btn);
                return;
            }
            if (item.quantite > bijouServeur.stock) {
                window.afficherMessage(`Désolé, stock insuffisant pour "${item.nom}". (Reste: ${bijouServeur.stock})`, "error");
                restaurerBouton(btn);
                return;
            }
        }

        // 4. ENVOI AU BACKEND (C'est le serveur qui calcule le vrai prix et contacte Stripe)
        if (btn) btn.innerText = "Création de la session sécurisée...";
        
        const response = await fetch('/api/create-checkout-session', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ cart: panier })
        });

        console.log("Réponse du serveur reçue. Statut HTTP:", response.status);
        const data = await response.json();

        // 5. Redirection vers Stripe si le serveur valide la commande
        if (response.ok && data.url) {
            console.log("✅ Session Stripe créée ! Redirection en cours...");
            window.afficherMessage("Redirection vers la plateforme de paiement...", "success");
            
            // Redirection vers la page sécurisée de Stripe
            window.location.href = data.url;
        } else {
            // 6. Gestion des erreurs (Refus serveur, Clé manquante, etc.)
            console.error("❌ Refus du serveur :", data.error);
            
            // Message spécifique si la clé Stripe est invalide
            if (data.error && data.error.toLowerCase().includes("api key")) {
                window.afficherMessage("ERREUR SERVEUR: Vous devez mettre votre vraie clé secrète Stripe dans le fichier .env", "error");
            } else {
                window.afficherMessage(data.error || "Erreur de communication avec le serveur de paiement.", "error");
            }
            restaurerBouton(btn);
        }
    } catch (error) {
        console.error("❌ Erreur critique (Réseau ou Crash):", error);
        window.afficherMessage("Impossible de joindre le serveur. Vérifiez votre connexion.", "error");
        restaurerBouton(btn);
    }
};

// Fonction utilitaire pour remettre le bouton à son état d'origine en cas d'erreur
function restaurerBouton(btn) {
    if (btn) {
        btn.disabled = false;
        btn.innerText = "PROCÉDER AU PAIEMENT SÉCURISÉ";
        btn.style.opacity = "1";
        btn.style.cursor = "pointer";
    }
}