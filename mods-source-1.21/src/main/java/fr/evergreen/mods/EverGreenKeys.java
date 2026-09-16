package fr.evergreen.mods;

import net.minecraft.client.option.KeyBinding;
import net.minecraft.util.Identifier;

/**
 * La categorie sous laquelle nos raccourcis apparaissent dans les commandes.
 *
 * ------------------------------------------------------------------------
 * Ce qui a change depuis la 1.8.9
 * ------------------------------------------------------------------------
 *
 * La categorie d'un raccourci etait une CHAINE, librement inventee :
 *
 *     new KeyBinding("key.evergreen.zoom", KEYSYM, GLFW_KEY_C,
 *                    "category.evergreen")
 *
 * En 1.21.11 c'est un objet, `KeyBinding.Category`, construit depuis un
 * Identifier et enregistre au passage par `create()`. Passer la chaine ne
 * compile plus — et c'est tant mieux : deux mods qui ecrivaient la meme
 * chaine a une lettre pres se retrouvaient dans deux categories distinctes,
 * sans que rien ne le signale.
 *
 * ------------------------------------------------------------------------
 * Pourquoi une classe plutot qu'un appel repete
 * ------------------------------------------------------------------------
 *
 * `create()` enregistre la categorie dans une liste statique. L'appeler dans
 * chacun des trois mods creerait trois entrees pour le meme identifiant.
 * Une seule constante, creee une fois au premier acces, evite la question.
 *
 * Le libelle affiche vient du fichier de langue, sous la cle derivee de
 * l'identifiant. Il n'y a donc rien a traduire ici.
 */
public final class EverGreenKeys {

    private EverGreenKeys() {
    }

    /** Sous laquelle tous les raccourcis d'EverGreen se rangent. */
    public static final KeyBinding.Category CATEGORIE =
        KeyBinding.Category.create(Identifier.of("evergreen", "principal"));
}
