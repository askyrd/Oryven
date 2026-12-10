package fr.evergreen.mods.mixin;

import fr.evergreen.mods.screen.ApercuTournant;
import net.minecraft.client.gui.screen.ingame.InventoryScreen;
import net.minecraft.client.render.entity.state.LivingEntityRenderState;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Redirect;

/**
 * Apercu de joueur qui tourne (en jeu, dans la boutique et le casier).
 *
 * drawEntity remplit un etat de rendu (LivingEntityRenderState) a partir de la
 * position de la souris, via une atan qui sature a ~±63° : impossible de
 * montrer le dos, donc la cape. On detourne l'ecriture du lacet du corps pour
 * y mettre l'angle du tourne-disque.
 *
 * L'etat de rendu est construit a neuf a chaque appel puis jete : rien a
 * restaurer, contrairement a la 1.8.9 ou renderEntity ecrit l'entite elle-meme.
 *
 * La valeur vanilla vaut 180 face a la camera ; on garde donc 180 + l'angle,
 * pour que 0 reste la face et 180 le dos. Hors apercu, on rend la valeur
 * d'origine : le comportement du jeu, inchange.
 */
@Mixin(InventoryScreen.class)
public class ApercuEntiteMixin {

    private static final int PUTFIELD = 181;

    @Redirect(method = "drawEntity(Lnet/minecraft/client/gui/DrawContext;IIIIIFFFLnet/minecraft/entity/LivingEntity;)V",
        require = 0,
        at = @At(value = "FIELD",
                 target = "Lnet/minecraft/client/render/entity/state/LivingEntityRenderState;bodyYaw:F",
                 opcode = PUTFIELD, ordinal = 0))
    private static void evergreen$bodyYaw(LivingEntityRenderState state, float v) {
        state.bodyYaw = ApercuTournant.actif ? 180f + ApercuTournant.yaw : v;
    }
}
