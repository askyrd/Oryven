package fr.evergreen.mods;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.mojang.blaze3d.platform.GlStateManager;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.render.entity.model.EntityModel;
import net.minecraft.client.render.model.ModelPart;
import net.minecraft.client.texture.NativeImageBackedTexture;
import net.minecraft.entity.LivingEntity;
import net.minecraft.entity.player.PlayerEntity;
import net.minecraft.util.Identifier;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Dessine le compagnon en orbite autour du joueur.
 *
 * ------------------------------------------------------------------------
 * Ce qu'il remplace
 * ------------------------------------------------------------------------
 *
 * Le compagnon etait une PARTICULE en orbite — `CosmeticParticlesMod.emitPet`
 * — alors que la boutique montrait une creature. Deux images pour une meme
 * piece selon l'ecran ou on la regarde, et c'est la boutique qui promettait.
 *
 * ------------------------------------------------------------------------
 * D'ou vient le modele
 * ------------------------------------------------------------------------
 *
 * Du launcher, qui depose sous `evergreen/pets/<style>.json` le modele de la
 * variante qu'il a retenue, et son atlas a cote. Le mod ne connait donc ni
 * les quarante-huit variantes ni la table qui en choisit une par style : une
 * seconde table ici finirait par diverger de celle du launcher, et personne
 * ne saurait laquelle fait foi.
 *
 * ------------------------------------------------------------------------
 * Les deux reperes, et le piege qu'ils tendent
 * ------------------------------------------------------------------------
 *
 * Le JSON decrit les boites avec l'axe Y vers le HAUT, origine au sol —
 * c'est la convention du format, celle que la boutique applique aussi.
 * Minecraft dessine avec l'axe Y vers le BAS.
 *
 * Une boite posee de `oy` a `oy + h` se construit donc en
 * `addCuboid(ox, -(oy + h), oz, w, h, d)`. Oublier ce signe ne fait pas
 * disparaitre la creature : elle apparait a l'envers, sous les pieds du
 * joueur, ce qui se lit comme un defaut de position et non comme un defaut
 * de repere. `tests/compagnon-en-jeu.test.js` compare donc cette
 * construction a celle de l'apercu three.js.
 */
public final class CompagnonRenderer {

    /** Un pixel Minecraft vaut un seizieme de bloc. */
    private static final float PIXEL = 0.0625f;

    /** Le compagnon est plus petit que le joueur : il l'accompagne. */
    private static final float ECHELLE = 0.55f;

    /* Les memes valeurs que l'apercu de la boutique et que l'ancienne
       particule : un compagnon ne doit pas changer d'orbite selon l'ecran. */
    private static final float RAYON = 0.85f;
    private static final float VITESSE = 0.16f;
    private static final float OSCILLATION = 0.12f;
    /* Hauteur d'epaule — la MEME que la particule de `emitPet`.
     *
     * La particule n'a pas ete retiree : elle suit desormais exactement la
     * meme orbite que la creature et lui fait une trainee. Mais seulement si
     * les deux tournent a la meme hauteur ; a 0,9 contre 1,25 on aurait vu
     * une creature et, au-dessus d'elle, une lueur independante — deux
     * compagnons pour une piece. */
    private static final float HAUTEUR = 1.25f;

    /** Un modele construit, garde pour la duree de la partie. */
    private static final class Modele {
        final ModelPart racine;
        final Identifier texture;
        Modele(ModelPart racine, Identifier texture) {
            this.racine = racine;
            this.texture = texture;
        }
    }

    /* Un modele par STYLE. Reconstruire a chaque image couterait un parsing
       JSON et un chargement de texture soixante fois par seconde. */
    private static final Map<String, Modele> CACHE = new HashMap<String, Modele>();

    /* Les styles dont on sait deja qu'ils n'ont pas de modele : sans cette
       liste, on retenterait la lecture du disque a chaque image. */
    private static final Map<String, Boolean> ABSENTS = new HashMap<String, Boolean>();

    private CompagnonRenderer() {
    }

    /** Oublie tout : a appeler quand le launcher a reecrit les fichiers. */
    public static void invalidate() {
        /* Rendre les textures GL avant d'oublier les modeles : loadTexture()
           sur le meme identifiant remplace l'entree sans detruire l'ancienne
           texture, si bien que chaque changement de compagnon en laissait
           une de plus en memoire video. Appelee depuis Cosmetiques, sur le
           fil client, qui est celui du rendu — comme CosmeticTexture. */
        MinecraftClient client = MinecraftClient.getInstance();
        if (client != null && client.getTextureManager() != null) {
            for (Modele m : CACHE.values()) {
                try {
                    client.getTextureManager().close(m.texture);
                } catch (Exception ignored) {
                    // La destruction est un nettoyage, pas une obligation.
                }
            }
        }
        CACHE.clear();
        ABSENTS.clear();
        PNG_PRETS.clear();
        PNG_ECHECS.clear();
        PNG_EN_COURS.clear();
    }

