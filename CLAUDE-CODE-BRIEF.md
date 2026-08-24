# EverGreen Client - Brief pour Claude Code
**Date** : 30/07/2026  
**Statut** : Launcher fonctionnel, mods à créer  
**Projet racine** : `/home/claude/eg/`

---

## Contexte

On a créé un launcher Minecraft custom en Electron (JavaScript + Node).

### Interface du launcher (FAITE)
- Hub : compte Microsoft/hors-ligne, grille Mods/Skins/Sécurité
- Jouer : rail de versions 1.8 → actuelle, changelog, actualités
- Mods : écran avec 36 mods à activer/désactiver
- Console : logs en direct du jeu
- Lancement réel : télécharge Minecraft depuis Mojang, vérifie SHA-1, lance Java

### Architecture
- **main.js** : processus principal Electron (Node.js pur, sécurisé)
- **preload.js** : pont IPC contrôlé (API exposée à l'interface)
- **renderer/app.js** : interface (JavaScript pur, zéro accès Node)
- **launcher.js** : téléchargement/lancement Minecraft (SHA-1, natives, Java)
- **auth.js** : authentification Microsoft device code complet

### Configuration stockée
```json
{
  "mods": {
    "fps": true,
    "ping": true,
    "coords": false,
    // ... (clés pour les 36 mods)
  },
  "account": { "name": "...", "uuid": "...", "mode": "offline|msa" },
  "ramMin": "2G",
  "ramMax": "4G",
  "lastVersion": "1.21.1",
  "servers": [ "... adresses ..." ]
}
```

---

## Tâche pour Claude Code

### Créer 36 mods Minecraft fonctionnels

**Technologie** : Fabric 1.21.1 + Mixins + Java 21

**Structure du projet à créer** :
```
/home/claude/eg/mods-source/
├── build.gradle
├── settings.gradle
├── gradle/
├── src/main/java/fr/evergreen/mods/
│   ├── EverGreenModsEntrypoint.java
│   ├── mods/
│   │   ├── FpsCounterMod.java
│   │   ├── PingDisplayMod.java
│   │   ├── CoordinatesMod.java
│   │   ├── ClockMod.java
│   │   ├── PlaytimeMod.java
│   │   ├── MemoryMod.java
│   │   ├── ComboCounterMod.java
│   │   ├── CpsCounterMod.java
│   │   ├── ReachDisplayMod.java
│   │   ├── KeystrokesMod.java
│   │   ├── CrosshairMod.java
│   │   ├── PotionEffectsMod.java
│   │   ├── ArmorStatusMod.java
│   │   ├── ItemCounterMod.java
│   │   ├── WaypointsMod.java
│   │   ├── CoordinatesHudMod.java
│   │   ├── DirectionHudMod.java
│   │   ├── LightLevelMod.java
│   │   ├── ToggleSprintMod.java
│   │   ├── ToggleSneakMod.java
│   │   ├── FreelookMod.java
│   │   ├── ZoomMod.java
│   │   ├── HitColorMod.java
│   │   ├── HitDelayMod.java
│   │   ├── DamageTintMod.java
│   │   ├── MotionBlurMod.java
│   │   ├── InventoryHudMod.java
│   │   ├── PotionHudMod.java
│   │   ├── ItemTooltipMod.java
│   │   ├── ChatMod.java
│   │   ├── NametagMod.java
│   │   ├── ScoreboardMod.java
│   │   ├── BossBarMod.java
│   │   ├── TabEditorMod.java
│   │   ├── ItemPhysicsMod.java
│   │   ├── ScreenshotUploaderMod.java
│   │   └── ReplayModMod.java
│   └── mixins/
│       ├── GameRendererMixin.java
│       ├── PlayerMixin.java
│       ├── HudMixin.java
│       └── ... (Mixins pour chaque hook)
├── src/main/resources/
│   ├── fabric.mod.json
│   └── evergreen.mixins.json
└── build/libs/
    └── evergreen-mods-1.21.1.jar (générée par build)
```

**Chaîne de compilation** :
1. Build avec `gradle build`
2. JAR généré dans `build/libs/`
3. Copié automatiquement dans `/home/claude/eg/assets/mods/evergreen-mods-1.21.1.jar`
4. Le launcher le détecte et le charge au démarrage de Minecraft

---

## Spécifications des mods

### Affichage HUD (tous affichent du texte/chiffres en haut à gauche ou coin)

**Navigation**
- `fps` : "FPS: 120" en haut à gauche, vert si >60, orange si 30-60, rouge si <30
- `ping` : "Ping: 45ms" 
- `coords` : "X: 123.4 Y: 64.5 Z: -456.7"
- `clock` : "14:32:18" (heure locale)
- `playtime` : "Playtime: 2h 34m"
- `memory` : "RAM: 2048 / 4096 MB"
- `lightLevel` : "Light: 12" (niveau de lumière du bloc où tu stands)

**PvP/Combat**
- `combo` : "Combo: 5" (nombre de coups consécutifs sans interruption)
- `cps` : "CPS: 8.2" (clics par seconde, moyenne mobile)
- `reach` : "Reach: 4.8 blocs" (distance du dernier coup)
- `keystrokes` : affiche les touches WASD + Souris (W/A/S/D en petit, LMB/RMB au milieu)
- `crosshair` : améliore le viseur (outline, couleur, etc.)
- `potionfx` : affiche les effets actifs (Speed II, Resistance I, etc.)
- `armorstatus` : affiche la durée de chaque pièce d'armure (tête/torse/jambes/pieds) en % ou barres

**Statistiques**
- `itemcounter` : affiche le nombre de blocs dans la main, de flèches, de nourriture, etc.
- `scoreboard` : affiche le tableau de scores du serveur (s'il existe)
- `bossbar` : affiche les bossbar de mobs
- `tabeditor` : affiche la liste des joueurs (Tabulator / Tab menu)
- `itemphysics` : objets au sol s'affichent en 3D mini au lieu de flat 2D

**Jouabilité (toggles)**
- `togglesprint` : Sprint permanent (pas besoin d'appuyer deux fois sur W)
- `togglesneak` : Accroupissement permanent (Shift reste appuyé)
- `freelook` : Alt + Souris = regarder sans tourner le corps
- `zoom` : Scroll molette = zoom optique (comme Sniper Scope)
- `hitcolor` : Couleur quand tu tapes (rouge flash)
- `hitdelay` : Affiche le cooldown des coups en barre (1.9+)
- `damagetint` : Teinte rouge quand tu prends des dégâts
- `motionblur` : Léger flou lors des mouvements rapides

**Interface**
- `invhud` : Affiche l'inventaire à l'écran (mode créatif aussi visible)
- `potionhud` : Affiche les potions/enchantements actifs
- `tooltip` : Infobulles enrichies (durabilité, enchantements détaillés)
- `chat` : Chat amélioré (timestamps, filtrage spam, etc.)
- `nametag` : Affiche le nom des joueurs au-dessus de leur tête même de loin

**Spécialisés**
- `waypoints` : Marque des emplacements (Ctrl+K = créer, affiche la liste avec direction/distance)
- `directionhud` : Boussole en haut écran (N/S/E/O), rouge = nord monde)
- `screenshot` : F2 envoie la capture vers un serveur (demo : log seulement)
- `replay` : Enregistre la partie (demo : interface seulement, pas vrai enregistrement)

---

## Intégration avec le launcher

Le fichier `main.js` a déjà :
```javascript
ipcMain.handle("cfg-get", () => publicCfg());  // lecture config
ipcMain.handle("cfg-set", (patch) => { cfg.mods = patch.mods; ... });  // écriture config
```

Et `app.js` a :
```javascript
cfg.mods[m.id] = !cfg.mods[m.id];  // toggle mod
await eg.cfgSet({ mods: cfg.mods });  // sauvegarde
```

**À faire côté launcher** :
1. Detecter Fabric au premier lancement → télécharger/installer auto
2. Copier les mods `.jar` dans `minecraft/mods/`
3. Lire la config `mods` et passer les valeurs au jar (via properties ou système de flags)
4. Au lancement de Minecraft, les mods se chargent et s'affichent/s'activent selon la config

---

## Priorités

**Must-have (priorité 1)** :
1. FPS, Ping, Coords, Clock, Playtime
2. Combo Counter, CPS, Keystrokes, Armor Status
3. Zoom, Freelook, Toggle Sprint
4. Waypoints

**Nice-to-have (priorité 2)** :
5. Les autres 22 mods (tous les autres lister ci-dessus)

**Scope réaliste pour une session Claude Code** :
- ✅ Tous les 36 mods (version basique mais fonctionnelle, ~2-3h)
- Ou ✅ Les 15 priorités bien finies (~1-1.5h)

---

## Fichiers existants à consulter

- `/home/claude/eg/package.json` : dépendances Node
- `/home/claude/eg/main.js` : structure IPC, config storage
- `/home/claude/eg/renderer/app.js` : MOD_CATALOG (36 mods listés), UI
- `/home/claude/eg/CHECKLIST.md` : état du projet
- `/home/claude/eg/DEUX-INTERFACES.md` : flux utilisateur

---

## Questions pour Claude Code

1. Veux-tu créer les 36 mods ou juste les 15 prioritaires ?
2. Quel version de Java/Gradle ? (recommandé : Java 21, Gradle 8.5+)
3. Veux-tu un installateur Fabric automatique dans le launcher aussi ?

