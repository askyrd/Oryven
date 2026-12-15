package fr.evergreen.mods;

/**
 * Les touches qu'une macro peut recevoir, sous un NOM commun aux deux
 * versions du jeu.
 *
 * config.json est partage par la 1.8.9 et la 1.21 : les deux arbres lisent
 * le meme bloc modsOptions. Or la 1.8.9 numerote les touches a la maniere
 * de LWJGL 2 (A = 30) et la 1.21 a la maniere de GLFW (A = 65). Ecrire le
 * code natif ferait qu'une touche reglee dans une version designe une autre
 * touche — ou aucune — dans l'autre. On ecrit donc un nom (« LEFT_ALT »,
 * « KP_1 », « F »), et chaque arbre le traduit vers SON code ici.
 *
 * Les deux numerotations designent la POSITION de la touche sur un clavier
 * americain, pas la lettre gravee dessus : « Q » est, sur un clavier
 * AZERTY, la touche marquee A — dans les deux versions. C'est pourquoi la
 * valeur retenue peut porter, apres une barre verticale, le libelle vu au
 * moment de la capture (« Q|a ») : c'est lui qu'on affiche.
 *
 * Echap n'y figure pas : elle annule la capture.
 *
 * Ce fichier est GENERE a l'identique dans les deux arbres, seule la
 * colonne du code natif change (LWJGL 2 ici).
 */
public final class Touches {

    private Touches() {
    }

    /** nom commun, libelle par defaut, code natif (LWJGL 2). */
    private static final String[][] TABLE = {
        { "A", "A", "30" },
        { "B", "B", "48" },
        { "C", "C", "46" },
        { "D", "D", "32" },
        { "E", "E", "18" },
        { "F", "F", "33" },
        { "G", "G", "34" },
        { "H", "H", "35" },
        { "I", "I", "23" },
        { "J", "J", "36" },
        { "K", "K", "37" },
        { "L", "L", "38" },
        { "M", "M", "50" },
        { "N", "N", "49" },
        { "O", "O", "24" },
        { "P", "P", "25" },
        { "Q", "Q", "16" },
        { "R", "R", "19" },
        { "S", "S", "31" },
        { "T", "T", "20" },
        { "U", "U", "22" },
        { "V", "V", "47" },
        { "W", "W", "17" },
        { "X", "X", "45" },
        { "Y", "Y", "21" },
        { "Z", "Z", "44" },
        { "0", "0", "11" },
        { "1", "1", "2" },
        { "2", "2", "3" },
        { "3", "3", "4" },
        { "4", "4", "5" },
        { "5", "5", "6" },
        { "6", "6", "7" },
        { "7", "7", "8" },
        { "8", "8", "9" },
        { "9", "9", "10" },
        { "F1", "F1", "59" },
        { "F2", "F2", "60" },
        { "F3", "F3", "61" },
        { "F4", "F4", "62" },
        { "F5", "F5", "63" },
        { "F6", "F6", "64" },
        { "F7", "F7", "65" },
        { "F8", "F8", "66" },
        { "F9", "F9", "67" },
        { "F10", "F10", "68" },
        { "F11", "F11", "87" },
        { "F12", "F12", "88" },
        { "KP_0", "Pave 0", "82" },
        { "KP_1", "Pave 1", "79" },
        { "KP_2", "Pave 2", "80" },
        { "KP_3", "Pave 3", "81" },
        { "KP_4", "Pave 4", "75" },
        { "KP_5", "Pave 5", "76" },
        { "KP_6", "Pave 6", "77" },
        { "KP_7", "Pave 7", "71" },
        { "KP_8", "Pave 8", "72" },
        { "KP_9", "Pave 9", "73" },
        { "KP_DECIMAL", "Pave .", "83" },
        { "KP_DIVIDE", "Pave /", "181" },
        { "KP_MULTIPLY", "Pave *", "55" },
        { "KP_SUBTRACT", "Pave -", "74" },
        { "KP_ADD", "Pave +", "78" },
        { "KP_ENTER", "Pave Entree", "156" },
        { "LEFT_SHIFT", "Maj gauche", "42" },
        { "LEFT_CONTROL", "Ctrl gauche", "29" },
        { "LEFT_ALT", "Alt", "56" },
        { "RIGHT_SHIFT", "Maj droite", "54" },
        { "RIGHT_CONTROL", "Ctrl droit", "157" },
        { "RIGHT_ALT", "Alt Gr", "184" },
        { "SPACE", "Espace", "57" },
        { "TAB", "Tab", "15" },
        { "ENTER", "Entree", "28" },
        { "BACKSPACE", "Retour arriere", "14" },
        { "INSERT", "Inser", "210" },
        { "DELETE", "Suppr", "211" },
        { "RIGHT", "Droite", "205" },
        { "LEFT", "Gauche", "203" },
        { "DOWN", "Bas", "208" },
        { "UP", "Haut", "200" },
        { "PAGE_UP", "Page haut", "201" },
        { "PAGE_DOWN", "Page bas", "209" },
        { "HOME", "Debut", "199" },
        { "END", "Fin", "207" },
        { "CAPS_LOCK", "Verr. maj", "58" },
        { "MINUS", "-", "12" },
        { "EQUAL", "=", "13" },
        { "LEFT_BRACKET", "[", "26" },
        { "RIGHT_BRACKET", "]", "27" },
        { "SEMICOLON", ";", "39" },
        { "APOSTROPHE", "'", "40" },
        { "GRAVE", "`", "41" },
        { "BACKSLASH", "\\", "43" },
        { "COMMA", ",", "51" },
        { "PERIOD", ".", "52" },
        { "SLASH", "/", "53" },
    };

