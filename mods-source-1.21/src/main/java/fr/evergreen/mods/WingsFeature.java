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

/**
 * Ailes dessinees dans le dos du joueur.
 *
 * ------------------------------------------------------------------------
 * Ce qui a change depuis la 1.8.9
 * ------------------------------------------------------------------------
 *
 * Le dessin, entierement. La 1.8.9 empilait des matrices globales par
 * GlStateManager et appelait `ModelPart.render(echelle)` ; la 1.21 construit
 * les modeles par `ModelData`/`TexturedModelData` et les dessine dans une
 * `MatrixStack` avec un `VertexConsumer` issu d'un `RenderLayer`.
 *
 * L'INTENTION, elle, est identique — et c'est elle qui compte. Les commentaires
 * de la version 1.8.9 valent toujours : deux plans mirroir dans le dos, un
 * battement qui suit le joueur plutot que l'horloge, un releve qui leur donne
 * du volume.
 *
 * ------------------------------------------------------------------------
 * Ce que l'etat de rendu offre, et ce qu'il n'offre pas
 * ------------------------------------------------------------------------
 *
 * La vitesse du joueur n'y figure pas : la 1.21 ne transmet aux couches de
 * rendu qu'un instantane, sans velocite. On se rabat sur
 * `limbSwingAmplitude`, l'amplitude du balancement des membres — qui vaut
 * zero a l'arret et croit avec la course. C'est une mesure DIFFERENTE de la
 * vitesse, mais elle repond a la meme question : ce joueur se deplace-t-il ?
 *
 * Elle a meme un avantage : elle suit la demarche reelle, donc un joueur
 * ralenti par de la neige poudreuse bat des ailes plus lentement, ce que la
 * velocite seule n'aurait pas donne.
 */
