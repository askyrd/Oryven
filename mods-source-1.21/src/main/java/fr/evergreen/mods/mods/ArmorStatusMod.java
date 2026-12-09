package fr.evergreen.mods.mods;

import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.StyleHud;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.network.ClientPlayerEntity;
import net.minecraft.client.render.RenderTickCounter;
import net.minecraft.entity.EquipmentSlot;
import net.minecraft.item.ItemStack;

/**
 * Durabilite chiffree de chaque piece d'armure et de l'objet en main.
 *
 * La barre native se lit mal en plein affrontement : elle indique une
 * proportion, pas un nombre de coups restants.
 *
 * Note d'implementation : la version precedente appelait
 * getArmorItems().toArray(new ItemStack[0]). getArmorItems() renvoie un
 * Iterable, qui n'a pas de methode toArray — la compilation echouait. On
 * interroge donc chaque emplacement d'equipement nommement, ce qui a
 * l'avantage de garantir l'ordre d'affichage.
 */
public class ArmorStatusMod extends HudMod {

    /** Pour une piece indestructible : il n'y a pas de durabilite a dire. */
    private static final String TIRET = String.valueOf((char) 0x2014);


    private static final EquipmentSlot[] SLOTS = {
        EquipmentSlot.HEAD,
        EquipmentSlot.CHEST,
        EquipmentSlot.LEGS,
        EquipmentSlot.FEET,
        EquipmentSlot.MAINHAND,
    };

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
        final int dernier = opt("main", true) ? SLOTS.length : Math.min(4, SLOTS.length);
        final boolean pourcent = opt("pourcent", true);

        for (int i = 0; i < dernier; i++) {
            ItemStack stack = player.getEquippedStack(SLOTS[i]);
            if (stack.isEmpty()) continue;

            if (stack.isDamageable()) {
                int max = stack.getMaxDamage();
                int left = max - stack.getDamage();
                double part = max > 0 ? (double) left / max : 0;
                int pct = (int) Math.round(part * 100);

                /* Une BARRE, pas un pourcentage seul.

                   « 34 % » demande de lire un nombre puis de le situer ; une
                   barre au tiers se comprend sans lecture — et la durabilite
                   est precisement ce qu'on surveille du coin de l'oeil pendant
                   qu'il se passe autre chose.

                   Les seuils viennent de StyleHud : ce fichier avait les siens,
                   donc la meme usure n'avait pas la meme couleur ici et dans
                   l'arbre 1.8.9. */
                StyleHud.barre(context, this.x, line, 34, LABELS[i], part,
                               pourcent ? (pct + "%") : String.valueOf(left),
                               StyleHud.selonSeuil(pct, 50, 25));
            } else {
                StyleHud.paire(context, this.x, line, LABELS[i], TIRET, 0xFF8B9A93);
            }
            line += StyleHud.hauteurLigne() + 1;
        }

        /* Deduite du dessin plutot que recomptee : line a avance d un pas
           par piece reellement affichee, quelle que soit la branche prise.
           Recompter les pieces ailleurs ferait une seconde regle, qui
           finirait par diverger de celle qui dessine. */
        this.lignesDessinees = (line - this.y) / (StyleHud.hauteurLigne() + 1);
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
        return Math.max(1, lignesDessinees) * (StyleHud.hauteurLigne() + 1);
    }
}
