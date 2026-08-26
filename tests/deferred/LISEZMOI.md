# Tests differes

Ces fichiers testent des fonctionnalites qui existaient dans `mods-source`
avant que le projet ne soit reoriente sur Minecraft 1.8.9 (voir la
sauvegarde `mods-source-1.21-backup/` a la racine, qui contient encore le
code qu'ils verifiaient) :

- `build-config.test.js` — configuration Gradle/Loom du build 1.21.1
  (dependances fabric-api, taches, mixins declares)
- `titlescreen.test.js` — l'APPROCHE ABANDONNEE de remplacement du menu
  principal, par restylage du `TitleScreen` vanilla via `ScreenEvents`
  (`EverGreenTitleScreen.java`, dans la sauvegarde 1.21 seulement). Le
  portage 1.8.9 a retenu l'autre approche du meme dossier — remplacement
  complet de l'ecran — desormais active et testee par
  `tests/ingame-menu.test.js` ; ce fichier-ci reste differe car
  `EverGreenTitleScreen.java` n'a pas d'equivalent 1.8.9 et n'en aura pas.
- `cosmetic-ingame.test.js` — cape, aura, viseur et effet d'elimination
  affiches en jeu depuis la boutique (cosmetiques `mods/`, distinct de
  `CosmeticState.java` qui lui, porte, alimente aussi le menu-titre)

Ils sont sortis de `npm test` — les fichiers Java qu'ils lisent
n'existent plus dans `mods-source` : ces mods s'appuient sur des
sous-systemes sans equivalent direct en 1.8.9 (NativeImage pour les
textures, mixins ChatHud/BossBarHud/PlayerListHud pour le badge et le
chat) et n'ont pas encore ete portes.
Voir le commentaire de `ModManager.registerAll()` dans
`mods-source/src/main/java/fr/evergreen/mods/ModManager.java` pour le
detail, mod par mod.

Quand ce travail reprendra, ces fichiers sont le point de depart : ils
documentent le comportement attendu. Remettre un test en service se fait
en le deplacant dans `tests/`, en l'ajoutant a la chaine `test` de
`package.json`, et en l'adaptant aux noms 1.8.9 (voir la note en tete de
`tests/resolve.test.js` sur la difference de mappings entre versions,
et `tests/ingame-menu.test.js` pour un exemple deja fait).
