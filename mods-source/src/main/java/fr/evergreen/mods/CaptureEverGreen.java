package fr.evergreen.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.text.ClickEvent;
import net.minecraft.text.HoverEvent;
import net.minecraft.text.LiteralText;
import net.minecraft.text.Text;

import java.awt.Toolkit;
import java.awt.datatransfer.StringSelection;
import java.io.File;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;

/**
 * Copier, ouvrir, supprimer une capture — depuis le message du jeu.
 *
 * ------------------------------------------------------------------------
 * Pourquoi la 1.8.9 ne l'avait pas
 * ------------------------------------------------------------------------
 *
 * L'arbre 1.21 a ces actions depuis un moment. Ici, « screenshot » figurait
 * dans INDISPONIBLES — la liste des mods au catalogue qui n'ont aucun effet,
 * marques « SANS EFFET » dans l'ecran des mods. C'etait honnete, et ca
 * restait une case vide.
 *
 * La raison tenait a une seule chose : la 1.21 accroche ses actions a des
 * commandes client enregistrees par ClientCommandRegistrationCallback, que
 * LegacyFabric n'a pas. Rien d'autre ne manquait.
 *
 * ------------------------------------------------------------------------
 * Comment on s'en passe
 * ------------------------------------------------------------------------
 *
 * Un ClickEvent RUN_COMMAND ne fait rien d'autre que FAIRE TAPER une ligne
 * au joueur. On pose donc une ligne reconnaissable, et ChatCommandeMixin
 * l'intercepte a la sortie, avant qu'elle ne parte au serveur. Le serveur ne
 * voit jamais rien : ni la commande, ni un message rate.
 *
 * Le prefixe est volontairement improbable. Une ligne qu'un joueur pourrait
 * taper par accident serait avalee en silence, et il chercherait longtemps
 * pourquoi son message n'arrive pas.
 *
 * ------------------------------------------------------------------------
 * Le nom du fichier, jamais un chemin
 * ------------------------------------------------------------------------
 *
 * Les actions voyagent avec le NOM de la capture, pas son chemin. Le nom est
 * ensuite resolu dans le dossier des captures, et le resultat doit y rester
 * — un « .. » dans la ligne interceptee ferait sinon supprimer un fichier
 * ailleurs sur le disque. La ligne vient du chat : on la traite comme telle.
 */
public final class CaptureEverGreen {

    /** Improbable a taper par accident, et reconnaissable d'un coup d'oeil. */
    public static final String PREFIXE = "/evergreen-capture ";

    private CaptureEverGreen() {
    }

    /**
     * Le message du jeu, suivi des trois actions.
     *
     * On AJOUTE au message original plutot que de le reecrire : sa
     * formulation, sa traduction et le nom du fichier restent ceux de
     * Minecraft, dans la langue du joueur. Le reecrire aurait voulu dire le
     * retraduire, et le voir se perimer a chaque version.
     */
    public static Text enrichir(Text original, Path fichier) {
        if (original == null || fichier == null) return original;

        String nom = fichier.getFileName().toString();

        Text out = original;
        out.append(new LiteralText("  "));
        out.append(action("§b[Copier]", PREFIXE + "copier " + nom,
                          "Copier l'image dans le presse-papiers"));
        out.append(new LiteralText(" "));
        out.append(ouvrir("§a[Ouvrir]", fichier.toFile(),
                          "Ouvrir la capture"));
        out.append(new LiteralText(" "));
        out.append(action("§c[Supprimer]", PREFIXE + "supprimer " + nom,
                          "Effacer definitivement cette capture"));
        return out;
    }

    private static Text action(String libelle, String ligne, String infobulle) {
        LiteralText t = new LiteralText(libelle);
        t.getStyle()
         .setClickEvent(new ClickEvent(ClickEvent.Action.RUN_COMMAND, ligne))
         .setHoverEvent(new HoverEvent(HoverEvent.Action.SHOW_TEXT,
                                       new LiteralText(infobulle)));
        return t;
    }

    private static Text ouvrir(String libelle, File fichier, String infobulle) {
        LiteralText t = new LiteralText(libelle);
        t.getStyle()
         .setClickEvent(new ClickEvent(ClickEvent.Action.OPEN_FILE,
                                       fichier.getAbsolutePath()))
         .setHoverEvent(new HoverEvent(HoverEvent.Action.SHOW_TEXT,
                                       new LiteralText(infobulle)));
        return t;
    }

