package fr.evergreen.mods;

/**
 * Fait tourner une tache hors du fil de rendu.
 *
 * ------------------------------------------------------------------------
 * Pourquoi cette classe existe
 * ------------------------------------------------------------------------
 *
 * Les ecrans EverGreen parlent a l'API locale du launcher. Sur une machine
 * ou tout va bien, c'est une boucle locale : une fraction de milliseconde.
 * Mais si le launcher est ferme, occupe, ou que son port a change, la
 * requete va jusqu'au bout de son delai d'attente.
 *
 * Or ces appels partaient de mouseClicked(), c'est-a-dire DU FIL DE RENDU.
 * Un clic sur « acheter » enchainait deux requetes de trois secondes : le
 * jeu se figeait six secondes, sans rien afficher qui explique pourquoi.
 * L'ouverture d'un ecran faisait pareil.
 *
 * Un gel de six secondes ne se lit pas comme une attente. Il se lit comme
 * un plantage — et le joueur ferme le jeu.
 *
 * ------------------------------------------------------------------------
 * L'usage
 * ------------------------------------------------------------------------
 *
 *     Fond.executer("boutique-achat", new Runnable() {
 *         public void run() {
 *             String erreur = BoutiqueEverGreen.acheter(id);
 *             // publier le resultat dans un champ volatile ;
 *             // le prochain rendu l'affichera.
 *         }
 *     });
 *
 * Le rappel ne tourne PAS sur le fil de rendu : il ne doit donc toucher
 * aucune structure de Minecraft, seulement ranger son resultat dans un
 * champ que le rendu relira.
 */
public final class Fond {

    private Fond() {
    }

    /**
     * @param nom  nom du fil, pour qu'une trace de pile designe le coupable
     *             plutot qu'un « Thread-7 » anonyme
     */
    public static void executer(String nom, final Runnable tache) {
        Thread t = new Thread(new Runnable() {
            public void run() {
                try {
                    tache.run();
                } catch (Throwable e) {
                    /* Throwable et non Exception : une classe absente leve
                       une Error, et personne au-dessus de ce fil ne la
                       rattraperait — elle disparaitrait en silence. */
                    EverGreenModsEntrypoint.LOGGER.warn(
                        "Tache de fond « " + nom + " » en echec : " + e);
                }
            }
        }, "evergreen-" + nom);

        /* Demon : une requete en cours ne doit jamais retenir la fermeture
           du jeu. Quitter pendant un achat ne doit pas laisser une fenetre
           morte a l'ecran. */
        t.setDaemon(true);
        t.start();
    }

    /* Le fil unique des ecritures de reglages. Un fil par requete ne
       garantirait aucun ordre : deux bascules rapprochees du meme mod
       pourraient arriver au launcher dans le desordre, et la derniere
       ecrite ne serait pas la derniere voulue. Ici, elles passent l'une
       apres l'autre, dans l'ordre des clics. */
    private static final java.util.concurrent.ExecutorService FILE =
        java.util.concurrent.Executors.newSingleThreadExecutor(
            new java.util.concurrent.ThreadFactory() {
                public Thread newThread(Runnable r) {
                    Thread t = new Thread(r, "evergreen-reglages");
                    /* Demon, pour la meme raison qu'executer(). */
                    t.setDaemon(true);
                    return t;
                }
            });

    /**
     * Comme executer(), mais en FILE : les taches passent une a une, dans
     * l'ordre ou elles ont ete confiees. Pour les ecritures de reglages.
     */
    public static void enFile(final String nom, final Runnable tache) {
        FILE.execute(new Runnable() {
            public void run() {
                try {
                    tache.run();
                } catch (Throwable e) {
                    /* Throwable : meme raison que dans executer(). */
                    EverGreenModsEntrypoint.LOGGER.warn(
                        "Tache de fond « " + nom + " » en echec : " + e);
                }
            }
        });
    }
}
