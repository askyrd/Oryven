package fr.evergreen.mods.mixin;

import com.mojang.blaze3d.platform.GlStateManager;
import net.minecraft.client.font.TextRenderer;
import net.minecraft.client.gui.screen.Screen;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

import java.util.List;

/**
 * Une infobulle trop grande pour l'ecran (une epee aux dix enchantements, un objet de serveur a
 * quarante lignes) est reduite pour tenir ENTIERE, au lieu d'etre coupee en haut et en bas.
 *
 * Le jeu place l'infobulle puis la fait remonter pour qu'elle ne depasse pas du bas : quand elle est
 * plus haute que l'ecran, le haut sort. On calcule donc l'echelle qui la fait tenir, on reduit la
 * matrice, et on rappelle le dessin d'origine avec un ecran « agrandi » de la meme echelle : toute
 * la mise en place du jeu (placement, retour a gauche pres du bord) se fait dans ce repere.
 */
@Mixin(Screen.class)
public abstract class TooltipAdapteMixin {

    @Shadow public int width;
    @Shadow public int height;
    @Shadow protected TextRenderer textRenderer;

    @Shadow protected abstract void renderTooltip(List<String> lignes, int x, int y);

    private boolean evergreen$enCours = false;

    @Inject(method = "renderTooltip(Ljava/util/List;II)V", at = @At("HEAD"), cancellable = true, require = 0)
    private void evergreen$tenirEntiere(List<String> lignes, int x, int y, CallbackInfo ci) {
        fr.evergreen.mods.TooltipVu.marquer();
        if (evergreen$enCours || lignes == null || lignes.isEmpty() || textRenderer == null) return;
        try {
            int larg = 0;
            for (String l : lignes) {
                int w = textRenderer.getStringWidth(l);
                if (w > larg) larg = w;
            }
            final int haut = 8 + (lignes.size() > 1 ? 2 + (lignes.size() - 1) * 10 : 0);
            float s = 0.85f;   // infobulles un peu plus petites que celles du jeu
            s = Math.min(s, (float) this.height / (haut + 12));
            s = Math.min(s, (float) this.width / (larg + 40));
            if (s >= 0.999f || s < 0.2f) return;

            final int ow = this.width;
            final int oh = this.height;
            evergreen$enCours = true;
            GlStateManager.pushMatrix();
            try {
                GlStateManager.scale(s, s, 1.0f);
                this.width = (int) (ow / s);
                this.height = (int) (oh / s);
                renderTooltip(lignes, Math.round(x / s), Math.round(y / s));
            } finally {
                this.width = ow;
                this.height = oh;
                GlStateManager.popMatrix();
                evergreen$enCours = false;
            }
            ci.cancel();
        } catch (Throwable t) {
            evergreen$enCours = false;
        }
    }
}
