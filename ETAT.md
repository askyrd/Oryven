# EverGreen Client — etat reel (31 juillet 2026)

Ce document remplace `PROJECT-SUMMARY.md`, qui annoncait des choses fausses.
Il separe strictement ce qui a ete verifie de ce qui ne l'a pas ete.

---

## Ce qui a ete execute et verifie

### Launcher Electron

Teste hors Electron avec jsdom et un pont `eg` simule, a chaque modification :

| Verification | Resultat |
|---|---|
| 8 ecrans, navigation | sans erreur |
| Catalogue de mods | 37 cartes, bascules fonctionnelles |
| Selection des recommandes | 12 actifs |
| Lancement, journal, erreurs | sans erreur |
| Modale d'authentification | code et minuterie affiches |
| Serveurs, options, RAM | enregistrement correct |
| Bloc Java | 3 lignes, espace disque |
| Plans de fond | 3/3 charges |

### Runtime Java (`runtime.js`)

24 assertions avec manifestes simules : selection du composant, arborescence,
empreintes SHA-1, hote unique, idempotence, reinstallation sur changement de
manifeste, replis Windows ARM et Apple Silicon.

21 assertions sur `resolveJava` avec de faux binaires : les quatre niveaux de
priorite, le refus de melanger Java 21 et une version 1.16, l'absence totale
de Java.

### Contraste de l'interface

Calcule selon la formule WCAG sur les trois surfaces de fond. Tous les jetons
de texte sont au-dessus de 4,5:1 :

| Jeton | Hex | Sur le fond |
|---|---|---|
| `--frost` | `#E9F0EB` | 15,8:1 |
| `--haze` | `#A8B7B0` | 8,8:1 |
| `--mute` | `#8FA099` | 6,7:1 |
| `--lichen` | `#B4D4A8` | 11,3:1 |
| `--ember` | `#E89A5E` | 8,0:1 |

`--dim` (3,42:1) servait aux descriptions : c'etait la cause du texte
illisible. Il est desormais reserve aux filets.

### Image de fond

Photo fournie par l'utilisateur (capture Minecraft, biome mesa), 3840x2160,
RGB 8 bits par canal, 5,95 bits/pixel, chroma 4:4:4, qualite JPEG 100.
Le fond genere precedemment a ete retire ; son generateur est archive dans
`tools/archive/`.

**Traitement applique** (`tools/prepare-background.py`) : compression des
hautes lumieres, maximum local ramene de 253 a 176, luminosite moyenne de
116 a 107,6. Sans ce traitement, le texte clair pose sur les nuages tombait
a 2,4 pour 1 — illisible. Assombrir toute l'image ou epaissir le voile
auraient marche aussi, mais auraient fait perdre a la photo ce qui la rend
interessante.

**Chargement** : le fichier est reference directement en CSS. Il transitait
auparavant en base64 par le pont IPC, ce qui gardait huit megaoctets de
chaine en memoire dans le rendu pendant toute la session, sans benefice.

**Contraste verifie par composition reelle** des trois couches (photo, voile,
ecran de lecture), sur le pixel le plus clair de la colonne de contenu :

| Jeton | Sur la photo composee |
|---|---|
| `--frost` | 9,58 |
| `--haze` | 5,32 |
| `--mute` | 4,77 |
| `--lichen` | 6,83 |
| `--ember` | 4,87 |

`--mute` est passe de `#8FA099` a `#9CAEA7` : sa valeur precedente etait
calibree pour un fond sombre et tombait a 4,05 sur cette photo.

Le parallaxe a trois plans a disparu avec le fond genere — une photo ne se
decompose pas en plans de profondeur. Il reste une derive lente et un
deplacement au pointeur sur une couche unique.

### Verificateur structurel des mods

`mods-source/tools/check-mods.py` — execute a chaque modification, et
lui-meme teste en y injectant une faute volontaire pour confirmer qu'il la
detecte. Il verifie : coherence nom de fichier / nom de classe, unicite des
identifiants, implementation des methodes abstraites, coherence avec
`ModManager`, mixins declares contre fichiers presents, imports contre
dependances declarees, ressources referencees, appels croises vers des
methodes inexistantes.

Etat : **aucune erreur structurelle**.

---

### Code Java — desormais compile

Un JDK a ete installe depuis les depots systeme. Les depots Fabric et Maven
restent inaccessibles, mais la surface d'API utilisee a ete reconstituee en
declarations (`tools/make-api-stubs.py`, 69 classes cote mods ;
`plugin/tools/make-paper-stubs.py`, 16 cote plugin).

| Cible | Resultat |
|---|---|
| 39 mods + 5 mixins | 52 classes produites, aucune erreur |
| Plugin Paper | 2 classes, aucune erreur |
| Tests de contrat Java | 24 assertions, dont contre de vraies reponses de l'API |

Le compilateur a ete verifie en y injectant une faute volontaire, qu'il
detecte.

## Ce qui reste non verifie

**La conformite des declarations d'API a la realite.**

Les declarations reconstituent la surface de Minecraft, Fabric et Bukkit de
memoire. Compiler contre elles prouve que le code est coherent avec un
contrat explicite — pas que ce contrat correspond au vrai jeu. Si une
signature ci-dessous differe de la vraie, le code compile contre l'erreur et
echouera au chargement.

