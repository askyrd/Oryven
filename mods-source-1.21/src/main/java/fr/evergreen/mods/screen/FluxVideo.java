package fr.evergreen.mods.screen;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.awt.image.DataBufferByte;
import java.awt.image.PixelInterleavedSampleModel;
import java.awt.image.Raster;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.RandomAccessFile;
import java.nio.IntBuffer;

/**
 * Lecture du fond anime des menus, range dans un seul fichier (menu.pack,
 * depose par le launcher).
 *
 * ------------------------------------------------------------------------
 * Pourquoi des images et pas la video
 * ------------------------------------------------------------------------
 *
 * Ni la 1.8.9 ni la 1.21 ne decodent de video, et embarquer un decodeur
 * H.264 pour un fond d'ecran serait disproportionne. La video est donc
 * decoupee une fois pour toutes en images JPEG.
 *
 * ------------------------------------------------------------------------
 * Version 2 : seulement ce qui bouge
 * ------------------------------------------------------------------------
 *
 * La version 1 rangeait chaque image entiere, en 768 pixels a dix par
 * seconde : au-dela, le fichier depassait la centaine de megaoctets, et
 * l'image agrandie sur un ecran 1080p etait floue.
 *
 * Le fond est un plan FIXE : seuls le feu, la neige et les guirlandes
 * bougent. La version 2 range donc une image complete toutes les dix
 * secondes (« cle »), et entre deux, seulement les carres de TUILE pixels
 * qui ont change, regroupes dans une seule planche JPEG par image. Trois
 * formes d'enregistrement, annoncees par leur premier octet :
 *
 *   0  image complete (JPEG)
 *   1  u16 n, n x u16 numero de carre, puis la planche JPEG des n carres,
 *      ranges de gauche a droite par lignes de (largeur planche / TUILE)
 *   2  rien n'a change
 *
 * L'encodeur compare chaque image a ce que le LECTEUR aura reconstruit
 * (il redecode ses propres JPEG), donc les pertes ne s'accumulent pas.
 *
 * ------------------------------------------------------------------------
 * Le fil de decodage
 * ------------------------------------------------------------------------
 *
 * Un fil a part reconstruit l'image VOULUE (celle qui correspond a
 * l'heure) dans sa toile, puis la recopie dans la sortie sous verrou ; le
 * rendu l'y prend (copierDans) et l'envoie a la carte graphique. Le fil
 * s'endort des que plus aucun menu ne demande le fond depuis deux
 * secondes : en partie, il ne coute rien.
 *
 * Aucune dependance a Minecraft : identique dans les deux arbres.
 */
public final class FluxVideo {

    private final File fichier;
    /* La 1.21 range ses pixels en ABGR (RGBA en memoire), la 1.8.9 en ARGB. */
    private final boolean abgr;

    private int version, nombre, largeur, hauteur, tuile, cle;
    private float ips;
    private long[] debut;
    private int[] taille;

    private volatile long derniereDemande;
    private final long origine = System.currentTimeMillis();
    private Thread fil;
    private volatile boolean casse;

    /* Toile : propriete du fil de decodage seul. Sortie : partagee, sous verrou. */
    private int[] toile;
    private int courant = -1;
    private final Object verrou = new Object();
    private int[] sortie;
    private boolean nouvelle;
    private volatile int indexPret = -1;

    public FluxVideo(File fichier) {
        this(fichier, false);
    }

    public FluxVideo(File fichier, boolean abgr) {
        this.fichier = fichier;
        this.abgr = abgr;
    }

    public int largeur() { return largeur; }
    public int hauteur() { return hauteur; }

