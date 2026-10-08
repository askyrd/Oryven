package fr.evergreen.mods;

import net.minecraft.client.model.Dilation;
import net.minecraft.client.model.ModelData;
import net.minecraft.client.model.ModelPart;
import net.minecraft.client.model.ModelPartBuilder;
import net.minecraft.client.model.ModelTransform;
import net.minecraft.client.model.TexturedModelData;
import net.minecraft.client.render.RenderLayers;
import net.minecraft.client.render.entity.feature.FeatureRenderer;
import net.minecraft.client.render.entity.feature.FeatureRendererContext;
import net.minecraft.client.render.entity.model.PlayerEntityModel;
import net.minecraft.client.render.entity.state.PlayerEntityRenderState;
import net.minecraft.client.util.math.MatrixStack;
import net.minecraft.util.Identifier;
import net.minecraft.util.math.RotationAxis;

/**
 * Chapeau pose sur la tete du joueur.
 *
 * ------------------------------------------------------------------------
 * Deux boites, et pourquoi
 * ------------------------------------------------------------------------
 *
 * Une calotte qui coiffe le crane, et un bord plus large en dessous. C'est
 * le minimum pour qu'un chapeau se lise comme un chapeau : une seule boite
 * donne un bloc pose sur la tete, que l'oeil interprete comme un casque.
 *
 * Les deux lisent le meme patron, a des decalages differents — le launcher
 * n'a donc qu'une image a fournir par style.
 *
 * ------------------------------------------------------------------------
 * Le suivi de la tete, et l'accroupissement
 * ------------------------------------------------------------------------
 *
 * Le chapeau doit tourner AVEC la tete, pas avec le corps : un joueur qui
 * regarde en l'air sans que son chapeau suive a l'air d'en porter un
 * flottant. L'etat de rendu porte `relativeHeadYaw` et `pitch`, exactement
 * ce qu'il faut.
 *
 * Et quand le joueur s'accroupit, le jeu baisse la tete. C'est le meme
 * defaut qui avait ete trouve du cote 1.8.9 : sans ce suivi, le chapeau
 * reste fige la ou la tete serait DEBOUT — vingt centimetres au-dessus du
 * crane, pendant tout un combat accroupi.
 */