    /** Le code natif d'un nom, ou -1 s'il est inconnu. */
    public static int code(String nom) {
        if (nom == null) return -1;
        for (int i = 0; i < TABLE.length; i++) {
            if (TABLE[i][0].equals(nom)) return Integer.parseInt(TABLE[i][2]);
        }
        return -1;
    }

    /** Le nom commun d'un code natif, ou null s'il n'est pas propose. */
    public static String nom(int code) {
        final String c = String.valueOf(code);
        for (int i = 0; i < TABLE.length; i++) {
            if (TABLE[i][2].equals(c)) return TABLE[i][0];
        }
        return null;
    }

    public static boolean connue(String nom) {
        return code(nom) >= 0;
    }

    /** Le libelle par defaut d'un nom, ou le nom lui-meme. */
    public static String libelleDefaut(String nom) {
        for (int i = 0; i < TABLE.length; i++) {
            if (TABLE[i][0].equals(nom)) return TABLE[i][1];
        }
        return nom == null ? "" : nom;
    }

    /** La partie « nom » d'une valeur « NOM|libelle » (ou « NOM »). */
    public static String nomDe(String valeur) {
        if (valeur == null) return "";
        final int barre = valeur.indexOf('|');
        return barre < 0 ? valeur : valeur.substring(0, barre);
    }

    /** Ce qu'on affiche pour une valeur : le libelle capture, sinon celui de la table. */
    public static String libelle(String valeur) {
        if (valeur == null || valeur.length() == 0) return "";
        final int barre = valeur.indexOf('|');
        if (barre >= 0 && barre + 1 < valeur.length()) {
            return valeur.substring(barre + 1);
        }
        return libelleDefaut(nomDe(valeur));
    }

    /** Une valeur a ecrire : le nom, et le libelle s'il apporte quelque chose. */
    public static String valeur(String nom, String libelle) {
        if (nom == null || !connue(nom)) return "";
        final String l = nettoyerLibelle(libelle);
        if (l.length() == 0 || l.equals(libelleDefaut(nom))) return nom;
        return nom + "|" + l;
    }

    /** Le libelle borne : court, sans controle, sans mise en forme ni barre. */
    private static String nettoyerLibelle(String l) {
        if (l == null) return "";
        final StringBuilder out = new StringBuilder();
        for (int i = 0; i < l.length() && out.length() < 16; i++) {
            final char c = l.charAt(i);
            if (c < 0x20 || c == 0x7F || c == '\u00a7' || c == '|') continue;
            out.append(c);
        }
        return out.toString().trim();
    }
}
