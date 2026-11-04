package fr.evergreen.mods.mods;

import fr.evergreen.mods.EverGreenPresence;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.StyleHud;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;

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
        if (!opt("avertir", true)) return;
        if (!EverGreenPresence.isDegraded()) return;

        MinecraftClient client = MinecraftClient.getInstance();
        if (client.options != null && client.options.hudHidden) return;

        // Signale la panne plutot que de laisser croire que personne
        // n'utilise EverGreen sur ce serveur.
        /* En AMBRE, et non dans la couleur du mod : c'est un
           AVERTISSEMENT, et il se confondait avec les compteurs ordinaires —
           on pouvait lire la ligne sans voir qu'elle signalait une panne.

           Le libelle porte « EverGreen » pour qu'on sache d'ou vient le
           message : un « presence indisponible » nu laisse chercher lequel
           des vingt mods se plaint.

           La 1.8.9 avait recu les deux ; la 1.21 n'avait ni l'un ni l'autre. */
        StyleHud.paire(context, this.x, this.y,
                       "EverGreen", "presence indisponible", 0xFFE8B45E);
    }

    @Override
    public void tick() {
    }

    @Override
    public java.util.List<fr.evergreen.mods.Reglage> reglages() {
        /* Ce mod est « toujours actif » : il porte l'identite du client, et
         * son interrupteur n'est pas offert. Mais ce qu'il AFFICHE, lui, peut
         * se taire.
         *
         * L'avertissement ne parait que lorsque la presence est en panne —
         * donc rarement, et sur des serveurs ou l'on n'y peut rien. Qui joue
         * surtout sur un serveur tiers le verra sans cesse pour une
         * information qu'il connait deja, et il n'avait aucun moyen de
         * l'eteindre : le mod etant toujours actif, l'ecran des mods ne lui
         * offrait meme pas de ligne. */
        return fr.evergreen.mods.Reglage.liste(
            fr.evergreen.mods.Reglage.bascule("avertir",
                "Signaler les pannes de presence",
                "Quand le relais ne repond pas, les badges disparaissent", true));
    }

    @Override
    public String getModId() {
        return "tabbadge";
    }
}
