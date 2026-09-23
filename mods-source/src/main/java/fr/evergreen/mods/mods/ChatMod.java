package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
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
    public static Text decorate(Text original) {
        if (original == null) return null;
        return new LiteralText("[" + LocalTime.now().format(STAMP) + "] " + original.asFormattedString());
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
    public String getModId() {
        return "chat";
    }
}
