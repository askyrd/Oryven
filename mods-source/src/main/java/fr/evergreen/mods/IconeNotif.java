package fr.evergreen.mods;

import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.screen.Draw;

/** L'icone d'une notification en jeu. 1.8.9 : pas de police a images, donc l'initiale du type. */
final class IconeNotif {
    private IconeNotif() {}

    static void dessiner(DrawContext ctx, String type, int accent, int x, int y) {
        Draw.centered(ctx, initiale(type), x + 12, y + 8, accent);
    }

    private static String initiale(String type) {
        if ("message".equals(type)) return "M";
        if ("ami".equals(type)) return "A";
        if ("groupe".equals(type)) return "G";
        if ("coins".equals(type) || "achat".equals(type)) return "$";
        if ("cadeau".equals(type)) return "+";
        if ("bannissement".equals(type)) return "!";
        if ("licence".equals(type)) return "L";
        return "i";
    }
}