    /**
     * @param entity     l'entite en cours de rendu
     * @param ageEnTicks temps de jeu interpole, pour l'orbite
     */
    public static void render(LivingEntity entity, float ageEnTicks) {
        try {
            if (!ModManager.isModEnabled("cosmeticfx")) return;

            MinecraftClient client = MinecraftClient.getInstance();
            if (client == null) return;

            /* Deux sources, comme pour la cape et les ailes. Pour soi :
               l'etat que le launcher vient d'ecrire. Pour les autres : ce
               qu'ils ont annonce sur le canal de presence. */
            String style;
            if (entity == client.player) {
                /* `Piece` porte deja le style : le relire depuis
                   l'identifiant serait une seconde facon de calculer la meme
                   chose, et c'est toujours la seconde qui se trompe. */
                CosmeticState.Piece p = CosmeticState.get("pet");
                if (p == null) return;
                style = p.style;
            } else {
                if (!(entity instanceof PlayerEntity)) return;
                PlayerEntity autre = (PlayerEntity) entity;
                if (autre.getGameProfile() == null) return;
                String id = EverGreenPresence.wornBy(autre.getGameProfile().getId(), "pet");
                if (id == null) return;
                style = styleDe(id);
            }
            if (style == null) return;

            Modele m = charger(style);
            if (m == null) return;

            client.getTextureManager().bindTexture(m.texture);

            /* L'orbite, exactement celle de l'apercu : un tour toutes les
               quarante secondes environ, avec un leger ballant vertical de
               periode differente — sans quoi le mouvement se lit comme un
               manege et non comme un compagnon. */
            float angle = ageEnTicks * VITESSE;
            float x = (float) Math.cos(angle) * RAYON;
            float z = (float) Math.sin(angle) * RAYON;
            float y = HAUTEUR + (float) Math.sin(angle * 2.3f) * OSCILLATION;

            GlStateManager.pushMatrix();
            /* Y est inverse : on est dans le repere de rendu de l'entite,
               ou le haut est negatif. */
            GlStateManager.translate(x, -y, z);
            /* Le compagnon regarde dans le sens de sa course, comme une
               creature qui tourne — pas comme un objet traine. */
            GlStateManager.rotate((float) Math.toDegrees(-angle) + 180.0f, 0.0f, 1.0f, 0.0f);

            m.racine.render(PIXEL * ECHELLE);
            GlStateManager.popMatrix();

        } catch (Throwable t) {
            /* Throwable et non Exception : une API absente leve
               NoClassDefFoundError. Cette methode tourne a chaque image du
               rendu d'un joueur — une erreur qui remonterait interromprait
               l'affichage du personnage entier.

               Aucun journal : a soixante images par seconde, une seule
               erreur remplirait le fichier en quelques secondes. */
        }
    }

    /** « pets.emerald » donne « emerald ». */
    private static String styleDe(String idArticle) {
        if (idArticle == null) return null;
        int point = idArticle.indexOf('.');
        if (point < 0 || point + 1 >= idArticle.length()) return null;
        String s = idArticle.substring(point + 1);
        /* Un identifiant d'article n'a qu'un point. S'il en porte deux,
           c'est un identifiant de MODELE qu'on nous passe par erreur, et le
           style serait « emerald.renard » : un nom de fichier qui n'existe
           pas, donc un compagnon muet. Mieux vaut refuser franchement. */
        return s.indexOf('.') < 0 ? s : null;
    }

