import fr.evergreen.mods.CosmeticLibrary;

/**
 * Le chemin de texture lu dans l'index, attaque plutot que relu.
 *
 * ------------------------------------------------------------------------
 * Ce qui est en jeu
 * ------------------------------------------------------------------------
 *
 * Le mod ouvre un fichier dont le chemin vient de `evergreen/catalogue.json`.
 * Ce fichier est ecrit par le launcher, donc digne de confiance — mais c'est
 * un fichier ORDINAIRE du disque : rien n'empeche de l'editer a la main, ni
 * un autre programme de le faire.
 *
 * Sans controle, une entree comme « ../../../../etc/passwd » ferait ouvrir
 * au jeu un fichier arbitraire, et ImageIO en lirait le contenu. Meme
 * raisonnement que pour l'adresse d'API dans EverGreenPresence : on refuse
 * une seconde fois, la ou le fichier s'ouvre vraiment.
 *
 * La forme legitime est exactement « dossier/fichier.png », deux segments,
 * minuscules — c'est ce que CosmeticInstaller ecrit, et rien d'autre.
 */
public class CosmeticLibraryTest {

    private static int echecs = 0;

    private static void ok(boolean condition, String libelle) {
        System.out.println((condition ? "  ok     " : "  ECHEC  ") + libelle);
        if (!condition) echecs++;
    }

    private static void accepte(String tex) {
        ok(CosmeticLibrary.cheminSur(tex), "accepte : " + tex);
    }

    private static void refuse(String tex) {
        ok(!CosmeticLibrary.cheminSur(tex), "refuse  : " + String.valueOf(tex));
    }

    public static void main(String[] args) {
        System.out.println("\n=== Les chemins que le launcher ecrit reellement ===");
        accepte("capes/fire.png");
        accepte("capes-art/dragon.png");
        accepte("wings/emerald.png");
        accepte("capes-art/piece_2.png");

        System.out.println("\n=== Sortir du dossier des cosmetiques ===");
        refuse("../../../etc/passwd");
        refuse("capes/../../evil.png");
        refuse("../capes/fire.png");
        refuse("capes/..%2F..%2Fevil.png");

        System.out.println("\n=== Chemins absolus ===");
        refuse("/etc/passwd");
        refuse("/capes/fire.png");
        refuse("C:/Windows/System32/config.png");
        refuse("C:\\Windows\\x.png");

        System.out.println("\n=== Mauvais nombre de segments ===");
        refuse("fire.png");                    // un seul : pas de dossier
        refuse("capes/sous/fire.png");         // trois : arborescence inattendue
        refuse("capes/");
        refuse("/");

        System.out.println("\n=== Autre chose qu'un PNG minuscule ===");
        refuse("capes/fire.jpg");
        refuse("capes/FIRE.PNG");
        refuse("capes/fire.png.exe");
        refuse("capes/fi re.png");             // espace
        refuse("capes/fire.png\u0000.txt");    // octet nul

        System.out.println("\n=== Entrees vides ===");
        refuse(null);
        refuse("");
        refuse("   ");

        System.out.println(echecs == 0
            ? "\nTous les tests passent"
            : "\n" + echecs + " echec(s)");
        if (echecs > 0) System.exit(1);
    }
}
