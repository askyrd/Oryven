package fr.evergreen.mods.screen;

import com.mojang.blaze3d.systems.RenderSystem;
import com.mojang.blaze3d.textures.FilterMode;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.texture.NativeImage;
import net.minecraft.client.texture.NativeImageBackedTexture;
import net.minecraft.util.Identifier;

import java.io.InputStream;

/**
 * Le logo Oryven (la planete annelee du launcher), en image lisse (1.21).
 * Meme fichier et meme comportement qu'en 1.8.9 : un echec rend faux, et le
 * menu se passe du logo.
 */
public final class LogoMenu {

    private static final String FICHIER = "/assets/evergreen/textures/gui/logo.png";
    private static final Identifier ID = Identifier.of("evergreen", "gui/logo");
    private static boolean charge, tente;

    private LogoMenu() { }

    private static final class TextureLisse extends NativeImageBackedTexture {
        TextureLisse(NativeImage image) {
            super(() -> "evergreen:gui/logo", image);
            try { this.sampler = RenderSystem.getSamplerCache().get(FilterMode.LINEAR); } catch (Throwable ignored) { }
        }
    }

    public static boolean dessiner(DrawContext ctx, int x, int y, int cote) {
        try {
            if (!charge) {
                if (tente) return false;
                tente = true;
                try (InputStream in = LogoMenu.class.getResourceAsStream(FICHIER)) {
                    if (in == null) return false;
                    NativeImage img = NativeImage.read(in);
                    MinecraftClient.getInstance().getTextureManager().registerTexture(ID, new TextureLisse(img));
                }
                charge = true;
            }
            ctx.drawTexturedQuad(ID, x, y, x + cote, y + cote, 0f, 1f, 0f, 1f);
            return true;
        } catch (Throwable e) {
            return false;
        }
    }
}
