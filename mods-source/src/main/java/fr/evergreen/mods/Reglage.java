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
 * Quatre formes, pas davantage
 * ------------------------------------------------------------------------
 *
 *   BASCULE   oui ou non
 *   CURSEUR   un entier entre deux bornes
 *   CHOIX     une valeur parmi une liste courte
 *   TEXTE     une ligne courte, nettoyee et bornee
 *
 * Il n'y en avait que TROIS, et ce commentaire expliquait pourquoi la
 * quatrieme avait ete ecartee : « une valeur libre doit etre validee quelque
 * part, et ce quelque part finit toujours par etre oublie dans un des trois
 * chemins qui l'ecrivent — ecran, API locale, fichier de configuration ».
 *
 * L'objection etait juste, et elle ne tient plus — non parce qu'on a change
 * d'avis, mais parce que le « quelque part » existe desormais et qu'il est
 * UNIQUE : `normaliser()`, ci-dessous, par lequel les trois chemins passent
 * tous les trois. C'etait precisement la propriete que l'objection
 * reclamait. La refuser encore revenait a priver AutoText de la seule chose
 * qu'on veuille y regler — le texte des macros, qui restait ecrit en dur
 * dans le code et demandait une recompilation, soit exactement le defaut que
 * ce fichier entier existe pour corriger.
 *
 * Le TEXTE ne REFUSE jamais : il nettoie. Une ligne vide est une valeur
 * legitime — un emplacement de macro qu'on laisse libre — et refuser aurait
 * fait revenir la valeur par defaut, rendant impossible d'en effacer une.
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
    public static final int TEXTE   = 3;
    /* Une touche du clavier, sous son nom commun aux deux versions
       (voir Touches). Vide = aucune touche. Ajoutee pour les macros : une
       touche FIXE par emplacement (le pave numerique) ne laissait aucun
       choix, et le pave manque sur la plupart des portables. */
    public static final int TOUCHE  = 4;

    /* Longueur maximale qu'un TEXTE peut porter.
     *
     * Soixante-quatre, parce que c'est la borne que l'API locale impose deja
     * au champ « valeur » (OPTIONS_VALEUR_MAX dans api/server.js). Un reglage
     * qui accepterait davantage serait retenu a l'ecran puis refuse au
     * moment d'etre enregistre : le joueur verrait sa saisie disparaitre au
     * redemarrage sans un mot d'explication. Les deux bornes doivent donc
     * etre la MEME, et c'est la plus stricte qui gagne. */
    public static final int TEXTE_MAX = 64;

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

    /** TEXTE : longueur maximale acceptee. Sans objet pour les autres. */
    public final int maxLongueur;

    private Reglage(String cle, String libelle, String aide, int type,
                    int min, int max, int pas,
                    String[] valeurs, String[] etiquettes, String defaut) {
        this(cle, libelle, aide, type, min, max, pas,
             valeurs, etiquettes, defaut, TEXTE_MAX);
    }

    private Reglage(String cle, String libelle, String aide, int type,
                    int min, int max, int pas,
                    String[] valeurs, String[] etiquettes, String defaut,
                    int maxLongueur) {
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
        this.maxLongueur = maxLongueur;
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

    /**
     * Une ligne de texte courte.
     *
     * `maxLongueur` est un plafond DEMANDE, jamais accorde au-dela de
     * TEXTE_MAX : un mod qui demanderait davantage obtiendrait une valeur
     * que l'API locale refuserait d'enregistrer.
     *
     * Le defaut passe par le meme nettoyage que la saisie. Sans cela, une
     * valeur par defaut mal formee serait la seule a echapper au controle —
     * et c'est exactement le genre d'exception qui finit par etre la seule
     * valeur que personne n'a jamais verifiee.
     */
    public static Reglage texte(String cle, String libelle, String aide,
                                String defaut, int maxLongueur) {
        final int max = maxLongueur <= 0 || maxLongueur > TEXTE_MAX
                      ? TEXTE_MAX : maxLongueur;
        return new Reglage(cle, libelle, aide, TEXTE, 0, 0, 1, null, null,
                           nettoyer(defaut == null ? "" : defaut.trim(), max),
                           max);
    }

    /**
     * Une touche du clavier. `defaut` est un nom de Touches (« KP_1 »),
     * ou la chaine vide pour « aucune touche ».
     */
    public static Reglage touche(String cle, String libelle, String aide, String defaut) {
        final String d = defaut != null && Touches.connue(defaut) ? defaut : "";
        return new Reglage(cle, libelle, aide, TOUCHE, 0, 0, 1, null, null, d);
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

        if (type == TEXTE) {
            return nettoyer(v, maxLongueur);
        }

        if (type == TOUCHE) {
            /* Vide : la touche a ete effacee, et c'est une valeur legitime —
               distincte de l'absence, qui rend le defaut. */
            if (v.length() == 0) return "";
            final String nom = Touches.nomDe(v);
            if (!Touches.connue(nom)) return null;
            final int barre = v.indexOf('|');
            return Touches.valeur(nom, barre < 0 ? "" : v.substring(barre + 1));
        }

        for (int i = 0; i < valeurs.length; i++) {
            if (valeurs[i].equals(v)) return v;
        }
        return null;
    }

    /**
     * Ce qu'une ligne de texte devient avant d'etre retenue.
     *
     * Trois nettoyages, chacun pour une raison precise :
     *
     *   Les caracteres de CONTROLE partent. Un retour a la ligne dans une
     *   valeur casserait la relecture de config.json, et dans une macro il
     *   enverrait deux messages la ou le joueur en attend un — ou ferait
     *   passer la seconde moitie pour une commande.
     *
     *   Le signe de SECTION part. C'est le caractere de mise en forme de
     *   Minecraft : le laisser passer permettrait de composer des couleurs
     *   dans le chat, ce que les serveurs refusent et sanctionnent, et le
     *   joueur se ferait expulser sans comprendre d'ou vient la faute.
     *
     *   La LONGUEUR est bornee, a la meme valeur que l'API locale.
     *
     * On nettoie plutot que de refuser : refuser ferait revenir la valeur par
     * defaut, et le joueur qui colle une ligne contenant un caractere
     * indesirable verrait reapparaitre l'ancienne sans comprendre pourquoi.
     */
    private static String nettoyer(String v, int max) {
        final int limite = max <= 0 || max > TEXTE_MAX ? TEXTE_MAX : max;
        final StringBuilder out = new StringBuilder();

        for (int i = 0; i < v.length() && out.length() < limite; i++) {
            final char c = v.charAt(i);
            if (c < 0x20 || c == 0x7F) continue;   // controle
            if (c == '\u00a7') continue;           // mise en forme Minecraft
            out.append(c);
        }
        /* Un nettoyage peut laisser des espaces aux bords — « §a gg » devient
           «  gg » — et une macro qui commence par une espace n'est pas celle
           que le joueur croit avoir ecrite. */
        return out.toString().trim();
    }

    /** L'etiquette d'une valeur de CHOIX, ou la valeur elle-meme. */
    public String etiquetteDe(String valeur) {
        if (type == TOUCHE) {
            return valeur == null || valeur.length() == 0 ? "aucune touche" : Touches.libelle(valeur);
        }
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
