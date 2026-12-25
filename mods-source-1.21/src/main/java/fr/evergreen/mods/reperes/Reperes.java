package fr.evergreen.mods.reperes;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import java.io.File;
import java.nio.charset.Charset;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.List;

/**
 * Les reperes du joueur, dans « evergreen/waypoints.json » du dossier du jeu.
 *
 * Ils vivaient dans huit reglages de texte « nom, x, y, z » : il fallait les
 * taper a la main, dans une liste qui ne defile pas et coupait les derniers.
 * Un fichier a eux n'a ni ces bornes ni celles des reglages, et chaque repere
 * retient son monde et sa dimension.
 *
 * Ce fichier est IDENTIQUE dans les deux arbres (1.8.9 et 1.21) : les deux
 * versions relisent le meme fichier.
 */
public final class Reperes {

    public static final int MAX_PAR_MONDE = 100;
    public static final int NOM_MAX = 32;

    public static final int[] COULEURS = {
        0x55FF88, 0x55CCFF, 0xFFD455, 0xFF6666, 0xCC88FF, 0xFFFFFF
    };

    public static final class Repere {
        public String nom = "";
        public String monde = "";
        public String dimension = "overworld";
        public int x, y, z;
        public int couleur = COULEURS[0];
        public boolean visible = true;
    }

    private static final Charset UTF8 = Charset.forName("UTF-8");

    private static final List<Repere> TOUS = new ArrayList<Repere>();
    private static File fichier;

    private Reperes() {
    }

    /** Lit le fichier une fois ; sans effet aux appels suivants. */
    public static void charger(File dossierJeu) {
        final File cible = new File(new File(dossierJeu, "evergreen"), "waypoints.json");
        if (cible.equals(fichier)) return;
        fichier = cible;
        TOUS.clear();
        if (!cible.isFile()) return;
        try {
            final String texte = new String(Files.readAllBytes(cible.toPath()), UTF8);
            final JsonArray a = new JsonParser().parse(texte).getAsJsonObject()
                .getAsJsonArray("reperes");
            for (JsonElement e : a) {
                final Repere r = lire(e.getAsJsonObject());
                if (r != null) TOUS.add(r);
            }
        } catch (Exception illisible) {
            /* Mis de cote et non ecrase : la prochaine creation reecrirait
               le fichier, et avec lui tout ce qu'il contenait. */
            TOUS.clear();
            try {
                Files.move(cible.toPath(), new File(cible.getPath() + ".illisible").toPath(),
                           StandardCopyOption.REPLACE_EXISTING);
            } catch (Exception ignore) {
            }
        }
    }

    private static Repere lire(JsonObject o) {
        try {
            final Repere r = new Repere();
            r.nom = o.get("nom").getAsString();
            r.monde = o.get("monde").getAsString();
            r.dimension = o.get("dimension").getAsString();
            r.x = o.get("x").getAsInt();
            r.y = o.get("y").getAsInt();
            r.z = o.get("z").getAsInt();
            r.couleur = o.get("couleur").getAsInt() & 0xFFFFFF;
            r.visible = o.get("visible").getAsBoolean();
            return r;
        } catch (Exception incomplet) {
            return null;
        }
    }

    /** Faux si l'ecriture a echoue : l'ecran le dit au joueur. */
    public static boolean enregistrer() {
        if (fichier == null) return false;
        try {
            final JsonArray a = new JsonArray();
            for (Repere r : TOUS) {
                final JsonObject o = new JsonObject();
                o.addProperty("nom", r.nom);
                o.addProperty("monde", r.monde);
                o.addProperty("dimension", r.dimension);
                o.addProperty("x", r.x);
                o.addProperty("y", r.y);
                o.addProperty("z", r.z);
                o.addProperty("couleur", r.couleur);
                o.addProperty("visible", r.visible);
                a.add(o);
            }
            final JsonObject racine = new JsonObject();
            racine.add("reperes", a);
            fichier.getParentFile().mkdirs();
            final File neuf = new File(fichier.getPath() + ".tmp");
            Files.write(neuf.toPath(), racine.toString().getBytes(UTF8));
            Files.move(neuf.toPath(), fichier.toPath(), StandardCopyOption.REPLACE_EXISTING);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    /** Les reperes d'un monde, dans l'ordre de creation. */
    public static List<Repere> duMonde(String monde) {
        final List<Repere> out = new ArrayList<Repere>();
        for (Repere r : TOUS) if (r.monde.equals(monde)) out.add(r);
        return out;
    }

    /** Faux si le monde est plein. */
    public static boolean ajouter(Repere r) {
        if (duMonde(r.monde).size() >= MAX_PAR_MONDE) return false;
        TOUS.add(r);
        return true;
    }

    public static void retirer(Repere r) {
        TOUS.remove(r);
    }

    /** « Repere N » avec le premier N libre dans ce monde. */
    public static String nomLibre(String monde) {
        final List<Repere> liste = duMonde(monde);
        for (int n = 1; ; n++) {
            final String nom = "Repere " + n;
            boolean pris = false;
            for (Repere r : liste) pris |= r.nom.equals(nom);
            if (!pris) return nom;
        }
    }

    public static int couleurSuivante(int couleur) {
        for (int i = 0; i < COULEURS.length; i++) {
            if (COULEURS[i] == couleur) return COULEURS[(i + 1) % COULEURS.length];
        }
        return COULEURS[0];
    }
}
