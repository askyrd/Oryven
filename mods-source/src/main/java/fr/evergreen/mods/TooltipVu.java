package fr.evergreen.mods;

/** Memorise qu'une infobulle d'objet vient d'etre dessinee, pour que les effets de potion ne passent pas par-dessus. */
public final class TooltipVu {

    private static long dernier = 0L;

    private TooltipVu() {
    }

    public static void marquer() {
        dernier = System.nanoTime();
    }

    public static boolean recent() {
        return System.nanoTime() - dernier < 60_000_000L;
    }
}
