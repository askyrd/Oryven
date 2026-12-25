package fr.evergreen.mods.mixin;

import fr.evergreen.mods.ModManager;
import fr.evergreen.mods.mods.WaypointsMod;
import fr.evergreen.mods.mods.ZoomMod;
import net.minecraft.client.render.Camera;
import net.minecraft.client.render.GameRenderer;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/**
 * Applique le zoom en modifiant le champ de vision.
 *
 * C'est la seule facon correcte de zoomer : diviser l'angle de vue produit un
 * vrai grossissement optique, avec une profondeur et une visee coherentes.
 * Agrandir l'image apres coup donnerait une bouillie de pixels.
 *
 * L'ancienne version de ce fichier appelait trois methodes vides a chaque
 * image et ne zoomait pas. Elle appelait aussi applyMotionBlur(), methode qui
 * n'existe plus : la compilation echouait la.
 */
@Mixin(GameRenderer.class)
public class GameRendererMixin {

    /* Le champ FINAL de l'image du monde, zoom compris : les marques des
       reperes se placent avec lui. TAIL passe apres le zoom (RETURN). */
    @Inject(method = "getFov", at = @At("TAIL"), require = 0)
    private void evergreen$champ(Camera camera, float tickDelta, boolean changing,
                                 CallbackInfoReturnable<Float> cir) {
        if (changing) WaypointsMod.champ = cir.getReturnValue();
    }

    /**
     * getFov renvoie un double en 1.21.1.
     *
     * Le type de CallbackInfoReturnable doit correspondre exactement au type
     * de retour de la methode ciblee, sinon Mixin refuse l'injection au
     * chargement du jeu — et aucune compilation ne le signale, puisque
     * javac ne relie jamais un @Inject a sa cible.
     *
     * Attention en changeant de version : getFov est passe a float en 1.21.4.
     * Ce mixin est ecrit pour 1.21.1.
     */
    /* Float, pas Double.
     *
     * L'avertissement etait ecrit quelques lignes plus haut — « getFov est
     * passe a float en 1.21.4, ce mixin est ecrit pour 1.21.1 » — et il a
     * survecu au portage sans etre suivi. Un CallbackInfoReturnable<Double>
     * sur une methode qui rend un float ne se voit pas a la compilation : le
     * type generique est efface, et javac ne relie jamais un @Inject a sa
     * cible. Mixin, lui, compare les descripteurs au CHARGEMENT et refuse
     * l'injection — le jeu s'arrete au demarrage.
     *
     * Le calcul reste en double : diviser un champ de vision par un facteur
     * de zoom en simple precision introduit un tremblement visible quand on
     * vise de loin. Seule la valeur RENDUE redevient un float. */
    @Inject(method = "getFov", at = @At("RETURN"), cancellable = true)
    private void evergreen$zoom(Camera camera, float tickDelta, boolean changing,
                                CallbackInfoReturnable<Float> cir) {
        if (!ModManager.isModEnabled("zoom")) return;

        /* La MAIN se dessine avec changing = false : elle ne doit pas etre
           grossie — un telescope ne grossit pas la main qui le tient. */
        if (!changing) return;

        /* Sur le facteur LISSE, et pas seulement touche tenue : sinon la
           sortie du zoom sautait d'un coup a la vue normale, quoi que dise
           la transition douce. */
        ZoomMod zoom = ZoomMod.instance;
        if (zoom == null) return;
        final double facteur = zoom.getFactor(tickDelta);
        if (facteur == 1.0) return;

        double fov = cir.getReturnValue();
        cir.setReturnValue((float) (fov / facteur));
    }
}
