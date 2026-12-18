package fr.evergreen.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.texture.NativeImage;
import net.minecraft.client.texture.NativeImageBackedTexture;
import net.minecraft.util.Identifier;

import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;

/**
 * Une texture de cosmetique posee sur le disque par le launcher.
 *
 * ------------------------------------------------------------------------
 * Ou vivent ces fichiers, et pourquoi le nom est FIXE
 * ------------------------------------------------------------------------
 *
 * Le launcher ecrit, dans le dossier de jeu :
 *
 *     evergreen/capes/active.png
 *     evergreen/wings/active.png
 *     evergreen/hats/active.png
 *
 * Toujours `active.png`, quel que soit le style equipe. C'est deliberé : le
 * mod n'a pas a connaitre le catalogue. Ajouter une cape « Aurore » au
 * launcher ne demande donc AUCUN changement ici — le launcher copie le bon
 * fichier sous le nom attendu, et le jeu le trouve.
 *
 * ------------------------------------------------------------------------
 * Une seule tentative
 * ------------------------------------------------------------------------
 *
 * Le chargement est tente UNE fois. Le fichier est ecrit juste avant le
 * lancement et ne change plus de la partie ; reessayer a chaque image
 * couterait une lecture disque par joueur visible et par image, pour un
 * fichier qu'on sait absent.
 *
 * Un echec se retient donc aussi : `null` veut dire « pas de cosmetique »,
 * ce qui est le cas normal pour un joueur qui n'en porte pas.
 */
public final class CosmeticTexture {

    private final String dossier;
    private final String cheminPublie;

    private boolean tente = false;
    private Identifier id = null;
    /* Une cape animee : sa fiche a cote de l'image (voir AnimationTexture). */
    private AnimationTexture anim = null;

    /**
     * @param dossier       sous-dossier de `evergreen/` : "capes", "wings", "hats"
     * @param cheminPublie  chemin sous lequel le jeu connaitra la texture
     */
    public CosmeticTexture(String dossier, String cheminPublie) {
        this.dossier = dossier;
        this.cheminPublie = cheminPublie;
    }

    /** L'identifiant de la texture, ou null s'il n'y en a pas. */
    public Identifier get() {
        if (tente) return anim != null ? anim.courant() : id;
        tente = true;

        try {
            Path base = CosmeticState.baseDir();
            if (base == null) return null;

            Path fichier = base.resolve(dossier).resolve("active.png");
            if (!Files.isReadable(fichier)) return null;

            /* Une planche animee ne se lit pas comme une image : voir AnimationTexture. */
            if (AnimationTexture.aUneFiche(fichier)) {
                anim = AnimationTexture.charger(fichier, cheminPublie.replaceAll("\\.png$", ""));
                return anim != null ? anim.courant() : null;
            }

            MinecraftClient client = MinecraftClient.getInstance();
            if (client == null || client.getTextureManager() == null) return null;

            try (InputStream in = Files.newInputStream(fichier)) {
                NativeImage image = NativeImage.read(in);
                if (image == null) return null;

                Identifier nouvel = Identifier.of("evergreen", cheminPublie);
                client.getTextureManager().registerTexture(
                    nouvel,
                    /* Le constructeur prend un fournisseur de NOM en plus de
                       l'image : il sert aux messages du gestionnaire de
                       textures, et une texture anonyme qui echoue ne dit pas
                       laquelle elle etait. */
                    new NativeImageBackedTexture(() -> "evergreen:" + dossier, image));

                id = nouvel;
                EverGreenModsEntrypoint.LOGGER.info(
                    "Cosmetique charge : {} ({})", dossier, fichier);
            }
        } catch (Throwable t) {
            /* Une texture illisible ne doit pas empecher de jouer : le
               cosmetique manque, la partie continue. */
            EverGreenModsEntrypoint.LOGGER.warn(
                "Cosmetique « {} » illisible — il ne s'affichera pas.", dossier);
            id = null;
        }
        return id;
    }

    /**
     * Oublie la texture memorisee : le prochain `get()` relira le fichier.
     *
     * Sans cela, la memorisation ci-dessus empechait tout changement de
     * prendre effet avant le redemarrage du jeu — et c'est bien ce qui
     * arrivait, parce que rien n'existait pour l'appeler : le champ `tente`
     * restait vrai pour toute la partie.
     *
     * On DETRUIT la texture au lieu de simplement lacher son identifiant.
     * Le gestionnaire la garde sinon en memoire video, et chaque changement
     * de cape en laisserait une de plus derriere lui.
     */
    public void invalidate() {
        if (anim != null) { anim.fermer(); anim = null; }
        MinecraftClient client = MinecraftClient.getInstance();
        if (id != null && client != null && client.getTextureManager() != null) {
            try {
                client.getTextureManager().destroyTexture(id);
            } catch (Exception ignored) {
                // La destruction est un nettoyage, pas une obligation : si
                // elle echoue, on relira par-dessus.
            }
        }
        id = null;
        tente = false;
    }

    /* ------------------------------------------------------------------ */
    /* Les textures du CATALOGUE, pas seulement celle qu'on porte          */
    /* ------------------------------------------------------------------ */

