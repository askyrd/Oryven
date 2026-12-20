package fr.evergreen.mods.screen;

import fr.evergreen.mods.BoutiqueEverGreen;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;

/**
 * Les sections de la boutique : Rarissime (en rouge) tout en haut, puis Noel
 * (les capes sur le theme de Noel : neige, sapin, bonhomme de neige...), puis
 * le reste. Meme regle que le launcher (renderer/app.js, sectionDe).
 *
 * La grille est faite de rangees de `colonnes` cases : chaque section
 * commence par une rangee de titre, et sa derniere rangee est completee de
 * cases vides pour que la suivante reparte a la ligne.
 */
final class SectionsBoutique {

    private static final Pattern NOEL = Pattern.compile(
        "noel|neige|sapin|bonhomme|flocon|glace|snow|\\bice\\b|renne|houx|cadeau|santa|christmas|bonnet|polaire",
        Pattern.CASE_INSENSITIVE);

    private static final String[] TITRES = { "RARISSIME", "NOEL", "LES AUTRES PIECES" };
    private static final int[] COULEURS = { 0xFFE5342F, 0xFF7FD6E8, 0xFF9CAEA7 };

    private SectionsBoutique() { }

    static int de(BoutiqueEverGreen.Piece p) {
        if (p.rarete != null && p.rarete.equalsIgnoreCase("rarissime")) return 0;
        String id = p.id == null ? "" : p.id;
        String nom = p.nom == null ? "" : p.nom;
        if (id.startsWith("capes") && NOEL.matcher(id + " " + nom).find()) return 1;
        return 2;
    }

    static String titre(int section) { return TITRES[section]; }

    static int couleur(int section) { return COULEURS[section]; }

    /** Cases de la grille : une piece, une chaine (titre de section, premiere case de sa rangee) ou null (vide). */
    static List<Object> cellules(List<BoutiqueEverGreen.Piece> pieces, int cols) {
        List<Object> out = new ArrayList<Object>();
        final int[] ordre = { 1, 0, 2 };   // Noel, puis Rarissime, puis le reste
        for (int s : ordre) {
            List<BoutiqueEverGreen.Piece> groupe = new ArrayList<BoutiqueEverGreen.Piece>();
            for (BoutiqueEverGreen.Piece p : pieces) if (de(p) == s) groupe.add(p);
            if (groupe.isEmpty()) continue;
            out.add(s + ":" + titre(s) + "  " + groupe.size());
            for (int i = 1; i < cols; i++) out.add(null);
            out.addAll(groupe);
            while (out.size() % cols != 0) out.add(null);
        }
        return out;
    }

    /** La couleur d'une case-titre (« n:TEXTE »). */
    static int couleurDe(String cellule) {
        return COULEURS[cellule.charAt(0) - '0'];
    }

    static String texteDe(String cellule) {
        return cellule.substring(2);
    }
}