    private static Modele charger(String style) {
        Modele deja = CACHE.get(style);
        if (deja != null) return deja;
        if (ABSENTS.containsKey(style)) return null;

        Path base = CosmeticState.cosmeticDir();
        if (base == null) { ABSENTS.put(style, Boolean.TRUE); return null; }

        Path json = base.resolve("pets").resolve(style + ".json");
        Path png = base.resolve("pets").resolve(style + ".png");
        if (!Files.isReadable(json) || !Files.isReadable(png)) {
            /* Cas normal sur un launcher qui n'a pas encore transmis les
               modeles : le compagnon reste ce qu'il etait. */
            ABSENTS.put(style, Boolean.TRUE);
            return null;
        }

        /* Le PNG se decode sur un fil a part ; tant qu'il n'est pas pret, le compagnon n'apparait pas
           (quelques images), au lieu de bloquer le rendu le temps d'une lecture de disque. */
        final BufferedImage image = PNG_PRETS.get(style);
        if (image == null) {
            if (PNG_ECHECS.contains(style)) { ABSENTS.put(style, Boolean.TRUE); return null; }
            if (PNG_EN_COURS.add(style)) {
                final String cle = style;
                final Path fichier = png;
                DECODEUR.execute(() -> {
                    try (InputStream flux = Files.newInputStream(fichier)) {
                        BufferedImage lu = ImageIO.read(flux);
                        if (lu == null) PNG_ECHECS.add(cle); else PNG_PRETS.put(cle, lu);
                    } catch (Throwable t) {
                        PNG_ECHECS.add(cle);
                    }
                });
            }
            return null;
        }

        try {
            String raw = new String(Files.readAllBytes(json), StandardCharsets.UTF_8);
            JsonObject root = new JsonParser().parse(raw).getAsJsonObject();

            int largeur = 64, hauteur = 64;
            if (root.has("atlas") && root.get("atlas").isJsonObject()) {
                JsonObject a = root.getAsJsonObject("atlas");
                if (a.has("largeur")) largeur = a.get("largeur").getAsInt();
                if (a.has("hauteur")) hauteur = a.get("hauteur").getAsInt();
            }

            EntityModel porteur = new EntityModel() { };
            porteur.textureWidth = largeur;
            porteur.textureHeight = hauteur;

            ModelPart racine = new ModelPart(porteur, 0, 0);
            List<ModelPart> parties = new ArrayList<ModelPart>();

            JsonArray boites = root.getAsJsonArray("boites");
            for (int i = 0; i < boites.size(); i++) {
                JsonObject b = boites.get(i).getAsJsonObject();
                JsonArray o = b.getAsJsonArray("origine");
                JsonArray t = b.getAsJsonArray("taille");
                JsonArray uv = b.getAsJsonArray("uv");

                int ox = o.get(0).getAsInt(), oy = o.get(1).getAsInt(), oz = o.get(2).getAsInt();
                int w = t.get(0).getAsInt(), h = t.get(1).getAsInt(), d = t.get(2).getAsInt();

                ModelPart p = new ModelPart(porteur, uv.get(0).getAsInt(), uv.get(1).getAsInt());
                p.setTextureSize(largeur, hauteur);
                /* Le signe qui compte : le JSON pose l'origine au sol et
                   monte, Minecraft descend. Voir l'en-tete de cette classe. */
                p.addCuboid((float) ox, (float) (-(oy + h)), (float) oz, w, h, d);
                parties.add(p);
                racine.add(p);
            }

            if (parties.isEmpty()) { ABSENTS.put(style, Boolean.TRUE); return null; }

            MinecraftClient client = MinecraftClient.getInstance();
            if (client == null || client.getTextureManager() == null) return null;

            Identifier id = new Identifier("evergreen", "textures/pet_" + style + ".png");
            client.getTextureManager().loadTexture(id, new NativeImageBackedTexture(image));

            Modele m = new Modele(racine, id);
            CACHE.put(style, m);
            PNG_PRETS.remove(style);
            EverGreenModsEntrypoint.LOGGER.info(
                "Compagnon charge : " + style + " — " + parties.size() + " boites");
            return m;

        } catch (Exception e) {
            /* Un modele illisible ne doit pas empecher de jouer, et il ne
               doit pas non plus etre retente a chaque image. */
            ABSENTS.put(style, Boolean.TRUE);
            EverGreenModsEntrypoint.LOGGER.warn(
                "Modele de compagnon illisible (" + style + ") — particule conservee.");
            return null;

        }
    }

    private static final java.util.concurrent.ExecutorService DECODEUR =
        java.util.concurrent.Executors.newSingleThreadExecutor(r -> {
            Thread t = new Thread(r, "Oryven-Compagnons");
            t.setDaemon(true);
            t.setPriority(Thread.MIN_PRIORITY);
            return t;
        });
    private static final Map<String, BufferedImage> PNG_PRETS = new java.util.concurrent.ConcurrentHashMap<String, BufferedImage>();
    private static final java.util.Set<String> PNG_ECHECS = java.util.concurrent.ConcurrentHashMap.newKeySet();
    private static final java.util.Set<String> PNG_EN_COURS = java.util.concurrent.ConcurrentHashMap.newKeySet();
}
