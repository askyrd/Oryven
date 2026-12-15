package fr.evergreen.mods.mods;

import com.mojang.blaze3d.platform.GlStateManager;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;
import fr.evergreen.mods.screen.Draw;
import net.minecraft.block.Block;
import net.minecraft.block.BlockState;
import net.minecraft.block.material.MaterialColor;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.render.BufferBuilder;
import net.minecraft.client.render.Tessellator;
import net.minecraft.client.render.VertexFormats;
import net.minecraft.client.texture.NativeImageBackedTexture;
import net.minecraft.client.world.ClientWorld;
import net.minecraft.util.Identifier;
import net.minecraft.util.math.BlockPos;
import net.minecraft.world.chunk.Chunk;

import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Mini Map : la vue de dessus autour du joueur, aux couleurs de carte des
 * blocs, avec la memoire de ce qui a ete vu pendant la session.
 *
 * ------------------------------------------------------------------------
 * Trois etages, chacun a son rythme
 * ------------------------------------------------------------------------
 *
 *  1. Le RELEVE, par chunk, au battement (tick) : quelques chunks charges
 *     autour du joueur par battement (PAR_BATTEMENT), en spirale depuis le
 *     centre, et les 3x3 sous ses pieds plus souvent. Pour chaque colonne :
 *     la couleur de carte du bloc de surface et sa hauteur. C'est la mise a
 *     jour incrementale : un chunk n'est jamais releve en entier a chaque
 *     image, et un bloc pose se voit au passage suivant.
 *
 *  2. La MEMOIRE : tout chunk releve est garde pour la session (jusqu'a la
 *     fermeture du jeu), range par serveur — ou monde solo — et par
 *     dimension. Revenir du Nether rend la carte de la surface telle qu'on
 *     l'avait laissee. Bornee a MEMOIRE_MAX chunks par monde (environ un
 *     kilo-octet chacun) : au-dela, le moins recemment vu est oublie.
 *
 *  3. L'IMAGE : une texture dynamique (NativeImageBackedTexture, comme
 *     screen/FondMenu) de TEX x TEX pixels, recomposee a partir de la
 *     memoire quelques fois par seconde, et envoyee a la carte graphique
 *     seulement quand elle a change. Le rayon (50 a 1000 blocs) dit combien
 *     de blocs couvre un pixel ; au-dela de la distance d'affichage, ce qui
 *     reste visible vient de la memoire.
 *
 * Nord en haut, le joueur au centre, sa direction indiquee par un trait. La
 * place se regle dans l'editeur du HUD, la taille par le reglage « taille ».
 */
public class MiniMapMod extends HudMod {

    private static final Identifier ID = new Identifier("evergreen", "minimap");

    /** Cote de la texture, en pixels. */
    private static final int TEX = 128;

    /** Chunks releves par battement, hors des 3x3 du joueur. */
    private static final int PAR_BATTEMENT = 6;

    /** Chunks gardes par monde (serveur + dimension). */
    private static final int MEMOIRE_MAX = 16384;

    /** Recomposition de l'image : tous les N battements (5 par seconde). */
    private static final int RECOMPOSER_TOUS = 4;

    private static final int FOND = 0xFF0E1512;        // inconnu : jamais vu
    private static final int CADRE = 0xFF2B3A33;

    private static final String[] RAYONS =
        { "50", "100", "150", "200", "500", "750", "1000" };
    private static final String[] RAYONS_ETIQ =
        { "50 blocs", "100 blocs", "150 blocs", "200 blocs", "500 blocs", "750 blocs", "1000 blocs" };

    /** Un chunk releve : couleur (RGB, 0 = rien) et hauteur de chaque colonne. */
    private static final class Releve {
        final int[] couleurs;
        final short[] hauteurs;
        Releve(int[] couleurs, short[] hauteurs) {
            this.couleurs = couleurs;
            this.hauteurs = hauteurs;
        }
    }

