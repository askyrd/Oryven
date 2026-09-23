package fr.evergreen.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;

/**
 * Base commune des mods d'affichage.
 *
 * Un mod n'a que trois obligations : se dessiner, se mettre a jour, et dire
 * son identifiant. Tout le reste est optionnel.
 */
public abstract class HudMod {

    protected int x = 10;
    protected int y = 10;
    protected int color = 0xE9F0EB;

    public abstract void render(DrawContext context, RenderTickCounter tickCounter);

    public abstract void tick();

    public abstract String getModId();

    /* La position etait fixee a l ecriture du mod et ne bougeait plus.
       Un compteur pose sur l interface d un serveur y restait pour
       toujours : le seul recours etait d eteindre le mod. */
    public int getX() {
        return this.x;
    }

    public int getY() {
        return this.y;
    }

    public void setPosition(int x, int y) {
        this.x = x;
        this.y = y;
    }

    /* La couleur etait, elle aussi, fixee a l ecriture du mod. Trente-
       cinq mods s en choisissent une ; aucune n etait modifiable, alors
       qu une teinte se juge en regardant l ecran de jeu — un jaune
       lisible sur la pierre disparait sur le desert. */
    public int getColor() {
        return this.color;
    }

    public void setColor(int color) {
        this.color = color;
    }

    /**
     * Declare les raccourcis clavier du mod.
     *
     * Appele juste apres la construction, pendant l'initialisation du client.
     * Fabric n'accepte aucun enregistrement de touche au-dela de cette phase,
     * et l'echec est silencieux : la touche n'apparait simplement jamais dans
     * les options, sans le moindre message d'erreur.
     */
    public void registerKeys() {
    }

    public void register() {
        HudRenderer.registerMod(this);
    }

    public boolean isEnabled() {
        return ModManager.isModEnabled(getModId());
    }

    /**
     * Ce mod dessine-t-il quelque chose a l'ecran ?
     *
     * Vrai par defaut, parce que c'est le cas de la grande majorite. Sept
     * mods repondent non : ils agissent par mixin — la couleur d'un pseudo
     * dans le chat, une cape, des particules, l'ecran-titre — et n'ont ni
     * position ni couleur propres.
     *
     * Le tableau de bord s'en sert. Il annoncait dans son commentaire « les
     * mods qui dessinent quelque chose, donc qui se placent », mais ne
     * filtrait que sur l'activation : ces sept-la y apparaissaient comme des
     * blocs qu'on pouvait saisir, deplacer, teinter — sans le moindre effet.
     * Rien ne le disait ; le bloc se deplacait normalement, et seul le
     * retour en jeu revelait que rien n'avait bouge.
     *
     * Le test derive la reponse du code source — un `render` vide — plutot
     * que d'une liste ecrite a cote, qui aurait derive au premier mod ajoute.
     */
    public boolean dessine() {
        return true;
    }

    protected void drawText(DrawContext context, String text, int x, int y, int color) {
        MinecraftClient client = MinecraftClient.getInstance();
        if (client.textRenderer == null) return;
        // Ombre portee active : sur une scene claire — neige, desert, ciel —
        // un texte sans ombre disparait purement et simplement.
        context.drawText(client.textRenderer, text, x, y, color, true);
    }

    protected void drawString(DrawContext context, String text) {
        drawText(context, text, this.x, this.y, this.color);
    }
}