Le progres reste net : chaque hypothese sur l'API est desormais ecrite noir
sur blanc dans un seul fichier, au lieu d'etre disseminee dans quarante.
C'est la liste exacte a confronter au premier vrai build.

**Points a verifier en priorite** — les signatures les moins sures :

- `PlayerListHud.getPlayerName(PlayerListEntry)` renvoyant `Text`
- `ChatHud.addMessage(Text)` comme cible de `@ModifyVariable`
- `BossBarHud.bossBars` comme nom de champ
- `GameRenderer.getFov(Camera, float, boolean)`
- `MinecraftClient.getCurrentServerEntry()`

**Les mixins ne peuvent pas etre verifies du tout** : ils ciblent du bytecode
au chargement, ce qu'aucune compilation ne simule. Un mixin qui rate sa cible
empeche le jeu de demarrer.

---

## Erreurs trouvees et corrigees lors de la relecture

Toutes empechaient la compilation ou le chargement :

| Fichier | Probleme |
|---|---|
| `ModManager` | importait `org.json.simple`, absent de `build.gradle` |
| `ModManager` | chemin de config via `APPDATA`, inexistant hors Windows — devenait `null/...` sans erreur, tous les mods eteints en silence |
| `ModManager` | constructeurs executes avant le test d'activation, cablant les mixins a des mods desactives |
| `EverGreenModsEntrypoint` | `new ModManager()` alors que le constructeur est prive |
| `GameRendererMixin` | appelait `applyMotionBlur()`, methode supprimee |
| `ArmorStatusMod` | `getArmorItems().toArray()` — `Iterable` n'a pas de `toArray` |
| `PotionEffectsMod` | `getEffectType().getName()` — renvoie un `RegistryEntry`, il faut `.value()` |
| `FreelookMod` | basculait l'etat a chaque image tant que la touche etait tenue |
| `ZoomMod` | `applyZoom()` etait vide : le zoom ne zoomait pas |
| projet | `gradlew` et `gradle-wrapper.jar` absents — `./gradlew build` echouait |
| projet | `LICENSE` et `icon.png` declares mais absents |

Sept mods n'affichaient qu'une etiquette figee sans lire le moindre etat du
jeu : BossBar, Chat, ItemPhysics, ItemTooltip, MotionBlur, Nametag,
TabEditor. Tous sont desormais implementes.

---

## Mods dont la fonction differe du nom

Le launcher affichait des noms promettant autre chose que ce qui est
realisable ici. Les libelles ont ete corriges dans l'interface.

**Objets au sol** (`itemphysics`) — promettait une rotation physique des
objets tombes. Cela demande de reecrire `ItemEntityRenderer` par un mixin
dont la signature change a chaque version, et un mixin qui echoue empeche le
jeu de demarrer, pas seulement le mod. Fait a la place : comptage des objets
au sol et minuterie avant disparition.

**Effet de vitesse** (`motionblur`) — un vrai flou de mouvement accumule des
images dans un tampon de rendu, ce qui demande un shader de post-traitement
hors de portee d'une surcouche HUD. Fait a la place : vignette dont
l'intensite suit la vitesse de rotation de la camera.

---

## Correction d'une affirmation precedente

J'ai justifie le plugin en disant qu'il resolvait le desaccord d'adresse
entre joueurs connectes par des noms differents. **C'etait faux.** La route
`/v1/check` ne filtre pas par serveur : le client n'interroge que des joueurs
qu'il voit deja dans sa liste, donc necessairement sur son serveur. Le
probleme d'adresse ne se pose pas pour cette route.

Le plugin conserve deux benefices reels :

- **La charge.** Deux cents clients interrogeant l'API toutes les vingt
  secondes font six cents requetes par minute ; le plugin en fait quatre et
  diffuse le resultat.
- **La portee.** Un client derriere un reseau filtre peut ne pas joindre
  l'API alors que le serveur y arrive.

Second defaut corrige : le plugin diffusait sur un canal que **personne
n'ecoutait**. `EverGreenNetworking` pose desormais le recepteur, et le
sondage direct se met en veille quand une diffusion arrive — sans jamais
s'arreter, pour qu'une erreur dans le code reseau reste sans consequence.

## Cosmetiques : ce qui s'affiche vraiment

Sur les quatorze categories, **une seule agit aujourd'hui** : les Fonds de
launcher, qui teintent l'interface aux couleurs de la piece equipee. Une
teinte plutot que seize images de fond — generer un 4K par style pesserait
des dizaines de megaoctets pour un resultat qu'une superposition coloree
obtient a cout nul.

Les treize autres categories — capes, ailes, particules, compagnons — se
jouent dans Minecraft et demandent du rendu en jeu qui n'est pas ecrit. Elles
sont achetables et equipables, mais **ne s'affichent nulle part**. La boutique
le dit explicitement plutot que de le laisser decouvrir.

## Locker 3D (v1.9.0)

Panneau d'apercu 3D dans la Boutique, sur le modele du Locker de Lunar
Client : personnage tournant a la souris, cosmetique selectionne affiche
dessus, bouton Acheter/Equiper/Retirer selon l'etat de la piece.

### Ce qui est verifie, et comment

