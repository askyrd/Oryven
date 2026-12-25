package fr.evergreen.mods.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.network.ServerInfo;
import org.lwjgl.input.Keyboard;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.StyleHud;
import fr.evergreen.mods.Touches;
import fr.evergreen.mods.reperes.Projection;
import fr.evergreen.mods.reperes.Reperes;
import fr.evergreen.mods.screen.Draw;
import fr.evergreen.mods.screen.ReperesScreen;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;

/**
 * Les reperes : une touche pour en poser un ou l'on se tient, une autre pour
 * les gerer, leur nom et leur distance a l'ecran dans la direction du point,
 * et la liste des plus proches.
 */
public class WaypointsMod extends HudMod {

    private static final String TOUCHE_CREER = "B";
    private static final String TOUCHE_LISTE = "N";

    /** Champ de vision de la derniere image du monde (voir GameRendererMixin). */
    public static volatile float champ = 70f;

    private boolean creerEnfoncee = false;
    private boolean listeEnfoncee = false;

    /* Ce que tick() a choisi et classe : render ne fait que dessiner. */
    private List<Reperes.Repere> ici = Collections.emptyList();
    private List<Reperes.Repere> proches = Collections.emptyList();
    private int lignesDessinees = 1;

    public WaypointsMod() {
        this.x = 200;
        this.y = 10;
        this.color = Draw.ACCENT_T & 0xFFFFFF;
    }

    /* ------------------------------------------------------------------ */
    /* Ou l'on est                                                         */
    /* ------------------------------------------------------------------ */

    /** Le monde courant : le serveur, ou la partie solo. */
    public static String monde() {
        final MinecraftClient client = MinecraftClient.getInstance();
        if (client.isIntegratedServerRunning() && client.getServer() != null) {
            return "solo:" + client.getServer().getLevelName();
        }
        final ServerInfo s = client.getCurrentServerEntry();
        if (s == null || s.address == null) return "inconnu";
        String a = s.address.trim().toLowerCase(Locale.ROOT);
        if (a.endsWith(":25565")) a = a.substring(0, a.length() - 6);
        return "serveur:" + a;
    }

    public static String dimension() {
        final MinecraftClient client = MinecraftClient.getInstance();
        final int d = client.player.dimension;
        return d == -1 ? "nether" : d == 1 ? "end" : "overworld";
    }

    /** Un repere neuf a la position du joueur, pas encore enregistre. */
    public static Reperes.Repere nouveau() {
        final MinecraftClient client = MinecraftClient.getInstance();
        Reperes.charger(client.runDirectory);
        final Reperes.Repere r = new Reperes.Repere();
        r.monde = monde();
        r.dimension = dimension();
        r.x = (int) Math.floor(client.player.x);
        r.y = (int) Math.floor(client.player.y);
        r.z = (int) Math.floor(client.player.z);
        r.nom = Reperes.nomLibre(r.monde);
        r.couleur = Reperes.COULEURS[Reperes.duMonde(r.monde).size() % Reperes.COULEURS.length];
        return r;
    }

    /* ------------------------------------------------------------------ */
    /* Battement                                                           */
    /* ------------------------------------------------------------------ */

    @Override
    public void tick() {
        final MinecraftClient client = MinecraftClient.getInstance();
        if (client.player == null || client.world == null) {
            oublier();
            return;
        }
        Reperes.charger(client.runDirectory);

        final boolean creer = enfoncee(opt("touche_creer", TOUCHE_CREER));
        final boolean liste = enfoncee(opt("touche_liste", TOUCHE_LISTE));
        /* Sur le front montant, et jamais pendant qu'un ecran est ouvert :
           taper « b » dans le chat ne doit pas poser un repere. */
        if (client.currentScreen == null) {
            if (creer && !creerEnfoncee) client.setScreen(new ReperesScreen(null, nouveau()));
            else if (liste && !listeEnfoncee) client.setScreen(new ReperesScreen(null, null));
        }
        creerEnfoncee = creer;
        listeEnfoncee = liste;

        final String dim = dimension();
        final List<Reperes.Repere> vus = new ArrayList<Reperes.Repere>();
        for (Reperes.Repere r : Reperes.duMonde(monde())) {
            if (r.visible && r.dimension.equals(dim)) vus.add(r);
        }
        ici = vus;

        final double px = client.player.x;
        final double py = client.player.y;
        final double pz = client.player.z;
        final List<Reperes.Repere> tries = new ArrayList<Reperes.Repere>(vus);
        if (opt("tri", true)) {
            Collections.sort(tries, new Comparator<Reperes.Repere>() {
                public int compare(Reperes.Repere a, Reperes.Repere b) {
                    return Double.compare(distance(a, px, py, pz), distance(b, px, py, pz));
                }
            });
        }
        proches = tries.subList(0, Math.min(tries.size(), opt("lignes", 5)));
    }

    @Override
    public void tickEteint() {
        oublier();
    }

    private void oublier() {
        ici = Collections.emptyList();
        proches = Collections.emptyList();
    }

