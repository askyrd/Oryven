package fr.evergreen.mods.mixin;

import fr.evergreen.mods.mods.HitboxesMod;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.render.Frustum;
import net.minecraft.client.render.debug.DebugRenderer;
import net.minecraft.client.render.debug.EntityHitboxDebugRenderer;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.Unique;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

import java.util.List;

/**
 * Ajoute le rendu de hitboxes du jeu au DebugRenderer tant que le mod est
 * actif, sans passer par le profil de debogage (rien n'est ecrit sur
 * disque). Le DebugRenderer vide sa liste quand le profil change : on
 * re-ajoute le notre si besoin, et on ne retire jamais que lui.
 */
@Mixin(DebugRenderer.class)
public class HitboxesMixin {

    @Shadow
    private List<DebugRenderer.Renderer> renderers;

    @Unique
    private EntityHitboxDebugRenderer evergreen$notre;

    @Inject(method = "render", at = @At("HEAD"), require = 0)
    private void evergreen$hitboxes(Frustum frustum, double x, double y, double z,
                                    float tickProgress, CallbackInfo ci) {
        try {
            final boolean voulu = HitboxesMod.actif();
            if (voulu) {
                if (evergreen$notre == null || !renderers.contains(evergreen$notre)) {
                    boolean deja = false;
                    for (DebugRenderer.Renderer r : renderers) {
                        if (r instanceof EntityHitboxDebugRenderer) { deja = true; break; }
                    }
                    if (!deja) {
                        evergreen$notre = new EntityHitboxDebugRenderer(MinecraftClient.getInstance());
                        renderers.add(evergreen$notre);
                    }
                }
            } else if (evergreen$notre != null) {
                renderers.remove(evergreen$notre);
                evergreen$notre = null;
            }
        } catch (Throwable ignore) {
        }
    }
}
