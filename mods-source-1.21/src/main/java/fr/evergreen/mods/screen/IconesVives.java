package fr.evergreen.mods.screen;

import net.minecraft.client.gui.DrawContext;

/**
 * Les icones lisses des mods : une planche de 8 x 8 cases (modicons.png), des
 * traits blancs arrondis generes par tools/generer-icones-vives.js. Un echec
 * de chargement rend faux, et IconesMods retombe sur ses points.
 */
public final class IconesVives {

    private static final String FICHIER = "/assets/evergreen/textures/gui/modicons.png";
    private static final String[] IDS = { "waypoints", "coords", "coordshud", "directionhud", "lightlevel", "minimap", "combo", "cps", "reach", "keystrokes", "crosshair", "potionfx", "armorstatus", "itemcounter", "fps", "ping", "clock", "playtime", "memory", "scoreboard", "bossbar", "tabeditor", "itemphysics", "togglesprint", "togglesneak", "freelook", "zoom", "autotext", "chat", "hitcolor", "hitdelay", "damagetint", "motionblur", "hurtcam", "noblind", "glint", "hudfond", "playerhealth", "nickhider", "mediaplayer", "nohitdelay", "removeparticles", "hitboxes", "invhud", "potionhud", "tooltip", "titlescreen", "cosmeticcape", "cosmeticfx", "cosmeticcrosshair", "cosmetickill", "cosmeticemote", "nametag", "selfnametag", "screenshot", "replay", "wifi", "pulse", "gem", "souris", "animations17" };
    private static boolean tente;
    private static boolean pret;

    private IconesVives() { }

    static int index(String id) {
        if (id == null) return -1;
        for (int i = 0; i < IDS.length; i++) if (IDS[i].equals(id)) return i;
        return -1;
    }

    private static final net.minecraft.util.Identifier ID = net.minecraft.util.Identifier.of("evergreen", "gui/modicons");

    private static final class TextureLisse extends net.minecraft.client.texture.NativeImageBackedTexture {
        TextureLisse(net.minecraft.client.texture.NativeImage image) {
            super(() -> "evergreen:gui/modicons", image);
            try { this.sampler = com.mojang.blaze3d.systems.RenderSystem.getSamplerCache().get(com.mojang.blaze3d.textures.FilterMode.LINEAR); } catch (Throwable ignored) { }
        }
    }

    /** Dessine l'icone dans un carre de `cote` (blanche, alpha repris de `couleur`). */
    public static boolean dessiner(net.minecraft.client.gui.DrawContext ctx, String id, int x, int y, int cote, int couleur) {
        final int n = index(id);
        if (n < 0) return false;
        try {
            if (!pret) {
                if (tente) return false;
                tente = true;
                try (java.io.InputStream in = IconesVives.class.getResourceAsStream(FICHIER)) {
                    if (in == null) return false;
                    net.minecraft.client.texture.NativeImage img = net.minecraft.client.texture.NativeImage.read(in);
                    net.minecraft.client.MinecraftClient.getInstance().getTextureManager().registerTexture(ID, new TextureLisse(img));
                }
                pret = true;
            }
            final float u0 = (n % 8) / 8f, v0 = (n / 8) / 8f;
            ctx.drawTexturedQuad(ID, x, y, x + cote, y + cote, u0, u0 + 1 / 8f, v0, v0 + 1 / 8f);
            return true;
        } catch (Throwable e) {
            return false;
        }
    }
}
