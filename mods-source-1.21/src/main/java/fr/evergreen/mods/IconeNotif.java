package fr.evergreen.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;

/** L'icone d'une notification en jeu : la marque Oryven, comme l'icone d'une application. */
final class IconeNotif {
    private IconeNotif() {}

    static void dessiner(DrawContext ctx, String type, int accent, int x, int y) {
        MinecraftClient mc = MinecraftClient.getInstance();
        if (mc == null || mc.textRenderer == null) return;
        ctx.drawText(mc.textRenderer, BadgeOryven.icone(), x + 8, y + 8, 0xFFFFFFFF, false);
    }
}