public class HatFeature
        extends FeatureRenderer<PlayerEntityRenderState, PlayerEntityModel> {

    private static final float ECHELLE = 0.0625f;
    private static final int TEX_L = 64;
    private static final int TEX_H = 32;

    private final ModelPart calotte;
    private final ModelPart bord;

    private static final CosmeticTexture TEXTURE =
        new CosmeticTexture("hats", "textures/hat.png");

    /**
     * Oublie la texture du chapeau.
     *
     * Elle est memorisee au premier acces et le champ est PRIVE : sans ce
     * passage, changer de chapeau depuis le launcher pendant la partie
     * n'avait aucun effet, et rien hors de cette classe ne pouvait y
     * remedier. Voir {@link Cosmetiques}, qui est le seul appelant.
     */
    public static void invalidate() {
        TEXTURE.invalidate();
    }

    public HatFeature(FeatureRendererContext<PlayerEntityRenderState, PlayerEntityModel> ctx) {
        super(ctx);
        ModelPart racine = construire().createModel();
        this.calotte = racine.getChild("calotte");
        this.bord = racine.getChild("bord");
    }

    /**
     * Calotte 9x6x9 au patron (0,0), bord 13x1x13 au patron (0,16).
     *
     * Legerement plus large que la tete (8x8x8) : posee a la taille exacte,
     * elle se battrait avec les pixels du crane et clignoterait selon
     * l'angle de vue — ce que les moteurs 3D appellent du z-fighting, et que
     * le joueur lit comme un defaut d'affichage.
     */
    private static TexturedModelData construire() {
        ModelData data = new ModelData();

        data.getRoot().addChild("calotte",
            ModelPartBuilder.create().uv(0, 0)
                .cuboid(-4.5f, -10.5f, -4.5f, 9.0f, 6.0f, 9.0f, Dilation.NONE),
            ModelTransform.NONE);

        data.getRoot().addChild("bord",
            ModelPartBuilder.create().uv(0, 16)
                .cuboid(-6.5f, -4.8f, -6.5f, 13.0f, 1.0f, 13.0f, Dilation.NONE),
            ModelTransform.NONE);

        return TexturedModelData.of(data, TEX_L, TEX_H);
    }

    @Override
    public void render(MatrixStack matrices,
                       net.minecraft.client.render.command.OrderedRenderCommandQueue queue,
                       int light, PlayerEntityRenderState etat,
                       float limbAngle, float limbDistance) {
        try {
            if (!ModManager.isModEnabled("cosmeticfx")) return;
            if (etat.invisibleToPlayer) return;

            Identifier texture = texturePour(etat);
            if (texture == null) return;

            matrices.push();

            /* Le decalage que le jeu applique lui-meme a ses couches de tete
               quand le joueur s'accroupit. */
            if (etat.isInSneakingPose) {
                matrices.translate(0.0f, 0.2f, 0.0f);
            }

            /* Lacet puis tangage, dans cet ordre : c'est celui que le modele
               applique a la tete, et l'inverser ferait pencher le chapeau de
               travers des que le joueur regarde sur le cote. */
            matrices.multiply(RotationAxis.POSITIVE_Y.rotationDegrees(etat.relativeHeadYaw));
            matrices.multiply(RotationAxis.POSITIVE_X.rotationDegrees(etat.pitch));

            matrices.scale(ECHELLE, ECHELLE, ECHELLE);

            /* `getEntityCutoutNoCull` : les patrons de chapeau sont opaques,
               mais une texture remplacee par le launcher peut porter de la
               transparence — et sans elimination de faces, un bord vu par en
               dessous reste visible. */
            var couche = RenderLayers.entityCutoutNoCull(texture);
            int overlay = net.minecraft.client.render.OverlayTexture.DEFAULT_UV;

            queue.submitModelPart(calotte, matrices, couche, light, overlay, null);
            queue.submitModelPart(bord, matrices, couche, light, overlay, null);

            matrices.pop();

        } catch (Throwable t) {
            /* Throwable et non Exception : une API absente leve
               NoClassDefFoundError. Cette methode tourne a chaque image et
               pour chaque joueur visible. */
        }
    }

    /** La NOTRE pour soi-meme, celle du catalogue pour les autres. */
    private Identifier texturePour(PlayerEntityRenderState etat) {
        java.util.UUID moi = null;
        net.minecraft.client.MinecraftClient client =
            net.minecraft.client.MinecraftClient.getInstance();
        if (client != null && client.player != null) {
            moi = client.player.getUuid();
        }

        java.util.UUID lui = (etat instanceof PorteurUuid p) ? p.evergreen$uuid() : null;

        if (moi != null && moi.equals(lui)) {
            return CosmeticState.has("hat") ? TEXTURE.get() : null;
        }

        if (lui == null) return null;
        String id = EverGreenPresence.wornBy(lui, "hat");

        /* La texture de SA piece, pas de la notre.
         *
         * Cette ligne rendait `TEXTURE.get()` — « hats/active.png », c'est-a-dire
         * la piece du joueur LOCAL. Tout autre joueur equipe portait donc la
         * notre : pas « rien », mais FAUX, ce qui est pire. Deux joueurs aux
         * pieces differentes paraissaient habilles pareil, et l'on ne pouvait
         * pas s'en apercevoir en jouant seul.
         *
         * `dePiece` passe par le catalogue : un identifiant inconnu ne donne
         * rien, et rien n'est jamais construit a partir de ce qui arrive du
         * reseau. */
        return CosmeticTexture.dePiece(id);
    }
}
