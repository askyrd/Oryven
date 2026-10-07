package fr.evergreen.mods;

import java.util.ArrayList;
import java.util.List;

/**
 * Un reglage d'un mod : ce qu'on peut changer, et dans quelles bornes.
 *
 * ------------------------------------------------------------------------
 * Pourquoi le mod decrit ses reglages au lieu que l'ecran les connaisse
 * ------------------------------------------------------------------------
 *
 * L'ecran des mods savait allumer et eteindre, et rien d'autre. Tout le
 * reste etait ecrit dans le code du mod : le compteur de clics comptait le
 * bouton gauche, l'horloge affichait les secondes, le zoom multipliait par
 * quatre. Changer l'un des trois demandait de recompiler.
 *
 * La solution evidente — une liste de reglages dans l'ecran, avec un `if`
 * par mod — aurait marche le premier jour et derive le deuxieme : on ajoute
 * un mod, on oublie son entree, et l'ecran affiche les reglages d'un autre
 * ou n'en affiche aucun, sans qu'une seule ligne de code ne s'en apercoive.
 *
 * C'est donc le MOD qui declare, et l'ecran qui dessine ce qu'on lui donne.
 * Un mod sans reglage n'en declare aucun et l'ecran n'affiche rien de plus ;
 * un mod qui en gagne un le voit apparaitre sans qu'aucun ecran ne change.
 *
 * ------------------------------------------------------------------------
 * Trois formes, pas davantage
 * ------------------------------------------------------------------------
 *
 *   BASCULE   oui ou non
 *   CURSEUR   un entier entre deux bornes
 *   CHOIX     une valeur parmi une liste courte
 *
 * On aurait pu ajouter un champ de texte libre. On ne l'a pas fait : une
 * valeur libre doit etre validee quelque part, et ce quelque part finit
 * toujours par etre oublie dans un des trois chemins qui l'ecrivent — ecran,
 * API locale, fichier de configuration. Les trois formes ci-dessus se
 * valident par construction, ce qui rend la validation impossible a oublier.
 *
 * La couleur n'en fait pas partie non plus : elle existe deja, pour TOUS les
 * mods a la fois, dans l'editeur de disposition. En refaire un reglage par
 * mod donnerait deux endroits pour la meme chose, dont un qui se
 * desynchronise.
 */
public final class Reglage {

    public static final int BASCULE = 0;
    public static final int CURSEUR = 1;
    public static final int CHOIX   = 2;

    /** Identifiant court, retenu dans config.json. */
    public final String cle;
    /** Ce que le joueur lit. */
    public final String libelle;
    /** Une phrase sous le libelle, ou une chaine vide. */
    public final String aide;

    public final int type;

    /* Curseur */
    public final int min, max, pas;

    /* Choix : les valeurs retenues, et ce qu'on en montre. */
    public final String[] valeurs;
    public final String[] etiquettes;

    /** La valeur en vigueur si le joueur n'a rien choisi. */
    public final String defaut;

    private Reglage(String cle, String libelle, String aide, int type,
                    int min, int max, int pas,
                    String[] valeurs, String[] etiquettes, String defaut) {
        this.cle = cle;
        this.libelle = libelle;
        this.aide = aide == null ? "" : aide;
        this.type = type;
        this.min = min;
        this.max = max;
        this.pas = pas;
        this.valeurs = valeurs;
        this.etiquettes = etiquettes;
        this.defaut = defaut;
    }

    /* ------------------------------------------------------------------ */
    /* Constructions                                                       */
    /* ------------------------------------------------------------------ */

    public static Reglage bascule(String cle, String libelle, String aide, boolean defaut) {
        return new Reglage(cle, libelle, aide, BASCULE, 0, 1, 1, null, null,
                           defaut ? "1" : "0");
    }

    public static Reglage curseur(String cle, String libelle, String aide,
                                  int min, int max, int pas, int defaut) {
        /* Le pas ne peut pas etre nul : il sert de diviseur au dessin de la
           glissiere, et un pas nul y donnerait une division par zero a
           soixante images par seconde. */
        int p = pas <= 0 ? 1 : pas;
        return new Reglage(cle, libelle, aide, CURSEUR, min, max, p, null, null,
                           String.valueOf(borne(defaut, min, max)));
    }

    public static Reglage choix(String cle, String libelle, String aide,
                                String[] valeurs, String[] etiquettes, String defaut) {
        return new Reglage(cle, libelle, aide, CHOIX, 0, 0, 1,
                           valeurs, etiquettes, defaut);
    }

    /* ------------------------------------------------------------------ */
    /* Validation                                                          */
    /* ------------------------------------------------------------------ */

    /**
     * La valeur donnee, ramenee dans les bornes de CE reglage.
     *
     * Rend null si elle n'y entre pas du tout — un choix absent de la liste,
     * par exemple. L'appelant refuse alors plutot que de retenir une valeur
     * que rien ne saurait relire ensuite.
     *
     * C'est le seul endroit ou une valeur est jugee. L'ecran, l'API locale
     * et le chargement de la configuration passent tous les trois par ici :
     * une borne ajoutee vaut pour les trois, ce qui etait exactement le
     * piege du champ de texte libre.
     */
    public String normaliser(String brut) {
        if (brut == null) return null;
        String v = brut.trim();

        if (type == BASCULE) {
            if (v.equals("1") || v.equalsIgnoreCase("true")) return "1";
            if (v.equals("0") || v.equalsIgnoreCase("false")) return "0";
            return null;
        }

        if (type == CURSEUR) {
            int n;
            try {
                n = Integer.parseInt(v);
            } catch (NumberFormatException e) {
                return null;
            }
            /* Ramene au pas le plus proche, puis borne : une valeur entre
               deux crans viendrait forcement d'ailleurs que de l'ecran, et
               la laisser passer ferait sauter le curseur au premier clic. */
            n = min + Math.round((n - min) / (float) pas) * pas;
            return String.valueOf(borne(n, min, max));
        }

        for (int i = 0; i < valeurs.length; i++) {
            if (valeurs[i].equals(v)) return v;
        }
        return null;
    }

    /** L'etiquette d'une valeur de CHOIX, ou la valeur elle-meme. */
    public String etiquetteDe(String valeur) {
        if (type != CHOIX || valeurs == null) return valeur;
        for (int i = 0; i < valeurs.length; i++) {
            if (valeurs[i].equals(valeur)) {
                return etiquettes != null && i < etiquettes.length
                     ? etiquettes[i] : valeurs[i];
            }
        }
        return valeur;
    }

    /** La valeur suivante dans la liste, en bouclant. */
    public String suivante(String courante) {
        if (type != CHOIX || valeurs == null || valeurs.length == 0) return courante;
        for (int i = 0; i < valeurs.length; i++) {
            if (valeurs[i].equals(courante)) return valeurs[(i + 1) % valeurs.length];
        }
        return valeurs[0];
    }

    private static int borne(int v, int min, int max) {
        return v < min ? min : (v > max ? max : v);
    }

    /* ------------------------------------------------------------------ */

    /** Raccourci de lecture : la liste d'un seul element. */
    public static List<Reglage> liste(Reglage... r) {
        List<Reglage> out = new ArrayList<Reglage>();
        for (int i = 0; i < r.length; i++) {
            if (r[i] != null) out.add(r[i]);
        }
        return out;
    }
}
