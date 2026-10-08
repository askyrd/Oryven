package fr.evergreen.mods.mixin;

import fr.evergreen.mods.CaptureEverGreen;
import fr.evergreen.mods.ModManager;
import fr.evergreen.mods.mods.ScreenshotUploaderMod;
import net.minecraft.client.util.ScreenshotRecorder;
import net.minecraft.text.Text;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.ModifyVariable;

import java.nio.file.Path;
import java.util.function.Consumer;

/**
 * Greffe les actions EverGreen sur le message de capture du jeu.
 *
 * ------------------------------------------------------------------------
 * Pourquoi envelopper le destinataire plutot qu'intercepter le message
 * ------------------------------------------------------------------------
 *
 * `saveScreenshot` recoit un `Consumer<Text>` : c'est par la que le jeu
 * previent le joueur. On ne remplace donc pas le message — on remplace CELUI
 * QUI LE RECOIT, par un enveloppeur qui l'enrichit avant de le transmettre.
 *
 * L'avantage est de ne rien savoir du texte vanilla : sa formulation, sa
 * traduction et le nom du fichier restent ceux du jeu, dans la langue du
 * joueur. On ajoute une ligne, c'est tout. Reecrire le message aurait voulu
 * dire le retraduire — et le voir se perimer a chaque version.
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
@Mixin(ScreenshotRecorder.class)
public class ScreenshotMixin {

    @ModifyVariable(method = "saveScreenshot(Ljava/io/File;Lnet/minecraft/client/gl/Framebuffer;Ljava/util/function/Consumer;)V",
                    at = @At("HEAD"), argsOnly = true, require = 0)
    private static Consumer<Text> evergreen$actions(Consumer<Text> destinataire) {
        if (destinataire == null) return null;

        return (message) -> {
            Text aEnvoyer = message;
            try {
                if (ModManager.isModEnabled("screenshot")) {
                    Path fichier = CaptureEverGreen.fichierDe(message);
                    if (fichier != null) {
                        aEnvoyer = CaptureEverGreen.enrichir(message, fichier);

                        /* Et on le DIT au mod, qui l'affiche brievement a
                           l'ecran. Ce fil manquait : ScreenshotUploaderMod
                           portait de quoi confirmer une capture sans que
                           rien ne l'en informe jamais. Pose APRES
                           l'enrichissement, pour ne confirmer que ce qui a
                           vraiment abouti. */
                        if (ScreenshotUploaderMod.instance != null) {
                            ScreenshotUploaderMod.instance.signalerCapture();
                        }
                    }
                }
            } catch (Throwable ignore) {
                /* Throwable et non Exception : une API absente leve
                   NoClassDefFoundError. On retombe sur le message d'origine,
                   qui est deja utile. */
                aEnvoyer = message;
            }
            destinataire.accept(aEnvoyer);
        };
    }
}
