package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.StyleHud;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.network.PlayerListEntry;

import java.util.Collection;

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

        /* Deux lignes empilees par le style commun : l'interligne vient de
           StyleHud, il ne se decide plus ici. Le 13 code en dur d'avant ne
           correspondait a aucune autre pile du HUD. */
        int suivante = StyleHud.paire(context, this.x, this.y,
                                      "Connectes", String.valueOf(total),
                                      this.color) > 0
            ? this.y + StyleHud.hauteurLigne() + 1
            : this.y;
        /* La ligne de latence double la hauteur du bloc pour une
           information qu'on ne consulte pas en permanence. */
        if (!opt("latence", true)) return;
        StyleHud.paire(context, this.x, suivante, "Latence",
                       avg + " ms (max " + worst + ")", 0xFF8FA099);
    }

    @Override
    public void tick() {
    }

    @Override
    public java.util.List<Reglage> reglages() {
        return Reglage.liste(
            Reglage.bascule("latence", "Montrer la latence",
                "Moyenne et pire valeur de la partie", true));
    }

    /** Deux lignes quand la seconde est allumee : l'editeur HUD et le
     *  rangement doivent le savoir, sinon le mod du dessous est recouvert. */
    @Override
    public int hauteur() {
        return (opt("latence", true) ? 2 : 1) * (StyleHud.hauteurLigne() + 1);
    }

    @Override
    public String getModId() {
        return "tabeditor";
    }
}
