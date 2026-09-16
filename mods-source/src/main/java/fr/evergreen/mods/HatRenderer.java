package fr.evergreen.mods;

import com.mojang.blaze3d.platform.GlStateManager;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.render.entity.model.EntityModel;
import net.minecraft.client.render.model.ModelPart;
import net.minecraft.entity.LivingEntity;
import net.minecraft.entity.player.PlayerEntity;
import net.minecraft.util.Identifier;

/**
 * Chapeau pose sur la tete du joueur.
 *
 * ------------------------------------------------------------------------
 * Pourquoi l'emplacement « chapeau » ne se voyait pas en jeu
 * ------------------------------------------------------------------------
 *
 * Il n'etait pas absent par oubli : il ne figurait pas dans
 * `RENDERABLE_SLOTS`, et la boutique le disait honnetement — « pas encore
 * actif ». Neuf des treize categories avaient deja leur rendu (cape, ailes,
 * aura, trainee, empreintes, elimination, viseur, aureole, compagnon) ;
 * celle-ci, non.
 *
 * ------------------------------------------------------------------------
 * Suivre la TETE, et non le corps
 * ------------------------------------------------------------------------
 *
 * `renderFeatures` dessine dans le repere du MODELE, pose au cou : c'est la
 * qu'on herite de la position et de l'eclairage du joueur, et c'est ce qui
 * permet aux ailes de ne rien recalculer. Mais un chapeau qui resterait
 * dans ce repere ne tournerait pas avec la tete — on le verrait glisser des
 * qu'on regarde de cote.
 *
 * On applique donc les deux angles que le jeu passe deja a `renderFeatures`,
 * dans l'ordre exact ou `ModelPart` les applique lui-meme a la tete :
 *
 *     rotate(headYaw,   0, 1, 0)
 *     rotate(headPitch, 1, 0, 0)
 *
 * Ce n'est pas une convention choisie : c'est celle de `ModelBiped`, ou
 * `bipedHead.rotateAngleY` recoit le lacet et `rotateAngleX` le tangage, et
 * ou `ModelRenderer.render` les applique dans cet ordre. S'en ecarter ferait
 * tourner le chapeau autour du mauvais axe.
 *
 * ------------------------------------------------------------------------
 * Geometrie
 * ------------------------------------------------------------------------
 *
 * Deux boites, aux dimensions du patron genere par
 * tools/make-hat-textures.py :
 *
 *     calotte  9 x 6 x 9,  patron a (0, 0)
 *     bord    13 x 1 x 13, patron a (0, 16)
 *
 * En espace de modele, la tete occupe y de -8 a 0 — l'axe y descend. La
 * calotte se pose donc de -14 a -8, juste au-dessus du crane, et le bord a
 * sa base. L'echelle est celle du jeu (un seizieme de bloc par unite) : le
 * chapeau fait ainsi exactement la largeur qu'il annonce.
 */
public final class HatRenderer {

    /** Echelle standard des modeles Minecraft : un seizieme de bloc. */
    private static final float ECHELLE = 0.0625f;

    /** Constantes OpenGL, citees plutot qu'importees de LWJGL. */
    private static final int SRC_ALPHA = 770;
    private static final int ONE_MINUS_SRC_ALPHA = 771;
    private static final int GREATER = 516;

    private static ModelPart calotte = null;
    private static ModelPart bord = null;

    private HatRenderer() {
    }

    /**
     * Construit les deux boites, une seule fois.
     *
     * Les reconstruire a chaque image allouerait soixante fois par seconde
     * une geometrie qui ne change jamais.
     */
    private static void construire() {
        if (calotte != null) return;

        EntityModel porteur = new EntityModel() { };
        porteur.textureWidth = 64;
        porteur.textureHeight = 64;

        calotte = new ModelPart(porteur, 0, 0);
        calotte.addCuboid(-4.5f, -14.0f, -4.5f, 9, 6, 9);

        bord = new ModelPart(porteur, 0, 16);
        bord.addCuboid(-6.5f, -9.0f, -6.5f, 13, 1, 13);
    }

    /**
     * @param entity      l'entite en cours de rendu
     * @param headYaw     lacet de la tete, en degres, tel que le jeu le passe
     * @param headPitch   tangage de la tete, en degres
     */
    public static void render(LivingEntity entity, float headYaw, float headPitch) {
        try {
            if (!ModManager.isModEnabled("cosmeticfx")) return;

            MinecraftClient client = MinecraftClient.getInstance();
            if (client == null) return;

            /* Deux sources, comme pour la cape et les ailes. Pour soi : le
               fichier que le launcher vient d'ecrire, immediat et sans
               reseau. Pour les autres : ce qu'ils ont annonce sur le canal de
               presence. Une entite qui n'est pas un joueur n'a jamais de
               chapeau. */
            Identifier texture;

            if (entity == client.player) {
                if (!CosmeticState.has("hat")) return;
                texture = HatTexture.get();
            } else {
                if (!(entity instanceof PlayerEntity)) return;
                PlayerEntity autre = (PlayerEntity) entity;
                if (autre.getGameProfile() == null) return;

                String id = EverGreenPresence.wornBy(autre.getGameProfile().getId(), "hat");
                if (id == null) return;
                texture = CosmeticLibrary.texture(id);
            }

            if (texture == null) return;

            construire();
            client.getTextureManager().bindTexture(texture);

            GlStateManager.pushMatrix();

            /* Les patrons sont entierement opaques, mais la fusion reste
               posee : une texture remplacee par le launcher pourrait, elle,
               porter de la transparence, et sans fusion ses trous se
               dessineraient en noir. */
            GlStateManager.enableBlend();
            GlStateManager.blendFunc(SRC_ALPHA, ONE_MINUS_SRC_ALPHA);
            GlStateManager.alphaFunc(GREATER, 0.01f);

            /* Accroupissement.
             *
             * Quand le joueur s'accroupit, le jeu baisse la tete ; nous
             * dessinons le chapeau depuis l'origine de l'entite, donc rien
             * ne le suivait et il restait fige la ou la tete serait DEBOUT —
             * un chapeau flottant vingt centimetres au-dessus du crane,
             * pendant tout un combat accroupi.
             *
             * Le decalage est celui que le jeu applique lui-meme a ses
             * propres couches de tete en 1.8.9 : un cinquieme de bloc, sur
             * un axe Y dont le sens est inverse dans le repere des modeles. */
            boolean accroupi = false;
            try { accroupi = entity.isSneaking(); }
            catch (Throwable ignore) { /* API absente : le chapeau reste droit */ }
            if (accroupi) GlStateManager.translate(0.0f, 0.2f, 0.0f);

            /* L'ordre compte : lacet puis tangage, comme ModelPart l'applique
               a la tete. */
            GlStateManager.rotate(headYaw, 0.0f, 1.0f, 0.0f);
            GlStateManager.rotate(headPitch, 1.0f, 0.0f, 0.0f);

            calotte.render(ECHELLE);
            bord.render(ECHELLE);

            GlStateManager.disableBlend();
            GlStateManager.popMatrix();

        } catch (Throwable t) {
            /* Throwable et non Exception : une API absente leve
               NoClassDefFoundError. Cette methode tourne a chaque image du
               joueur — une erreur qui remonterait interromprait l'affichage
               du personnage.

               Aucun journal : a soixante images par seconde, une seule erreur
               remplirait le fichier de log en quelques secondes. */
        }
    }
}
