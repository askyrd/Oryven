# EverGreen Client - Résumé de la conversation

## Où on en est

Tu as demandé un **launcher Minecraft custom** comme Lunar Client. On a construit :

### ✅ FAIT (Interface + Lancement)
1. **Launcher Electron** (JavaScript/Node) avec interface complète
   - Choix de version Minecraft (rail 1.8 → dernière)
   - Changelog par version
   - Actualités du launcher
   - Écran Mods avec 36 modules listés
   - Multijoueur avec ping en direct
   - Console avec logs du jeu
   - Écran Sécurité avec audit 13 contrôles
   - Compte Microsoft ou hors-ligne

2. **Lancement réel du jeu**
   - Télécharge Minecraft depuis Mojang
   - Vérifie SHA-1 de chaque fichier
   - Extraction des natives (ZIP interne)
   - Détecte Java automatiquement
   - Lance Minecraft pour de vrai
   - Tu arrives dans le menu Minecraft

3. **Sécurité**
   - Isolation du contexte (interface = JavaScript pur)
   - Politique CSP stricte
   - Jeton session chiffré par l'OS
   - Vérification d'intégrité des fichiers
   - Protection contre injection de code JVM
   - Protection Log4Shell

4. **Apparence**
   - Interface sombre vert/accent
   - Fond : image Minecraft 4K que tu as fournie
   - Zoom lent cinématique
   - Fenêtre redimensionnable, plein écran (F11)
   - Responsive (adapte à tous les écrans)

### ❌ TODO (Mods Java)
- Les 36 mods ne s'affichent pas encore en jeu
- L'écran Mods dans le launcher existe (UI complète)
- Mais pas de code Java/Fabric pour les HUD

---

## Structure du projet

```
/home/claude/eg/
├── package.json              (dépendances Node)
├── main.js                   (processus principal Electron)
├── preload.js                (pont IPC sécurisé)
├── auth.js                   (Microsoft device code)
├── launcher.js               (téléchargement/lancement Minecraft)
├── renderer/
│   ├── index.html            (interface)
│   ├── app.js                (logique JavaScript pur)
│   └── style.css             (mise en page, couleurs)
├── assets/
│   ├── background.jpg        (4K, 3840×2160)
│   └── background_1080p.jpg  (1080p, 1920×1080)
├── GUIDE-AZURE.md            (setup Microsoft Entra)
├── CHECKLIST.md              (état du projet)
├── DEUX-INTERFACES.md        (explique les 2 interfaces)
└── CLAUDE-CODE-BRIEF.md      (brief pour les mods Java)
```

---

## Les 36 mods (à faire)

### Catégories
1. **Navigation** (4) : Waypoints, Coordinates, Direction HUD, Light Level
2. **PvP** (8) : Combo Counter, CPS Counter, Reach Display, Keystrokes, Crosshair, Potion Effects, Armor Status, Item Counter
3. **Affichage** (9) : FPS, Ping, Clock, Playtime, Memory, Scoreboard, Boss Bar, Tab Editor, Item Physics
4. **Jouabilité** (8) : Toggle Sprint, Toggle Sneak, Freelook, Zoom, Hit Color, Hit Delay, Damage Tint, Motion Blur
5. **Interface** (5) : Inventory HUD, Potion HUD, Item Tooltip, Chat, Nametag
6. **Utilitaires** (2) : Screenshot Uploader, Replay Mod

**Technologie** : Fabric 1.21.1 + Mixins + Java 21

---

## À faire sur Claude Code

**Objectif** : Créer les 36 mods Fabric qui s'affichent en HUD dans Minecraft et se contrôlent via le launcher.

**Structure Java** :
```
/home/claude/eg/mods-source/
├── build.gradle              (Fabric + Mixins setup)
├── src/main/java/fr/evergreen/mods/
│   ├── EverGreenModsEntrypoint.java
│   ├── mods/
│   │   ├── FpsCounterMod.java
│   │   ├── PingDisplayMod.java
│   │   ├── ... (34 mods de plus)
│   └── mixins/
│       ├── GameRendererMixin.java
│       ├── PlayerMixin.java
│       └── HudMixin.java
├── src/main/resources/
│   ├── fabric.mod.json
│   └── evergreen.mixins.json
└── build/libs/
    └── evergreen-mods-1.21.1.jar (généré)
```

**Livrable** : Un seul `.jar` qui contient tous les 36 mods, détectable par le launcher.

---

## Configuration stockée

Les réglages des mods sont sauvegardés dans `config.json` :
```json
{
  "mods": {
    "fps": true,
    "ping": true,
    "coords": false,
    "combo": true,
    // ... les 36 mods
  },
  "account": { "name": "...", "uuid": "...", "mode": "offline|msa" },
  "ramMin": "2G",
  "ramMax": "4G",
  "gameDir": "C:\\Users\\...\\AppData\\Roaming\\EverGreenClient\\minecraft"
}
```

Le launcher lit cette config et active/désactive les mods au lancement.

---

## Points clés pour Claude Code

1. **Fabric 1.21.1** : version moderne, API stable
2. **Mixins** : pour hooker dans les HUDs et le rendu
3. **Gradle** : pour builder le JAR automatiquement
4. **Un seul JAR** : tous les 36 mods dedans, pas des fichiers séparés
5. **Config boolean** : chaque mod a une clé on/off dans le launcher
6. **Pas de fichiers de config Java** : la source de vérité est le launcher (config.json)

---

## Client ID Azure (pour tester la connexion Microsoft)

```
4f39d714-ebcd-4a9d-a021-5440c76d5c5e
```

À coller dans Options > Client ID Azure une fois que Microsoft approuve.

---

## Prochaines étapes après les mods

1. Installer Fabric automatiquement au premier lancement
2. Copier le JAR dans `minecraft/mods/`
3. Lire la config et transmettre les flags aux mods
4. Empaqueter en `.exe` avec electron-builder
5. Signature de code (évite l'alerte SmartScreen)

---

## Questions finales

1. **Tous les 36 mods ou juste 15 prioritaires ?**
   - 36 = ~2-3h, version basique mais fonctionnelle
   - 15 = ~1-1.5h, bien finis

2. **Installer Fabric auto dans le launcher ?**
   - Oui recommandé (rend le launcher clé en main)

3. **Version Java/Gradle ?**
   - Java 21 + Gradle 8.5+ (recommandé)

