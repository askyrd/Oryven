# 🎮 EverGreen Mods — 36 Mods Fabric 1.21.1

Ceci est le **code source** des 36 mods pour le launcher **EverGreen Client**.

## 📝 Contenu

**38 mods** en Java + Fabric + Mixins, relus et verifies structurellement, **jamais compiles** :

- **Navigation** (7) : FPS, Ping, Coords, Clock, Playtime, Memory, Light Level
- **PvP/Combat** (8) : Combo, CPS, Reach, Keystrokes, Crosshair, Potion FX, Armor, Items
- **Jouabilité** (8) : Sprint/Sneak Toggles, Freelook, Zoom, Hit Color, Hit Delay, Damage Tint, Motion Blur
- **Interface** (6) : Inventory, Potions, Tooltips, Chat, Nametags, Direction HUD
- **Statistiques** (4) : Scoreboard, Boss Bar, Tab Editor, Item Physics
- **Utilitaires** (2) : Screenshot Uploader, Replay Mod
- **Extra** (3) : Coords HUD alternatif

## 🚀 Compilation Rapide

### Linux/macOS
```bash
./build.sh
```

### Windows
```bash
build.bat
```

### Manual (tous les OS)
```bash
./gradlew build
# ou
gradle build
```

JAR généré : `build/libs/evergreen-mods-1.21.1.jar`

## 📂 Structure

```
.
├── build.gradle              ← Config Gradle/Fabric
├── gradle.properties         ← Versions
├── build.sh / build.bat      ← Scripts de compilation
├── COMPILATION.md            ← Guide détaillé
├── settings.gradle
├── gradle/wrapper/           ← Gradle wrapper
└── src/main/
    ├── java/fr/evergreen/mods/
    │   ├── EverGreenModsEntrypoint.java
    │   ├── ModManager.java       (Charge config du launcher)
    │   ├── HudMod.java           (Classe abstraite)
    │   ├── HudRenderer.java      (Centralise le rendu)
    │   ├── mods/                 (36 fichiers .java)
    │   └── mixin/                (GameRenderer, Player, Hud, Mouse)
    └── resources/
        ├── fabric.mod.json      (Déclaration du mod)
        └── evergreen.mixins.json (Config Mixins)
```

## 🔧 Prérequis

- **Java 25** pour exécuter Gradle — [Adoptium Temurin](https://adoptium.net/temurin/releases/?version=25).
  Le mod reste compilé en 21 par la chaîne d'outils ; voir `BUILD.md`.
- **Gradle** — Inclus (wrapper)

## 🎯 Utilisation

### 1. Compiler
```bash
./build.sh  # ou build.bat sous Windows
```

### 2. Le JAR est dans
```
build/libs/evergreen-mods-1.21.1.jar
```

### 3. Copier dans le dossier mods Minecraft
```bash
# EverGreen Client (recommandé)
cp build/libs/evergreen-mods-1.21.1.jar /path/to/EverGreen/assets/mods/

# Ou vanilla Minecraft
cp build/libs/evergreen-mods-1.21.1.jar ~/.minecraft/mods/
```

### 4. Lancer le jeu
- Ouvre **EverGreen Launcher**
- Sélectionne **1.21.1** (ou ta version Fabric)
- Onglet **Mods** → Active/Désactive les mods
- Clique **JOUER**

## 📖 Format d'un Mod

Chaque mod étend `HudMod` :

```java
public class MyMod extends HudMod {
    public MyMod() {
        this.x = 10;        // Position X
        this.y = 100;       // Position Y
        this.color = 0xFFFFFF; // Couleur HEX
    }

    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
        drawString(context, "Mon Mod: OK");
    }

    @Override
    public void tick() {
        // Logique chaque tick
    }

    @Override
    public String getModId() {
        return "mymod";  // ID unique
    }
}
```

Puis enregistre dans `ModManager.registerAll()` :
```java
if (isModEnabled("mymod")) new mods.MyMod().register();
```

## 🔌 Intégration Launcher

Le launcher lis `config.json` :
```json
{
  "mods": {
    "fps": true,
    "ping": false,
    "coords": true
    // ... 36 booléens
  }
}
```

Au démarrage du jeu, le JAR charge uniquement les mods activés.

## 🧪 Développement

### Ajouter un mod
1. Crée `src/main/java/fr/evergreen/mods/mods/NewMod.java`
2. Étends `HudMod`
3. Ajoute le registrement dans `ModManager.registerAll()`
4. Rebuild : `./gradlew build`

### Déboguer
```bash
# Build uniquement sans test
./gradlew build -x test

# Verbose
./gradlew build --info
```

## 📦 Distribution

Pour distribuer le JAR :

```bash
# GitHub
gh release create v1.0.0 build/libs/evergreen-mods-1.21.1.jar

# Ou compresser
zip evergreen-mods-1.0.zip build/libs/evergreen-mods-1.21.1.jar
```

## 🤝 Contribution

Pour ajouter un mod :
1. Fork ce repo
2. Crée une branche `feature/my-mod`
3. Ajoute ton mod dans `src/main/java/fr/evergreen/mods/mods/`
4. Enregistre dans `ModManager.registerAll()`
5. Push et ouvre une PR

## 📜 Licence

MIT — Libre d'utilisation

## 🎮 EverGreen Client

- **Launcher** : `/home/claude/eg/`
- **Docs** : `/home/claude/eg/CONTEXT-COMPLET.md`
- **Launcher Sources** : main.js, renderer/, auth.js, etc.

---

**Avant de compiler** : `python3 tools/check-mods.py`

Le code n'a jamais ete compile (pas de javac dans l'environnement de developpement). Attends-toi a corriger au premier build.