Ce conteneur ne peut pas produire de rendu WebGL pixel (le paquet `gl`
s'installe mais echoue a creer un contexte — teste, pas suppose). La
verification porte donc sur la geometrie elle-meme : `tests/viewer-
geometry.test.js` importe et execute le code reel de `character-viewer.js`
(pas une copie) et verifie que chaque coordonnee UV correspond au format de
skin 64x64 documente, qu'aucune region de texture n'est partagee entre deux
parties du corps, et que l'ordre des faces de `BoxGeometry` (fixe par
three.js : +x,-x,+y,-y,+z,-z) recoit bien les UV qui leur correspondent.
C'est plus rigoureux qu'une inspection a l'oeil sur un rendu 64 pixels, ou
une face echangee avec sa voisine ne se voit pas forcement.

Un vrai bug a ete trouve par ce chemin : le generateur de skin par defaut
peignait le torse a un decalage de pixels incorrect par rapport a ce que le
viewer attendait. Corrige, puis reverifie par `tools/check-skin.py`
(verification region par region, pas visuelle).

Le banc de test d'interface (`tests/run.js`) ne charge pas le module ES du
viewer (jsdom execute `app.js` seul, sans `locker-bridge.js`) : il verifie
donc que la boutique reste utilisable et que la selection de piece
fonctionne **quand le viewer 3D est absent** — c'est le chemin de repli reel,
pas un cas fictif.

### Limite assumee sur le rendu des cosmetiques

Les 224 pieces du catalogue sont des icones SVG plates (voir
`CosmeticCatalog.js`), pas des modeles 3D avec patron UV. Le viewer les
affiche donc en plan texture positionne pres du corps (derriere pour une
cape, au-dessus pour un chapeau), pas comme un veritable habillage du
modele. C'est un vrai rendu, mais visuellement plus simple qu'une cape
Lunar qui suit le drape du personnage.

### Skin par defaut

`tools/make-default-skin.py` genere un skin 64x64 dans la charte EverGreen
plutot que de reprendre le skin Steve de Mojang, dont la reproduction
poserait la meme question de propriete qu'une texture de jeu sous licence.

### Instabilite d'environnement observee

`jsdom`, `pngjs` et `gl` ont disparu de `node_modules` entre deux tours de
conversation alors que `three` et `javac` ont persiste. Reinstaller au
besoin (`npm install --no-save <paquet>`) ; ce n'est pas une regression du
projet, seulement un etat du conteneur a revalider a chaque reprise.

## Menu en jeu EverGreen (v1.10.0)

Le menu principal de Minecraft prend les couleurs et la mise en page du
launcher : fond degrade dans la palette EverGreen, rail vertical lichen a
gauche, boutons alignes en colonne, marque en capitales, filet de braise.

### Aucun mixin sur TitleScreen — decision volontaire

La methode habituelle serait un mixin. Ce fichier ne l'utilise pas.

Un mixin s'accroche a une signature de methode dans le bytecode. S'il rate sa
cible — changement de version, autre mod ayant modifie la meme classe avant
nous — le chargement echoue et **Minecraft refuse de demarrer**. Pas
seulement notre surcouche : le jeu entier. Pour un habillage decoratif, le
risque est disproportionne.

`ScreenEvents` (fabric-screen-api-v1) est un evenement officiel, maintenu
d'une version a l'autre. S'il change ou disparait, notre code ne s'execute
pas et le joueur voit le menu vanilla — degradation silencieuse, jeu intact.

**Consequence assumee** : on habille l'ecran existant au lieu de le
remplacer. Les boutons restent ceux de Minecraft avec leur logique d'origine ;
on les repositionne, on redessine le fond, on ajoute la marque. Moins radical
qu'un ecran reconstruit, mais aucun autre mod touchant au meme ecran n'est
casse, et rien ne peut empecher le jeu de se lancer.

### Ce qui est verifie

`tests/titlescreen.test.js` — 14 assertions :

