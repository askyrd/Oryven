package fr.evergreen.mods;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import net.minecraft.client.MinecraftClient;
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
import net.minecraft.client.texture.NativeImage;
import net.minecraft.client.texture.NativeImageBackedTexture;
import net.minecraft.client.util.math.MatrixStack;
import net.minecraft.util.Identifier;
import net.minecraft.util.math.RotationAxis;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

/**
 * Le compagnon, en volume, dans la 1.21.
 *
 * ========================================================================
 * Ce que cet ecran de code repare
 * ========================================================================
 *
 * Le proprietaire a decrit le defaut en trois mots : « le compagnon, c'est
 * de la fumee ». C'etait exact, et ca l'est reste plus longtemps d'un cote
 * que de l'autre.
 *
 * Les deux arbres emettent une orbite de PARTICULES autour du joueur
 * (CosmeticParticlesMod, emplacement « pet »). L'arbre 1.8.9 a recu en plus
 * un vrai modele — `CompagnonRenderer` — qui lit le fichier que le launcher
 * depose dans `evergreen/pets/<style>.json` et le dessine en volume. Cet
 * arbre-ci ne l'avait pas : les quarante-huit compagnons refondus en animaux
 * reconnaissables y restaient un nuage.
 *
 * Rien ne mesurait cet ecart. `menus-deux-arbres` compare les ECRANS, pas
 * les rendus ; le balayage des emplacements voyait « pet » cite des deux
 * cotes et concluait a l'identique. Un cosmetique present des deux cotes
 * mais rendu differemment est precisement ce qu'une comparaison de noms ne
 * peut pas voir.
 *
 * ========================================================================
 * Ce qui change par rapport a la 1.8.9, et ce qui ne change pas
 * ========================================================================
 *
 * Le FICHIER lu est le meme, octet pour octet : meme dossier, meme JSON,
 * meme atlas. C'est le launcher qui l'ecrit (`CosmeticInstaller`), et il
 * n'a pas a savoir quelle version du jeu le lira.
 *
 * L'API de rendu, elle, n'a plus rien de commun. La 1.8.9 empile des
 * matrices avec `GlStateManager` et appelle `ModelPart.render(echelle)` ;
 * la 1.21 construit ses modeles par `ModelData`/`TexturedModelData` et les
 * soumet a une file de commandes. Le porter revient donc a reecrire le
 * dessin, pas a le recopier — et c'est pour cela que les deux fichiers ne
 * peuvent pas etre partages comme l'est `FondEverGreen`.
 *
 * ========================================================================
 * Le repere, et le signe qui compte
 * ========================================================================
 *
 * Le JSON pose l'origine de chaque boite AU SOL et monte ; Minecraft
 * descend. Une boite qui va de `oy` a `oy + h` se construit donc a
 * `-(oy + h)`. C'est la meme inversion qu'en 1.8.9, et l'oublier ne donne
 * pas un compagnon de travers : il donne un compagnon a l'envers, enfoui
 * sous ses propres pattes.
 *
 * ========================================================================
 * Ce qui n'a pas pu etre verifie ici
 * ========================================================================
 *
 * La TAILLE et la POSITION a l'ecran. Elles dependent de l'echelle que le
 * pipeline d'entites applique autour d'un `FeatureRenderer`, et aucune suite
 * de tests ne fait tourner de rendu. Les valeurs reprennent celles de la
 * 1.8.9, qui ont ete reglees en jeu ; si le compagnon apparait seize fois
 * trop gros ou trop petit, c'est `ECHELLE` qu'il faut reprendre, et rien
 * d'autre. C'est dit ici plutot que decouvert plus tard.
 */
