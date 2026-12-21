package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.StyleHud;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;
import net.minecraft.client.MinecraftClient;
import net.minecraft.entity.player.ClientPlayerEntity;
import net.minecraft.item.ItemStack;

/**
 * Durabilite chiffree de chaque piece d'armure et de l'objet en main.
 *
 * Pas d'EquipmentSlot ni de getEquippedStack en 1.8.9 : l'armure vit dans le
 * tableau player.inventory.armor, quatre cases dans l'ordre bottes, jambes,
 * torse, casque — c'est l'ordre historique de Minecraft, invariable.
 */
public class ArmorStatusMod extends HudMod {

    /* Du haut vers le bas, comme sur le joueur et comme en 1.21 : armor[] range
       les pieces des bottes au casque, et la liste commencait par les bottes. */
    private static final int[] ORDRE = { 3, 2, 1, 0 };
    private static final String[] LABELS = { "Casque", "Torse", "Jambes", "Bottes", "Main" };

    public ArmorStatusMod() {
        this.x = 10;
        this.y = 175;
    }

    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
        MinecraftClient client = MinecraftClient.getInstance();
        ClientPlayerEntity player = client.player;
        if (player == null) return;

        int line = this.y;

        /* La main n'est pas une piece d'armure, et tout le monde ne veut pas
           la voir ici : l'objet tenu est deja sous les yeux, dans la barre. */
        final int dernier = opt("main", true) ? 5 : 4;
        final boolean pourcent = opt("pourcent", true);

        for (int i = 0; i < dernier; i++) {
            ItemStack stack = (i < 4) ? player.inventory.armor[ORDRE[i]] : player.inventory.getMainHandStack();
            if (stack == null) continue;

            String texte = "\u2014";
            int encre = 0xFF8B9A93;
            if (stack.isDamageable()) {
                int max = stack.getMaxDamage();
                int left = max - stack.getDamage();
                double part = max > 0 ? (double) left / max : 0;
                int pct = (int) Math.round(part * 100);
                texte = pourcent ? (pct + "%") : String.valueOf(left);
                encre = StyleHud.selonSeuil(pct, 50, 25);
            }
            /* L'icone de la piece, puis sa durabilite : on voit tout de suite laquelle s'use. */
            StyleHud.ligneObjet(context, this.x, line, stack, texte, encre);
            line += StyleHud.HAUTEUR_OBJET + 1;
        }

        /* Deduite du dessin plutot que recomptee : line a avance d un pas
           par piece reellement affichee, quelle que soit la branche prise.
           Recompter les pieces ailleurs ferait une seconde regle, qui
           finirait par diverger de celle qui dessine. */
        this.lignesDessinees = (line - this.y) / (StyleHud.HAUTEUR_OBJET + 1);
    }

    @Override
    public void tick() {
    }

    @Override
    public java.util.List<Reglage> reglages() {
        return Reglage.liste(
            Reglage.bascule("main", "Inclure l'objet en main",
                "Il est deja visible dans la barre d'objets", true),
            Reglage.bascule("pourcent", "Durabilite en pourcents",
                "Sinon, les points restants", true));
    }

    @Override
    public String getModId() {
        return "armorstatus";
    }

    /* Combien de lignes la derniere image a dessinees.
       Mesure, pas devinee : le nombre depend de ce que le joueur porte
       ou de qui l entoure, et varie d une seconde a l autre. */
    private int lignesDessinees = 1;

    @Override
    public int hauteur() {
        return Math.max(1, lignesDessinees) * (StyleHud.HAUTEUR_OBJET + 1);
    }
}
