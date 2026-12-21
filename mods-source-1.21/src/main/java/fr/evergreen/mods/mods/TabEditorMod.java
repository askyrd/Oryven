package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.ModManager;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.StyleHud;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.network.PlayerListEntry;
import net.minecraft.client.render.RenderTickCounter;

import java.util.Collection;

/**
 * Resume de la liste des joueurs connectes.
 *
 * La touche Tab masque le jeu pendant sa consultation. Ce panneau donne en
 * permanence l'effectif et la qualite de connexion moyenne, ce qui suffit la
 * plupart du temps et laisse la vue degagee.
 */
public class TabEditorMod extends HudMod {

    public TabEditorMod() {
        this.x = 400;
        this.y = 40;
        this.color = 0xA8B7B0;
    }

    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
        MinecraftClient client = MinecraftClient.getInstance();
        if (client.getNetworkHandler() == null) return;

        Collection<PlayerListEntry> entries = client.getNetworkHandler().getPlayerList();
        if (entries == null || entries.isEmpty()) return;

        int total = 0;
        long sumPing = 0;
        int worst = 0;

        for (PlayerListEntry e : entries) {
            total++;
            int lat = e.getLatency();
            sumPing += lat;
            if (lat > worst) worst = lat;
        }

        int avg = total > 0 ? (int) (sumPing / total) : 0;

        drawPair(context, "Connect\u00e9", String.valueOf(total));
        /* La ligne de latence double la hauteur du bloc pour une
           information qu'on ne consulte pas en permanence. */
        if (!opt("latence", true)) return;
        /* Deux lignes empilees par le style commun : l'interligne vient de
           StyleHud, il ne se decide plus ici. Le 13 code en dur ne
           correspondait a aucune autre pile du HUD. */
        StyleHud.paire(context, this.x, this.y + StyleHud.hauteurLigne(),
                       "Latence", avg + " ms (max " + worst + ")", 0xFF8FA099);
    }

    @Override
    public void tick() {
    }

    @Override
    public java.util.List<Reglage> reglages() {
        return Reglage.liste(
            Reglage.bascule("latence", "Montrer la latence",
                "Moyenne et pire valeur de la partie", true),
            Reglage.curseur("taille", "Taille de la liste (Tab)",
                "En pourcents : plus petit = la liste tient entiere a l'ecran", 40, 100, 5, 70));
    }

    /** Echelle de la liste des joueurs (Tab). */
    public static float facteurTaille() {
        if (!ModManager.isModEnabled("tabeditor")) return 1.0f;
        int pct;
        try {
            pct = Integer.parseInt(ModManager.option("tabeditor", "taille", "70"));
        } catch (NumberFormatException e) {
            pct = 70;
        }
        return Math.max(40, Math.min(100, pct)) / 100.0f;
    }

    /** Deux lignes quand la seconde est allumee : l'editeur HUD et le
     *  rangement doivent le savoir, sinon le mod du dessous est recouvert. */
    @Override
    public int hauteur() {
        return (opt("latence", true) ? 2 : 1) * StyleHud.hauteurLigne();
    }

    @Override
    public String getModId() {
        return "tabeditor";
    }
}
