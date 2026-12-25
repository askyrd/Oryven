package fr.evergreen.mods.souris;

/**
 * Quelle lecture fait foi, image par image : la souris brute ou le curseur de Windows ?
 *
 * Aucune dependance au jeu ni a JInput : les tests l'executent telle quelle.
 *
 * La lecture brute est prioritaire. On n'en sort que si elle se TAIT alors que le curseur bouge
 * (souris debranchee puis rebranchee, bureau a distance, logiciel qui injecte des mouvements).
 * Un ecart d'une image entre les deux est normal : le seuil evite de compter deux fois le meme geste.
 */
public final class SuiviSouris {

    static final int SEUIL_IMAGES = 3;
    static final int SEUIL_PX = 24;
    static final long SEUIL_NS = 120_000_000L;

    /** Le deplacement retenu pour cette image, dans le repere du jeu (y vers le haut). */
    public int x, y;

    private boolean repli;
    private int images, px;
    private long debut;

    /** Vrai tant que c'est le curseur de Windows qui dirige la camera. */
    public boolean enRepli() {
        return repli;
    }

    /** Oublie le silence en cours : la souris vient d'etre capturee, ou la lecture vient de changer. */
    public void raz() {
        images = 0;
        px = 0;
    }

    /**
     * @param dispo     une souris brute est branchee et lue
     * @param bx        comptes bruts, x vers la droite
     * @param by        comptes bruts, y vers le HAUT (deja retourne par l'appelant)
     * @param cx        deplacement du curseur rendu par LWJGL
     * @param cy        idem, y vers le haut
     * @param maintenant horloge en nanosecondes
     * @return vrai si cette image vient d'entrer en repli : il faut rechercher les souris
     */
    public boolean image(boolean dispo, int bx, int by, int cx, int cy, long maintenant) {
        if (!dispo) {
            final boolean entree = !repli;
            repli = true;
            raz();
            x = cx;
            y = cy;
            return entree;
        }
        if (bx != 0 || by != 0) {
            repli = false;
            raz();
            x = bx;
            y = by;
            return false;
        }
        if (repli) {
            x = cx;
            y = cy;
            return false;
        }
        x = 0;
        y = 0;
        if (cx == 0 && cy == 0) return false;
        if (images == 0) debut = maintenant;
        images++;
        px += Math.abs(cx) + Math.abs(cy);
        if (images < SEUIL_IMAGES || px < SEUIL_PX || maintenant - debut < SEUIL_NS) return false;
        repli = true;
        raz();
        x = cx;
        y = cy;
        return true;
    }
}
