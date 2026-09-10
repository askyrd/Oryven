package fr.evergreen.mods.mods;

import fr.evergreen.mods.EverGreenPresence;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.StyleHud;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;
import net.minecraft.client.MinecraftClient;

/**
 * Repere EverGreen dans la liste des joueurs.
 *
 * Le mod lui-meme n'affiche presque rien : le travail est fait par le mixin
 * sur PlayerListHud. Sa raison d'etre ici est de rendre la fonction
 * activable depuis le launcher comme n'importe quel autre mod, et de
 * signaler discretement quand le service de presence ne repond plus.
 */
public class TabBadgeMod extends HudMod {

    public TabBadgeMod() {
        this.x = 10;
        this.y = 445;
        this.color = 0xE89A5E;
    }

    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
        if (!EverGreenPresence.isDegraded()) return;

        MinecraftClient client = MinecraftClient.getInstance();
        if (client.options != null && client.options.hudHidden) return;

        /* Signale la panne plutot que de laisser croire que personne
           n'utilise EverGreen sur ce serveur.

           En ambre, pas dans la couleur du mod : c'est un AVERTISSEMENT, et
           il se confondait avec les affichages ordinaires. Le libelle porte
           « EverGreen » pour qu'on sache d'ou vient le message — un
           « Presence indisponible » nu laisse chercher lequel des vingt
           mods se plaint. */
        StyleHud.paire(context, this.x, this.y,
                       "EverGreen", "presence indisponible", 0xFFE8B45E);
    }

    @Override
    public void tick() {
    }

    @Override
    public String getModId() {
        return "tabbadge";
    }
}
