# Construire le jar des mods

Le launcher ne peut pas construire ce jar lui-même : il faut télécharger
Minecraft, les mappings officiels et l'API Fabric depuis leurs dépôts
respectifs. Cette étape se fait une fois, sur ta machine.

## Prérequis

- **Java 25** pour faire tourner Gradle — `java -version` doit afficher 25.
  Si ce n'est pas le cas : https://adoptium.net/temurin/releases/?version=25

> **Deux versions de Java interviennent ici, et il ne faut pas les
> confondre** — toute cette page s'y est trompee :
>
> - le JDK qui **execute Gradle** doit etre le **25**. `fabric-loom 1.18.2`
>   refuse de se resoudre sous une machine virtuelle plus ancienne.
> - le mod, lui, reste **compile en 21** par la chaine d'outils declaree
>   dans `build.gradle`. Gradle telecharge ce JDK 21 tout seul.
>
> Avec un JDK 21 aux commandes, l'erreur obtenue parlait de « selection de
> variantes de greffon » et n'indiquait pas quoi faire.
> `settings.gradle` s'en charge desormais : il s'arrete tout de suite avec
> un message qui nomme la cause et la solution.
>
> L'arbre 1.8.9 (`mods-source/`) n'a **pas** cette contrainte : son Loom
> 1.7.4 se contente du JDK 21.
- **Une connexion** aux dépôts `maven.fabricmc.net` et `libraries.minecraft.net`

Gradle n'a pas besoin d'être installé : le wrapper le télécharge.

## Construire

```bash
cd mods-source

# Linux / macOS
./gradlew build

# Windows
gradlew.bat build
```

Le premier build télécharge Gradle, Minecraft et les bibliothèques :
comptez cinq à quinze minutes selon la connexion. Les suivants sont rapides.

## Résultat

```
build/libs/evergreen-mods-1.0.0.jar          ← celui-ci
build/libs/evergreen-mods-1.0.0-sources.jar  ← les sources, inutile pour jouer
```

**Prends le premier**, pas celui en `-sources` : ce dernier n'est pas remappé
et Fabric le refuserait.

## Installer

```bash
# Copie dans le launcher : il l'installera automatiquement
cp build/libs/evergreen-mods-1.0.0.jar ../assets/mods/
```

Ensuite, dans le launcher : écran **Mods** → **Installer Fabric**. Le jar
sera copié dans le dossier de jeu.

## Si le build échoue

**« exige un JDK 25 pour EXECUTER Gradle »** — c'est le contrôle de
`settings.gradle`. Pose `JAVA_HOME` sur un JDK 25, ou passe
`-Dorg.gradle.java.home=/chemin/vers/jdk-25`.

**`Dependency requires at least JVM runtime version 25`** — le même défaut,
tel que Loom le formulait avant que le contrôle existe.

**`invalid release 21`** — la chaîne d'outils n'a pas pu obtenir son JDK 21
de compilation. Gradle le télécharge seul ; si le téléchargement échoue,
installe aussi un JDK 21 en plus du 25.

**`Could not resolve com.mojang:minecraft`** — dépôt Minecraft injoignable.
Vérifie ta connexion et un éventuel pare-feu d'entreprise.

**`Task 'sourcesJar' not found`** — ne devrait plus se produire : corrigé en
v1.14.0 par `java { withSourcesJar() }`.

**Des dizaines de `cannot find symbol` sur `net.minecraft.*` d'un coup, plus
`Mixin has no targets` sur les six mixins** — ce n'est pas le réseau et ce
n'est pas une signature qui a changé. C'est que `build.gradle` demande des
mappings qui ne correspondent pas aux noms employés dans le code. Le projet
est écrit en **Yarn** ; `loom.officialMojangMappings()` renomme tout
(`MinecraftClient` → `Minecraft`, `DrawContext` → `GuiGraphics`, `Text` →
`Component`…) et plus rien ne résout. Corrigé en v1.21.1 : la ligne
`mappings` doit être `net.fabricmc:yarn:${project.yarn_mappings}:v2`.

