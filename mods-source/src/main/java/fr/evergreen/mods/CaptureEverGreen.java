package fr.evergreen.mods;

import net.minecraft.client.MinecraftClient;
import net.minecraft.text.ClickEvent;
import net.minecraft.text.HoverEvent;
import net.minecraft.text.LiteralText;
import net.minecraft.text.Text;

import java.awt.Toolkit;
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

    /* Un SERVEUR peut, lui aussi, envoyer un message portant un ClickEvent
     * RUN_COMMAND « /evergreen-capture supprimer <nom> » : un clic du joueur
     * sur ce lien piege effacait une capture qu'il n'avait jamais montree.
     *
     * La suppression exige donc deux choses que seul ce client connait : un
     * jeton tire au hasard pour la session, que le serveur ne voit jamais
     * (la ligne est interceptee avant de partir), et un nom de capture que
     * le client a lui-meme produite pendant la session. */
    private static final String JETON =
        new java.math.BigInteger(80, new java.security.SecureRandom()).toString(36);
    private static final java.util.Set<String> PRODUITES =
        java.util.Collections.synchronizedSet(new java.util.HashSet<String>());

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
        PRODUITES.add(nom);

        Text out = original;
        out.append(new LiteralText("  "));
        out.append(action("§b[Copier]", PREFIXE + "copier " + nom,
                          "Copier l'image dans le presse-papiers"));
        out.append(new LiteralText(" "));
        out.append(ouvrir("§a[Ouvrir]", fichier.toFile(),
                          "Ouvrir la capture"));
        out.append(new LiteralText(" "));
        out.append(action("§c[Supprimer]", PREFIXE + "supprimer " + JETON + " " + nom,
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
    private static Path dossier() {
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

    /**
     * Efface la capture. Rend le message a montrer.
     *
     * @param jetonEtNom « <jeton de session> <nom> », tel que enrichir() l'a
     *                   pose dans le lien ; tout autre forme est refusee.
     */
    public static String supprimer(String jetonEtNom) {
        if (jetonEtNom == null) return "§cSuppression refusee.";
        String brut = jetonEtNom.trim();
        int espace = brut.indexOf(' ');
        if (espace <= 0) return "§cSuppression refusee.";
        String jeton = brut.substring(0, espace);
        String nom = brut.substring(espace + 1).trim();
        if (!JETON.equals(jeton) || !PRODUITES.contains(nom)) {
            return "§cSuppression refusee : ce lien ne vient pas de ce client.";
        }

        Path p = resoudre(nom);
        if (p == null) return "§cCapture introuvable.";
        try {
            Files.delete(p);
            PRODUITES.remove(nom);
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
    /** Une ligne dans evergreen/capture.log : ce qui s'est passe a la derniere capture (aide au diagnostic). */
    public static void trace(String ligne) {
        try {
            MinecraftClient c = MinecraftClient.getInstance();
            if (c == null || c.runDirectory == null) return;
            File dir = new File(c.runDirectory, "evergreen");
            dir.mkdirs();
            java.io.FileWriter w = new java.io.FileWriter(new File(dir, "capture.log"), false);
            try { w.write(ligne + "\n"); } finally { w.close(); }
        } catch (Throwable ignore) { }
    }

    public static Path fichierDe(Text message) {
        return fichierDe(message, 0);
    }

    /* En 1.8.9 le message est une TranslatableText (« Capture d'ecran enregistree sous le nom de %s ») :
       le lien OPEN_FILE est porte par son ARGUMENT, pas par le message. On cherche donc aussi dans
       les arguments et les suites, sinon aucun bouton n'etait jamais ajoute. */
    private static Path fichierDe(Object o, int profondeur) {
        try {
            if (o == null || profondeur > 6) return null;
            if (o instanceof Text) {
                Text message = (Text) o;
                if (message.getStyle() != null) {
                    ClickEvent e = message.getStyle().getClickEvent();
                    if (e != null && e.getAction() == ClickEvent.Action.OPEN_FILE) {
                        String v = e.getValue();
                        if (v != null && !v.isEmpty()) {
                            Path p = Paths.get(v);
                            if (Files.isRegularFile(p)) return p;
                        }
                    }
                }
                /* Appels DIRECTS : en jeu, les noms sont obfusques, une recherche par nom (reflexion) ne trouve rien. */
                if (message instanceof net.minecraft.text.TranslatableText) {
                    Object[] args = ((net.minecraft.text.TranslatableText) message).getArgs();
                    if (args != null) {
                        for (Object arg : args) {
                            Path p = fichierDe(arg, profondeur + 1);
                            if (p != null) return p;
                        }
                    }
                }
                java.util.List<Text> suites = message.getSiblings();
                if (suites != null) {
                    for (int i = 0; i < suites.size(); i++) {
                        Path p = fichierDe(suites.get(i), profondeur + 1);
                        if (p != null) return p;
                    }
                }
            }
            return null;
        } catch (Throwable t) {
            return null;
        }
    }
}