    /** La memoire de session : monde -> (chunk -> releve). */
    private final Map<String, LinkedHashMap<Long, Releve>> memoire =
        new HashMap<String, LinkedHashMap<Long, Releve>>();
    private LinkedHashMap<Long, Releve> courante = null;
    private String cleCourante = null;

    /** Spirale des decalages de chunks, du centre vers le bord. */
    private static final int[][] SPIRALE = spirale(32);
    private int rangSpirale = 0;
    private int battements = 0;

    private final int[] image = new int[TEX * TEX];
    private volatile boolean imagePrete = false;
    private NativeImageBackedTexture texture = null;

    private double centreX, centreZ;
    private float cap;

    public MiniMapMod() {
        this.x = 10;
        this.y = 10;
    }

    /* ------------------------------------------------------------------ */
    /* Releve et memoire                                                   */
    /* ------------------------------------------------------------------ */

    @Override
    public void tick() {
        final MinecraftClient client = MinecraftClient.getInstance();
        if (client == null || client.player == null || client.world == null) return;

        final String cle = cleMonde(client);
        if (!cle.equals(cleCourante)) {
            cleCourante = cle;
            courante = memoire.get(cle);
            if (courante == null) {
                courante = new LinkedHashMap<Long, Releve>(1024, 0.75f, true) {
                    @Override
                    protected boolean removeEldestEntry(Map.Entry<Long, Releve> plus) {
                        return size() > MEMOIRE_MAX;
                    }
                };
                memoire.put(cle, courante);
            }
            rangSpirale = 0;
        }

        final ClientWorld world = client.world;
        final int pcx = ((int) Math.floor(client.player.x)) >> 4;
        final int pcz = ((int) Math.floor(client.player.z)) >> 4;
        battements++;

        /* Sous les pieds, deux fois par seconde : c'est la qu'on construit
           et qu'on creuse, et c'est la qu'on regarde. */
        if (battements % 10 == 0) {
            for (int dz = -1; dz <= 1; dz++) {
                for (int dx = -1; dx <= 1; dx++) {
                    relever(world, pcx + dx, pcz + dz);
                }
            }
        }

        /* Le reste en spirale, quelques chunks a la fois, dans la distance
           d'affichage (au-dela, le serveur n'envoie rien). */
        final int vue = Math.max(2, Math.min(32, client.options.viewDistance));
        for (int n = 0, essais = 0; n < PAR_BATTEMENT && essais < 64; essais++) {
            if (rangSpirale >= SPIRALE.length) rangSpirale = 0;
            final int[] d = SPIRALE[rangSpirale++];
            if (Math.abs(d[0]) > vue || Math.abs(d[1]) > vue) {
                rangSpirale = 0;           // hors de vue : on repart du centre
                continue;
            }
            if (relever(world, pcx + d[0], pcz + d[1])) n++;
        }

        if (battements % RECOMPOSER_TOUS == 0) {
            centreX = client.player.x;
            centreZ = client.player.z;
            cap = client.player.yaw;
            recomposer();
        }
    }

    /** Releve un chunk charge : couleur et hauteur de chaque colonne. */
    private boolean relever(ClientWorld world, int cx, int cz) {
        final Chunk chunk = world.getChunk(cx, cz);
        /* Un chunk absent est rendu par un EmptyChunk, pas par null. */
        if (chunk == null || chunk.isEmpty()) return false;
        final int[] couleurs = new int[256];
        final short[] hauteurs = new short[256];
        for (int lz = 0; lz < 16; lz++) {
            for (int lx = 0; lx < 16; lx++) {
                final int wx = (cx << 4) + lx, wz = (cz << 4) + lz;
                /* La carte des hauteurs donne la premiere case libre au-dessus
                   du dernier bloc opaque ; on descend jusqu'a un bloc qui a
                   une couleur de carte (l'air, le verre n'en ont pas). */
                int y = chunk.getHighestBlockY(lx, lz) - 1;
                int couleur = 0;
                for (int pas = 0; y >= 0 && pas < 24; pas++, y--) {
                    final BlockState etat = world.getBlockState(new BlockPos(wx, y, wz));
                    final Block bloc = etat == null ? null : etat.getBlock();
                    final MaterialColor mc = bloc == null ? null : bloc.getMaterialColor(etat);
                    if (mc != null && mc.id != 0) {
                        couleur = mc.color;
                        break;
                    }
                }
                final int i = (lz << 4) | lx;
                hauteurs[i] = (short) Math.max(0, y);
                couleurs[i] = couleur;
            }
        }
        retenir(cx, cz, couleurs, hauteurs);
        return true;
    }

