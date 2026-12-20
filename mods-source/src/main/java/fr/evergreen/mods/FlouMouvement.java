package fr.evergreen.mods;

import fr.evergreen.mods.mods.MotionBlurMod;
import net.minecraft.client.MinecraftClient;
import org.lwjgl.opengl.GL11;

import java.nio.ByteBuffer;

/**
 * Flou de mouvement par accumulation d'images (1.8.9).
 *
 * Une fois le monde dessine, l'image PRECEDENTE (gardee dans une texture)
 * est superposee a l'image courante avec une opacite `force`, puis le
 * resultat devient l'image precedente. Chaque image garde donc une trace
 * decroissante des precedentes : c'est la trainee d'un flou de mouvement.
 *
 * L'interface (HUD, chat, menus) est dessinee APRES : elle reste nette.
 *
 * Le melange est corrige du temps d'image : a 240 FPS, une image n'apporte
 * pas la meme trainee qu'a 60. L'opacite effective vaut 1 - (1 - force)^k,
 * avec k = duree de l'image / 1/60 s.
 *
 * Tout l'etat OpenGL touche est sauvegarde puis restitue (glPushAttrib /
 * glPopAttrib) : le cache de GlStateManager n'est jamais desynchronise.
 */
public final class FlouMouvement {

    private static int texture = 0;
    private static int largeur = 0, hauteur = 0;
    private static boolean prete = false;
    private static long derniere = 0;
    private static double dernierYaw, dernierPitch, dernierX, dernierY, dernierZ;
    private static int immobiles = 0;

    private FlouMouvement() { }

    /** Appele juste apres le dessin du monde. Ne leve jamais. */
    public static void appliquer() {
        float force;
        try {
            force = MotionBlurMod.forceFlou();
        } catch (Throwable t) {
            return;
        }
        if (force <= 0f) {
            prete = false;      // la prochaine fois, on repart d'une image neuve
            return;
        }
        try {
            final MinecraftClient c = MinecraftClient.getInstance();
            if (c == null || c.world == null) { prete = false; return; }
            final int w = c.width, h = c.height;
            if (w <= 0 || h <= 0) return;
            /* Camera immobile : melanger l'image avec la precedente (identique) ne change rien. On saute
               la copie ET le dessin plein ecran ; la prochaine image en mouvement repart d'une copie neuve. */
            if (c.player != null && MotionBlurMod.adaptatif()) {
                final double dr = Math.abs(c.player.yaw - dernierYaw) + Math.abs(c.player.pitch - dernierPitch);
                final double dp = (c.player.x - dernierX) * (c.player.x - dernierX)
                    + (c.player.y - dernierY) * (c.player.y - dernierY)
                    + (c.player.z - dernierZ) * (c.player.z - dernierZ);
                dernierYaw = c.player.yaw; dernierPitch = c.player.pitch;
                dernierX = c.player.x; dernierY = c.player.y; dernierZ = c.player.z;
                if (dr < 0.05 && dp < 1.0e-6) {
                    immobiles++;
                    if (immobiles > 2) { prete = false; return; }
                } else {
                    immobiles = 0;
                }
            }

            final long maintenant = System.nanoTime();
            double k = derniere == 0 ? 1.0 : (maintenant - derniere) / 16666666.0;
            derniere = maintenant;
            k = Math.max(0.2, Math.min(3.0, k));
            final float alpha = (float) (1.0 - Math.pow(1.0 - force, k));

            /* Seulement ce qu'on touche (activations, melange, couleur, texture,
               matrices, profondeur) : GL_ALL_ATTRIB_BITS copie tout l'etat a chaque image. */
            GL11.glPushAttrib(GL11.GL_ENABLE_BIT | GL11.GL_COLOR_BUFFER_BIT | GL11.GL_CURRENT_BIT
                | GL11.GL_TEXTURE_BIT | GL11.GL_TRANSFORM_BIT | GL11.GL_DEPTH_BUFFER_BIT);
            try {
                if (texture == 0 || w != largeur || h != hauteur) {
                    if (texture != 0) GL11.glDeleteTextures(texture);
                    texture = GL11.glGenTextures();
                    GL11.glBindTexture(GL11.GL_TEXTURE_2D, texture);
                    GL11.glTexParameteri(GL11.GL_TEXTURE_2D, GL11.GL_TEXTURE_MIN_FILTER, GL11.GL_LINEAR);
                    GL11.glTexParameteri(GL11.GL_TEXTURE_2D, GL11.GL_TEXTURE_MAG_FILTER, GL11.GL_LINEAR);
                    GL11.glTexParameteri(GL11.GL_TEXTURE_2D, GL11.GL_TEXTURE_WRAP_S, GL11.GL_CLAMP);
                    GL11.glTexParameteri(GL11.GL_TEXTURE_2D, GL11.GL_TEXTURE_WRAP_T, GL11.GL_CLAMP);
                    GL11.glTexImage2D(GL11.GL_TEXTURE_2D, 0, GL11.GL_RGB, w, h, 0, GL11.GL_RGB,
                                      GL11.GL_UNSIGNED_BYTE, (ByteBuffer) null);
                    largeur = w;
                    hauteur = h;
                    prete = false;
                }

                GL11.glBindTexture(GL11.GL_TEXTURE_2D, texture);
                if (prete) {
                    GL11.glMatrixMode(GL11.GL_PROJECTION);
                    GL11.glPushMatrix();
                    GL11.glLoadIdentity();
                    GL11.glOrtho(0, 1, 0, 1, -1, 1);
                    GL11.glMatrixMode(GL11.GL_MODELVIEW);
                    GL11.glPushMatrix();
                    GL11.glLoadIdentity();

                    GL11.glDisable(GL11.GL_DEPTH_TEST);
                    GL11.glDisable(GL11.GL_ALPHA_TEST);
                    GL11.glDisable(GL11.GL_LIGHTING);
                    GL11.glDisable(GL11.GL_FOG);
                    GL11.glDisable(GL11.GL_CULL_FACE);
                    GL11.glEnable(GL11.GL_TEXTURE_2D);
                    GL11.glEnable(GL11.GL_BLEND);
                    GL11.glBlendFunc(GL11.GL_SRC_ALPHA, GL11.GL_ONE_MINUS_SRC_ALPHA);
                    GL11.glColor4f(1f, 1f, 1f, alpha);
                    GL11.glBegin(GL11.GL_QUADS);
                    GL11.glTexCoord2f(0f, 0f); GL11.glVertex2f(0f, 0f);
                    GL11.glTexCoord2f(1f, 0f); GL11.glVertex2f(1f, 0f);
                    GL11.glTexCoord2f(1f, 1f); GL11.glVertex2f(1f, 1f);
                    GL11.glTexCoord2f(0f, 1f); GL11.glVertex2f(0f, 1f);
                    GL11.glEnd();

                    GL11.glMatrixMode(GL11.GL_PROJECTION);
                    GL11.glPopMatrix();
                    GL11.glMatrixMode(GL11.GL_MODELVIEW);
                    GL11.glPopMatrix();
                }
                /* L'image (melangee) devient l'image precedente. */
                GL11.glCopyTexSubImage2D(GL11.GL_TEXTURE_2D, 0, 0, 0, 0, 0, w, h);
                prete = true;
            } finally {
                GL11.glPopAttrib();
            }
        } catch (Throwable t) {
            /* Un echec de flou ne doit jamais couter une image du jeu. */
            prete = false;
        }
    }
}
