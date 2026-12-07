package fr.evergreen.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.text.ClickEvent;
import net.minecraft.text.HoverEvent;
import net.minecraft.text.MutableText;
import net.minecraft.text.Text;
import net.minecraft.util.Formatting;

import java.awt.Toolkit;
import java.awt.datatransfer.DataFlavor;
import java.awt.datatransfer.Transferable;
import java.awt.image.BufferedImage;
import java.io.File;
import java.nio.file.Files;
import java.nio.file.Path;

/**
 * Ce qu'on peut faire d'une capture, au moment ou on vient de la prendre.
 *
 * ------------------------------------------------------------------------
 * Pourquoi dans le CHAT et non dans un panneau flottant
 * ------------------------------------------------------------------------
 *
 * En jeu, la souris appartient au jeu : elle tourne la camera, elle ne
 * clique pas des boutons. Un panneau flottant dans le HUD serait donc
 * decoratif — il faudrait relacher le curseur pour l'atteindre, c'est-a-dire
 * ouvrir un menu, c'est-a-dire exactement ce qu'on voulait eviter.
 *
 * Le chat, lui, est deja cliquable, et vanilla y met deja son message de
 * capture. On greffe nos actions dessus : le geste devient « je vois le
 * message, je clique », sans rien changer aux habitudes.
 *
 * ------------------------------------------------------------------------
 * Pourquoi « Ouvrir » et non « Enregistrer »
 * ------------------------------------------------------------------------
 *
 * La capture est DEJA sur le disque quand ce message s'affiche — c'est
 * Minecraft qui l'y a mise, avant de prevenir. Un bouton « Enregistrer »
 * n'aurait donc rien a faire : soit il ne ferait rien, soit il copierait le
 * fichier a cote de lui-meme. Dans les deux cas il mentirait sur ce qui
 * vient de se passer.
 *
 * « Ouvrir » revele le fichier la ou il est. C'est le geste qu'on veut
 * vraiment : retrouver l'image pour la joindre ailleurs.
 */
public final class CaptureEverGreen {

    /* Un SERVEUR peut envoyer un message portant un ClickEvent RunCommand
     * « /evergreen-capture supprimer <nom> ». En 1.21.11, Fabric execute les
     * commandes CLIENT d'un clic en tete de runClickEventCommand, sans l'ecran
     * de confirmation de vanilla (fabric-command-api-v2,
     * ClientPacketListenerMixin) : un clic sur un lien piege effacait une
     * capture — ou tout fichier du dossier screenshots — que le joueur
     * n'avait jamais montree. La 1.8.9 a ete corrigee ainsi ; cet arbre ne
     * l'etait pas.
     *
     * La suppression exige donc deux choses que seul ce client connait : un
     * jeton tire au hasard pour la session, que le serveur ne voit jamais
     * (une commande client ne part pas au serveur), et un nom de capture que
     * le client a lui-meme produite pendant la session. */
    private static final String JETON =
        new java.math.BigInteger(80, new java.security.SecureRandom()).toString(36);
    private static final java.util.Set<String> PRODUITES =
        java.util.Collections.synchronizedSet(new java.util.HashSet<String>());

    private CaptureEverGreen() {
    }

    /**
     * Le message enrichi, a partir de celui de Minecraft.
     *
     * On ne reecrit PAS le message vanilla : il porte deja le nom du fichier
     * et le lien pour l'ouvrir, traduits dans la langue du joueur. On lui
     * ajoute une ligne d'actions.
     *
     * @param original  ce que Minecraft allait afficher
     * @param fichier   la capture, ou null si on n'a pas su la retrouver
     */
    public static Text enrichir(Text original, Path fichier) {
        if (fichier == null) return original;

        PRODUITES.add(fichier.getFileName().toString());

        MutableText out = Text.empty().append(original);
        out.append(Text.literal("\n"));

        out.append(action("⎘ Copier", Formatting.AQUA,
            "Copier l'image dans le presse-papiers",
            "/evergreen-capture copier " + fichier.getFileName()));

        out.append(Text.literal("   ").formatted(Formatting.DARK_GRAY));

        /* L'ouverture passe par le clic natif du jeu : il connait deja le
           chemin absolu et sait le confier au systeme. Un detour par une
           commande n'apporterait rien. */
        out.append(Text.literal("⎙ Ouvrir")
            .styled(s -> s.withColor(Formatting.GREEN)
                .withClickEvent(new ClickEvent.OpenFile(fichier.toFile()))
                .withHoverEvent(new HoverEvent.ShowText(
                    Text.literal("Ouvrir la capture")))));

        out.append(Text.literal("   ").formatted(Formatting.DARK_GRAY));

        out.append(action("✖ Supprimer", Formatting.RED,
            "Supprimer definitivement cette capture",
            "/evergreen-capture supprimer " + JETON + " " + fichier.getFileName()));

        return out;
    }

