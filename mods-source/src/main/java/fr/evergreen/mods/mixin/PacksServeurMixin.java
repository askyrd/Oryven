package fr.evergreen.mods.mixin;

import fr.evergreen.mods.EverGreenModsEntrypoint;
import net.minecraft.client.resource.ResourcePackLoader;
import org.spongepowered.asm.mixin.Final;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

import java.io.File;

/**
 * Garde-fou : le dossier des packs de textures serveur doit exister.
 *
 * Crash avere (1.27) : accepter le pack d'un serveur en 1.8.9 tuait le jeu
 * sur « IllegalArgumentException: Parameter 'directory' is not a
 * directory », leve par FileUtils.listFiles depuis class_1657 — releve dans
 * le jar mappe : ResourcePackLoader.deleteOldServerPack(), qui liste
 * serverResourcePackDir AVANT tout telechargement. La 1.8.9 ne cree jamais
 * ce dossier (seul celui des packs du joueur l'est, par initResourcePackDir),
 * et un dossier de jeu neuf ne l'a donc pas.
 *
 * Le launcher le cree desormais avant chaque lancement (core/DossiersJeu.js).
 * Ce mixin couvre le reste : un dossier efface en cours de partie, ou un jeu
 * lance sans le launcher. Il le cree en tete des deux methodes qui s'en
 * servent : le menage des anciens packs et le telechargement.
 *
 * La 1.21 n'en a pas besoin : son Downloader cree le dossier lui-meme
 * (PathUtil.createDirectories dans son constructeur).
 */
@Mixin(ResourcePackLoader.class)
public class PacksServeurMixin {

    @Shadow @Final private File serverResourcePackDir;

    @Inject(method = "deleteOldServerPack", at = @At("HEAD"), require = 0)
    private void evergreen$avantMenage(CallbackInfo ci) {
        evergreen$creerDossier();
    }

    @Inject(method = "downloadResourcePack", at = @At("HEAD"), require = 0)
    private void evergreen$avantTelechargement(String url, String hash,
                                               CallbackInfoReturnable<?> cir) {
        evergreen$creerDossier();
    }

    private void evergreen$creerDossier() {
        try {
            final File dossier = this.serverResourcePackDir;
            if (dossier == null || dossier.isDirectory()) return;
            /* Un FICHIER du meme nom bloquerait la creation : on le dit dans
               le journal plutot que de l'effacer — ce n'est pas a nous de
               supprimer ce qu'un joueur a pose la. */
            if (dossier.exists()) {
                EverGreenModsEntrypoint.LOGGER.warn(
                    "Packs serveur : " + dossier + " existe mais n'est pas un dossier.");
                return;
            }
            if (!dossier.mkdirs()) {
                EverGreenModsEntrypoint.LOGGER.warn(
                    "Packs serveur : impossible de creer " + dossier + ".");
            }
        } catch (Throwable t) {
            // Le garde-fou ne doit jamais etre la cause d'un crash.
        }
    }
}
