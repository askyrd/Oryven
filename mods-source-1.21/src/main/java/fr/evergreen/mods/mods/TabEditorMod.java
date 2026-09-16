package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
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

        drawText(context, "Connectes : " + total, this.x, this.y, this.color);
        drawText(context, "Latence moy. " + avg + " ms  (max " + worst + ")",
                 this.x, this.y + 13, 0x8FA099);
    }

    @Override
    public void tick() {
    }

    @Override
    public String getModId() {
        return "tabeditor";
    }
}
