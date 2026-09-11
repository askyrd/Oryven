package fr.evergreen.mods;

import java.net.URL;
import java.util.Locale;

/**
 * Une adresse designe-t-elle bien la boucle locale ?
 *
 * Pourquoi cette classe existe : les deux controles qu'elle remplace
 * comparaient des PREFIXES DE CHAINE.
 *
 *     adresse.startsWith("http://127.0.0.1:")
 *
 * Or une URL n'est pas une chaine plate. Ce qui precede un '@' dans
 * l'autorite est de l'INFORMATION D'UTILISATEUR, pas un hote :
 *
 *     http://127.0.0.1:8787@evil.example.com/v1/shop
 *
 * commence bien par « http://127.0.0.1: », et pourtant l'analyseur d'URL de
 * Java en tire host = evil.example.com. Mesure faite contre java.net.URL,
 * avant correction : trois variantes franchissaient le controle en resolvant
 * vers un hote distant.
 *
 * Ce que cela coutait : le jeton de l'API locale — qui autorise les achats,
 * la modification des reglages et l'ouverture de dossiers sur la machine du
 * joueur — etait envoye a l'hote de l'attaquant. Exactement ce que le
 * commentaire du controle disait vouloir empecher.
 *
 * La regle est donc : on ANALYSE l'adresse, on refuse toute information
 * d'utilisateur, et on compare l'hote REEL.
 */
public final class AdresseLocale {

    private AdresseLocale() {
    }

    /**
     * Vrai si l'adresse est un http:// vers la boucle locale, sans
     * information d'utilisateur.
     *
     * https n'est jamais accepte ici : l'API locale du launcher ecoute en
     * clair sur la boucle, et accepter https ouvrirait la porte a un hote
     * distant sans rien apporter.
     */
    public static boolean estBoucleLocale(String adresse) {
        if (adresse == null || adresse.isEmpty()) return false;

        final URL u;
        try {
            u = new URL(adresse);
        } catch (Exception e) {
            /* Illisible : on refuse. « http://127.0.0.1:8787.evil.example.com »
               tombe ici, et c'est la bonne reponse. */
            return false;
        }

        if (!"http".equalsIgnoreCase(u.getProtocol())) return false;

        /* Le coeur du correctif. Une information d'utilisateur signifie que
           ce qui ressemble a un hote n'en est pas un. */
        if (u.getUserInfo() != null) return false;

        String hote = u.getHost();
        if (hote == null) return false;
        hote = hote.toLowerCase(Locale.ROOT);

        return hote.equals("127.0.0.1")
            || hote.equals("localhost")
            || hote.equals("[::1]")
            || hote.equals("::1");
    }

    /**
     * Vrai si l'adresse peut porter le jeton de PRESENCE.
     *
     * Plus large que la boucle locale : le relais partage est un https
     * distant, et c'est son role. Mais la meme regle sur l'information
     * d'utilisateur s'applique — « https://relais.example@evil.example.com »
     * ne doit pas passer pour le relais.
     */
    public static boolean estRelaisAcceptable(String adresse) {
        if (adresse == null || adresse.isEmpty()) return false;

        final URL u;
        try {
            u = new URL(adresse);
        } catch (Exception e) {
            return false;
        }

        if (u.getUserInfo() != null) return false;

        if ("https".equalsIgnoreCase(u.getProtocol())) return true;
        if (!"http".equalsIgnoreCase(u.getProtocol())) return false;

        /* En clair, seule la boucle locale : un jeton qui traverse le reseau
           sans chiffrement se lit au passage. */
        String hote = u.getHost();
        if (hote == null) return false;
        hote = hote.toLowerCase(Locale.ROOT);
        return hote.equals("127.0.0.1")
            || hote.equals("localhost")
            || hote.equals("[::1]")
            || hote.equals("::1");
    }
}
