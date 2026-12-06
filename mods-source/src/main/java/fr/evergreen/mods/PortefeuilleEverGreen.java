package fr.evergreen.mods;

/**
 * Le solde d'Ory Coins affiche en jeu, et quand il est relu.
 *
 * ------------------------------------------------------------------------
 * Le probleme qu'on repare
 * ------------------------------------------------------------------------
 *
 * Le menu affichait `CosmeticState.coins()`, c'est-a-dire le nombre ecrit
 * dans `equipped.json` par le launcher, une fois, juste avant le lancement.
 * Deux defauts, qui se cumulaient :
 *
 *   1. C'etait un instantane. Gagner du temps de jeu, acheter une cape,
 *      utiliser un code — rien ne bougeait avant la partie suivante.
 *
 *   2. C'etait le mauvais portefeuille. En mode Microsoft, le solde qui
 *      compte vit sur le serveur ; le portefeuille local, lui, reste fige a
 *      la valeur qu'il avait le jour de la connexion. Le menu annoncait
 *      vingt-huit coins pendant que la boutique du MEME client, qui passe
 *      par le launcher, en lisait quinze mille.
 *
 * Le second est repare cote launcher (le fichier porte desormais le bon
 * chiffre). Le premier se repare ici : on demande.
 *
 * ------------------------------------------------------------------------
 * Ce que cette classe garantit
 * ------------------------------------------------------------------------
 *
 * Elle ne bloque jamais le fil de rendu : `solde()` rend immediatement le
 * dernier chiffre connu, `rafraichir()` part en tache de fond. Tant que rien
 * n'a ete obtenu, c'est l'instantane du lancement qui sert — perime peut-
 * etre, mais jamais un zero qui se lirait comme un portefeuille vide.
 *
 * Elle ne decide rien. Un achat est accepte ou refuse par qui tient le
 * portefeuille ; ce nombre-ci ne fait que s'afficher.
 */
public final class PortefeuilleEverGreen {

    /** Dernier solde obtenu du launcher, ou -1 si on n'a jamais reussi. */
    private static volatile int solde = -1;

    /** Horodatage du dernier essai, abouti ou non. */
    private static volatile long dernierEssai = 0;

    /** Une requete est deja en vol. */
    private static volatile boolean enCours = false;

    /* Deux ouvertures de menu a la suite ne doivent pas produire deux
       requetes. `init()` est aussi rappele a chaque redimensionnement de la
       fenetre : sans ce delai, etirer le bord du jeu declencherait une
       rafale. */
    private static final long DELAI_MIN_MS = 5000;

    private PortefeuilleEverGreen() {
    }

    /**
     * Le solde a afficher, tout de suite.
     *
     * Aucun reseau ici : cette methode est appelee depuis le rendu, soixante
     * fois par seconde.
     */
    public static int solde() {
        int s = solde;
        return s >= 0 ? s : CosmeticState.coins();
    }

    /**
     * Demande au launcher le solde a jour, sans attendre la reponse.
     *
     * A appeler a l'ouverture d'un ecran qui l'affiche. Sans effet si une
     * requete est deja en vol, ou si la derniere date de moins de cinq
     * secondes.
     */
    public static void rafraichir() {
        if (enCours) return;

        long maintenant = System.currentTimeMillis();
        if (dernierEssai != 0 && maintenant - dernierEssai < DELAI_MIN_MS) return;

        enCours = true;
        dernierEssai = maintenant;

        Fond.executer("portefeuille", new Runnable() {
            public void run() {
                try {
                    int s = BoutiqueEverGreen.soldeDistant();
                    /* -1 signale un launcher muet. On garde alors le chiffre
                       precedent : une pastille figee vaut mieux qu'une
                       pastille qui tombe a zero des que le launcher est
                       occupe. */
                    if (s >= 0) solde = s;
                } finally {
                    enCours = false;
                }
            }
        });
    }

    /**
     * Enregistre un solde deja obtenu par ailleurs.
     *
     * La boutique en jeu recoit le solde avec son catalogue : le noter ici
     * evite une seconde requete, et surtout evite que le menu affiche encore
     * l'ancien chiffre juste apres un achat.
     */
    public static void noter(int coins) {
        if (coins >= 0) {
            solde = coins;
            dernierEssai = System.currentTimeMillis();
        }
    }
}
