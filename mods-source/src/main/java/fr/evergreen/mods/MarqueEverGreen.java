package fr.evergreen.mods;

/**
 * La marque que le client annonce aux serveurs.
 *
 * ------------------------------------------------------------------------
 * Ce qu'elle change, concretement
 * ------------------------------------------------------------------------
 *
 * A la connexion, le client envoie une charge utile sur le canal
 * « MC|Brand ». Beaucoup de serveurs l'affichent — « Askyrd a rejoint avec
 * fabric » — et c'est ce « fabric » qu'on remplace.
 *
 * Fabric Loader fournit sa propre `net.minecraft.client.ClientBrandRetriever`
 * a la place de celle du jeu, et la sienne rend « fabric ». On ne touche pas
 * a cette classe : `ClientBrandMixin` redirige l'APPEL, a l'interieur de
 * `ClientPlayNetworkHandler.onGameJoin`, qui est du code de Minecraft et
 * donc transformable. La classe du chargeur reste intacte.
 *
 * ------------------------------------------------------------------------
 * Ce que ce n'est pas
 * ------------------------------------------------------------------------
 *
 * Ce n'est pas un moyen de se faire passer pour un client vanilla. La marque
 * dit ce qu'on est — un client modifie nomme — la ou « fabric » ne disait
 * que le chargeur employe. Un serveur qui refuse les clients modifies
 * refusait deja « fabric » ; il refusera celui-ci pour la meme raison, et
 * c'est la bonne reponse.
 *
 * La marque n'est pas non plus une preuve : n'importe quel client peut
 * annoncer n'importe quoi. Rien du cote serveur ne doit reposer dessus, et
 * la licence EverGreen ne le fait pas — elle passe par le relais.
 */
public final class MarqueEverGreen {

    /** Repli si le launcher n'a pas dit sa version. */
    private static final String NOM = "EverGreen Client";

    private MarqueEverGreen() {
    }

    /**
     * Ce que le serveur verra.
     *
     * Volontairement court et sans caractere exotique : cette chaine finit
     * dans des journaux, des messages de connexion et parfois des noms de
     * fichiers. « EverGreen Client 1.24.0 » se lit partout.
     */
    public static String nom() {
        String version = ModManager.versionLauncher();
        if (version == null || version.isEmpty()) return NOM;
        return NOM + " " + version;
    }
}
