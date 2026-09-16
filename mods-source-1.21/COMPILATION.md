# EverGreen Mods - Guide de Compilation

## Prérequis

- **Java 21+** — [Adoptium](https://adoptium.net/) ou [Eclipse Temurin](https://projects.eclipse.org/projects/adoptium.temurin)
- **Gradle 8.5+** — Inclus (gradle wrapper)

Vérifier :
```bash
java -version
# openjdk version "21.0.x"
```

## Compiler les 36 Mods

### 1. Cloner ou ouvrir le projet

```bash
cd /home/claude/eg/mods-source
```

### 2. Build avec Gradle

```bash
# Linux / macOS
./gradlew build

# Windows
gradlew.bat build
```

**Durée** : 2-3 minutes (première fois télécharge les dépendances)

### 3. Fichier généré

```
build/libs/evergreen-mods-1.21.1.jar ← Le JAR final
```

### 4. Installer le JAR

Copie le JAR dans le dossier mods Minecraft :

```bash
# Linux/macOS
cp build/libs/evergreen-mods-1.21.1.jar ~/.minecraft/mods/

# Windows
copy build\libs\evergreen-mods-1.21.1.jar %APPDATA%\.minecraft\mods\

# EverGreen Client (recommandé)
cp build/libs/evergreen-mods-1.21.1.jar /home/claude/eg/assets/mods/
```

### 5. Lancer le jeu

1. Ouvre EverGreen Launcher
2. Sélectionne une version (1.21.1 de préférence)
3. Onglet "Mods" → Actibe les mods que tu veux
4. Clique "JOUER"

## Structure des Fichiers

```
mods-source/
├── build.gradle              ← Configuration Gradle
├── settings.gradle
├── gradle.properties         ← Versions Fabric
├── gradle/wrapper/           ← Gradle wrapper
├── gradlew                   ← Script build (Linux/macOS)
├── gradlew.bat               ← Script build (Windows)
├── src/main/
│   ├── java/fr/evergreen/mods/
│   │   ├── EverGreenModsEntrypoint.java   ← Point d'entrée
│   │   ├── ModManager.java                ← Gestion config
│   │   ├── HudMod.java                    ← Classe abstraite
│   │   ├── HudRenderer.java               ← Rendu HUD
│   │   ├── mods/                          ← 36+ mods .java
│   │   └── mixin/                         ← 4 Mixins
│   └── resources/
│       ├── fabric.mod.json                ← Déclaration
│       └── evergreen.mixins.json          ← Mixins config
└── build/
    └── libs/
        └── evergreen-mods-1.21.1.jar      ← JAR généré
```

## Dépannage

### "gradlew not found"

```bash
chmod +x gradlew
```

### "Java version not compatible"

```bash
# Vérifier Java 21
java -version

# Si absent, installer :
# https://adoptium.net/temurin/releases/?version=21
```

### Erreur de compilation "cannot find symbol"

Cela peut signifier qu'une classe Mixin n'existe pas. Vérifier :
- `src/main/java/fr/evergreen/mods/mixin/` — les 4 fichiers .java existent
- `src/main/resources/evergreen.mixins.json` — déclaration complète

### Build réussie mais JAR vide

Relancer :
```bash
./gradlew clean build
```

## Ajouter un Nouveau Mod

1. Crée un fichier dans `src/main/java/fr/evergreen/mods/mods/MyMod.java`
2. Étends `HudMod` (voir les mods existants comme modèle)
3. Implémente `render()`, `tick()`, `getModId()`
4. Ajoute le registrement dans `ModManager.registerAll()`
5. Rebuild : `./gradlew build`

Exemple minimal :
```java
public class MyMod extends HudMod {
    public MyMod() {
        this.x = 10;
        this.y = 100;
        this.color = 0xFFFFFF;
    }

    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
        drawString(context, "My Mod: OK");
    }

    @Override
    public void tick() {}

    @Override
    public String getModId() {
        return "mymod";
    }
}
```

Puis dans `ModManager.registerAll()` :
```java
if (isModEnabled("mymod")) new mods.MyMod().register();
```

## Configuration du Launcher

Le fichier `config.json` du launcher (ex: `%APPDATA%\EverGreenClient\config.json`) contrôle les mods :

```json
{
  "mods": {
    "fps": true,
    "ping": true,
    "coords": false,
    "clock": true,
    // ... 36 booléens
  }
}
```

Le JAR lit cette config au démarrage et n'active que les mods à `true`.

## Mise en Ligne

Pour distribuer le JAR :

```bash
# Compresser
zip evergreen-mods-v1.0.zip build/libs/evergreen-mods-1.21.1.jar

# Uploader sur GitHub Releases, CurseForge, Modrinth, etc.
```

---

**C'est prêt !** 🎯 Compile et joue ! 🚀
