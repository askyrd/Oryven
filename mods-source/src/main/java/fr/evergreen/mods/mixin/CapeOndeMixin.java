package fr.evergreen.mods.mixin;

import fr.evergreen.mods.CapeOnde;
import net.minecraft.client.render.entity.model.EntityModel;
import net.minecraft.client.render.entity.model.PlayerEntityModel;
import net.minecraft.client.render.model.ModelPart;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * Cape ondulee : la cape d'origine est UN bloc rigide. On la remplace par
 * huit bandes de deux pixels, chacune articulee sur la precedente, que
 * CapeOnde fait onduler (voir CapeOnde pour la formule). La texture est la
 * meme : chaque bande lit sa tranche de la cape, donc les capes animees
 * restent animees. Au moindre doute (exception), la cape d'origine est
 * dessinee comme avant.
 */
@Mixin(PlayerEntityModel.class)
public class CapeOndeMixin {

    @Shadow private ModelPart cloak;

    private ModelPart[] evergreen$bandes;

    @Inject(method = "renderCape(F)V", at = @At("HEAD"), cancellable = true, require = 0)
    private void evergreen$cape(float echelle, CallbackInfo ci) {
        try {
            if (!CapeOnde.actif() || this.cloak == null) return;
            if (this.evergreen$bandes == null) {
                this.evergreen$bandes = new ModelPart[CapeOnde.BANDES];
                final EntityModel modele = (EntityModel) (Object) this;
                for (int i = 0; i < CapeOnde.BANDES; i++) {
                    ModelPart b = new ModelPart(modele, 0, i * CapeOnde.HAUTEUR_BANDE);
                    b.setTextureSize(64, 32);
                    b.addCuboid(-5.0f, 0.0f, -1.0f, 10, CapeOnde.HAUTEUR_BANDE, 1);
                    if (i > 0) b.setPivot(0.0f, CapeOnde.HAUTEUR_BANDE, 0.0f);
                    if (i > 0) this.evergreen$bandes[i - 1].add(b);
                    this.evergreen$bandes[i] = b;
                }
            }
            final ModelPart haut = this.evergreen$bandes[0];
            haut.pivotX = this.cloak.pivotX;
            haut.pivotY = this.cloak.pivotY;
            haut.pivotZ = this.cloak.pivotZ;
            haut.posX = this.cloak.posX;
            haut.posY = this.cloak.posY;
            haut.posZ = this.cloak.posZ;
            for (int i = 1; i < CapeOnde.BANDES; i++) {
                this.evergreen$bandes[i].posX = CapeOnde.angle(i);
            }
            haut.render(echelle);
            ci.cancel();
        } catch (Throwable t) {
            /* La cape d'origine reste le plan B. */
        }
    }
}
