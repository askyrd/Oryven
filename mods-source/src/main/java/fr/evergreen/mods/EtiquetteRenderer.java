package fr.evergreen.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.entity.Entity;
import net.minecraft.entity.player.PlayerEntity;

/**
 * Etiquettes : le nom affiche au-dessus du joueur.
 *
 * ------------------------------------------------------------------------
 * Pourquoi de la couleur, et pas de symbole
 * ------------------------------------------------------------------------
 *
 * La tentation etait d'encadrer le pseudo d'ornements — une etoile, un
 * losange, une couronne. La police de la 1.8.9 ne les rend pas tous : un
 * glyphe absent s'affiche en carre blanc, et le joueur aurait paye pour un
 * carre blanc.
 *
 * La couleur, elle, est garantie : les seize codes § existent depuis
 * toujours et se voient de loin, ce qui est precisement l'usage d'une
 * etiquette. Deux styles ajoutent le gras, qui l'est tout autant.
 *
 * ------------------------------------------------------------------------
 * Ce que cette classe ne fait pas
 * ------------------------------------------------------------------------
 *
 * Elle ne touche ni au pseudo ni a ce que le serveur a decide d'afficher :
 * elle enveloppe le texte que le jeu s'apprete a dessiner. Un serveur qui
 * prefixe un grade garde son prefixe, et le « §r » final rend la main a ce
 * qui suit.
 *
 * Elle ne s'applique jamais a autre chose qu'un joueur. Un zombie nomme n'a
 * pas d'etiquette EverGreen.
 */
public final class EtiquetteRenderer {

    private EtiquetteRenderer() {
    }

    /**
     * Code couleur § d'un style.
     *
     * Meme principe que `CosmeticParticlesMod.particleFor` : c'est le STYLE
     * qui decide, pas l'identifiant, pour que les deux sources — le fichier
     * du launcher et le canal de presence — donnent le meme resultat.
     */
    private static String codeDe(String style) {
        if (style == null) return null;
        switch (style) {
            case "emerald":   return "§a";        // vert clair
            case "forest":    return "§2";        // vert fonce
            case "fire":      return "§c";        // rouge clair
            case "ice":       return "§b";        // cyan
            case "dragon":    return "§5§l"; // violet, gras
            case "galaxy":    return "§d";        // magenta
            case "crystal":   return "§3";        // cyan fonce
            case "shadow":    return "§8";        // gris fonce
            case "rainbow":   return "§6";        // orange
            case "lightning": return "§e§l"; // jaune, gras
            case "neon":      return "§d";        // magenta
            case "nature":    return "§a";        // vert clair
            case "sakura":    return "§d";        // magenta
            case "mystic":    return "§5";        // violet
            case "cyber":     return "§b";        // cyan
            case "ocean":     return "§9";        // bleu
            default:          return null;
        }
    }

    /**
     * Le texte a dessiner, decore si le joueur porte une etiquette.
     *
     * @param entity l'entite dont le nom va etre dessine
     * @param texte  ce que le jeu s'apprete a afficher
     * @return le texte enveloppe, ou le texte d'origine
     */
    public static String decorer(Entity entity, String texte) {
        final String colore = decorerStyle(entity, texte);
        try {
            if (colore != null && !colore.isEmpty() && entity instanceof PlayerEntity
                && ((PlayerEntity) entity).getGameProfile() != null
                && contientNom(colore, ((PlayerEntity) entity).getGameProfile().getName())
                && EverGreenPresence.isBadged(((PlayerEntity) entity).getGameProfile().getId())) {
                /* Seulement la ligne du NOM : la ligne « 20 ♥ » (objectif sous le nom) passe par ici aussi et ne doit pas porter de badge. */
                /* Place du badge : MARQUE (sans largeur) puis deux espaces, que le dessin remplace par l'icone. */
                return BadgeOryven.MARQUE + "   " + colore;   // 3 espaces : l'icone (8) + un jour avant le grade
            }
        } catch (Throwable ignore) {
            /* Un badge manquant vaut mieux qu'un rendu interrompu. */
        }
        return colore;
    }

    /** Le nom est-il dans la ligne ? Sans codes § ni casse : un serveur qui colore ou capitalise le pseudo reste reconnu. */
    private static boolean contientNom(String ligne, String nom) {
        if (ligne == null || nom == null) return false;
        final String nu = ligne.replaceAll("§.", "").toLowerCase(java.util.Locale.ROOT);
        return nu.contains(nom.toLowerCase(java.util.Locale.ROOT));
    }

    private static String decorerStyle(Entity entity, String texte) {
        try {
            if (texte == null || texte.isEmpty()) return texte;
            if (!ModManager.isModEnabled("cosmeticfx")) return texte;
            if (!(entity instanceof PlayerEntity)) return texte;

            MinecraftClient client = MinecraftClient.getInstance();
            if (client == null) return texte;

            /* Deux sources, comme partout ailleurs : le fichier du launcher
               pour soi, le canal de presence pour les autres. */
            String style;
            if (entity == client.player) {
                CosmeticState.Piece piece = CosmeticState.get("nametag");
                style = piece == null ? null : piece.style;
            } else {
                PlayerEntity autre = (PlayerEntity) entity;
                if (autre.getGameProfile() == null) return texte;
                String id = EverGreenPresence.wornBy(autre.getGameProfile().getId(), "nametag");
                style = id == null ? null : CosmeticLibrary.style(id);
            }

            String code = codeDe(style);
            if (code == null) return texte;

            /* Le « §r » final rend la main : sans lui, la couleur deborderait
               sur ce que le jeu dessine ensuite. */
            return code + texte + "§r";

        } catch (Throwable t) {
            /* Cette methode tourne pour chaque nom affiche a l'ecran. Une
               erreur qui remonterait interromprait le rendu — et le nom
               d'origine est toujours une reponse acceptable. */
            return texte;
        }
    }
}
