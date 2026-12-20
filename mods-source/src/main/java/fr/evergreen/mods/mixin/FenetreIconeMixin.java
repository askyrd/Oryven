package fr.evergreen.mods.mixin;

import net.minecraft.client.MinecraftClient;
import org.lwjgl.opengl.Display;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.InputStream;
import java.nio.ByteBuffer;

/**
 * Icone de la fenetre (barre de titre et barre des taches) : la planete
 * Oryven a la place du bloc d'herbe de Minecraft.
 *
 * Le jeu pose son icone dans setDefaultIcon() ; on la remplace juste apres
 * par la notre, en trois tailles (16, 32 et 64 points). Un echec laisse
 * l'icone d'origine : jamais un jeu qui ne demarre pas.
 */
@Mixin(MinecraftClient.class)
public class FenetreIconeMixin {

    @Inject(method = "setDefaultIcon", at = @At("RETURN"), require = 0)
    private void evergreen$icone(CallbackInfo ci) {
        try {
            InputStream in = FenetreIconeMixin.class.getResourceAsStream("/assets/evergreen/icon.png");
            if (in == null) return;
            BufferedImage source;
            try {
                source = javax.imageio.ImageIO.read(in);
            } finally {
                in.close();
            }
            if (source == null) return;
            final int[] tailles = { 16, 32, 64 };
            ByteBuffer[] icones = new ByteBuffer[tailles.length];
            for (int i = 0; i < tailles.length; i++) {
                icones[i] = evergreen$tampon(source, tailles[i]);
            }
            Display.setIcon(icones);
        } catch (Throwable ignore) {
            /* Icone d'origine conservee. */
        }
    }

    private static ByteBuffer evergreen$tampon(BufferedImage source, int cote) {
        BufferedImage img = new BufferedImage(cote, cote, BufferedImage.TYPE_INT_ARGB);
        Graphics2D g = img.createGraphics();
        g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
        g.setRenderingHint(RenderingHints.KEY_RENDERING, RenderingHints.VALUE_RENDER_QUALITY);
        g.drawImage(source, 0, 0, cote, cote, null);
        g.dispose();
        int[] px = img.getRGB(0, 0, cote, cote, null, 0, cote);
        ByteBuffer b = ByteBuffer.allocate(cote * cote * 4);
        for (int p : px) {
            b.put((byte) (p >> 16 & 255)).put((byte) (p >> 8 & 255)).put((byte) (p & 255)).put((byte) (p >> 24 & 255));
        }
        b.flip();
        return b;
    }
}
