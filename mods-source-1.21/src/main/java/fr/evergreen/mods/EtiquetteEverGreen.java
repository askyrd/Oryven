package fr.evergreen.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.entity.player.PlayerEntity;
import net.minecraft.text.Text;
import net.minecraft.util.Formatting;

/**
 * La couleur du nom affiche au-dessus d'un joueur.
 *
 * ------------------------------------------------------------------------
 * Ce qui manquait
 * ------------------------------------------------------------------------
 *
 * L'emplacement « nametag » figure au catalogue, se vend, s'equipe, et
 * `CosmeticInstaller.RENDERABLE_SLOTS` le declare rendu en jeu. Il l'etait —
 * en 1.8.9 seulement. L'arbre 1.21 n'avait rien pour lui : un joueur qui
 * achetait une etiquette sur cette version voyait la boutique lui annoncer
 * « Visible en jeu », puis ne voyait rien du tout.
 *
 * ------------------------------------------------------------------------
 * Une couleur, pas un texte
 * ------------------------------------------------------------------------
 *
 * La 1.8.9 encadre le nom de codes « § » parce qu'elle manipule une chaine.
 * Ici le nom est un `Text`, qui porte un STYLE : on copie le texte et on lui
 * pose une couleur. Rien a fermer derriere — pas de « §r » oublie qui
 * deborderait sur ce que le jeu dessine ensuite.
 *
 * Le style vient du catalogue, comme pour les particules, et c'est LUI qui
 * decide — jamais l'identifiant. Les deux sources (le fichier pose par le
 * launcher pour soi, le canal de presence pour les autres) donnent ainsi le
 * meme resultat.
 */
public final class EtiquetteEverGreen {

    private EtiquetteEverGreen() {
    }

    /**
     * Couleur d'un style, ou null s'il n'en a pas.
     *
     * Les memes correspondances qu'en 1.8.9, exprimees en Formatting plutot
     * qu'en codes. Deux styles peuvent partager une couleur — « neon » et
     * « sakura » sont tous deux magenta : la palette du jeu n'a que seize
     * entrees, et forcer une distinction inventerait une couleur que
     * l'icone de la boutique ne montre pas.
     */
    private static Formatting couleurDe(String style) {
        if (style == null) return null;
        return switch (style) {
            case "emerald"   -> Formatting.GREEN;
            case "forest"    -> Formatting.DARK_GREEN;
            case "fire"      -> Formatting.RED;
            case "ice"       -> Formatting.AQUA;
            case "dragon"    -> Formatting.DARK_PURPLE;
            case "galaxy"    -> Formatting.LIGHT_PURPLE;
            case "crystal"   -> Formatting.DARK_AQUA;
            case "shadow"    -> Formatting.DARK_GRAY;
            case "rainbow"   -> Formatting.GOLD;
            case "lightning" -> Formatting.YELLOW;
            case "neon"      -> Formatting.LIGHT_PURPLE;
            case "nature"    -> Formatting.GREEN;
            case "sakura"    -> Formatting.LIGHT_PURPLE;
            case "mystic"    -> Formatting.DARK_PURPLE;
            case "cyber"     -> Formatting.AQUA;
            case "ocean"     -> Formatting.BLUE;
            default          -> null;
        };
    }

    /** Les deux styles qui portaient aussi le gras en 1.8.9. */
    private static boolean gras(String style) {
        return "dragon".equals(style) || "lightning".equals(style);
    }

    /**
     * Le nom a dessiner, colore si ce joueur porte une etiquette.
     *
     * @param entite l'entite dont le nom va etre dessine
     * @param nom    ce que le jeu s'apprete a afficher
     * @return le nom colore, ou celui d'origine
     */
    /** L'icone Oryven a GAUCHE du nom, pour les joueurs qui utilisent Oryven Client. */
    public static Text decorer(Object entite, Text nom) {
        Text t = decorerStyle(entite, nom);
        try {
            if (t != null && entite instanceof PlayerEntity joueur
                && joueur.getGameProfile() != null
                && contientNom(t.getString(), joueur.getGameProfile().name())
                && EverGreenPresence.isBadged(joueur.getGameProfile().id())) {
                return BadgeOryven.devant(t);
            }
        } catch (Throwable ignore) { /* un badge manquant vaut mieux qu'un rendu interrompu */ }
        return t;
    }

    /** Le nom est-il dans la ligne ? Sans codes § ni casse : un serveur qui colore ou capitalise le pseudo reste reconnu. */
    private static boolean contientNom(String ligne, String nom) {
        if (ligne == null || nom == null) return false;
        final String nu = ligne.replaceAll("§.", "").toLowerCase(java.util.Locale.ROOT);
        return nu.contains(nom.toLowerCase(java.util.Locale.ROOT));
    }

    private static Text decorerStyle(Object entite, Text nom) {
        try {
            if (nom == null) return nom;
            if (!ModManager.isModEnabled("cosmeticfx")) return nom;
            if (!(entite instanceof PlayerEntity joueur)) return nom;

            MinecraftClient client = MinecraftClient.getInstance();
            if (client == null) return nom;

            /* Deux sources, comme partout ailleurs : le fichier du launcher
               pour soi, le canal de presence pour les autres. */
            String style;
            if (joueur == client.player) {
                CosmeticState.Piece piece = CosmeticState.get("nametag");
                style = piece == null ? null : piece.style();
            } else {
                if (joueur.getGameProfile() == null) return nom;
                String id = EverGreenPresence.wornBy(joueur.getGameProfile().id(), "nametag");
                if (id == null) return nom;
                int point = id.indexOf('.');
                style = point > 0 && point + 1 < id.length() ? id.substring(point + 1) : null;
            }

            Formatting couleur = couleurDe(style);
            if (couleur == null) return nom;

            final boolean fort = gras(style);
            return nom.copy().styled(s -> {
                var avec = s.withColor(couleur);
                return fort ? avec.withBold(true) : avec;
            });

        } catch (Throwable t) {
            /* Appelee pour chaque entite vivante visible, a chaque image. Une
               erreur qui remonterait d'ici interromprait le rendu du
               personnage entier — et le nom d'origine est toujours une
               reponse acceptable. */
            return nom;
        }
    }
}
