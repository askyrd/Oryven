package fr.evergreen.mods.screen;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.RandomAccessFile;

/**
 * Lecture du fond anime des menus : une suite d'images JPEG rangees dans un
 * seul fichier (menu.pack, depose par le launcher).
 *
 * ------------------------------------------------------------------------
 * Pourquoi des images et pas la video
 * ------------------------------------------------------------------------
 *
 * Ni la 1.8.9 ni la 1.21 ne decodent de video, et embarquer un decodeur
 * H.264 pour un fond d'ecran serait disproportionne. Le launcher a donc
 * decoupe la video, une fois pour toutes, en images de 768 pixels a dix par
 * seconde : 34 Mo au lieu des 40 de l'original, sans en retirer une
 * seconde.
 *
 * ------------------------------------------------------------------------
 * Le fil de decodage
 * ------------------------------------------------------------------------
 *
 * Decoder un JPEG prend quelques millisecondes : c'est trop pour le fil de
 * rendu, qui doit tenir l'image. Un fil a part decode donc l'image VOULUE
 * (celle qui correspond a l'heure) et la depose ; le rendu la prend quand
 * elle est prete et l'envoie a la carte graphique. Le fil s'endort des que
 * plus aucun menu ne demande le fond depuis deux secondes : en partie, il
 * ne coute rien.
 *
 * Aucune dependance a Minecraft : identique dans les deux arbres.
 */
public final class FluxVideo {

    private final File fichier;
    private int nombre, largeur, hauteur;
    private float ips;
    private long[] debut;
    private int[] taille;

    private volatile long derniereDemande;
    private volatile int[] pret;
    private volatile int indexPret = -1;
    private final long origine = System.currentTimeMillis();
    private Thread fil;
    private volatile boolean casse;

    public FluxVideo(File fichier) {
        this.fichier = fichier;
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
            if (f.readInt() != 1) { casse = true; return false; }
            int n = f.readInt();
            float i = f.readInt() / 1000f;
            int w = f.readInt(), h = f.readInt();
            if (n <= 0 || n > 100000 || w <= 0 || h <= 0 || w > 4096 || h > 4096 || i <= 0) { casse = true; return false; }
            long[] d = new long[n];
            int[] t = new int[n];
            long longueur = f.length();
            for (int k = 0; k < n; k++) {
                d[k] = f.readInt() & 0xFFFFFFFFL;
                t[k] = f.readInt();
                if (t[k] <= 0 || t[k] > (8 << 20) || d[k] + t[k] > longueur) { casse = true; return false; }
            }
            nombre = n; ips = i; largeur = w; hauteur = h; taille = t; debut = d;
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

    /**
     * Rend les pixels (ARGB, largeur x hauteur) d'une NOUVELLE image, ou null
     * s'il n'y en a pas depuis le dernier appel. Reveille le fil au besoin.
     */
    public int[] prendre() {
        derniereDemande = System.currentTimeMillis();
        if (!ouvrir()) return null;
        demarrer();
        int[] p = pret;
        if (p != null) pret = null;
        return p;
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
            while (!casse) {
                if (System.currentTimeMillis() - derniereDemande > 2000) {
                    /* Plus aucun menu ne regarde : on rend le fichier et on sort. */
                    return;
                }
                int i = voulue();
                if (i == indexPret || pret != null) {
                    Thread.sleep(8);
                    continue;
                }
                byte[] octets = new byte[taille[i]];
                f.seek(debut[i]);
                f.readFully(octets);
                BufferedImage img = ImageIO.read(new ByteArrayInputStream(octets));
                if (img == null || img.getWidth() != largeur || img.getHeight() != hauteur) {
                    indexPret = i;
                    continue;
                }
                int[] sortie = img.getRGB(0, 0, largeur, hauteur, new int[largeur * hauteur], 0, largeur);
                indexPret = i;
                pret = sortie;
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (Throwable t) {
            casse = true;
        } finally {
            if (f != null) try { f.close(); } catch (Exception ignored) { }
        }
    }
}
