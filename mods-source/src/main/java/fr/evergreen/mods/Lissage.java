package fr.evergreen.mods;

/**
 * Lisse une valeur qui change vite, pour qu'elle reste LISIBLE.
 *
 * ------------------------------------------------------------------------
 * Le probleme, qui n'est pas cosmetique
 * ------------------------------------------------------------------------
 *
 * Le compteur d'images affichait la valeur brute de la derniere seconde.
 * Elle saute : 143, 138, 151, 141. Sur un chiffre qui se redessine soixante
 * fois par seconde, l'oeil ne lit pas un nombre, il voit un scintillement —
 * et pour savoir « est-ce que ca tourne bien », il faut fixer l'ecran
 * plusieurs secondes.
 *
 * Un joueur ne veut pas la valeur instantanee. Il veut la tendance.
 *
 * ------------------------------------------------------------------------
 * Comment
 * ------------------------------------------------------------------------
 *
 * Moyenne exponentielle : chaque nouvelle mesure ne deplace l'affichage que
 * d'une fraction de l'ecart. Un pic isole ne bouge presque rien ; une vraie
 * chute descend en quelques dixiemes de seconde.
 *
 *     affiche += (mesure - affiche) * inertie
 *
 * `inertie` entre 0 et 1 : proche de 1, l'affichage colle a la mesure (donc
 * scintille) ; proche de 0, il devient si lent qu'il ment sur le present.
 * 0,15 tient les deux bouts pour une mesure par seconde.
 *
 * ------------------------------------------------------------------------
 * Le piege qu'il faut eviter
 * ------------------------------------------------------------------------
 *
 * Demarrer a zero fait monter l'affichage depuis zero a l'ouverture d'une
 * partie — le joueur voit « 3 FPS » pendant une seconde et croit a un
 * probleme. La PREMIERE mesure est donc prise telle quelle, sans lissage :
 * on part de la verite, on lisse ensuite.
 */
public final class Lissage {

    private final double inertie;
    private double valeur;
    private boolean amorce = false;

    /** @param inertie part de l'ecart rattrapee a chaque mesure (0 < i <= 1) */
    public Lissage(double inertie) {
        if (inertie <= 0 || inertie > 1) {
            throw new IllegalArgumentException("inertie hors de ]0,1] : " + inertie);
        }
        this.inertie = inertie;
    }

    /** Inertie par defaut, reglee pour une mesure par seconde. */
    public Lissage() {
        this(0.15);
    }

    /** Prend une mesure et rend la valeur a afficher. */
    public double mesurer(double mesure) {
        if (!amorce) {
            valeur = mesure;
            amorce = true;
        } else {
            valeur += (mesure - valeur) * inertie;
        }
        return valeur;
    }

    /** La valeur a afficher, sans nouvelle mesure. */
    public double valeur() {
        return valeur;
    }

    /** Arrondie — ce qu'un affichage veut presque toujours. */
    public int entier() {
        return (int) Math.round(valeur);
    }

    /**
     * Remet a l'etat non amorce.
     *
     * Utile au changement de monde : garder la moyenne d'une partie
     * precedente ferait descendre l'affichage depuis une valeur qui n'a
     * plus aucun rapport avec ce qui est a l'ecran.
     */
    public void oublier() {
        amorce = false;
        valeur = 0;
    }
}
