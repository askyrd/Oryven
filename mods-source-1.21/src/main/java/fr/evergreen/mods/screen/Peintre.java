package fr.evergreen.mods.screen;

/**
 * Un pinceau, et rien d'autre.
 *
 * ------------------------------------------------------------------------
 * Pourquoi cette interface existe
 * ------------------------------------------------------------------------
 *
 * Le paysage du menu (voir FondEverGreen) doit etre LE MEME dans les deux
 * versions du jeu, et il doit pouvoir etre regarde hors du jeu avant d'y
 * entrer.
 *
 * Les neuf viseurs ont montre ce que coute un dessin recopie d'un arbre a
 * l'autre : neuf styles de forme differente pendant des mois, pour la meme
 * piece. La seule parade sure n'est pas la discipline, c'est qu'il n'y ait
 * qu'un fichier. Pour qu'un fichier tienne dans les deux arbres, il ne doit
 * nommer AUCUNE classe du jeu — d'ou ce pinceau a une seule methode.
 *
 * Le meme decouplage rend le paysage visible hors du jeu : une
 * implementation qui ecrit dans une image donne un PNG a regarder, sans
 * lancer Minecraft et sans reecrire le dessin une seconde fois. C'est ce que
 * fait tools/apercu-fond.js, et c'est ce qui permet de juger la composition
 * sur une image plutot que sur une intention.
 */
public interface Peintre {

    /**
     * Un rectangle plein, aligne sur les axes, en couleur ARGB.
     *
     * Une seule primitive, deliberement. Les degrades, les silhouettes en
     * escalier et les nuages se composent tous de rectangles : c'est aussi
     * de cela qu'est fait Minecraft, et une API plus riche ici obligerait
     * chaque implementation a la fournir en entier.
     */
    void rect(int x, int y, int w, int h, int argb);
}
