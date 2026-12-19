package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.ModManager;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;

/**
 * Glint : retire la brillance violette des objets enchantes.
 *
 * Seul le RENDU change : l'enchantement reste sur l'objet, avec tous ses
 * effets et sa ligne dans l'infobulle. GlintMixin fait repondre « pas de
 * brillance » a ItemStack, ce qui couvre l'objet tenu, l'inventaire, les
 * objets au sol et l'armure portee.
 *
 * Rien n'est dessine : c'est un reglage du rendu, pas un element du HUD.
 */
public class GlintMod extends HudMod {

    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
    }

    @Override
    public boolean dessine() {
        return false;
    }

    @Override
    public void tick() {
    }

    /** Vrai quand la brillance des enchantements doit etre retiree. */
    public static boolean actif() {
        return ModManager.isModEnabled("glint");
    }

    @Override
    public String getModId() {
        return "glint";
    }
}
