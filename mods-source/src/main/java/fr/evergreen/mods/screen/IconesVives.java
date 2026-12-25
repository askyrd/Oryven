package fr.evergreen.mods.screen;

import fr.evergreen.mods.compat.DrawContext;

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

    private static net.minecraft.client.texture.NativeImageBackedTexture texture;
    private static final net.minecraft.util.Identifier ID = new net.minecraft.util.Identifier("evergreen", "gui/modicons");

    /** Dessine l'icone dans un carre de `cote`, teinte par `couleur` (alpha compris). */
    public static boolean dessiner(DrawContext ctx, String id, int x, int y, int cote, int couleur) {
        final int n = index(id);
        if (n < 0) return false;
        try {
            net.minecraft.client.MinecraftClient c = net.minecraft.client.MinecraftClient.getInstance();
            if (texture == null) {
                if (tente) return false;
                tente = true;
                java.io.InputStream in = IconesVives.class.getResourceAsStream(FICHIER);
                if (in == null) return false;
                java.awt.image.BufferedImage img;
                try { img = javax.imageio.ImageIO.read(in); } finally { in.close(); }
                if (img == null) return false;
                texture = new net.minecraft.client.texture.NativeImageBackedTexture(img);
                c.getTextureManager().loadTexture(ID, texture);
            }
            final float u0 = (n % 8) / 8f, v0 = (n / 8) / 8f, u1 = u0 + 1 / 8f, v1 = v0 + 1 / 8f;
            com.mojang.blaze3d.platform.GlStateManager.enableBlend();
            com.mojang.blaze3d.platform.GlStateManager.blendFuncSeparate(770, 771, 1, 0);
            com.mojang.blaze3d.platform.GlStateManager.enableTexture();
            com.mojang.blaze3d.platform.GlStateManager.color(((couleur >> 16) & 255) / 255f, ((couleur >> 8) & 255) / 255f,
                (couleur & 255) / 255f, ((couleur >>> 24) == 0 ? 1f : ((couleur >>> 24) & 255) / 255f));
            c.getTextureManager().bindTexture(ID);
            texture.setFilter(true, false);
            net.minecraft.client.render.Tessellator t = net.minecraft.client.render.Tessellator.getInstance();
            net.minecraft.client.render.BufferBuilder b = t.getBuffer();
            b.begin(7, net.minecraft.client.render.VertexFormats.POSITION_TEXTURE);
            b.vertex(x, y + cote, 0).texture(u0, v1).next();
            b.vertex(x + cote, y + cote, 0).texture(u1, v1).next();
            b.vertex(x + cote, y, 0).texture(u1, v0).next();
            b.vertex(x, y, 0).texture(u0, v0).next();
            t.draw();
            com.mojang.blaze3d.platform.GlStateManager.color(1f, 1f, 1f, 1f);
            return true;
        } catch (Throwable e) {
            return false;
        }
    }
}