    private void retenir(int cx, int cz, int[] couleurs, short[] hauteurs) {
        if (courante == null) return;
        courante.put(Long.valueOf(cle(cx, cz)), new Releve(couleurs, hauteurs));
    }

    private static long cle(int cx, int cz) {
        return ((long) cx << 32) ^ (cz & 0xFFFFFFFFL);
    }

    /** Serveur (ou monde solo) et dimension : la memoire est rangee par la. */
    private static String cleMonde(MinecraftClient client) {
        String ou = "?";
        try {
            if (client.getCurrentServerEntry() != null) {
                ou = "srv:" + client.getCurrentServerEntry().address;
            } else if (client.getServer() != null) {
                ou = "solo:" + client.getServer().getLevelName();
            }
        } catch (Throwable ignore) {
        }
        return ou + "/" + client.player.dimension;
    }

    /* ------------------------------------------------------------------ */
    /* Image                                                               */
    /* ------------------------------------------------------------------ */

    private int rayon() {
        try {
            return Integer.parseInt(opt("rayon", "100"));
        } catch (NumberFormatException e) {
            return 100;
        }
    }

    /**
     * Recompose l'image a partir de la memoire. Chaque pixel prend le bloc
     * au centre de la zone qu'il couvre, ombre selon la pente vers le nord —
     * comme les cartes du jeu : sans relief, une plaine et une falaise se
     * confondent.
     */
    private void recomposer() {
        if (courante == null) return;
        final double blocsParPixel = (2.0 * rayon()) / TEX;
        final int x0 = (int) Math.floor(centreX), z0 = (int) Math.floor(centreZ);
        long derniereCle = Long.MIN_VALUE;
        Releve dernier = null;
        for (int py = 0; py < TEX; py++) {
            final int wz = z0 + (int) Math.floor((py - TEX / 2 + 0.5) * blocsParPixel);
            for (int px = 0; px < TEX; px++) {
                final int wx = x0 + (int) Math.floor((px - TEX / 2 + 0.5) * blocsParPixel);
                final long k = cle(wx >> 4, wz >> 4);
                if (k != derniereCle) {
                    derniereCle = k;
                    dernier = courante.get(Long.valueOf(k));
                }
                int argb = FOND;
                if (dernier != null) {
                    final int i = ((wz & 15) << 4) | (wx & 15);
                    final int rgb = dernier.couleurs[i];
                    if (rgb != 0) {
                        /* Pente : la colonne au nord, dans le meme chunk si
                           possible ; en bord de chunk, a plat. */
                        int ombre = 220;
                        if ((wz & 15) > 0) {
                            final int h = dernier.hauteurs[i], hn = dernier.hauteurs[i - 16];
                            ombre = h > hn ? 255 : (h < hn ? 180 : 220);
                        }
                        argb = 0xFF000000 | assombrir(rgb, ombre);
                    }
                }
                image[py * TEX + px] = argb;
            }
        }
        imagePrete = true;
    }

    private static int assombrir(int rgb, int f) {
        final int r = ((rgb >> 16) & 0xFF) * f / 255;
        final int g = ((rgb >> 8) & 0xFF) * f / 255;
        final int b = (rgb & 0xFF) * f / 255;
        return (r << 16) | (g << 8) | b;
    }