public class WingsFeature
        extends FeatureRenderer<PlayerEntityRenderState, PlayerEntityModel> {

    /** Le jeu dessine les modeles a un seizieme de bloc par unite. */
    private static final float ECHELLE = 0.0625f;

    /* ------------------------------------------------------------------ */
    /* L'epaisseur                                                          */
    /* ------------------------------------------------------------------ */
    /*
     * Une aile etait UN quad de profondeur nulle — `cuboid(…, 10, 16, 0.0f)`
     * — comme en 1.8.9. De face elle paraissait correcte ; de profil elle
     * disparaissait.
     *
     * Pourquoi pas une boite de profondeur 1 : le depliage Box UV d'une
     * boite (10, 16, 1) occupe 2*(1+10) = 22 pixels de large contre 20 pour
     * un quad plat, et les deux ailes se partagent une texture de 64 dont
     * chaque moitie est deja dessinee pour un quad. Les seize PNG
     * deviendraient invalides.
     *
     * On empile donc la MEME face plusieurs fois, decalee en profondeur et
     * pivotee d'un cran a chaque couche. Memes valeurs qu'en 1.8.9 — c'est
     * la meme aile, et `tests/ailes-deux-arbres.test.js` le verifie.
     */
    private static final int COUCHES = 3;

    /** Ecart entre deux couches, en pixels de modele. */
    private static final float EPAISSEUR = 1.5f;

    /** Degres de galbe ajoutes a chaque couche, autour de l'attache. */
    private static final float GALBE = 3.5f;

    /** Patron 64x32 : moitie gauche pour une aile, moitie droite pour l'autre. */
    private static final int TEX_L = 64;
    private static final int TEX_H = 32;

    private final ModelPart aileDroite;
    private final ModelPart aileGauche;

    /** La texture posee par le launcher, chargee une fois. */
    private static final CosmeticTexture TEXTURE =
        new CosmeticTexture("wings", "textures/wings.png");

    /**
     * Oublie la texture des ailes.
     *
     * « Chargee une fois » disait le commentaire ci-dessus, et c'etait exact
     * au point d'etre un defaut : une fois pour toute la partie, champ prive,
     * aucun moyen de la relire. Voir {@link Cosmetiques}, seul appelant.
     */
    public static void invalidate() {
        TEXTURE.invalidate();
    }

    public WingsFeature(FeatureRendererContext<PlayerEntityRenderState, PlayerEntityModel> ctx) {
        super(ctx);

        ModelPart racine = construire().createModel();
        this.aileDroite = racine.getChild("droite");
        this.aileGauche = racine.getChild("gauche");
    }

    /**
     * Deux plans, l'un l'image de l'autre.
     *
     * Une aile est PLATE : une boite d'epaisseur nulle, dessinee des deux
     * cotes (le rendu desactive l'elimination des faces arriere via le
     * RenderLayer choisi plus bas). Lui donner une epaisseur la ferait
     * paraitre taillee dans une planche.
     */
    private static TexturedModelData construire() {
        ModelData data = new ModelData();

        /* Pivot a la hauteur des omoplates, legerement en arriere du torse :
           pose a l'origine, l'aile traverserait le corps a chaque battement. */
        data.getRoot().addChild("droite",
            ModelPartBuilder.create().uv(0, 0)
                .cuboid(0.0f, 0.0f, 0.0f, 10.0f, 16.0f, 0.0f, Dilation.NONE),
            ModelTransform.of(0.0f, 0.0f, 2.0f, 0.0f, 0.0f, 0.0f));

        /* La seconde aile lit l'autre moitie du patron : sans ce decalage,
           les deux porteraient exactement le meme dessin, et la symetrie
           voulue par l'illustrateur disparaitrait. */
        data.getRoot().addChild("gauche",
            ModelPartBuilder.create().uv(32, 0)
                .cuboid(-10.0f, 0.0f, 0.0f, 10.0f, 16.0f, 0.0f, Dilation.NONE),
            ModelTransform.of(0.0f, 0.0f, 2.0f, 0.0f, 0.0f, 0.0f));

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

            /* L'effort : nul a l'arret, plein en course. `limbSwingAmplitude`
               vaut zero immobile et croit avec la demarche — voir l'en-tete
               pour pourquoi ce n'est pas la velocite. */
            float effort = Math.min(1.0f, Math.max(0.0f, etat.limbSwingAmplitude) * 1.4f);

            /* Le rythme s'accelere avec l'effort, l'amplitude s'ouvre. Au
               repos on garde un mouvement lent et discret : des ailes
               parfaitement immobiles se lisent comme une image collee. */
            float cadence = 0.06f + 0.13f * effort;
            float phase = etat.age * cadence;

            /* Une harmonique en plus : un sinus pur bat comme un metronome. */
            float onde = (float) (Math.sin(phase) + 0.12 * Math.sin(phase * 3.0));

            float ouverture = 18.0f + 10.0f * effort;
            float ampleur = 12.0f + 16.0f * effort;
            float battement = (float) Math.toRadians(ouverture + ampleur * onde);
            float releve = (float) Math.toRadians(-6.0 * onde * (0.4 + 0.6 * effort));

            matrices.push();

            /* Accroupi, le torse bascule : sans ce suivi, les ailes
               resteraient droites dans le dos d'un joueur penche. */
            if (etat.isInSneakingPose) {
                matrices.translate(0.0f, 0.2f, 0.0f);
                matrices.multiply(
                    net.minecraft.util.math.RotationAxis.POSITIVE_X.rotation(0.5f));
            }

            /* Un cheveu de hauteur au sommet du battement : c'est ce qui
               relie les ailes au personnage plutot que de les laisser
               flotter devant. */
            matrices.translate(0.0f, -0.02f * onde * effort, 0.25f);

            /* Les angles vont dans la MATRICE, jamais dans les ModelPart.
             *
             * La file de commandes copie la matrice au moment de l'envoi,
             * mais ne lit le yaw et le pitch de la partie qu'au moment ou
             * elle se VIDE — apres tous les joueurs. Poses sur les parties
             * (partagees), ils valaient donc pour tout le monde ce qu'avait
             * laisse le dernier joueur dessine : ailes plates, et le meme
             * battement pour tous. Les parties restent a zero. */
            aileDroite.yaw = 0.0f;
            aileDroite.pitch = 0.0f;
            aileGauche.yaw = 0.0f;
            aileGauche.pitch = 0.0f;

            /* Le dessin passe par une FILE DE COMMANDES, pas par un
               VertexConsumer obtenu a la volee : en 1.21.11 le rendu
               d'entite est differe et trie, et ecrire directement dans un
               tampon court-circuiterait ce tri — les ailes se dessineraient
               par-dessus des choses qui sont devant elles.

               `getEntityTranslucent` et non `getEntityCutout` : nos textures
               d'ailes ont des bords en degrade, qu'un seuil binaire
               transformerait en dentelure. */
            var couche = RenderLayers.entityTranslucent(texture);
            int overlay = net.minecraft.client.render.OverlayTexture.DEFAULT_UV;

            /* Les couches, pour l'epaisseur. Chacune recule d'un cran et se
               courbe d'un cran de plus autour de l'ATTACHE — c'est le pivot
               du ModelPart, deja place au bord colle au dos. Pivoter autour
               du centre ferait traverser le torse d'un cote pendant que
               l'aile s'en ecarte de l'autre. */
            for (int c = 0; c < COUCHES; c++) {
                float galbe = (float) Math.toRadians(c * GALBE);
                matrices.push();
                matrices.translate(0.0f, 0.0f, c * EPAISSEUR * ECHELLE);

                /* Le galbe s'ouvre vers l'exterieur des deux cotes. */
                float yawDroite = battement + galbe;
                float yawGauche = -battement - galbe;

                matrices.push();
                orienter(matrices, aileDroite, yawDroite, releve);
                queue.submitModelPart(aileDroite, matrices, couche, light, overlay, null);
                matrices.pop();

                matrices.push();
                orienter(matrices, aileGauche, yawGauche, releve);
                queue.submitModelPart(aileGauche, matrices, couche, light, overlay, null);
                matrices.pop();

                matrices.pop();
            }

            matrices.pop();

        } catch (Throwable t) {
            /* Throwable et non Exception : une API absente leve
               NoClassDefFoundError. Cette methode tourne a chaque image et
               pour chaque joueur visible — une erreur qui remonterait
               interromprait l'affichage du personnage entier. */
        }
    }

    /**
     * Fait pivoter la matrice autour de l'ATTACHE de la partie, comme le
     * ferait ModelPart.rotate avec ce yaw et ce pitch.
     *
     * La partie appliquera ensuite sa propre translation vers l'attache,
     * angles nuls : on la retire ici pour ne pas la compter deux fois.
     */
    private static void orienter(MatrixStack matrices, ModelPart partie, float yaw, float pitch) {
        final float px = partie.originX / 16.0f;
        final float py = partie.originY / 16.0f;
        final float pz = partie.originZ / 16.0f;
        matrices.translate(px, py, pz);
        matrices.multiply(new org.joml.Quaternionf().rotationZYX(0.0f, yaw, pitch));
        matrices.translate(-px, -py, -pz);
    }

    /**
     * La texture a poser : la NOTRE pour soi-meme, celle du catalogue pour
     * les autres.
     *
     * Pour soi, le fichier que le launcher vient d'ecrire : c'est immediat et
     * sans reseau. Pour les autres, le canal de presence ne transmet que des
     * identifiants, valides contre le catalogue avant tout usage — un
     * identifiant inconnu ne donne rien, jamais un chemin construit.
     */
    private Identifier texturePour(PlayerEntityRenderState etat) {
        java.util.UUID moi = null;
        net.minecraft.client.MinecraftClient client =
            net.minecraft.client.MinecraftClient.getInstance();
        if (client != null && client.player != null) {
            moi = client.player.getUuid();
        }

        java.util.UUID lui = (etat instanceof PorteurUuid p) ? p.evergreen$uuid() : null;

        if (moi != null && moi.equals(lui)) {
            return CosmeticState.has("back") ? TEXTURE.get() : null;
        }

        if (lui == null) return null;
        String id = EverGreenPresence.wornBy(lui, "back");

        /* La texture de SA piece, pas de la notre.
         *
         * Cette ligne rendait `TEXTURE.get()` — « wings/active.png », c'est-a-dire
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