    private static MutableText action(String libelle, Formatting couleur,
                                      String infobulle, String commande) {
        return Text.literal(libelle).styled(s -> s
            .withColor(couleur)
            .withClickEvent(new ClickEvent.RunCommand(commande))
            .withHoverEvent(new HoverEvent.ShowText(Text.literal(infobulle))));
    }

    /* ------------------------------------------------------------------ */

    /** Le dossier des captures du jeu courant. */
    private static Path dossier() {
        MinecraftClient c = MinecraftClient.getInstance();
        if (c == null || c.runDirectory == null) return null;
        return c.runDirectory.toPath().resolve("screenshots");
    }

    /**
     * Resout un NOM DE FICHIER en chemin, sans jamais sortir du dossier.
     *
     * Le nom arrive d'une commande, donc d'une chaine que le joueur peut
     * taper lui-meme. Sans cette resolution, un « ../../config.json »
     * laisserait supprimer n'importe quoi sur le disque depuis le chat.
     */
    private static Path resoudre(String nom) {
        Path base = dossier();
        if (base == null || nom == null || nom.isEmpty()) return null;

        Path vise = base.resolve(nom).normalize();
        if (!vise.startsWith(base.normalize())) return null;
        return Files.isRegularFile(vise) ? vise : null;
    }

    /**
     * Copie l'IMAGE dans le presse-papiers, pas son chemin.
     *
     * Copier le chemin serait plus simple et presque inutile : ce qu'on veut,
     * c'est coller l'image dans une conversation. Le presse-papiers du
     * systeme accepte une image ; on la lui donne.
     */
    public static String copier(String nom) {
        Path p = resoudre(nom);
        if (p == null) return "Capture introuvable.";

        try {
            BufferedImage img = javax.imageio.ImageIO.read(p.toFile());
            if (img == null) return "Capture illisible.";

            Toolkit.getDefaultToolkit().getSystemClipboard()
                .setContents(new ImagePresse(img), null);
            return "Capture copiee — colle-la ou tu veux.";
        } catch (Throwable t) {
            /* Presse-papiers indisponible : cela arrive sur une session sans
               environnement graphique, ou quand un autre programme le tient.
               On le DIT plutot que de laisser croire a une reussite. */
            return "Copie impossible (presse-papiers indisponible).";
        }
    }

    /**
     * Supprime la capture. Irreversible, et le message le dit.
     *
     * @param jetonEtNom « <jeton de session> <nom> », tel que enrichir() l'a
     *                   pose dans le lien ; toute autre forme est refusee.
     */
    public static String supprimer(String jetonEtNom) {
        if (jetonEtNom == null) return "Suppression refusee.";
        String brut = jetonEtNom.trim();
        int espace = brut.indexOf(' ');
        if (espace <= 0) return "Suppression refusee.";
        String jeton = brut.substring(0, espace);
        String nom = brut.substring(espace + 1).trim();
        if (!JETON.equals(jeton) || !PRODUITES.contains(nom)) {
            return "Suppression refusee : ce lien ne vient pas de ce client.";
        }

        Path p = resoudre(nom);
        if (p == null) return "Capture introuvable.";

        try {
            Files.delete(p);
            PRODUITES.remove(nom);
            return "Capture supprimee.";
        } catch (Exception e) {
            return "Suppression impossible : " + e.getMessage();
        }
    }

    /** Un porteur d'image pour le presse-papiers du systeme. */
    private record ImagePresse(BufferedImage image) implements Transferable {
        @Override
        public DataFlavor[] getTransferDataFlavors() {
            return new DataFlavor[] { DataFlavor.imageFlavor };
        }

        @Override
        public boolean isDataFlavorSupported(DataFlavor flavor) {
            return DataFlavor.imageFlavor.equals(flavor);
        }

        @Override
        public Object getTransferData(DataFlavor flavor) {
            return image;
        }
    }

    /* ------------------------------------------------------------------ */

    /**
     * Retrouve le fichier a partir du message de Minecraft.
     *
     * Le message vanilla porte deja un clic « ouvrir ce fichier » : le chemin
     * y est, il suffit de le lire. C'est plus sur que de chercher le fichier
     * le plus recent du dossier — deux captures prises coup sur coup, ou une
     * autre application qui ecrit la, et on designerait la mauvaise.
     */
    public static Path fichierDe(Text message) {
        if (message == null) return null;
        try {
            ClickEvent e = message.getStyle() != null
                ? message.getStyle().getClickEvent() : null;

            if (e == null) {
                for (Text part : message.getSiblings()) {
                    Path p = fichierDe(part);
                    if (p != null) return p;
                }
                return null;
            }
            if (e instanceof ClickEvent.OpenFile of) {
                return new File(of.path()).toPath();
            }
        } catch (Throwable ignore) {
            /* Forme de message inattendue : on renonce aux actions et on
               laisse le message vanilla tel quel. */
        }
        return null;
    }
}
