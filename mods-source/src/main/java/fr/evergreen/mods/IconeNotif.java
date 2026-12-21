package fr.evergreen.mods;

import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.screen.Draw;

/** L'icone d'une notification en jeu : un pictogramme 9 x 9 (poses a l'echelle 2) par famille. */
final class IconeNotif {
    private IconeNotif() {}

    private static final String[] BULLE = {
        ".#######.", "#########", "#########", "#########", "#########", ".#######.", "..###....", "..##.....", "..#......" };
    private static final String[] PIECES = {
        "..#####..", ".#######.", "..#####..", ".#######.", "..#####..", ".#######.", "..#####..", ".#######.", "..#####.." };
    private static final String[] SAC = {
        "...###...", "..#...#..", "..#...#..", ".#######.", "#########", "#########", "#########", "#########", ".#######." };
    private static final String[] CLOCHE = {
        "....#....", "...###...", "..#####..", "..#####..", "..#####..", ".#######.", "#########", "...###...", "........." };
    private static final String[] PERSONNE = {
        "...###...", "..#####..", "..#####..", "...###...", ".#######.", "#########", "#########", "#########", "........." };
    private static final String[] ALERTE = {
        "...###...", "...###...", "...###...", "...###...", "...###...", ".........", "...###...", "...###...", "........." };
    private static final String[] VALIDE = {
        ".........", "........#", ".......##", "#.....##.", "##...##..", ".##.##...", "..###....", "...#.....", "........." };

    static void dessiner(DrawContext ctx, String type, int couleur, int x, int y) {
        final String[] m = motif(type);
        final int ox = x + 3, oy = y + 3;
        for (int j = 0; j < 9; j++) {
            final String ligne = m[j];
            int debut = -1;
            for (int i = 0; i <= 9; i++) {
                final boolean plein = i < 9 && ligne.charAt(i) == '#';
                if (plein && debut < 0) debut = i;
                if (!plein && debut >= 0) {
                    Draw.rect(ctx, ox + debut * 2, oy + j * 2, (i - debut) * 2, 2, couleur);
                    debut = -1;
                }
            }
        }
    }

    private static String[] motif(String type) {
        if ("message".equals(type)) return BULLE;
        if ("ami".equals(type) || "groupe".equals(type)) return PERSONNE;
        if ("coins".equals(type)) return PIECES;
        if ("achat".equals(type) || "cadeau".equals(type)) return SAC;
        if ("bannissement".equals(type)) return ALERTE;
        if ("licence".equals(type)) return VALIDE;
        return CLOCHE;
    }
}
