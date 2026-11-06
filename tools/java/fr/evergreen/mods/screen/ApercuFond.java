package fr.evergreen.mods.screen;

import java.awt.AlphaComposite;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.File;

/**
 * Rend le decor du menu hors du jeu, et compte ce qu'il coute.
 *
 * ------------------------------------------------------------------------
 * Pourquoi un outil plutot qu'une capture
 * ------------------------------------------------------------------------
 *
 * Le decor du menu est du code (FondEverGreen), pas une image. Sans cet
 * outil, la seule facon de le juger serait de lancer le jeu — c'est-a-dire
 * de le decrire dans un message et de demander qu'on le croie sur parole.
 * Les ailes et les compagnons ont deja ete livres ainsi, et ils attendent
 * encore d'etre regardes.
 *
 * Ici l'image sort en trois secondes, a n'importe quelle taille, a
 * n'importe quel instant de l'animation.
 *
 * ------------------------------------------------------------------------
 * Pourquoi c'est fidele, et pas une approximation
 * ------------------------------------------------------------------------
 *
 * Ce n'est PAS une reimplementation : le decor est appele tel quel, dans le
 * fichier meme que les deux arbres embarquent. Seul le pinceau change, et
 * c'est tout l'interet de l'interface `Peintre`.
 *
 * Le melange alpha de Graphics2D en SrcOver est celui qu'OpenGL applique
 * avec GL_SRC_ALPHA / GL_ONE_MINUS_SRC_ALPHA, c'est-a-dire ce que `Draw.rect`
 * obtient en jeu. Memes rectangles, meme ordre, meme formule.
 *
 * ------------------------------------------------------------------------
 * Le compte
 * ------------------------------------------------------------------------
 *
 * La derniere ligne affiche le nombre de rectangles produits. C'est la
 * mesure que `tests/fond-menu.test.js` confronte a `PLAFOND_RECTS` : chaque
 * rectangle est un appel de dessin, et le decor est recalcule a chaque
 * image.
 *
 * `--compte-seul` saute l'ecriture du PNG, pour que le test mesure sans
 * laisser de fichiers derriere lui.
 */
public final class ApercuFond {

    public static void main(String[] args) throws Exception {
        boolean compteSeul = false;
        String sortie = "fond.png";
        int largeur = 1280, hauteur = 720;
        long temps = 0L;

        int i = 0;
        if (i < args.length && args[i].equals("--compte-seul")) {
            compteSeul = true;
            i++;
        }
        if (i < args.length) sortie = args[i++];
        if (i < args.length) largeur = Integer.parseInt(args[i++]);
        if (i < args.length) hauteur = Integer.parseInt(args[i++]);
        if (i < args.length) temps = Long.parseLong(args[i++]);

        final BufferedImage img = compteSeul ? null
            : new BufferedImage(largeur, hauteur, BufferedImage.TYPE_INT_RGB);
        final Graphics2D g = img == null ? null : img.createGraphics();
        if (g != null) g.setComposite(AlphaComposite.SrcOver);

        final int[] compte = new int[1];
        /* Une empreinte, pour comparer deux rendus sans ecrire d'image : elle
           depend de chaque rectangle et de son ordre. Deux instants qui
           donnent la meme empreinte sont deux images identiques, et c'est
           ainsi que le test verifie qu'il y a bien une animation — et qu'elle
           est bien la seule chose qui bouge. */
        long empreinte = 1469598103934665603L;

        FondEverGreen.peindre(new Peintre() {
            public void rect(int x, int y, int w, int h, int argb) {
                compte[0]++;
                if (g == null || w <= 0 || h <= 0) return;
                g.setColor(new Color(argb, true));
                g.fillRect(x, y, w, h);
            }
        }, largeur, hauteur, temps);

        /* Deuxieme passe pour l'empreinte : la fermeture ci-dessus ne peut
           pas ecrire dans une variable locale, et un tableau d'un element
           pour transporter un long serait du bricolage de plus. */
        final long[] fnv = new long[]{ empreinte };
        FondEverGreen.peindre(new Peintre() {
            public void rect(int x, int y, int w, int h, int argb) {
                long v = fnv[0];
                v = (v ^ x) * 1099511628211L;
                v = (v ^ y) * 1099511628211L;
                v = (v ^ w) * 1099511628211L;
                v = (v ^ h) * 1099511628211L;
                v = (v ^ argb) * 1099511628211L;
                fnv[0] = v;
            }
        }, largeur, hauteur, temps);
        empreinte = fnv[0];

        if (g != null) {
            g.dispose();
            javax.imageio.ImageIO.write(img, "png", new File(sortie));
        }

        System.out.println((compteSeul ? "(compte seul)" : sortie)
            + " " + largeur + "x" + hauteur
            + " t=" + temps
            + " rects=" + compte[0]
            + " plafond=" + FondEverGreen.PLAFOND_RECTS
            + " empreinte=" + Long.toHexString(empreinte));
    }
}
