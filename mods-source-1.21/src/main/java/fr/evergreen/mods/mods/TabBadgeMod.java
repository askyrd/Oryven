package fr.evergreen.mods.mods;

import fr.evergreen.mods.EverGreenPresence;
import fr.evergreen.mods.HudMod;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;

/**
 * Repere EverGreen dans la liste des joueurs.
 *
 * Le mod lui-meme n'affiche presque rien : le travail est fait par le mixin
 * sur PlayerListHud. Sa raison d'etre ici est de rendre la fonction
 * activable depuis le launcher comme n'importe quel autre mod, et de
 * signaler discretement quand le service de presence ne repond plus.
 */
public class TabBadgeMod extends HudMod {

    public TabBadgeMod() {
        this.x = 10;
        this.y = 445;
        this.color = 0xE89A5E;
    }

    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
        if (!EverGreenPresence.isDegraded()) return;

        MinecraftClient client = MinecraftClient.getInstance();
        if (client.options != null && client.options.hudHidden) return;

        // Signale la panne plutot que de laisser croire que personne
        // n'utilise EverGreen sur ce serveur.
        drawString(context, "Presence EverGreen indisponible");
    }

    @Override
    public void tick() {
    }

    @Override
    public String getModId() {
        return "tabbadge";
    }
}