    /** Ouvre l'index. Faux si le fichier manque ou est illisible. */
    public synchronized boolean ouvrir() {
        if (casse) return false;
        if (debut != null) return true;
        RandomAccessFile f = null;
        try {
            if (fichier == null || !fichier.isFile()) return false;
            f = new RandomAccessFile(fichier, "r");
            byte[] m = new byte[4];
            f.readFully(m);
            if (m[0] != 'O' || m[1] != 'F' || m[2] != 'N' || m[3] != 'D') { casse = true; return false; }
            int v = f.readInt();
            if (v != 1 && v != 2) { casse = true; return false; }
            int n = f.readInt();
            float i = f.readInt() / 1000f;
            int w = f.readInt(), h = f.readInt();
            int t = 0, k = 1;
            if (v == 2) {
                t = f.readInt();
                k = f.readInt();
                if (t < 8 || t > 512 || w % t != 0 || h % t != 0 || k < 1 || k > 100000
                    || (w / t) * (h / t) > 65535) { casse = true; return false; }
            }
            if (n <= 0 || n > 100000 || w <= 0 || h <= 0 || w > 4096 || h > 4096 || i <= 0 || i > 120) {
                casse = true; return false;
            }
            long[] d = new long[n];
            int[] ta = new int[n];
            long longueur = f.length();
            for (int j = 0; j < n; j++) {
                d[j] = f.readInt() & 0xFFFFFFFFL;
                ta[j] = f.readInt();
                if (ta[j] <= 0 || ta[j] > (8 << 20) || d[j] + ta[j] > longueur) { casse = true; return false; }
            }
            version = v; nombre = n; ips = i; largeur = w; hauteur = h; tuile = t; cle = k;
            taille = ta; debut = d;
            return true;
        } catch (Throwable e) {
            casse = true;
            return false;
        } finally {
            if (f != null) try { f.close(); } catch (Exception ignored) { }
        }
    }

    /** L'image a montrer maintenant, d'apres l'horloge. */
    private int voulue() {
        long ms = System.currentTimeMillis() - origine;
        return (int) ((long) (ms * ips / 1000f) % nombre);
    }

    /** Reveille le fil au besoin. Faux si le fond n'est pas lisible. */
    private boolean demander() {
        derniereDemande = System.currentTimeMillis();
        if (!ouvrir()) return false;
        demarrer();
        return true;
    }

    /**
     * Recopie la DERNIERE image reconstruite dans `dest` (largeur x hauteur,
     * ARGB ou ABGR selon le constructeur). Faux s'il n'y en a pas de
     * nouvelle depuis le dernier appel.
     */
    public boolean copierDans(int[] dest) {
        if (!demander() || dest == null) return false;
        synchronized (verrou) {
            if (!nouvelle || sortie == null || dest.length != sortie.length) return false;
            System.arraycopy(sortie, 0, dest, 0, sortie.length);
            nouvelle = false;
            return true;
        }
    }

    /** Meme chose, vers une memoire native (la texture de la 1.21). */
    public boolean copierDans(IntBuffer dest) {
        if (!demander() || dest == null) return false;
        synchronized (verrou) {
            if (!nouvelle || sortie == null || dest.capacity() < sortie.length) return false;
            dest.clear();
            dest.put(sortie, 0, sortie.length);
            dest.clear();
            nouvelle = false;
            return true;
        }
    }

    /** Vrai si l'index est lisible : les dimensions sont alors connues. */
    public boolean pret() {
        return demander();
    }

    private synchronized void demarrer() {
        if (fil != null && fil.isAlive()) return;
        fil = new Thread(new Runnable() {
            public void run() { boucle(); }
        }, "Oryven-fond-menu");
        fil.setDaemon(true);
        fil.setPriority(Thread.MIN_PRIORITY + 1);
        fil.start();
    }

