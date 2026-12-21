package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;
import net.minecraft.text.LiteralText;
import net.minecraft.text.Text;

import java.time.LocalTime;
import java.time.format.DateTimeFormatter;

/**
 * Horodate les messages du chat.
 *
 * Savoir qu'un message date de trois minutes ou de trois secondes change son
 * sens : une demande d'aide perimee n'appelle pas la meme reaction. Le chat
 * natif n'affiche aucune heure.
 *
 * Le prefixe est ajoute a l'affichage seulement, via ChatHudMixin. Voir son
 * commentaire pour l'incertitude sur la cible reelle en 1.8.9.
 */
public class ChatMod extends HudMod {

    private static final DateTimeFormatter STAMP = DateTimeFormatter.ofPattern("HH:mm");
    private static final DateTimeFormatter STAMP_12 = DateTimeFormatter.ofPattern("h:mm a");

    public ChatMod() {
        this.x = 10;
        this.y = 355;
        this.color = 0xA8B7B0;
    }

    /**
     * Construit le texte affiche a partir du message recu.
     *
     * Appele par le mixin pose sur ChatHud.
     */
    /* STATIQUE, appelee par le mixin : elle n'a pas d'instance sous
       la main, et passe donc par ModManager pour lire ses propres
       reglages. C'est le seul endroit du depot ou un reglage est lu
       hors d'un HudMod, et c'est la forme du mixin qui l'impose. */
    public static Text decorate(Text original) {
        if (original == null) return null;
        if (!"1".equals(fr.evergreen.mods.ModManager.option("chat", "horodatage", "1"))) {
            return original;
        }
        java.time.format.DateTimeFormatter f =
            "12".equals(fr.evergreen.mods.ModManager.option("chat", "format", "24"))
                ? STAMP_12 : STAMP;
        /* Le message est AJOUTE derriere l'heure, pas aplati en chaine :
           asFormattedString() ne garde que les couleurs, et perdait les
           ClickEvent / HoverEvent — liens, boutons [Copier] des captures,
           commandes cliquables des serveurs. */
        Text out = new LiteralText("[" + LocalTime.now().format(f) + "] ");
        out.append(original);
        return out;
    }

    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
    }

    /** Agit par mixin : rien a placer, rien a teinter. */
    @Override
    public boolean dessine() {
        return false;
    }

    @Override
    public void tick() {
    }

    @Override
    public java.util.List<Reglage> reglages() {
        return Reglage.liste(
            Reglage.curseur("taille", "Taille du chat",
                "En pourcents de la taille du jeu", 40, 100, 5, 80),
            Reglage.curseur("historique", "Historique du chat",
                "Lignes gardees en memoire (le maximum = illimite ; le jeu en garde 100)", 100, 5100, 100, 5100),
            Reglage.bascule("horodatage", "Horodater les messages",
                "« [14:32] » devant chaque ligne du chat", true),
            Reglage.choix("format", "Format de l'heure",
                "Sur 24 heures ou sur 12",
                new String[] { "24", "12" },
                new String[] { "24 h", "12 h" }, "24"));
    }

    /**
     * Le multiplicateur de taille du chat : 1 mod eteint, sinon le reglage
     * « taille » (50 a 100 %). ChatHudMixin l'applique a l'echelle que le
     * chat demande au jeu — dessin ET clics, qui passent par la meme
     * methode : un chat reduit reste cliquable la ou il est dessine.
     */
    /** Nombre de lignes gardees : 100 mod eteint (le jeu), sinon le reglage ; 5100 et plus = illimite. */
    public static int limiteHistorique() {
        if (!fr.evergreen.mods.ModManager.isModEnabled("chat")) return 100;
        int n;
        try {
            n = Integer.parseInt(fr.evergreen.mods.ModManager.option("chat", "historique", "5100"));
        } catch (NumberFormatException e) {
            n = 5100;
        }
        if (n >= 5100) return Integer.MAX_VALUE;
        return Math.max(100, n);
    }

    public static float facteurTaille() {
        if (!fr.evergreen.mods.ModManager.isModEnabled("chat")) return 1.0f;
        int pct;
        try {
            pct = Integer.parseInt(fr.evergreen.mods.ModManager.option("chat", "taille", "80"));
        } catch (NumberFormatException e) {
            pct = 80;
        }
        return Math.max(40, Math.min(100, pct)) / 100.0f;
    }

    @Override
    public String getModId() {
        return "chat";
    }
}