Si `Could not find net.fabricmc:yarn:1.21.1+build.X` : le numéro de build
Yarn n'existe pas. Les versions disponibles sont listées sur
https://fabricmc.net/develop/ — prends celle affichée pour 1.21.1 et
remplace `yarn_mappings` dans `gradle.properties`.

## Ce que la verification de coherence ne peut PAS attraper

L'etape 2 de `setup.js` compile contre des declarations reconstituees
(`tools/make-api-stubs.py`). Elle attrape les noms de classes et de methodes
que le code appelle directement. Elle **n'attrape jamais** :

- **les signatures d'injection des mixins.** `@Inject(method = "getFov")` est
  une chaine de caracteres : javac ne la relie a rien. Un `method` mal
  orthographie, un `CallbackInfoReturnable<Float>` la ou la cible renvoie un
  `double`, un point d'injection absent — tout cela compile sans un mot et
  echoue au **chargement du jeu**.
- **les declarations elles-memes, quand elles sont fausses.** Elles ont deja
  invente `ClientConnection.getAverageLatency()` et decrit une API tooltip
  perimee : l'etape 2 affichait « aucune erreur » sur du code incapable de
  compiler. Une declaration ecrite de memoire ne teste rien.

Autrement dit : etape 2 verte = le code est coherent avec ce qu'on croit de
l'API. Seul `gradlew build` verifie contre le vrai Minecraft, et seul un
demarrage du jeu verifie les mixins.

## Sensibilite a la version — 1.21.1 exactement

Les mixins ci-dessous sont ecrits pour **1.21.1**. Changer de version
demande de les revoir un par un :

| Mixin | Point sensible | Change en |
|---|---|---|
| `GameRendererMixin` | `getFov` renvoie un `double` | `float` a partir de 1.21.4 |
| `ItemTooltipMod` | `Item.TooltipContext` + `TooltipType` | a bouge en 1.20.5 |
| `PlayerCapeMixin` | `getSkinTextures` | apparu en 1.20.2 |

**Une erreur de compilation isolée dans un fichier `.java`** — c'est le cas prévu.
Le code a été compilé ici contre des **déclarations d'API reconstituées de
mémoire**, pas contre les vraies classes de Minecraft. Si une signature
diffère, elle apparaîtra à ce moment.

Les signatures les moins sûres, à regarder en premier :

| Fichier | Élément à vérifier |
|---|---|
| `PlayerListHudMixin` | `getPlayerName(PlayerListEntry)` renvoyant `Text` |
| `ChatHudMixin` | `addMessage(Text)` comme cible de `@ModifyVariable` |
| `BossBarHudAccessor` | `bossBars` comme nom du champ privé |
| `GameRendererMixin` | `getFov(Camera, float, boolean)` |
| `EverGreenPresence` | `MinecraftClient.getCurrentServerEntry()` |
| `PlayerCapeMixin` | `AbstractClientPlayerEntity.getSkinTextures()` et le constructeur de `SkinTextures` |

**`PlayerCapeMixin` est le point le plus sensible du projet.** C'est le seul
mixin sans alternative : la texture de cape est lue directement dans le
rendu de l'entité, aucun événement de l'API Fabric n'expose ce point.

Si sa cible a changé de signature, **Minecraft refusera de démarrer** — pas
seulement le mod. Deux solutions dans ce cas :

1. Corriger la signature dans le fichier (l'erreur de compilation ou le
   rapport de mixin indique laquelle).
2. Retirer `"PlayerCapeMixin"` de la liste `client` dans
   `src/main/resources/evergreen.mixins.json`. Tout le reste continue de
   fonctionner ; seule la cape ne s'affiche plus.

La seconde option est la porte de sortie rapide si tu veux jouer avant
d'avoir le temps de corriger.

Chaque erreur indique le fichier et la ligne : compare la signature attendue
à celle du message, et corrige.

## Vérifier avant de construire

```bash
python3 tools/check-mods.py
```

Contrôle la structure et compile contre les déclarations reconstituées.
Rapide, et attrape les erreurs de cohérence — mais ne remplace pas un vrai
build, qui seul confronte le code aux vraies classes de Minecraft.