    /** Le dossier des captures, ou null si le jeu n'a pas de dossier. */
    public static Path dossier() {
        try {
            MinecraftClient client = MinecraftClient.getInstance();
            if (client == null || client.runDirectory == null) return null;
            return client.runDirectory.toPath().resolve("screenshots");
        } catch (Throwable t) {
            return null;
        }
    }

    /**
     * Le fichier portant ce nom, ou null.
     *
     * Le nom vient d'une ligne de chat : on refuse tout ce qui n'est pas un
     * simple nom de fichier, et on verifie que le resultat reste DANS le
     * dossier des captures. Sans ce controle, « ../../quelque-chose » ferait
     * supprimer un fichier arbitraire.
     */
    private static Path resoudre(String nom) {
        if (nom == null) return null;
        String propre = nom.trim();
        if (propre.isEmpty() || propre.length() > 128) return null;
        if (propre.indexOf('/') >= 0 || propre.indexOf('\\') >= 0) return null;
        if (propre.indexOf("..") >= 0) return null;
        if (!propre.toLowerCase(java.util.Locale.ROOT).endsWith(".png")) return null;

        Path base = dossier();
        if (base == null) return null;

        Path vise = base.resolve(propre).normalize();
        if (!vise.startsWith(base.normalize())) return null;
        return Files.isRegularFile(vise) ? vise : null;
    }

    /**
     * Copie l'image dans le presse-papiers. Rend le message a montrer.
     *
     * On copie le FICHIER, pas son chemin : coller dans Discord ou dans un
     * editeur doit donner l'image, ce qui est tout l'interet du bouton.
     */
    public static String copier(String nom) {
        Path p = resoudre(nom);
        if (p == null) return "§cCapture introuvable.";

        try {
            final java.awt.Image image = javax.imageio.ImageIO.read(p.toFile());
            if (image == null) return "§cImage illisible.";

            Toolkit.getDefaultToolkit().getSystemClipboard().setContents(
                new java.awt.datatransfer.Transferable() {
                    public java.awt.datatransfer.DataFlavor[] getTransferDataFlavors() {
                        return new java.awt.datatransfer.DataFlavor[] {
                            java.awt.datatransfer.DataFlavor.imageFlavor };
                    }
                    public boolean isDataFlavorSupported(java.awt.datatransfer.DataFlavor f) {
                        return java.awt.datatransfer.DataFlavor.imageFlavor.equals(f);
                    }
                    public Object getTransferData(java.awt.datatransfer.DataFlavor f) {
                        return image;
                    }
                }, null);
            return "§aCapture copiee dans le presse-papiers.";

        } catch (Throwable t) {
            /* Un poste sans presse-papiers accessible — serveur graphique
               absent, droits refuses — ne doit pas faire croire a une
               capture perdue. On le dit, et le fichier reste la. */
            return "§cPresse-papiers indisponible. Le fichier, lui, est garde.";
        }
    }

    /** Efface la capture. Rend le message a montrer. */
    public static String supprimer(String nom) {
        Path p = resoudre(nom);
        if (p == null) return "§cCapture introuvable.";
        try {
            Files.delete(p);
            return "§aCapture supprimee.";
        } catch (Throwable t) {
            return "§cSuppression impossible.";
        }
    }

    /**
     * Le chemin que porte le message de capture, ou null.
     *
     * Vanilla accroche un ClickEvent OPEN_FILE au nom du fichier. On le relit
     * plutot que de reconstruire le chemin : c'est la seule source qui ne
     * puisse pas diverger de ce que le jeu vient reellement d'ecrire.
     */
    public static Path fichierDe(Text message) {
        try {
            if (message == null || message.getStyle() == null) return null;
            ClickEvent e = message.getStyle().getClickEvent();
            if (e == null || e.getAction() != ClickEvent.Action.OPEN_FILE) return null;
            String v = e.getValue();
            if (v == null || v.isEmpty()) return null;
            Path p = Paths.get(v);
            return Files.isRegularFile(p) ? p : null;
        } catch (Throwable t) {
            return null;
        }
    }
}