    private void boucle() {
        RandomAccessFile f = null;
        try {
            f = new RandomAccessFile(fichier, "r");
            if (toile == null) toile = new int[largeur * hauteur];
            while (!casse) {
                if (System.currentTimeMillis() - derniereDemande > 2000) {
                    /* Plus aucun menu ne regarde : on rend le fichier et on sort. */
                    return;
                }
                int v = voulue();
                if (v == indexPret) {
                    Thread.sleep(5);
                    continue;
                }
                /* Avancer depuis l'image courante si elle est juste derriere ;
                   sinon (boucle bouclee, retard, premier passage) repartir de
                   la derniere image complete. */
                int depart;
                if (courant >= 0 && v > courant && v - courant <= cle) depart = courant + 1;
                else depart = v - (v % cle);
                for (int i = depart; i <= v && !casse; i++) appliquer(f, i);
                if (casse) return;
                courant = v;
                publier();
                indexPret = v;
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (Throwable t) {
            casse = true;
        } finally {
            if (f != null) try { f.close(); } catch (Exception ignored) { }
        }
    }

    private void publier() {
        synchronized (verrou) {
            if (sortie == null || sortie.length != toile.length) sortie = new int[toile.length];
            if (abgr) {
                for (int i = 0; i < toile.length; i++) {
                    int p = toile[i];
                    sortie[i] = 0xFF000000 | (p & 0x0000FF00) | ((p >> 16) & 0xFF) | ((p & 0xFF) << 16);
                }
            } else {
                System.arraycopy(toile, 0, sortie, 0, toile.length);
            }
            nouvelle = true;
        }
    }

    /** Applique l'enregistrement i a la toile. */
    private void appliquer(RandomAccessFile f, int i) throws Exception {
        byte[] o = new byte[taille[i]];
        f.seek(debut[i]);
        f.readFully(o);

        if (version == 1) {
            BufferedImage img = lireJpeg(o, 0);
            if (img != null && img.getWidth() == largeur && img.getHeight() == hauteur) {
                copier(img, 0, 0, largeur, hauteur, toile, 0, largeur);
            }
            return;
        }

        int type = o[0] & 0xFF;
        if (type == 2) return;
        if (type == 0) {
            BufferedImage img = lireJpeg(o, 1);
            if (img == null || img.getWidth() != largeur || img.getHeight() != hauteur) { casse = true; return; }
            copier(img, 0, 0, largeur, hauteur, toile, 0, largeur);
            return;
        }
        if (type != 1 || o.length < 3) { casse = true; return; }
        int n = ((o[1] & 0xFF) << 8) | (o[2] & 0xFF);
        int colonnes = largeur / tuile, total = colonnes * (hauteur / tuile);
        if (n <= 0 || n > total || o.length < 3 + 2 * n) { casse = true; return; }
        BufferedImage planche = lireJpeg(o, 3 + 2 * n);
        if (planche == null || planche.getWidth() % tuile != 0) { casse = true; return; }
        int parLigne = planche.getWidth() / tuile;
        if (parLigne <= 0 || planche.getHeight() < ((n + parLigne - 1) / parLigne) * tuile) { casse = true; return; }
        for (int k = 0; k < n; k++) {
            int t = ((o[3 + 2 * k] & 0xFF) << 8) | (o[4 + 2 * k] & 0xFF);
            if (t >= total) { casse = true; return; }
            int ax = (k % parLigne) * tuile, ay = (k / parLigne) * tuile;
            int tx = (t % colonnes) * tuile, ty = (t / colonnes) * tuile;
            copier(planche, ax, ay, tuile, tuile, toile, ty * largeur + tx, largeur);
        }
    }

    private static BufferedImage lireJpeg(byte[] o, int depuis) throws Exception {
        return ImageIO.read(new ByteArrayInputStream(o, depuis, o.length - depuis));
    }

    /**
     * Copie un rectangle de l'image vers dst (ARGB). Chemin rapide pour le
     * cas courant — JPEG decode en octets BGR entrelaces — et getRGB sinon.
     */
    private static void copier(BufferedImage img, int sx, int sy, int lw, int lh,
                               int[] dst, int off, int scan) {
        Raster r = img.getRaster();
        if (img.getType() == BufferedImage.TYPE_3BYTE_BGR
            && r.getDataBuffer() instanceof DataBufferByte
            && r.getSampleModel() instanceof PixelInterleavedSampleModel
            && r.getSampleModelTranslateX() == 0 && r.getSampleModelTranslateY() == 0) {
            PixelInterleavedSampleModel sm = (PixelInterleavedSampleModel) r.getSampleModel();
            int[] bandes = sm.getBandOffsets();
            if (sm.getPixelStride() == 3 && bandes.length == 3
                && bandes[0] == 2 && bandes[1] == 1 && bandes[2] == 0) {
                byte[] d = ((DataBufferByte) r.getDataBuffer()).getData();
                int ligne = sm.getScanlineStride();
                for (int y = 0; y < lh; y++) {
                    int p = (sy + y) * ligne + sx * 3;
                    int q = off + y * scan;
                    for (int x = 0; x < lw; x++, p += 3) {
                        dst[q++] = 0xFF000000 | ((d[p + 2] & 0xFF) << 16) | ((d[p + 1] & 0xFF) << 8) | (d[p] & 0xFF);
                    }
                }
                return;
            }
        }
        img.getRGB(sx, sy, lw, lh, dst, off, scan);
    }
}
