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
 * colonne du code natif change (GLFW ici).
 */
public final class Touches {

    private Touches() {
    }

    /** nom commun, libelle par defaut, code natif (GLFW). */
    private static final String[][] TABLE = {
        { "A", "A", "65" },
        { "B", "B", "66" },
        { "C", "C", "67" },
        { "D", "D", "68" },
        { "E", "E", "69" },
        { "F", "F", "70" },
        { "G", "G", "71" },
        { "H", "H", "72" },
        { "I", "I", "73" },
        { "J", "J", "74" },
        { "K", "K", "75" },
        { "L", "L", "76" },
        { "M", "M", "77" },
        { "N", "N", "78" },
        { "O", "O", "79" },
        { "P", "P", "80" },
        { "Q", "Q", "81" },
        { "R", "R", "82" },
        { "S", "S", "83" },
        { "T", "T", "84" },
        { "U", "U", "85" },
        { "V", "V", "86" },
        { "W", "W", "87" },
        { "X", "X", "88" },
        { "Y", "Y", "89" },
        { "Z", "Z", "90" },
        { "0", "0", "48" },
        { "1", "1", "49" },
        { "2", "2", "50" },
        { "3", "3", "51" },
        { "4", "4", "52" },
        { "5", "5", "53" },
        { "6", "6", "54" },
        { "7", "7", "55" },
        { "8", "8", "56" },
        { "9", "9", "57" },
        { "F1", "F1", "290" },
        { "F2", "F2", "291" },
        { "F3", "F3", "292" },
        { "F4", "F4", "293" },
        { "F5", "F5", "294" },
        { "F6", "F6", "295" },
        { "F7", "F7", "296" },
        { "F8", "F8", "297" },
        { "F9", "F9", "298" },
        { "F10", "F10", "299" },
        { "F11", "F11", "300" },
        { "F12", "F12", "301" },
        { "KP_0", "Pave 0", "320" },
        { "KP_1", "Pave 1", "321" },
        { "KP_2", "Pave 2", "322" },
        { "KP_3", "Pave 3", "323" },
        { "KP_4", "Pave 4", "324" },
        { "KP_5", "Pave 5", "325" },
        { "KP_6", "Pave 6", "326" },
        { "KP_7", "Pave 7", "327" },
        { "KP_8", "Pave 8", "328" },
        { "KP_9", "Pave 9", "329" },
        { "KP_DECIMAL", "Pave .", "330" },
        { "KP_DIVIDE", "Pave /", "331" },
        { "KP_MULTIPLY", "Pave *", "332" },
        { "KP_SUBTRACT", "Pave -", "333" },
        { "KP_ADD", "Pave +", "334" },
        { "KP_ENTER", "Pave Entree", "335" },
        { "LEFT_SHIFT", "Maj gauche", "340" },
        { "LEFT_CONTROL", "Ctrl gauche", "341" },
        { "LEFT_ALT", "Alt", "342" },
        { "RIGHT_SHIFT", "Maj droite", "344" },
        { "RIGHT_CONTROL", "Ctrl droit", "345" },
        { "RIGHT_ALT", "Alt Gr", "346" },
        { "SPACE", "Espace", "32" },
        { "TAB", "Tab", "258" },
        { "ENTER", "Entree", "257" },
        { "BACKSPACE", "Retour arriere", "259" },
        { "INSERT", "Inser", "260" },
        { "DELETE", "Suppr", "261" },
        { "RIGHT", "Droite", "262" },
        { "LEFT", "Gauche", "263" },
        { "DOWN", "Bas", "264" },
        { "UP", "Haut", "265" },
        { "PAGE_UP", "Page haut", "266" },
        { "PAGE_DOWN", "Page bas", "267" },
        { "HOME", "Debut", "268" },
        { "END", "Fin", "269" },
        { "CAPS_LOCK", "Verr. maj", "280" },
        { "MINUS", "-", "45" },
        { "EQUAL", "=", "61" },
        { "LEFT_BRACKET", "[", "91" },
        { "RIGHT_BRACKET", "]", "93" },
        { "SEMICOLON", ";", "59" },
        { "APOSTROPHE", "'", "39" },
        { "GRAVE", "`", "96" },
        { "BACKSLASH", "\\", "92" },
        { "COMMA", ",", "44" },
        { "PERIOD", ".", "46" },
        { "SLASH", "/", "47" },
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
