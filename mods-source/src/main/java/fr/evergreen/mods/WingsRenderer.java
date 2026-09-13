package fr.evergreen.mods;

import com.mojang.blaze3d.platform.GlStateManager;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.render.entity.model.EntityModel;
import net.minecraft.client.render.model.ModelPart;
import net.minecraft.entity.LivingEntity;
import net.minecraft.entity.player.PlayerEntity;
import net.minecraft.util.Identifier;

/**
 * Ailes modelees, dessinees dans le dos du joueur.
 *
 * ------------------------------------------------------------------------
 * Pourquoi de la geometrie, et non des particules
 * ------------------------------------------------------------------------
 *
 * Une premiere version tracait le contour des ailes en particules. C'etait
 * la seule chose sure a ecrire tant que la surface de rendu 1.8.9 n'avait ete
 * confirmee nulle part : un mixin vise de memoire qui manque sa cible
 * empeche Minecraft de demarrer.
 *
 * Elle l'a ete depuis, en interrogeant le vrai jar mappe que Loom resout sur
 * la CI. Les noms employes ici — ModelPart et ses constructeurs, EntityModel,
 * GlStateManager, le point d'accroche LivingEntityRenderer.renderFeatures —
 * viennent tous de ce releve, pas d'une reconstitution.
 *
 * ------------------------------------------------------------------------
 * Ou le dessin a lieu
 * ------------------------------------------------------------------------
 *
 * `renderFeatures` est appele par le jeu APRES le modele du joueur et AVANT
 * de depiler la matrice : on herite donc de la position, de l'orientation et
 * de l'eclairage deja mis en place pour le corps. C'est ce qui permet de ne
 * rien recalculer — les ailes suivent le joueur parce qu'elles sont dessinees
 * dans son repere, pas parce qu'on l'a reproduit.
 *
 * ------------------------------------------------------------------------
 * Geometrie
 * ------------------------------------------------------------------------
 *
 * Deux quadrilateres plats (profondeur nulle), un par aile, prenant chacun
 * sa moitie de la texture. La transparence de la texture fait la silhouette.
 * L'echelle passe par l'argument de `render()` plutot que par une matrice :
 * ModelPart multiplie tout par ce facteur, ce qui evite d'avoir a corriger
 * ensuite la position.
 */
public final class WingsRenderer {

    /** Cote de la texture, en pixels, pour une aile. */
    private static final int TAILLE = 32;

    /**
     * Facteur d'echelle du modele.
     *
     * Le jeu dessine les modeles a 0,0625 (un seizieme de bloc par unite).
     * En deca, les ailes font 32 x 0,040 = 1,3 bloc d'envergure par cote :
     * visibles sans ecraser le joueur.
     */
    private static final float ECHELLE = 0.040f;

    /** Constantes OpenGL, citees plutot qu'importees de LWJGL. */
    private static final int SRC_ALPHA = 770;
    private static final int ONE_MINUS_SRC_ALPHA = 771;
    private static final int GREATER = 516;

    private static ModelPart aileDroite = null;
    private static ModelPart aileGauche = null;

    private WingsRenderer() {
    }

    /**
     * Construit les deux quadrilateres, une seule fois.
     *
     * Les reconstruire a chaque image allouerait soixante fois par seconde
     * une geometrie qui ne change jamais.
     */
    private static void construire() {
        if (aileDroite != null) return;

        // EntityModel est abstraite, mais aucune de ses methodes ne l'est :
        // une sous-classe anonyme vide suffit. Elle ne sert qu'a porter les
        // deux parties et la taille de texture — c'est ModelPart qui dessine.
        EntityModel porteur = new EntityModel() { };
        porteur.textureWidth = 64;
        porteur.textureHeight = 32;

        // Decalage de texture : moitie droite de l'image pour l'aile droite,
        // moitie gauche pour l'aile gauche. Une boite de profondeur nulle
        // projette sa face avant sur exactement cette zone.
        aileDroite = new ModelPart(porteur, TAILLE, 0);
        aileDroite.addCuboid(0.0f, -8.0f, 0.0f, TAILLE, TAILLE, 0);

        aileGauche = new ModelPart(porteur, 0, 0);
        aileGauche.mirror = true;
        aileGauche.addCuboid(-TAILLE, -8.0f, 0.0f, TAILLE, TAILLE, 0);
    }

    /**
     * @param entity      l'entite en cours de rendu
     * @param ageEnTicks  temps de jeu interpole, pour le battement
     */
    public static void render(LivingEntity entity, float ageEnTicks) {
        try {
            if (!ModManager.isModEnabled("cosmeticfx")) return;

            MinecraftClient client = MinecraftClient.getInstance();
            if (client == null) return;

            /* Deux sources, comme pour la cape. Pour soi : le fichier que le
               launcher vient d'ecrire, immediat et sans reseau. Pour les
               autres : ce qu'ils ont annonce sur le canal de presence. Une
               entite qui n'est pas un joueur — un zombie, un cheval — n'a
               jamais d'ailes. */
            Identifier texture;

            if (entity == client.player) {
                if (!CosmeticState.has("back")) return;
                texture = WingTexture.get();
            } else {
                if (!(entity instanceof PlayerEntity)) return;
                PlayerEntity autre = (PlayerEntity) entity;
                if (autre.getGameProfile() == null) return;

                String id = EverGreenPresence.wornBy(autre.getGameProfile().getId(), "back");
                if (id == null) return;
                texture = CosmeticLibrary.texture(id);
            }

            if (texture == null) return;

            construire();
            client.getTextureManager().bindTexture(texture);

            // Battement lent. Les ailes s'ouvrent et se referment d'une
            // quinzaine de degres : au-dela, elles traversent le corps.
            float battement = 18.0f + 12.0f * (float) Math.sin(ageEnTicks * 0.06f);

            GlStateManager.pushMatrix();

            // La texture est trouee : sans fusion, les zones transparentes
            // se dessineraient en noir.
            GlStateManager.enableBlend();
            GlStateManager.blendFunc(SRC_ALPHA, ONE_MINUS_SRC_ALPHA);
            GlStateManager.alphaFunc(GREATER, 0.01f);

            // Une aile est plate : sans cela, on ne la verrait que d'un cote.
            GlStateManager.disableCull();

            // Legerement en arriere du torse, pour ne pas le traverser.
            GlStateManager.translate(0.0f, 0.0f, 0.14f);

            GlStateManager.pushMatrix();
            GlStateManager.rotate(battement, 0.0f, 1.0f, 0.0f);
            aileDroite.render(ECHELLE);
            GlStateManager.popMatrix();

            GlStateManager.pushMatrix();
            GlStateManager.rotate(-battement, 0.0f, 1.0f, 0.0f);
            aileGauche.render(ECHELLE);
            GlStateManager.popMatrix();

            GlStateManager.enableCull();
            GlStateManager.disableBlend();
            GlStateManager.popMatrix();

        } catch (Throwable t) {
            // Throwable et non Exception : une API absente leve
            // NoClassDefFoundError. Cette methode tourne a chaque image du
            // joueur — une erreur qui remonterait interromprait l'affichage
            // du personnage.
            //
            // Aucun journal : a soixante images par seconde, une seule erreur
            // remplirait le fichier de log en quelques secondes.
        }
    }
}
