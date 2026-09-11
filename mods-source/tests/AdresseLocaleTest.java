import fr.evergreen.mods.AdresseLocale;

/**
 * Le controle « est-ce bien la boucle locale ? », attaque plutot que relu.
 *
 * Ce qu'il remplacait comparait un PREFIXE DE CHAINE :
 *
 *     adresse.startsWith("http://127.0.0.1:")
 *
 * Or ce qui precede un '@' dans l'autorite d'une URL est de l'information
 * d'utilisateur, pas un hote. « http://127.0.0.1:8787@evil.example.com »
 * commence bien par le bon prefixe, et java.net.URL en tire pourtant
 * host = evil.example.com.
 *
 * Ce que cela coutait : le jeton de l'API locale — achats, reglages,
 * ouverture de dossiers sur la machine du joueur — partait chez l'attaquant.
 *
 * Ces cas sont ceux qui ont ete mesures contre le vrai analyseur d'URL avant
 * correction. Trois d'entre eux passaient.
 */
public class AdresseLocaleTest {

    private static int echecs = 0;

    private static void ok(boolean condition, String libelle) {
        System.out.println((condition ? "  ok    " : "  ECHEC ") + libelle);
        if (!condition) echecs++;
    }

    public static void main(String[] args) {
        System.out.println("\n=== Les adresses locales legitimes passent ===");
        ok(AdresseLocale.estBoucleLocale("http://127.0.0.1:8787"), "http://127.0.0.1:8787");
        ok(AdresseLocale.estBoucleLocale("http://localhost:8787"), "http://localhost:8787");
        ok(AdresseLocale.estBoucleLocale("http://127.0.0.1:8787/"), "avec barre finale");
        ok(AdresseLocale.estBoucleLocale("http://LOCALHOST:8787"), "casse indifferente");
        ok(AdresseLocale.estBoucleLocale("http://[::1]:8787"), "boucle IPv6");

        System.out.println("\n=== L'information d'utilisateur ne trompe plus ===");
        ok(!AdresseLocale.estBoucleLocale("http://127.0.0.1:8787@evil.example.com"),
           "http://127.0.0.1:8787@evil.example.com");
        ok(!AdresseLocale.estBoucleLocale("http://127.0.0.1:8787@evil.example.com/v1/shop"),
           "la meme, avec un chemin");
        ok(!AdresseLocale.estBoucleLocale("http://localhost:1@attaquant.example.com"),
           "http://localhost:1@attaquant.example.com");
        ok(!AdresseLocale.estBoucleLocale("http://127.0.0.1@evil.example.com"),
           "sans port");

        System.out.println("\n=== Les autres hotes restent refuses ===");
        ok(!AdresseLocale.estBoucleLocale("http://evil.example.com:8787"), "hote distant");
        ok(!AdresseLocale.estBoucleLocale("http://127.0.0.1.evil.example.com:8787"),
           "hote qui COMMENCE par 127.0.0.1");
        ok(!AdresseLocale.estBoucleLocale("http://127.0.0.10:8787"),
           "127.0.0.10 n'est pas 127.0.0.1");
        ok(!AdresseLocale.estBoucleLocale("https://127.0.0.1:8787"),
           "https refuse pour l'API locale, qui ecoute en clair");
        ok(!AdresseLocale.estBoucleLocale("file:///etc/passwd"), "autre schema");
        ok(!AdresseLocale.estBoucleLocale("pas une url"), "chaine illisible");
        ok(!AdresseLocale.estBoucleLocale(""), "chaine vide");
        ok(!AdresseLocale.estBoucleLocale(null), "null");

        System.out.println("\n=== Le relais partage : https distant permis, usurpation non ===");
        ok(AdresseLocale.estRelaisAcceptable("https://relais.example.com"),
           "un relais https distant est acceptable");
        ok(AdresseLocale.estRelaisAcceptable("http://127.0.0.1:8787"),
           "la boucle locale en clair aussi");
        ok(!AdresseLocale.estRelaisAcceptable("http://relais.example.com"),
           "mais pas un hote distant EN CLAIR : le jeton se lirait au passage");
        ok(!AdresseLocale.estRelaisAcceptable("https://relais.example.com@evil.example.com"),
           "ni une adresse qui se fait passer pour le relais");
        ok(!AdresseLocale.estRelaisAcceptable(null), "null");

        System.out.println(echecs == 0
            ? "\nTout est vert"
            : "\n" + echecs + " echec(s)");
        if (echecs != 0) System.exit(1);
    }
}