    /* Le nombre de textures distinctes est borne par le catalogue — cent
       trente-cinq fichiers — quel que soit le nombre de pieces regardees.
       Ce cache ne peut donc pas croitre sans fin.

       On memorise meme l'ECHEC (null) : sans cela, un fichier absent
       relancerait une tentative d'ouverture a chaque image. */
    private static final java.util.Map<String, Identifier> CATALOGUE =
        new java.util.HashMap<>();

    /**
     * La texture d'une piece du catalogue, ou null.
     *
     * Cette classe ne savait charger que « active.png » — la piece PORTEE,
     * une par emplacement. L'ecran des cosmetiques ne pouvait donc afficher
     * que des noms, la ou l'arbre 1.8.9 montre les vignettes. Le launcher
     * pose pourtant les cent trente-cinq textures du catalogue sous
     * textures/, et le catalogue dit laquelle appartient a quelle piece.
     *
     * Le chemin vient du launcher, mais on le traite comme une donnee :
     * exactement deux segments, pas de remontee, pas de chemin absolu. Le
     * meme controle existe cote 1.8.9, et pour la meme raison — un « .. »
     * ferait lire un fichier hors du dossier des cosmetiques.
     */
    /**
     * La texture de la piece dont on donne l'IDENTIFIANT, ou null.
     *
     * ------------------------------------------------------------------
     * Ce que son absence coutait
     * ------------------------------------------------------------------
     *
     * Le canal de presence ne transmet que des identifiants — jamais un
     * chemin, jamais un style : un client modifie ne doit pas pouvoir faire
     * afficher une piece qu'il ne possede pas. Il faut donc traduire
     * l'identifiant en texture, et c'est le catalogue qui tranche.
     *
     * Cette traduction manquait dans cet arbre. `HatFeature` et
     * `WingsFeature` faisaient a la place :
     *
     *     String id = EverGreenPresence.wornBy(lui, "hat");
     *     return id == null ? null : TEXTURE.get();
     *
     * `TEXTURE.get()` est la texture de SA PROPRE piece — « hats/active.png ».
     * Tout autre joueur portant un chapeau portait donc le NOTRE. Le mixin de
     * cape, lui, refusait carrement de rendre celle des autres, et son
     * commentaire disait pourquoi : « sans ce test, tous les joueurs visibles
     * porteraient la meme cape, ce qui serait a la fois faux et deroutant ».
     * Le constat etait juste ; il manquait seulement cette methode-ci pour
     * s'en passer.
     *
     * Un identifiant absent du catalogue ne donne RIEN. Jamais un chemin
     * construit a partir de ce qui arrive du reseau — c'est la meme regle que
     * dans `duCatalogue` ci-dessous, et pour la meme raison.
     */
    public static Identifier dePiece(String id) {
        if (id == null || id.isEmpty()) return null;
        final CoffreEverGreen.Piece p = CoffreEverGreen.piece(id);
        if (p == null) return null;
        return duCatalogue(p.tex());
    }

    /* Les capes animees du catalogue (les notres comme celles des autres). */
    private static final java.util.Map<String, AnimationTexture> ANIMEES =
        new java.util.HashMap<>();

    public static synchronized Identifier duCatalogue(String tex) {
        if (tex == null || tex.isEmpty()) return null;
        if (ANIMEES.containsKey(tex)) return ANIMEES.get(tex).courant();
        if (CATALOGUE.containsKey(tex)) return CATALOGUE.get(tex);

        Identifier resultat = null;
        try {
            if (cheminSur(tex)) {
                Path base = CosmeticState.baseDir();
                if (base != null) {
                    Path fichier = base.resolve("textures").resolve(tex);
                    if (Files.isReadable(fichier) && AnimationTexture.aUneFiche(fichier)) {
                        AnimationTexture a = AnimationTexture.charger(
                            fichier, "biblio/" + tex.replace('/', '_').replace(".png", ""));
                        if (a != null) {
                            ANIMEES.put(tex, a);
                            return a.courant();
                        }
                    } else if (Files.isReadable(fichier)) {
                        MinecraftClient client = MinecraftClient.getInstance();
                        if (client != null && client.getTextureManager() != null) {
                            try (InputStream in = Files.newInputStream(fichier)) {
                                NativeImage image = NativeImage.read(in);
                                if (image != null) {
                                    final String nom = "biblio/"
                                        + tex.replace('/', '_').replace(".png", "");
                                    Identifier nouvel = Identifier.of("evergreen", nom);
                                    client.getTextureManager().registerTexture(nouvel,
                                        new NativeImageBackedTexture(
                                            () -> "evergreen:" + nom, image));
                                    resultat = nouvel;
                                }
                            }
                        }
                    }
                }
            }
        } catch (Throwable t) {
            /* Une texture illisible ne doit pas emporter l'ecran : la carte
               se dessine sans vignette, comme avant. */
        }
        CATALOGUE.put(tex, resultat);
        return resultat;
    }

    /** Exactement deux segments — dossier/fichier.png — et rien d'autre. */
    private static boolean cheminSur(String tex) {
        if (tex.contains("..") || tex.startsWith("/") || tex.contains("\\")) return false;
        String[] bouts = tex.split("/");
        return bouts.length == 2 && !bouts[0].isEmpty()
            && bouts[1].endsWith(".png") && bouts[1].length() > 4;
    }
}
