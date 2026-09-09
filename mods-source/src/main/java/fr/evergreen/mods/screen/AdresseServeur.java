package fr.evergreen.mods.screen;

/**
 * Decoupage d'une adresse de serveur Minecraft en hote et port.
 *
 * ------------------------------------------------------------------------
 * Pourquoi une classe a part
 * ------------------------------------------------------------------------
 *
 * Ce code vivait d'abord dans EverGreenMultiplayerScreen. Il n'y avait rien
 * a y faire : c'est de l'analyse de texte pure, sans le moindre rapport
 * avec le dessin d'un ecran — et tant qu'il y etait, l'exercer demandait de
 * charger une classe qui herite de Screen, donc tout Minecraft.
 *
 * Ici, il se teste avec un appel de methode et rien d'autre. C'est
 * exactement le decoupage retenu cote launcher, ou la meme logique vit dans
 * core/ServerAddress.js plutot que dans main.js, et pour la meme raison.
 *
 * ------------------------------------------------------------------------
 * Pourquoi pas un simple split(":")
 * ------------------------------------------------------------------------
 *
 * Parce qu'il casse toute adresse IPv6 : il coupe a CHAQUE deux-points, pas
 * seulement a celui qui separe le port. « [::1]:25565 » — la forme correcte,
 * RFC 3986, celle qu'on colle depuis une liste de serveurs — donnait un
 * hote litteralement egal a « [ ».
 *
 * L'echec etait silencieux : la connexion paraissait simplement
 * injoignable, sans le moindre indice sur la vraie cause. Le launcher est
 * deja tombe dans ce piege ; il n'y a aucune raison d'y retomber ici.
 *
 * Les regles suivies, identiques a celles du launcher :
 *
 *   [ipv6]         -> hote = ipv6,        port par defaut
 *   [ipv6]:port    -> hote = ipv6,        port = port
 *   a:b:c (sans crochets, plusieurs « : ») -> IPv6 litterale ecrite telle
 *                     quelle : aucun port n'y est extractible sans
 *                     ambiguite, l'adresse entiere est l'hote
 *   hote:port      -> decoupage ordinaire
 *   hote           -> port par defaut
 */
public final class AdresseServeur {

    /** Port par defaut de Minecraft, quand l'adresse n'en precise aucun. */
    public static final int PORT_DEFAUT = 25565;

    private AdresseServeur() {
    }

    /**
     * @return l'hote, ou null si l'adresse est inexploitable.
     */
    public static String hote(String addr) {
        if (addr == null) return null;
        String s = addr.trim();
        if (s.length() == 0) return null;

        if (s.startsWith("[")) {
            int fin = s.indexOf(']');
            // « [] », « [ », « ]... » : aucun contenu entre crochets.
            if (fin <= 1) return null;
            return s.substring(1, fin);
        }

        // Un crochet fermant sans ouvrant n'est jamais un hote valide. Sans
        // ce garde-fou il passerait dans le decoupage ordinaire ci-dessous.
        if (s.indexOf(']') >= 0) return null;

        int premier = s.indexOf(':');
        if (premier < 0) return s;
        if (premier != s.lastIndexOf(':')) return s;   // IPv6 sans crochets
        if (premier == 0) return null;                 // « :25565 » : pas d'hote

        return s.substring(0, premier);
    }

    /**
     * @return le port, ou PORT_DEFAUT si l'adresse n'en porte pas
     *         d'exploitable. On ne refuse jamais ici : un port hors plage
     *         ou illisible retombe sur le defaut, comme le fait le client
     *         Minecraft lui-meme.
     */
    public static int port(String addr) {
        if (addr == null) return PORT_DEFAUT;
        String s = addr.trim();

        String apres;
        if (s.startsWith("[")) {
            int fin = s.indexOf(']');
            if (fin < 0 || fin + 1 >= s.length() || s.charAt(fin + 1) != ':') return PORT_DEFAUT;
            apres = s.substring(fin + 2);
        } else {
            int premier = s.indexOf(':');
            if (premier < 0 || premier != s.lastIndexOf(':')) return PORT_DEFAUT;
            apres = s.substring(premier + 1);
        }

        if (apres.length() == 0) return PORT_DEFAUT;
        try {
            int p = Integer.parseInt(apres);
            if (p < 1 || p > 65535) return PORT_DEFAUT;
            return p;
        } catch (NumberFormatException e) {
            return PORT_DEFAUT;
        }
    }

    /**
     * Nom lisible tire de l'adresse : « mc.evergreen.fr:25565 » donne
     * « Mc.evergreen.fr ». Purement cosmetique — le launcher ne stocke que
     * des adresses, jamais de noms.
     */
    public static String nomAffiche(String addr) {
        String h = hote(addr);
        if (h == null || h.length() == 0) return addr == null ? "" : addr;
        return Character.toUpperCase(h.charAt(0)) + h.substring(1);
    }

    /* Sous-domaines qui ne disent rien du serveur : presque toutes les
       adresses Minecraft commencent par l'un d'eux. */
    private static final String[] PREFIXES_MUETS = {
        "play.", "mc.", "join.", "server.", "serveur.", "eu.", "fr.", "www.",
    };

    /**
     * Le mot qui identifie vraiment le serveur, sans son sous-domaine ni son
     * extension : « play.planetpvp.fr » donne « Planetpvp ».
     *
     * nomAffiche() garde l'adresse entiere et convient pour une ligne de
     * liste. Elle ne convient pas a une pastille d'une seule lettre : deux
     * serveurs sur trois commencent par « play. », donc tous affichaient la
     * meme initiale « P » et le rail ne distinguait plus rien — c'est ce que
     * montrait le menu en jeu, avec deux pastilles identiques.
     */
    public static String motCle(String addr) {
        String h = hote(addr);
        if (h == null || h.length() == 0) return addr == null ? "" : addr;

        String bas = h.toLowerCase(java.util.Locale.ROOT);
        for (int i = 0; i < PREFIXES_MUETS.length; i++) {
            if (bas.startsWith(PREFIXES_MUETS[i])) {
                h = h.substring(PREFIXES_MUETS[i].length());
                break;
            }
        }

        /* On coupe a l'extension, pas au premier point : « planetpvp.co.uk »
           doit donner « planetpvp », pas « planetpvp.co ». */
        int point = h.indexOf('.');
        if (point > 0) h = h.substring(0, point);

        if (h.length() == 0) return nomAffiche(addr);
        return Character.toUpperCase(h.charAt(0)) + h.substring(1);
    }

    /**
     * Initiale a poser sur une pastille de rail. Toujours un seul caractere,
     * jamais vide : une pastille sans lettre se lit comme un serveur casse.
     */
    public static String initiale(String addr) {
        String mot = motCle(addr);
        return mot.length() > 0 ? mot.substring(0, 1).toUpperCase(java.util.Locale.ROOT) : "?";
    }
}