    /** Copie l'image calculee dans la texture, puis la dessine. */
    private void dessinerCarte(int x, int y, int cote) {
        final MinecraftClient client = MinecraftClient.getInstance();
        if (texture == null) {
            texture = new NativeImageBackedTexture(TEX, TEX);
            client.getTextureManager().loadTexture(ID, texture);
        }
        if (imagePrete) {
            System.arraycopy(image, 0, texture.getPixels(), 0, image.length);
            texture.upload();
            imagePrete = false;
        }
        GlStateManager.enableTexture();
        GlStateManager.color(1f, 1f, 1f, 1f);
        client.getTextureManager().bindTexture(ID);
        final Tessellator t = Tessellator.getInstance();
        final BufferBuilder b = t.getBuffer();
        b.begin(7, VertexFormats.POSITION_TEXTURE);
        b.vertex(x, y + cote, 0).texture(0, 1).next();
        b.vertex(x + cote, y + cote, 0).texture(1, 1).next();
        b.vertex(x + cote, y, 0).texture(1, 0).next();
        b.vertex(x, y, 0).texture(0, 0).next();
        t.draw();
    }

    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
        final MinecraftClient client = MinecraftClient.getInstance();
        if (client == null || client.player == null || client.world == null) return;
        final int cote = taille();
        final int x = this.x, y = this.y;

        Draw.rect(context, x - 1, y - 1, cote + 2, cote + 2, CADRE);
        try {
            dessinerCarte(x, y, cote);
        } catch (Throwable t) {
            Draw.rect(context, x, y, cote, cote, FOND);
        }

        /* Le joueur : un point au centre, et un trait vers ou il regarde.
           Le lacet du jeu vaut 0 vers le sud et croit vers l'ouest. */
        final int mx = x + cote / 2, my = y + cote / 2;
        final double a = Math.toRadians(cap);
        final double dx = -Math.sin(a), dz = Math.cos(a);
        for (int i = 2; i <= 6; i++) {
            Draw.rect(context, mx + (int) Math.round(dx * i) - 1, my + (int) Math.round(dz * i) - 1,
                      2, 2, 0xFFFFFFFF);
        }
        Draw.rect(context, mx - 2, my - 2, 4, 4, 0xFF000000);
        Draw.rect(context, mx - 1, my - 1, 2, 2, 0xFFFFFFFF);

        Draw.centered(context, "N", x + cote / 2, y + 2, 0xFFE9F0EB);
    }

    private int taille() {
        return opt("taille", 100);
    }

    @Override
    public int largeur() {
        return taille();
    }

    @Override
    public int hauteur() {
        return taille();
    }

    @Override
    public boolean teintable() {
        return false;
    }

    @Override
    public String raisonSansTeinte() {
        return "Couleurs des blocs";
    }

    @Override
    public java.util.List<Reglage> reglages() {
        return Reglage.liste(
            Reglage.choix("rayon", "Rayon",
                "Blocs couverts autour du joueur ; au-dela de la vue, la memoire",
                RAYONS, RAYONS_ETIQ, "100"),
            Reglage.curseur("taille", "Taille",
                "Cote de la carte a l'ecran ; sa place se regle dans le HUD",
                60, 200, 10, 100));
    }

    @Override
    public String getModId() {
        return "minimap";
    }

    /** Les decalages (dx, dz) d'un carre de rayon r, anneau par anneau. */
    private static int[][] spirale(int r) {
        final int[][] out = new int[(2 * r + 1) * (2 * r + 1)][];
        int n = 0;
        out[n++] = new int[] { 0, 0 };
        for (int anneau = 1; anneau <= r; anneau++) {
            for (int d = -anneau; d <= anneau; d++) {
                out[n++] = new int[] { d, -anneau };
                out[n++] = new int[] { d, anneau };
            }
            for (int d = -anneau + 1; d <= anneau - 1; d++) {
                out[n++] = new int[] { -anneau, d };
                out[n++] = new int[] { anneau, d };
            }
        }
        return out;
    }
}