    private static boolean enfoncee(String touche) {
        final int code = Touches.code(Touches.nomDe(touche));
        if (code < 0) return false;
        try {
            return Keyboard.isKeyDown(code);
        } catch (Throwable t) {
            return false;
        }
    }

    private static double distance(Reperes.Repere r, double x, double y, double z) {
        final double dx = r.x + 0.5 - x, dy = r.y - y, dz = r.z + 0.5 - z;
        return Math.sqrt(dx * dx + dy * dy + dz * dz);
    }

    /* ------------------------------------------------------------------ */
    /* Dessin                                                              */
    /* ------------------------------------------------------------------ */

    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
        final MinecraftClient client = MinecraftClient.getInstance();
        if (client.player == null || ici.isEmpty()) return;
        if (opt("monde", true)) marques(context, client, tickCounter);
        if (!opt("liste", true)) return;

        final double px = client.player.x;
        final double py = client.player.y;
        final double pz = client.player.z;
        int ligne = this.y;
        lignesDessinees = proches.size();
        for (int i = 0; i < proches.size(); i++) {
            final Reperes.Repere r = proches.get(i);
            final double d = distance(r, px, py, pz);
            StyleHud.paire(context, this.x, ligne, r.nom,
                           Math.round(d) + " m", StyleHud.selonSeuilInverse(d, 32, 128));
            ligne += StyleHud.hauteurLigne() + 1;
        }
    }

    /** Le nom et la distance de chaque repere, dans la direction du point. */
    private void marques(DrawContext context, MinecraftClient client, RenderTickCounter compteur) {
        final net.minecraft.entity.Entity e = client.getCameraEntity();
        if (e == null) return;
        final float t = compteur.partialTicks();
        double cx = e.prevX + (e.x - e.prevX) * t;
        double cy = e.prevY + (e.y - e.prevY) * t + e.getEyeHeight();
        double cz = e.prevZ + (e.z - e.prevZ) * t;
        final boolean libre = FreelookMod.regardLibre();
        float yaw = libre ? FreelookMod.camYaw() : e.prevYaw + (e.yaw - e.prevYaw) * t;
        float pitch = libre ? FreelookMod.camPitch() : e.prevPitch + (e.pitch - e.prevPitch) * t;
        /* Troisieme personne : la camera recule de quatre blocs ; de face,
           elle se retourne aussi. */
        final int vue = client.options.perspective;
        if (vue == 2) {
            yaw += 180f;
            pitch = -pitch;
        }
        if (vue != 0) {
            final double a = Math.toRadians(yaw), b = Math.toRadians(pitch);
            cx += 4 * Math.sin(a) * Math.cos(b);
            cy += 4 * Math.sin(b);
            cz -= 4 * Math.cos(a) * Math.cos(b);
        }
        final int largeur = largeurVue(context);
        final int hauteur = hauteurVue(context);
        for (int i = 0; i < ici.size(); i++) {
            final Reperes.Repere r = ici.get(i);
            final double dx = r.x + 0.5 - cx, dy = r.y + 1.0 - cy, dz = r.z + 0.5 - cz;
            final float[] p = Projection.ecran(dx, dy, dz, yaw, pitch, champ, largeur, hauteur);
            if (p == null || p[0] < 0 || p[0] > largeur || p[1] < 0 || p[1] > hauteur) continue;
            final int sx = Math.round(p[0]), sy = Math.round(p[1]);
            final String texte = r.nom + "  " + Math.round(Math.sqrt(dx * dx + dy * dy + dz * dz)) + " m";
            final int l = Draw.width(texte) + 8;
            Draw.rect(context, sx - l / 2, sy - 17, l, 12, 0x90000000);
            Draw.centered(context, texte, sx, sy - 15, 0xFF000000 | r.couleur);
            Draw.rect(context, sx - 2, sy - 2, 5, 5, 0xC0000000);
            Draw.rect(context, sx - 1, sy - 1, 3, 3, 0xFF000000 | r.couleur);
        }
    }

    @Override
    public java.util.List<Reglage> reglages() {
        return Reglage.liste(
            Reglage.touche("touche_creer", "Poser un repere",
                "La ou tu te tiens", TOUCHE_CREER),
            Reglage.touche("touche_liste", "Gerer les reperes",
                "Voir, renommer, masquer, supprimer", TOUCHE_LISTE),
            Reglage.bascule("monde", "Marques a l'ecran",
                "Nom et distance dans la direction du point", true),
            Reglage.bascule("liste", "Liste a l'ecran",
                "Les reperes les plus proches", true),
            Reglage.curseur("lignes", "Lignes de la liste",
                "Les plus proches d'abord", 1, 8, 1, 5),
            Reglage.bascule("tri", "Trier par distance",
                "Sinon, dans l'ordre de creation", true));
    }

    @Override
    public String getModId() {
        return "waypoints";
    }

    @Override
    public int hauteur() {
        return Math.max(1, lignesDessinees) * (StyleHud.hauteurLigne() + 1);
    }
}
