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

    /* ------------------------------------------------------------------ */
    /* L'epaisseur                                                          */
    /* ------------------------------------------------------------------ */
    /*
     * Une aile etait UN quad de profondeur nulle. De face elle paraissait
     * correcte ; de profil elle disparaissait, et le joueur voyait deux
     * traits. Le commentaire du rendu l'avouait a demi-mot : « deux plans
     * qui pivotent sur un seul axe restent deux plans ».
     *
     * Pourquoi pas simplement une boite de profondeur 1 : le depliage Box UV
     * d'une boite (32, 32, 1) occupe 2*(1+32) = 66 pixels de large, et la
     * texture des ailes fait 64. Les seize PNG deviendraient invalides, et
     * il faudrait tous les redessiner pour une epaisseur de un pixel.
     *
     * On empile donc la MEME face plusieurs fois, legerement decalee en
     * profondeur et pivotee d'un cran a chaque couche. Le depliage ne change
     * pas, les textures restent intactes, et l'aile gagne a la fois une
     * epaisseur reelle et un galbe — une aile plate qui se courbe se lit
     * bien mieux qu'une aile plate tout court.
     *
     * Les textures ne portent AUCUN pixel semi-transparent (verifie sur les
     * seize : 11 928 pixels, tous a 0 ou 255). Superposer des couches ne
     * change donc aucune couleur ; sans cela, chaque couche aurait assombri
     * les bords adoucis.
     */
    private static final int COUCHES = 3;

    /** Ecart entre deux couches, en unites de modele. */
    private static final float EPAISSEUR = 1.5f;

    /** Degres de galbe ajoutes a chaque couche, autour de l'attache. */
    private static final float GALBE = 3.5f;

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

            /* Le battement suit le JOUEUR, pas seulement l'horloge.
             *
             * Une paire d'ailes qui bat au meme rythme, assis ou en pleine
             * chute, ne se lit pas comme une paire d'ailes : elle se lit
             * comme une image collee dans le dos. Ce qui fait la difference
             * n'est pas la finesse du modele, c'est que le mouvement ait un
             * RAPPORT avec ce qu'on est en train de faire.
             *
             * Deux entrees, l'une et l'autre deja portees par l'entite en
             * 1.8.9 : la vitesse horizontale, et le fait d'avoir quitte le
             * sol. On les lit en defensif — une entite en cours de
             * disparition peut rendre n'importe quoi, et ce code tourne a
             * soixante images par seconde. */
            float vitesse = 0.0f;
            boolean enVol = false;
            try {
                double vx = entity.velocityX;
                double vz = entity.velocityZ;
                double v = Math.sqrt(vx * vx + vz * vz);
                if (v == v && !Double.isInfinite(v)) {        // ecarte NaN
                    vitesse = (float) Math.min(v, 0.6) / 0.6f;
                }
                enVol = !entity.onGround;
            } catch (Throwable ignore) {
                /* Champs absents sur une version qu'on ne connait pas : on
                   retombe sur le battement au repos, qui reste correct. */
            }

            /* L'effort : nul a l'arret, plein en course, et majore en l'air.
               Le vol compte plus que la course — c'est le moment ou des
               ailes immobiles choquent le plus. */
            float effort = Math.min(1.0f, vitesse + (enVol ? 0.55f : 0.0f));

            /* Le rythme s'accelere avec l'effort, l'amplitude s'ouvre. Au
               repos on garde l'ancien mouvement, lent et discret. */
            float cadence = 0.06f + 0.13f * effort;
            float phase = ageEnTicks * cadence;

            /* Une harmonique en plus : un sinus pur bat comme un metronome.
               La seconde, trois fois plus rapide et huit fois plus faible,
               suffit a casser la regularite sans devenir du bruit. */
            float onde = (float) (Math.sin(phase) + 0.12 * Math.sin(phase * 3.0));

            float ouverture = 18.0f + 10.0f * effort;         // ecart au repos
            float ampleur   = 12.0f + 16.0f * effort;         // course du battement
            float battement = ouverture + ampleur * onde;

            /* Les ailes se relevent legerement quand elles s'ouvrent, au lieu
               de balayer un plan. C'est ce qui leur donne un volume : deux
               plans qui pivotent sur un seul axe restent deux plans. */
            float releve = -6.0f * onde * (0.4f + 0.6f * effort);

            GlStateManager.pushMatrix();

            /* Et le corps monte d'un cheveu au sommet du battement. Le
               deplacement est minuscule — deux centimetres de bloc — mais
               c'est lui qui relie les ailes au personnage plutot que de les
               laisser flotter devant. */
            GlStateManager.translate(0.0f, -0.02f * onde * effort, 0.0f);

            // La texture est trouee : sans fusion, les zones transparentes
            // se dessineraient en noir.
            GlStateManager.enableBlend();
            GlStateManager.blendFunc(SRC_ALPHA, ONE_MINUS_SRC_ALPHA);
            GlStateManager.alphaFunc(GREATER, 0.01f);

            // Une aile est plate : sans cela, on ne la verrait que d'un cote.
            GlStateManager.disableCull();

            // Legerement en arriere du torse, pour ne pas le traverser.
            GlStateManager.translate(0.0f, 0.0f, 0.14f);

            /* L'ordre des rotations compte : le releve s'applique APRES
               l'ouverture, donc dans le repere de l'aile deja ecartee. Pose
               avant, il ferait pivoter les deux ailes ensemble comme un
               seul bloc au lieu de les faire monter chacune sur son axe. */
            empiler(aileDroite, battement, releve, +1.0f);
            empiler(aileGauche, -battement, releve, -1.0f);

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

    /**
     * Dessine une aile en plusieurs couches, pour lui donner une epaisseur.
     *
     * Chaque couche recule d'un cran et pivote d'un cran de plus autour de
     * l'ATTACHE — l'origine du modele, qui est le bord colle au dos pour les
     * deux ailes. Pivoter autour du centre les ferait traverser le torse
     * d'un cote en s'en ecartant de l'autre.
     *
     * @param aile      la partie a dessiner
     * @param battement l'ouverture deja calculee, signee selon le cote
     * @param releve    le relevement, identique des deux cotes
     * @param sens      +1 a droite, -1 a gauche : le galbe doit s'ouvrir
     *                  vers l'exterieur des deux cotes, pas vers la droite
     *                  des deux cotes
     */
    private static void empiler(ModelPart aile, float battement, float releve, float sens) {
        for (int c = 0; c < COUCHES; c++) {
            GlStateManager.pushMatrix();

            /* L'ordre des rotations compte : le releve s'applique APRES
               l'ouverture, donc dans le repere de l'aile deja ecartee. Pose
               avant, il ferait pivoter les deux ailes ensemble comme un seul
               bloc au lieu de les faire monter chacune sur son axe. */
            GlStateManager.rotate(battement, 0.0f, 1.0f, 0.0f);
            GlStateManager.rotate(releve, 1.0f, 0.0f, 0.0f);

            /* La couche recule, puis se courbe. L'echelle convertit les
               unites de modele en unites du monde — sans elle, une epaisseur
               de 1,5 deviendrait un bloc et demi. */
            GlStateManager.translate(0.0f, 0.0f, c * EPAISSEUR * ECHELLE);
            GlStateManager.rotate(sens * c * GALBE, 0.0f, 1.0f, 0.0f);

            aile.render(ECHELLE);
            GlStateManager.popMatrix();
        }
    }
}
