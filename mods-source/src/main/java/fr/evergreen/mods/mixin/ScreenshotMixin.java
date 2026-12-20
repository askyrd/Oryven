package fr.evergreen.mods.mixin;

import fr.evergreen.mods.CaptureEverGreen;
import fr.evergreen.mods.ModManager;
import fr.evergreen.mods.mods.ScreenshotUploaderMod;
import net.minecraft.client.gl.Framebuffer;
import net.minecraft.client.util.ScreenshotUtils;
import net.minecraft.text.Text;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

import java.io.File;
import java.nio.file.Path;

/**
 * Greffe les actions EverGreen sur le message de capture du jeu.
 *
 * ------------------------------------------------------------------------
 * Plus simple qu'en 1.21, et c'est l'API qui le veut
 * ------------------------------------------------------------------------
 *
 * La 1.21 passe au jeu un `Consumer<Text>` : on y remplace le DESTINATAIRE
 * du message par un enveloppeur. Ici, `saveScreenshot` RETOURNE le texte, et
 * l'appelant l'envoie lui-meme. On modifie donc la valeur de retour, ce qui
 * tient en une ligne.
 *
 * Dans les deux cas le principe est le meme : on ne reecrit pas le message
 * de vanilla. Sa formulation, sa traduction et le nom du fichier restent les
 * siens, dans la langue du joueur ; on ajoute trois actions a la suite.
 *
 * ------------------------------------------------------------------------
 * Ce qui arrive si quoi que ce soit echoue
 * ------------------------------------------------------------------------
 *
 * Le message ORIGINAL passe. Une capture dont on n'a pas su lire le chemin,
 * un enrichissement qui leve : le joueur voit ce que Minecraft lui aurait
 * montre sans nous. Perdre trois boutons vaut mieux que perdre la
 * confirmation qu'une capture a ete prise.
 */
@Mixin(ScreenshotUtils.class)
public class ScreenshotMixin {

    /* La variante a 5 arguments : c'est ELLE qui construit le message, la variante a 4 arguments ne fait
       que l'appeler (octets releves dans le jar mappe). */
    @Inject(method = "saveScreenshot(Ljava/io/File;Ljava/lang/String;IILnet/minecraft/client/gl/Framebuffer;)Lnet/minecraft/text/Text;",
            at = @At("RETURN"), cancellable = true, require = 0)
    private static void evergreen$actions(File dossier, String nom, int largeur, int hauteur,
                                          Framebuffer tampon,
                                          CallbackInfoReturnable<Text> cir) {
        try {
            if (!ModManager.isModEnabled("screenshot")) return;

            Text original = cir.getReturnValue();
            if (original == null) return;

            Path fichier = CaptureEverGreen.fichierDe(original);
            if (fichier == null) {
                CaptureEverGreen.trace("capture : message " + original.getClass().getName() + " sans lien de fichier");
                return;
            }
            CaptureEverGreen.trace("capture : boutons ajoutes pour " + fichier.getFileName());

            cir.setReturnValue(CaptureEverGreen.enrichir(original, fichier));

            /* Et on le DIT au mod, qui l'affiche brievement a l'ecran.
             *
             * Ce fil manquait : ScreenshotUploaderMod portait de quoi
             * confirmer une capture sans que rien ne l'en informe jamais.
             * Pose APRES l'enrichissement, pour ne confirmer que ce qui a
             * vraiment abouti. */
            if (ScreenshotUploaderMod.instance != null) {
                ScreenshotUploaderMod.instance.signalerCapture();
            }

        } catch (Throwable ignore) {
            /* Throwable et non Exception : une API absente leve
               NoClassDefFoundError. On laisse passer le message d'origine,
               qui est deja utile. */
        }
    }
}
