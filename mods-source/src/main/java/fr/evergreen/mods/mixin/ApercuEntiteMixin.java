package fr.evergreen.mods.mixin;

import fr.evergreen.mods.screen.ApercuTournant;
import net.minecraft.client.gui.screen.ingame.SurvivalInventoryScreen;
import net.minecraft.entity.LivingEntity;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Redirect;

/**
 * Apercu de joueur qui tourne (en jeu, dans la boutique et le casier).
 *
 * renderEntity (le drawEntityOnScreen de 1.8.9) ecrit le lacet du corps, du
 * regard et de la tete a partir de la position de la souris, via une atan qui
 * sature a ~±63° : impossible de montrer le dos, donc la cape. On detourne
 * UNIQUEMENT la PREMIERE ecriture de chaque champ (celle qui prepare le rendu)
 * pour y mettre l'angle du tourne-disque.
 *
 * La methode ecrit chaque champ DEUX fois : une fois pour poser l'angle de
 * l'apercu, une fois pour RESTAURER la valeur reelle du joueur apres le rendu.
 * `ordinal = 0` vise la premiere seulement : la seconde restaure intacte
 * l'orientation du joueur en partie.
 *
 * Hors apercu (ApercuTournant.actif faux), on rend la valeur d'origine : le
 * comportement vanilla, inchange, pour tout autre usage du helper.
 */
@Mixin(SurvivalInventoryScreen.class)
public class ApercuEntiteMixin {

    private static final int PUTFIELD = 181;

    @Redirect(method = "renderEntity(IIIFFLnet/minecraft/entity/LivingEntity;)V", require = 0,
        at = @At(value = "FIELD", target = "Lnet/minecraft/entity/LivingEntity;bodyYaw:F",
                 opcode = PUTFIELD, ordinal = 0))
    private static void evergreen$bodyYaw(LivingEntity e, float v) {
        e.bodyYaw = ApercuTournant.actif ? ApercuTournant.yaw : v;
    }

    @Redirect(method = "renderEntity(IIIFFLnet/minecraft/entity/LivingEntity;)V", require = 0,
        at = @At(value = "FIELD", target = "Lnet/minecraft/entity/LivingEntity;yaw:F",
                 opcode = PUTFIELD, ordinal = 0))
    private static void evergreen$yaw(LivingEntity e, float v) {
        e.yaw = ApercuTournant.actif ? ApercuTournant.yaw : v;
    }

    @Redirect(method = "renderEntity(IIIFFLnet/minecraft/entity/LivingEntity;)V", require = 0,
        at = @At(value = "FIELD", target = "Lnet/minecraft/entity/LivingEntity;headYaw:F",
                 opcode = PUTFIELD, ordinal = 0))
    private static void evergreen$headYaw(LivingEntity e, float v) {
        e.headYaw = ApercuTournant.actif ? ApercuTournant.yaw : v;
    }
}