public final class CompagnonFeature
        extends FeatureRenderer<PlayerEntityRenderState, PlayerEntityModel> {

    /* Les memes constantes qu'en 1.8.9 : elles ont ete reglees en jeu, et
       deux jeux de valeurs pour une meme orbite finiraient par diverger. */
    private static final float RAYON = 0.85f;
    private static final float VITESSE = 0.16f;
    private static final float OSCILLATION = 0.12f;
    private static final float HAUTEUR = 1.25f;
    private static final float ECHELLE = 0.55f;

    /** Un modele par style : le reconstruire a chaque image couterait un
        parsing JSON et un chargement de texture soixante fois par seconde. */
    private static final Map<String, Modele> CACHE = new HashMap<>();

    /** Les styles dont on sait deja qu'ils n'ont pas de modele. Sans cette
        liste, on retenterait la lecture du disque a chaque image. */
    private static final Map<String, Boolean> ABSENTS = new HashMap<>();

    private record Modele(ModelPart racine, Identifier texture) { }

    public CompagnonFeature(FeatureRendererContext<PlayerEntityRenderState, PlayerEntityModel> ctx) {
        super(ctx);
    }

    /**
     * Oublie tout : a appeler quand le launcher a reecrit les fichiers.
     *
     * Reprise dans `Cosmetiques.rafraichir()`, et pas seulement ecrite ici.
     * L'arbre 1.8.9 a vecu des mois avec la meme methode que personne
     * n'appelait : le joueur changeait de compagnon depuis le launcher et
     * gardait l'ancien jusqu'au redemarrage, tandis que sa cape, son chapeau
     * et ses ailes suivaient. Un cosmetique a moitie rafraichi.
     */
    public static synchronized void invalidate() {
        CACHE.clear();
        ABSENTS.clear();
    }

    /* ------------------------------------------------------------------ */
    /* Rendu                                                               */
    /* ------------------------------------------------------------------ */

    @Override
    public void render(MatrixStack matrices,
                       net.minecraft.client.render.command.OrderedRenderCommandQueue queue,
                       int light, PlayerEntityRenderState etat,
                       float limbAngle, float limbDistance) {
        try {
            if (!ModManager.isModEnabled("cosmeticfx")) return;
            if (etat.invisibleToPlayer) return;

            final String style = stylePour(etat);
            if (style == null) return;

            final Modele m = charger(style);
            if (m == null) return;

            /* L'orbite, exactement celle de la 1.8.9 : un tour lent, plus un
               ballant vertical de periode DIFFERENTE. A periodes egales, le
               mouvement se lit comme un manege et non comme une creature. */
            final float angle = etat.age * VITESSE;
            final float x = (float) Math.cos(angle) * RAYON;
            final float z = (float) Math.sin(angle) * RAYON;
            final float y = HAUTEUR + (float) Math.sin(angle * 2.3f) * OSCILLATION;

            final var couche = RenderLayers.entityCutoutNoCull(m.texture());
            final int overlay = net.minecraft.client.render.OverlayTexture.DEFAULT_UV;

            matrices.push();
            /* Y inverse : on est dans le repere de rendu de l'entite, ou le
               haut est negatif. */
            matrices.translate(x, -y, z);
            /* Il regarde dans le sens de sa course, comme une creature qui
               tourne — pas comme un objet traine. */
            matrices.multiply(RotationAxis.POSITIVE_Y.rotationDegrees(
                (float) Math.toDegrees(-angle) + 180.0f));
            matrices.scale(ECHELLE, ECHELLE, ECHELLE);

            queue.submitModelPart(m.racine(), matrices, couche, light, overlay, null);
            matrices.pop();

        } catch (Throwable t) {
            /* Throwable et non Exception : une API absente leve
               NoClassDefFoundError, qui n'est pas une Exception. Cette
               methode tourne a chaque image du rendu d'un joueur — une
               erreur qui remonterait interromprait l'affichage du
               personnage entier.

               Aucun journal : a soixante images par seconde, une seule
               erreur remplirait le fichier en quelques secondes. */
        }
    }

    /* ------------------------------------------------------------------ */
    /* Qui porte quoi                                                      */
    /* ------------------------------------------------------------------ */

    /**
     * Le style porte par le joueur de cet etat de rendu, ou null.
     *
     * Deux sources, comme pour la cape et les ailes. Pour soi : l'etat que
     * le launcher vient d'ecrire. Pour les autres : ce qu'ils ont annonce
     * sur le canal de presence — jamais notre propre piece, qui ferait
     * paraitre tout le monde habille pareil.
     */
    private String stylePour(PlayerEntityRenderState etat) {
        UUID moi = null;
        MinecraftClient client = MinecraftClient.getInstance();
        if (client != null && client.player != null) moi = client.player.getUuid();

        UUID lui = (etat instanceof PorteurUuid p) ? p.evergreen$uuid() : null;

        if (moi != null && moi.equals(lui)) {
            /* `Piece` porte deja le style : le relire depuis l'identifiant
               serait une seconde facon de calculer la meme chose, et c'est
               toujours la seconde qui se trompe. */
            CosmeticState.Piece p = CosmeticState.get("pet");
            /* `Piece` est un record dans cet arbre : l acces passe par la
               methode. En 1.8.9 c est un champ — une difference de langage,
               pas de donnee. */
            return p == null ? null : p.style();
        }

        if (lui == null) return null;
        return styleDe(EverGreenPresence.wornBy(lui, "pet"));
    }

    /** « pets.emerald » donne « emerald ». */
    private static String styleDe(String idArticle) {
        if (idArticle == null) return null;
        int point = idArticle.indexOf('.');
        if (point < 0 || point + 1 >= idArticle.length()) return null;
        String s = idArticle.substring(point + 1);
        /* Un identifiant d'article n'a qu'un point. S'il en porte deux, c'est
           un identifiant de MODELE qu'on nous passe par erreur, et le style
           serait « emerald.renard » : un fichier qui n'existe pas, donc un
           compagnon muet. Mieux vaut refuser franchement. */
        return s.indexOf('.') < 0 ? s : null;
    }

    /* ------------------------------------------------------------------ */
    /* Chargement                                                          */
    /* ------------------------------------------------------------------ */

    private static synchronized Modele charger(String style) {
        Modele deja = CACHE.get(style);
        if (deja != null) return deja;
        if (ABSENTS.containsKey(style)) return null;

        Path base = CosmeticState.baseDir();
        if (base == null) { ABSENTS.put(style, Boolean.TRUE); return null; }

        Path json = base.resolve("pets").resolve(style + ".json");
        Path png = base.resolve("pets").resolve(style + ".png");
        if (!Files.isReadable(json) || !Files.isReadable(png)) {
            /* Cas normal sur un launcher qui n'a pas encore transmis les
               modeles : le compagnon reste la particule. */
            ABSENTS.put(style, Boolean.TRUE);
            return null;
        }

        try {
            String brut = new String(Files.readAllBytes(json), StandardCharsets.UTF_8);
            JsonObject root = JsonParser.parseString(brut).getAsJsonObject();

            int largeur = 64, hauteur = 64;
            if (root.has("atlas") && root.get("atlas").isJsonObject()) {
                JsonObject a = root.getAsJsonObject("atlas");
                if (a.has("largeur")) largeur = a.get("largeur").getAsInt();
                if (a.has("hauteur")) hauteur = a.get("hauteur").getAsInt();
            }

            JsonArray boites = root.getAsJsonArray("boites");
            if (boites == null || boites.isEmpty()) {
                ABSENTS.put(style, Boolean.TRUE);
                return null;
            }

            ModelData data = new ModelData();
            for (int i = 0; i < boites.size(); i++) {
                JsonObject b = boites.get(i).getAsJsonObject();
                JsonArray o = b.getAsJsonArray("origine");
                JsonArray t = b.getAsJsonArray("taille");
                JsonArray uv = b.getAsJsonArray("uv");

                int ox = o.get(0).getAsInt(), oy = o.get(1).getAsInt(), oz = o.get(2).getAsInt();
                int w = t.get(0).getAsInt(), h = t.get(1).getAsInt(), d = t.get(2).getAsInt();

                /* Le signe qui compte : voir l'en-tete. */
                data.getRoot().addChild("b" + i,
                    ModelPartBuilder.create()
                        .uv(uv.get(0).getAsInt(), uv.get(1).getAsInt())
                        .cuboid((float) ox, (float) (-(oy + h)), (float) oz,
                                (float) w, (float) h, (float) d, Dilation.NONE),
                    ModelTransform.of(0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f));
            }

            ModelPart racine = TexturedModelData.of(data, largeur, hauteur).createModel();

            MinecraftClient client = MinecraftClient.getInstance();
            if (client == null || client.getTextureManager() == null) return null;

            Identifier id = Identifier.of("evergreen", "textures/pet_" + style + ".png");
            try (InputStream in = Files.newInputStream(png)) {
                NativeImage image = NativeImage.read(in);
                client.getTextureManager().registerTexture(id,
                    new NativeImageBackedTexture(() -> "evergreen:pet_" + style, image));
            }

            Modele m = new Modele(racine, id);
            CACHE.put(style, m);
            EverGreenModsEntrypoint.LOGGER.info(
                "Compagnon charge : {} — {} boites", style, boites.size());
            return m;

        } catch (Exception e) {
            /* Un modele illisible ne doit pas empecher de jouer, et il ne
               doit pas non plus etre retente a chaque image. */
            ABSENTS.put(style, Boolean.TRUE);
            EverGreenModsEntrypoint.LOGGER.warn(
                "Modele de compagnon illisible ({}) — particule conservee.", style);
            return null;
        }
    }
}