- les sept jetons de couleur sont **identiques** entre `style.css` et le code
  Java (les deux vivent dans des langages et des projets separes ; rien
  n'empeche l'un de deriver de l'autre au fil des retouches)
- aucun `@Mixin(TitleScreen...)` present
- l'habillage respecte la bascule du launcher
- `catch (Throwable)` et non `Exception` : une API absente leve
  `NoClassDefFoundError`, qui n'est pas une `Exception`
- le rendu par image est protege par un catch (une exception a 60 images par
  seconde remplirait le journal en quelques secondes)
- le mod figure dans le catalogue du launcher **et** dans `ModManager` —
  manquer l'un des deux le rendrait inactivable en silence

### Ce qui n'est pas verifie

Le rendu lui-meme. Aucun pixel de ce menu n'a ete affiche ici. La palette est
prouvee coherente, la structure prouvee sure, mais l'apparence reelle reste a
constater au premier lancement.

Le fond est un degrade et non la photo du launcher : embarquer l'image
ajouterait plusieurs megaoctets au jar pour un ecran traverse en trois
secondes.

## Shaders (v1.12.0)

### Ce qui est fait
`core/ShaderManager.js` + ecran Shaders dans le rail : bibliotheque de packs,
detection d'Iris/Sodium/Fabric, selection du pack actif, suppression,
ouverture du dossier.

### Ce qui n'est PAS fait, et pourquoi

**Le launcher n'installe ni Fabric ni Iris.** Iris exige Fabric, dont
l'installation automatique n'existe toujours pas dans ce launcher. Sans
elle, aucun pack de shaders ne produira le moindre effet.

Iris n'est pas non plus embarque : il est publie sous LGPL-3.0, et le
redistribuer dans l'archive entrainerait des obligations de mise a
disposition du code qu'il vaut mieux ne pas prendre a la legere pour une
commodite. Le modele propre serait un telechargement depuis la source
officielle a la demande — le meme que celui deja retenu pour les runtimes
Java de Mojang.

L'ecran annonce donc explicitement ce qui manque plutot que de laisser
l'utilisateur essayer sans comprendre pourquoi rien ne change.

### Verifie — `tests/shader.test.js`, 30 assertions

Sur un vrai systeme de fichiers, pas une simulation : ce module manipule des
fichiers, et seuls les vrais cas limites comptent — dossier absent, fichier
malforme, nom tentant de sortir du dossier.

- **Traversee de repertoire refusee** : `../secret.txt`, `../../etc/passwd`,
  `..\secret.txt`, `/etc/passwd`, `Vrai.zip/../../secret.txt`. Le nom est
  valide contre la liste reelle des packs plutot que filtre — comparer a
  l'existant ferme la porte entierement, la filtrer la laisse entrouverte.
- **Cles de configuration preservees** : Iris stocke bien plus que le pack
  actif (qualite, options par pack). Reecrire le fichier a partir des seules
  cles connues effacerait les reglages du joueur en silence.
- Packs decompresses (dossier contenant `shaders/`) reconnus, pas seulement
  les zip : c'est la forme qu'utilisent les auteurs de shaders.
- Fichiers systeme (`.DS_Store`, `Thumbs.db`) ignores.
- Detection basee sur les noms de fichiers — **approximation assumee et
  annoncee dans l'interface** : un jar renomme ne sera pas reconnu. Ouvrir
  chaque jar pour lire son `fabric.mod.json` serait exact mais couteux a
  chaque affichage.

### Effets visuels sur le launcher — non faits

La seconde moitie de la demande (shaders decoratifs sur l'interface du
launcher) n'est pas commencee.

## Chargeur de mods (v1.13.0)

### Pourquoi les mods ne se chargeaient pas

Signale par l'utilisateur, capture a l'appui : Minecraft 1.9.4 se lancait en
vanilla avec « 0 / 36 mods actifs ». Quatre maillons manquaient, pas un
reglage :

| Maillon | Etat avant |
|---|---|
| Jar des mods construit | **jamais** — compiler contre des declarations d'API verifie le code, ne produit pas de jar |
| Fabric installe | non |
| Jar copie dans `mods/` | non |
| Version compatible | 1.9.4 choisie, Fabric demande 1.14+ |

J'avais annonce « 56 classes compilees, aucune erreur ». C'etait vrai mais
trompeur : compiler contre des stubs prouve la coherence du code, pas qu'un
mod utilisable existe. Un vrai jar exige les classes Minecraft reelles, le
remapping des noms obfusques et le traitement des mixins.

### Deux bugs bloquants trouves dans le launcher

`resolveVersionJson` interrogeait **toujours** le manifeste Mojang et
echouait sur « Version inconnue » avant de regarder le disque. Or un profil
Fabric n'y figure jamais : le lancement aurait echoue meme profil installe.
Le disque est desormais consulte en premier.

`maven.fabricmc.net` etait absent de la liste blanche des telechargements.
Les bibliotheques de Fabric auraient ete refusees. Ajoute, avec
LegacyFabric et Maven Central (Fabric y puise ASM).

### 1.8 a 1.21 : ce qui est possible et ce qui ne l'est pas

**Un jar unique ne peut pas couvrir 1.8 a 1.21.** Les mods emploient
`DrawContext` (88 usages) et `RenderTickCounter` (84 usages), absents avant
la 1.20, plus `Text.literal` (1.19) et `RegistryEntry` (1.19.3). L'API
interne de Minecraft a ete refondue plusieurs fois ; c'est pourquoi les
launchers commerciaux livrent un build par tranche de versions.

Ce qui est fait : le launcher **route vers le bon chargeur** —
LegacyFabric pour 1.8 a 1.13, Fabric pour 1.14 et au-dela — et distingue
deux questions que confondre serait trompeur :

- *un chargeur est-il installable ?* — oui des la 1.8
- *les mods EverGreen fonctionnent-ils ?* — a partir de la 1.20 seulement

L'ecran Mods affiche les deux separement, et le jar n'est pas copie sur une
version incompatible : cela empecherait Fabric de demarrer.

### Verifie — `tests/fabric.test.js`, 37 assertions

- Comparaison **numerique** des versions : en comparaison de chaines,
  « 1.9 » > « 1.14 », ce qui declarerait 1.9 compatible. Teste explicitement.
- Routage vers le bon chargeur pour onze versions.
- Refus explicite et motive pour 1.7.10 et les snapshots.
- Nettoyage des anciens jars EverGreen a l'installation (deux jars cote a
  cote font echouer Fabric sur un conflit d'identifiant), sans toucher aux
  mods tiers.
- Hotes non autorises refuses.
- Les deux corrections de `launcher.js` verifiees dans le source.

### Non teste ici

Le telechargement lui-meme : `meta.fabricmc.net` et `meta.legacyfabric.net`
renvoient 403 depuis l'environnement de developpement. Toute la logique
autour est testee, la requete reste a eprouver au premier usage reel.

Le jar des mods n'est toujours pas construit — les depots Fabric et Maven
Central sont inaccessibles ici. Le bouton d'installation copiera le jar
des qu'il sera fourni dans `assets/mods/evergreen-mods.jar`.

## Audit complet (v1.15.0)

Relecture systematique demandee par l'utilisateur. Methode : verifier les
liaisons entre couches automatiquement plutot que relire au hasard.

### Sain, verifie automatiquement

- **Canaux IPC** : chaque canal expose par le pont a son handler, chaque
  handler est expose, chaque evenement emis est ecoute. Zero divergence.
- **Appels du pont et identifiants DOM** : tout `eg.X()` existe, tout
  `$("id")` a son element. Zero divergence.
- **Securite de la fenetre** : contextIsolation, nodeIntegration off,
  will-navigate bloque, setWindowOpenHandler deny, permissions refusees,
  openExternal filtre protocole et domaine.
- **Validation IPC** : tous les handlers controlent le type de leurs entrees.
- **API sous charge** : 2000 sessions en 6 ms, purge sans fuite d'index.
- **Catalogue** : 14 slots pour 14 categories, aucun prix aberrant.

### Six defauts reels corriges

**1. Progression detruite apres usage prolonge.** `SaveManager.validate`
bornait le temps de jeu a l'age du profil. Un joueur cumulant plus de 24 h
le premier jour voyait son fichier declare « trafique » et **toute sa
progression effacee**. Remplace par une borne absolue (cent ans), qui
attrape les vraies absurdites sans jamais punir un usage reel. Reproduit
puis corrige : 1000 h + 224 achats se relisent maintenant sans erreur.

**2. Configuration effacee en silence.** `readCfg` renvoyait `{}` sur JSON
invalide — comptes, serveurs et reglages perdus sans message. Le fichier est
desormais mis de cote sous un nom horodate. Et `writeCfg` n'etait pas
atomique : une coupure laissait un fichier tronque, qui declenchait
precisement le defaut precedent. Les deux se combinaient.

**3. Trou dans le filtre d'arguments JVM.** `--patch-module` passait. Il
remplace des classes du JDK lui-meme, donc contourne toutes les autres
protections : interdire `-javaagent` ne sert a rien si l'on peut reecrire
`java.base`. Ajoute avec `--add-opens`, `--add-exports`,
`--upgrade-module-path`, `-XX:SharedArchiveFile`, `-Xrun`, `-cp`.
15 vecteurs bloques, 6 arguments legitimes conserves.

**4. Jeton de session exposable dans les journaux.** Les logs du jeu etaient
relayes bruts vers l'ecran Journal. Minecraft y ecrit parfois le jeton lors
d'une erreur d'authentification — et le Journal est precisement ce qu'un
joueur copie pour demander de l'aide. Masquage des JWT, des valeurs suivant
un mot-cle explicite, et de `--accessToken`.

**5. Mod fantome.** L'interface declarait `dirhud`, `getModId()` renvoyait
`directionhud` : **la boussole n'a jamais pu s'activer**. Et `coordshud`
existait en Java sans figurer dans l'interface. Un identifiant present d'un
seul cote est silencieux — le launcher ecrit une cle que le Java ne lit pas.

**6. Progression perdue a la fermeture sur macOS.** `before-quit` ne se
declenche pas quand on ferme seulement la fenetre. La session en cours
n'etait jamais enregistree.

### Trois nouveaux tests, tous auto-testes par injection de faute

- `tests/jvm-args.test.js` — 32 assertions, les deux sens du filtre
- alignement catalogue/Java ajoute a `titlescreen.test.js`
- regression de la progression detruite ajoutee a `core.test.js`
- `tests/deps-check.js` en tete de suite : une dependance manquante donnait
  un « Cannot find module » noye dans une trace, indiscernable d'une vraie
  regression

11 suites Node au vert, 56 classes Java, plugin OK.

## Cosmetiques en jeu (v1.16.0)

Les cosmetiques achetes s'affichent desormais dans Minecraft, visibles par
le joueur seul.

### La piece qui manquait

Les 224 cosmetiques etaient des icones SVG plates. Minecraft ne sait pas
afficher une icone sur un joueur : il lui faut une texture decoupee selon
un patron precis. `tools/make-cape-textures.py` genere les seize textures
de cape au format 64x32, depuis les couleurs du catalogue — qui reste la
source de verite, pour que boutique et jeu ne divergent jamais.

Defaut trouve a la generation : l'embleme etait code en clair, il
disparaissait sur les capes claires (« Foudre » a 1,07 pour 1, invisible).
La couleur est desormais choisie selon la luminance du fond, comme pour du
texte. Pire cas apres correction : 3,99 pour 1, aucun embleme invisible.

### Architecture : le contenu est decouple du jar

Le launcher ecrit `<dossier de jeu>/evergreen/` avant chaque lancement :
`equipped.json` et la texture de la cape sous un nom fixe. Le mod lit ce
dossier.

Deux consequences voulues. D'abord, ajouter une cape a la boutique ne
demande pas de reconstruire le mod. Ensuite, le mod ne lit pas
`config.json`, qui contient le compte et le jeton de session : il n'y a
aucune raison de donner cela a lire au jeu.

### Six categories sur quatorze

Rendu implemente :

| Emplacement | Mecanisme |
|---|---|
| cape | texture appliquee au joueur |
| aura | particules en anneau |
| trail | particules en deplacement |
| footstep | particules aux pieds |
| kill | particules a l'elimination |
| crosshair | dessin HUD |

Les huit autres — ailes, chapeaux, compagnons, halos, emotes, animations —
demandent un modele 3D ou un systeme d'animation. Elles restent achetables
et s'affichent dans le Locker, mais **rien ne les dessine en jeu**.

La boutique le dit maintenant sur chaque carte : « Visible en jeu » ou
« Launcher seulement ». Sans cette mention, un joueur achete un compagnon,
l'equipe, lance la partie, ne voit rien et conclut a une panne.

Les particules reutilisent celles du jeu plutot qu'un rendu propre : le
resultat s'integre a l'eclairage et au brouillard sans une ligne de rendu.
Contrepartie assumee, l'effet n'est pas exactement celui de l'icone.

### Verifie — `tests/cosmetic-ingame.test.js`, 38 assertions

- Format 64x32 lu dans l'en-tete PNG, sans dependance
- Une piece non rendue n'est PAS ecrite dans `slots` : le mod ne doit pas
  croire devoir l'afficher. Elle figure dans `notRendered`, pour que
  l'interface puisse l'expliquer.
- Changer de cape change la texture ; la retirer supprime le fichier —
  sans quoi elle resterait affichee en jeu alors que le launcher la montre
  comme retiree.
- Le Java lit exactement les cles que le JavaScript ecrit (deux langages,
  deux projets : rien ne garantit l'accord sans le verifier)
- Les listes d'emplacements rendus de l'interface et du launcher sont
  identiques — une divergence promettrait un rendu qui n'arrive pas

Auto-teste par injection de faute.

### Complete en v1.17.0

Les six emplacements promis sont desormais tous rendus par du code.

**Defaut trouve en relisant** : « kill » et « crosshair » etaient declares
rendus, la boutique affichait « Visible en jeu », et **aucun code Java ne
les lisait**. Le joueur aurait achete un effet qui ne se produit jamais.
Un test verifie maintenant que chaque emplacement declare est effectivement
lu — declarer un emplacement rendu est une promesse, elle doit etre tenue
par du code.

Ajoutes : `CosmeticCrosshairMod` (quatre ornements, la couleur venant de la
piece) et `CosmeticKillEffectMod`.

L'effet d'elimination detecte les morts **sans mixin**, en suivant la sante
des creatures proches d'un battement a l'autre. Un mixin sur
`LivingEntity.onDeath` serait plus precis, mais un mixin rate empeche le jeu
de demarrer : le cout d'une particule en trop ou en moins est nul, celui
d'un jeu qui ne se lance pas ne l'est pas.

`PlayerCapeMixin` applique enfin la texture au joueur. **C'est le seul mixin
sans alternative** du projet : la cape est lue directement dans le rendu de
l'entite, aucun evenement Fabric n'expose ce point. Il est ecrit pour que
son echec coute le moins possible — cible sur un accesseur simple, toute
exception capturee, aucun travail lourd dans le corps. Le risque residuel
est documente dans `BUILD.md`, avec la marche a suivre pour le neutraliser
en une ligne si le jeu refusait de demarrer.

## Second audit (v1.18.0)

Nouveaux angles : concurrence, cycle de vie de l'authentification, usure
memoire, valeurs numeriques limites, chemins issus de sources distantes.

### Sain

- **Concurrence** : deux achats simultanes de la meme piece, ou de deux
  pieces au solde limite — le debit est atomique, le solde ne passe jamais
  negatif, aucune piece n'est acquise deux fois.
- **Stockage du jeton** : chiffre par l'OS, refus explicite d'ecrire en
  clair si le chiffrement est indisponible.
- **Usure du code cosmetique** : 200 changements de cape ne laissent qu'un
  fichier et aucun temporaire.
- **Purge du limiteur** : libere reellement la memoire.

### Trois defauts corriges

**1. La deconnexion ne coupait pas l'annonce de presence.** `api.stop()`
n'etait appele qu'a la fermeture et a la sortie du jeu. Se deconnecter
laissait donc l'UUID et le pseudo publies a l'API, **renouveles toutes les
quarante-cinq secondes** tant que le launcher restait ouvert. Se deconnecter
doit cesser de publier, immediatement.

**2. Aucun plafond sur le solde.** `credit()` acceptait tout montant fini —
`1e308` passait. Le profil devenait alors invalide au regard de
`SaveManager.validate`, et **la progression etait mise en quarantaine au
demarrage suivant**. C'est exactement le piege de la borne sur le temps de
jeu, sous une autre forme : une validation qui ne s'exerce qu'a la relecture
punit l'utilisateur au lieu d'empecher l'erreur. Le plafond est desormais
applique a l'entree, et le credit fautif refuse plutot que plafonne en
silence.

**3. Traversee de repertoire dans le telechargement de Java.** Les noms de
fichiers viennent du manifeste distant et etaient passes tels quels a
`path.join`. Un nom contenant « ../ » ecrivait hors du dossier de
destination — verifie : `../../../../../../evil.exe` atterrissait dans
`/home/`. La liste blanche d'hotes rend l'exploitation difficile, pas
impossible. `safeJoin` verifie desormais le chemin resolu, y compris pour la
cible des liens symboliques.

**4. Memoire du limiteur non bornee.** La carte est indexee par une adresse
que l'appelant controle ; la purge tourne toutes les trente secondes,
largement assez pour saturer la memoire entre deux passages. Plafond ajoute,
avec purge anticipee — une adresse deja suivie reste servie.

### Tests ajoutes

Chacun place dans la suite qui couvre le module concerne, et verifie le
comportement fautif d'origine : plafond de solde dans `core`, borne du
limiteur dans `api`, traversee de repertoire dans `runtime` (dix chemins
dangereux et legitimes, plus l'absence de tout `path.join(root, name)`
direct residuel).

12 suites Node au vert, 65 classes Java, plugin OK.

## Mise en route (v1.19.0)

### Le badge EverGreen ne pouvait pas s'afficher

Trou trouve en tracant la chaine complete : `apiEndpoint` etait vide par
defaut, donc la presence etait desactivee. Il fallait lancer l'API a la main
(`npm run api`) **et** saisir son adresse dans les options. Personne ne le
faisait : la fonction existait sans jamais fonctionner.

`core/LocalApi.js` fait desormais tourner l'API dans le processus du
launcher, demarree au lancement et arretee a la fermeture. L'ecoute est
limitee a `127.0.0.1` — le launcher d'un particulier n'a aucune raison
d'exposer au reseau local un service qui n'authentifie personne.

Second trou, en aval : le mod lit `cfg.apiEndpoint`, qui restait vide meme
avec l'API locale active. L'adresse effective y est maintenant ecrite au
lancement, sans jamais ecraser une adresse saisie par l'utilisateur.

**Portee, dite explicitement dans les Options** : avec une API locale, on
voit son propre badge. Voir celui des autres demande une API partagee. Deux
machines avec chacune son API locale ne se verront jamais — c'est la nature
du probleme, pas une limite de l'implementation.

Le badge est bien pose **avant** le pseudo (`Text.literal(MARK).append(original)`).

### `setup.js` — mise en route en une commande

    node setup.js        (ou npm run setup)

Enchaine : verification de Java, controle de coherence, construction du jar,
installation dans `assets/mods/`. **Dit precisement quelle etape a echoue**
plutot que de laisser deviner — c'etait le defaut de la procedure manuelle,
ou une etape oubliee donnait un jeu en vanilla sans le moindre message.

Ecarte les jars `-sources` et `-dev` a l'installation : ils ne sont pas
remappes et Fabric les refuserait. Retire les versions precedentes : deux
jars EverGreen cote a cote font echouer Fabric sur un conflit
d'identifiant.

Execute ici jusqu'a l'etape 3, ou il echoue sur le 403 de
`services.gradle.org` — le blocage reseau de cet environnement, pas un
defaut du script.

### Etat des quatre fonctions demandees

| Fonction | Etat |
|---|---|
| Mods | code complet, jar a construire (`npm run setup`) |
| Shaders | ecran et gestion prets ; Iris a installer soi-meme (LGPL) |
| Cosmetiques en jeu | 6 emplacements rendus, transmis a chaque lancement |
| Badge TAB | chaine complete, API demarree par le launcher |

`tests/local-api.test.js` — 22 assertions, dont la chaine du badge de bout
en bout contre l'API reellement demarree : annonce, interrogation, un joueur
annonce recoit le badge, un autre non.

## Menu en jeu, remplacement complet (v1.20.0)

Le menu de Minecraft est remplace par un ecran EverGreen : rail de
navigation a gauche, trois grands boutons au centre, panneaux d'etat a
droite, carte de compte et solde en bas.

### Aucun mixin — c'est le point central

L'ancienne version se contentait de repositionner les boutons vanilla, via
`ScreenEvents`. Le remplacement complet aurait normalement demande un mixin
sur `TitleScreen`. Il n'y en a pas.

`TitleScreenSwapper` observe l'ecran courant a chaque battement et bascule
par `client.setScreen()` des que le jeu affiche son menu. Si quoi que ce
soit echoue, le menu d'origine reste affiche — la difference entre une
fonction absente et un jeu qui refuse de demarrer.

Garde-fous verifies : drapeau contre la boucle de remplacement (leve et
abaisse dans un `finally`), abandon apres trois echecs consecutifs, un seul
journal dans une methode appelee vingt fois par seconde,
`catch (Throwable)`.

L'observation continue est necessaire, pas seulement un remplacement au
demarrage : Minecraft revient a `TitleScreen` a chaque sortie de monde.

### Les boutons ouvrent les vrais ecrans

`SelectWorldScreen`, `MultiplayerScreen`, `OptionsScreen` : ceux du jeu, pas
des copies. Reimplementer la selection de monde reviendrait a maintenir une
copie de Minecraft qui se perimerait a chaque version.

Les entrees propres au launcher — Cosmetiques, Boutique, Mods — n'ont pas
d'equivalent en jeu. Elles affichent une indication renvoyant au launcher
plutot que d'ouvrir un ecran vide.

### Dessin

`Draw` compose tout a partir de rectangles et de texte, les deux seules
primitives de `DrawContext` : coins adoucis, degrades traces ligne par
ligne, lueurs en anneaux bornes, troncature de texte. Le rayon des arrondis
reste petit — au-dela, l'oeil verrait un escalier.

Le solde d'Ever Coins est affiche mais **non modifiable** : la boutique vit
dans le launcher, et rejouer l'achat en jeu sans clavier confortable
n'apporterait rien.

### Verifie — `tests/ingame-menu.test.js`, 44 assertions

Absence de mixin et d'injection, gardes de la bascule, cablage vers les
vrais ecrans, comportement d'ecran (`shouldPause` false, `shouldCloseOnEsc`
false, zones cliquables reconstruites a chaque rendu), et **palette
identique au launcher** — sept jetons compares entre `style.css` et le Java.

Deux faux positifs de mes propres tests corriges au passage : un decoupage
sur la premiere occurrence de `onTick` qui comptait les journaux de
`register()`, et une garde verifiee par simple presence du mot — le test
restait vert apres retrait de la garde. Rendu exigeant, puis verifie par
injection de faute.

### Non verifiable ici

Le rendu lui-meme : aucun pixel affiche. La structure est prouvee, la
palette prouvee identique, l'apparence reste a constater au premier
lancement.

## Banque, boutique en jeu, instances multiples (09/12/2026)

### Banque — branchee sur la base Oryven (MySQL du site)

- Le serveur fait foi : plugin Azuriom `site/plugins/oryven`, fichiers
  `config/banque.php` (tous les chiffres) et `src/Noyau/Banque.php`.
- Le compte courant EST `portefeuilles.coins` (aucune copie). La table
  `accounts` porte le niveau, l'epargne et les abonnements ; `ledger` est un
  journal immuable (ligne d'ouverture = solde existant, rien n'est perdu).
- Tables creees automatiquement au niveau de schema 3 (`mettreANiveau`).
- Basic / Gold / Black, epargne +1,5 / +2 / +2,5 % par 72 h, Oryven+ 250
  coins / 7 jours avec bonus 500 (voulu), transferts de coins et de
  cosmetiques avec fenetres glissantes, cles d'idempotence, verrous FOR UPDATE.
- Authentification : la session ss1 (preuve par certificat), PAS le jeton
  Minecraft brut — la revue de securite du 06/12 interdit de l'envoyer au site.

Verifie : 174 controles PHP reels (SQLite) dont double depense par deux
processus, 13/13 fautes injectees detectees, 36 controles cote launcher,
160 controles du relais. Non verifie : le rendu visuel de la page, MySQL
reel (FOR UPDATE, UNIQUE avec NULL), le serveur en ligne (non deploye).

### Boutique en jeu (1.8.9 et 1.21)

Ecran a onglets Casier / Boutique, achat confirme d'un second clic, meme
route que le launcher. « Launcher injoignable » corrige : delai de lecture
3 s -> 15 s, et le launcher lit le solde en parallele de la resynchronisation
(budget 6 s). Compile dans les deux arbres ; non teste en jeu.

### Icones des serveurs, instances multiples, nettete

- Le ping renvoie le favicon (PNG base64 borne a 64 Ko) ; le mod n'en fait
  une texture qu'apres avoir lu l'en-tete PNG (64x64 au plus).
- Plusieurs parties a la fois ; le temps de jeu ne compte qu'une fois.
- Police des menus rasterisee a la densite reelle de l'ecran, lettres
  alignees au pixel. Non teste en jeu.
- Video de fond : REFAITE le 09/12 — 1600 x 896 a 12 i/s (avant 768 px, 10 i/s),
  format OFND v2 par tuiles (seules les tuiles qui changent sont stockees),
  54 Mo. Encodeur sans ffmpeg, sur l Electron du launcher : tools/fond-menu/.
  Decodage mesure a 11,6 ms par image en moyenne. Non teste en jeu.

### Revue complete des mods (09/12)

Corriges dans les deux arbres sauf mention :
- Regard libre reel (mixins RegardLibre*) : la souris tourne la camera,
  plus le joueur ; avant, seule la perspective changeait.
- Coordonnees : direction et biome ajoutes (promis par le catalogue),
  chacun desactivable ; arrondi par plancher et format Locale.ROOT.
- 1.8.9 : viseur en double (ViseurVanillaMixin), heure du chat ajoutee
  trois fois (ChatHudMixin vise la bonne surcharge), boussole inversee,
  armure dans le bon ordre, noms de potions traduits, zoom lisse au
  relachement et main non zoomee, pastille verte dans la liste Tab.
- 1.21 : zoom interpole entre deux battements, touches AZERTY dans
  Keystrokes, hauteurs de ligne reelles (Waypoints, Potions, Armure,
  BossBar, Nametag).
- Hauteur declaree juste pour les mods de deux lignes (ItemPhysics, Tab),
  particules « ocean » visibles hors de l eau, infobulle : identifiant
  desactive par defaut, couleurs HUD videes au rechargement, une erreur de
  classe (LinkageError) dans un mod ne casse plus tout le HUD.
- Toutes les cibles de mixin verifiees resolues dans les jars construits.
  Rien de tout cela n est encore teste en jeu.

## Reste a faire

- Premier build reel contre les vraies bibliotheques, et correction
- Rendu en jeu des treize categories de cosmetiques restantes
- Installation automatique de Fabric au premier lancement
- Menu principal en jeu (mixin `TitleScreen`)
- Empaquetage `.exe` (electron-builder)
- Signature de code

---

## Compiler

```bash
cd mods-source
./gradlew build          # premiere fois : telecharge Gradle 8.10.2 et Fabric
```

Sortie attendue : `build/libs/evergreen-mods-1.21.1.jar`

Avant de compiler, un controle rapide qui ne demande rien d'autre que
Python :

```bash
python3 tools/check-mods.py
```
