# EverGreen Client — Contexte Complet pour Claude Code

**Date** : 30 juillet 2026  
**Auteur** : OscarSonata (pseudo Minecraft)  
**Statut** : v1.3.0 — Launcher fonctionnel, mods Fabric à créer

---

## 🎯 Le Projet

**EverGreen Client** est un launcher Minecraft custom en Electron. Le joueur ouvre, clique sur une version, se connecte à son compte Microsoft, et joue. Le launcher gère l'authentification, les téléchargements, la vérification des fichiers, et l'installation automatique de Java.

### Déjà Fait ✅

- **Interface Electron complète** : hub, versions, mods (UI), serveurs, logs, audit de sécurité
- **Authentification Microsoft** : device code flow, sauvegarde du token chiffré
- **Lancement réel** : télécharge Minecraft, vérifie SHA-1, extrait natives, lance Java
- **36 mods listés** dans l'interface avec toggles on/off (logique absente, à créer en Java)
- **Java automatique** : le launcher télécharge le bon runtime Mojang sans que l'utilisateur n'installe rien
- **Sécurité** : CSP stricte, contexte isolé, liste blanche domaines, pas d'eval

### À Faire ❌

- **36 mods Fabric en Java** pour afficher/modifier le HUD Minecraft
- **Installer Fabric automatiquement** au premier lancement
- **Intégration mods ↔ launcher** : copier les JAR, passer la config activation/désactivation

---

## 📋 Identifiants et Config

```javascript
// Dans le launcher (config persistée)
{
  clientId: "4f39d714-ebc4-4a9d-a021-5440c76d5c5e",  // Azure OAuth — à éviter dans les builds publiques
  tenantId: "0f782240-d89c-4684-ac2e-23cababb496f",
  account: {
    name: "OscarSonata",
    uuid: "uuid-minecraft-ici",
    token: "chiffré par le système",
    mode: "offline" // ou "msa"
  },
  mods: {
    fps: true, ping: true, coords: false, // ... 36 booléens
  },
  ramMin: "2G", ramMax: "4G",
  lastVersion: "1.21.1",
  servers: [ "play.example.com", "... autres ..." ]
}
```

---

## 🏗️ Architecture Launcher

```
/home/claude/eg/
├── main.js              — Processus principal Electron (Node.js pur, sécurisé)
├── preload.js           — Pont IPC, API exposée au renderer
├── renderer/
│   ├── index.html       — Interface (8 onglets)
│   ├── style.css        — Design v1.2.0 (palette forestière : lichen vert, ember orange)
│   └── app.js           — Logique interface (JavaScript pur, sans accès Node)
├── launcher.js          — Téléchargement/lancement réel du jeu (SHA-1, natives, Java)
├── runtime.js           — Installation automatique du runtime Java (v1.3.0)
├── auth.js              — Flux OAuth Microsoft complet (device code)
├── CLAUDE-CODE-BRIEF.md — Brief pour Claude Code (36 mods)
├── JAVA.md              — Documentation Java automatique
└── assets/
    ├── background.jpg   — Image Minecraft 4K
    └── mods/            — JAR des mods Fabric (à générer)
```

---

## 📜 Les 36 Mods à Créer

### Navigation (4)
1. **Waypoints** — Marquer endroits (Ctrl+K), direction/distance
2. **Coordinates** — Affiche X/Y/Z
3. **Direction HUD** — Boussole (N/S/E/O)
4. **Light Level** — Niveau de lumière du bloc

### PvP/Combat (8)
5. **Combo Counter** — Nombre de coups consécutifs
6. **CPS** — Clics par seconde (moyenne mobile)
7. **Reach** — Distance du dernier coup
8. **Keystrokes** — Affiche W/A/S/D + souris (LMB/RMB)
9. **Crosshair** — Améliore le viseur
10. **Potion Effects** — Liste des effets actifs
11. **Armor Status** — Durabilité des pièces en % ou barres
12. **Item Counter** — Nombre de blocs/flèches/nourriture

### Affichage (9)
13. **FPS Counter** — Vert >60, orange 30-60, rouge <30
14. **Ping Display** — ms vers le serveur
15. **Clock** — Heure locale HH:MM:SS
16. **Playtime** — Temps joué cette session
17. **Memory Usage** — RAM utilisée / max
18. **Scoreboard** — Tableau du serveur
19. **Boss Bar** — Barre des boss
20. **Tab Editor** — Liste joueurs (Tab menu)
21. **Item Physics** — Objets au sol en 3D mini

### Jouabilité (8)
22. **Toggle Sprint** — Sprint permanent
23. **Toggle Sneak** — Accroupissement permanent
24. **Freelook** — Alt + Souris pour regarder sans tourner
25. **Zoom** — Scroll molette (comme scope)
26. **Hit Color** — Rouge flash au combat
27. **Hit Delay** — Barre cooldown des coups (1.9+)
28. **Damage Tint** — Teinte rouge quand touché
29. **Motion Blur** — Léger flou mouvements rapides

### Interface (5)
30. **Inventory HUD** — Affiche inventaire en jeu
31. **Potion HUD** — Affiche potions actives
32. **Item Tooltip** — Infobulles enrichies
33. **Chat** — Chat amélioré (timestamps, spam)
34. **Nametag** — Nom joueurs au-dessus tête

### Utilitaires (2)
35. **Screenshot Uploader** — F2 upload (démo : log)
36. **Replay Mod** — Enregistre partie (démo : UI seulement)

**Recommandés activés par défaut** : waypoints, coords, fps, ping, clock, togglesprint, zoom, freelook, crosshair, armorstatus, keystrokes, cps

---

## 🔧 Technologie Mods

**Framework** : Fabric 1.21.1 + Mixins  
**Langage** : Java 21  
**Build** : Gradle

**Structure à créer** :
```
/home/claude/eg/mods-source/
├── build.gradle
├── src/main/java/fr/evergreen/mods/
│   ├── EverGreenModsEntrypoint.java
│   ├── mods/ (36 fichiers .java)
│   └── mixins/ (hooks Minecraft)
├── src/main/resources/
│   ├── fabric.mod.json
│   └── evergreen.mixins.json
└── build/libs/evergreen-mods-1.21.1.jar
```

**Chaîne** :
1. `gradle build` compile
2. JAR généré dans `build/libs/`
3. Copié auto dans `/home/claude/eg/assets/mods/`
4. Launcher le détecte et le charge au démarrage

---

## 🔌 Intégration Launcher ↔ Mods

**main.js** expose déjà :
```javascript
ipcMain.handle("cfg-get", () => publicCfg());
ipcMain.handle("cfg-set", (patch) => { cfg.mods = patch.mods; ... });
```

**app.js** utilise :
```javascript
cfg.mods[modId] = !cfg.mods[modId];  // toggle
await eg.cfgSet({ mods: cfg.mods });  // save
```

**À faire** :
1. Détecter Fabric au premier lancement
2. Copier les JAR dans `minecraft/mods/`
3. Lire config `mods` et passer les valeurs au JAR
4. Mods se chargent et s'affichent selon config

---

## 🎬 Workflow de la Conversation Précédente

1. **Création du launcher** (chat antérieur)
2. **v1.0–v1.2.0** : interface complète, design visuel, lancement réel
3. **Bug Java** : javaw.exe n'écrit rien → détection de version échouait
4. **v1.3.0** : Java automatique (Mojang runtime, téléchargement smart, replis systèmes)
5. **Maintenant** : créer les 36 mods Fabric

---

## 📝 Priorités pour Claude Code

**Scope réaliste** :
- **Option A (complet)** : Les 36 mods, version basique fonctionnelle — 2–3h
- **Option B (core)** : Les 15 prioritaires bien finis — 1–1.5h

### Mods Priorité 1 (Must-have)
- FPS, Ping, Coords, Clock, Playtime, Memory
- Combo Counter, CPS, Keystrokes, Armor Status
- Zoom, Freelook, Toggle Sprint
- Waypoints

### Mods Priorité 2 (Nice-to-have)
- Les autres 22 (tous les autres listés)

---

## ✅ Checklist Projet Global

- [x] Interface launcher complète
- [x] Authentification Microsoft
- [x] Téléchargement/lancement Minecraft réel
- [x] Security audit (13 points)
- [x] Java automatique (v1.3.0)
- [ ] **36 mods Fabric** ← CLAUDE CODE
- [ ] Installer Fabric automatiquement
- [ ] Menu principal en jeu (mixin TitleScreen)
- [ ] Build en .exe (electron-builder)
- [ ] Signature code (SmartScreen)

---

## 🚀 Comment Procéder avec Claude Code

1. **Ouvrir Claude Code** avec ce répertoire : `/home/claude/eg/`
2. **Créer la structure Gradle** (`build.gradle`, settings, gradle wrapper)
3. **Implémenter les 36 mods** par catégorie
4. **Compiler** en `.jar`
5. **Tester** que le launcher les détecte
6. **Valider** que les toggles on/off marchent

---

## 📚 Fichiers de Référence

- `/home/claude/eg/CLAUDE-CODE-BRIEF.md` — Brief détaillé mods
- `/home/claude/eg/JAVA.md` — Comment fonctionne Java automatique
- `/home/claude/eg/DESIGN.md` — Palette de couleurs, typographie
- `/home/claude/eg/CHECKLIST.md` — État du projet
- `/home/claude/eg/DEUX-INTERFACES.md` — Flux utilisateur launcher + jeu

---

## 🎯 Questions pour Démarrer

1. **Combien de mods** ? Tous les 36 ou les 15 prioritaires ?
2. **Priorité** ? Vitesse de complétude ou qualité fine ?
3. **Tests** ? Launcher s'exécute-t-il déjà dans Claude Code ? (Node.js + Electron requis)

---

## 📞 Contacts Données

- **Client ID Azure** : `4f39d714-ebc4-4a9d-a021-5440c76d5c5e`
- **Tenant ID** : `0f782240-d89c-4684-ac2e-23cababb496f`
- **Pseudo Minecraft** : OscarSonata
- **Version launcher** : 1.3.0

> **Attention** : Les IDs Azure ne doivent pas être inclus dans les builds publiques. Les utilisateurs doivent pouvoir rentrer les leurs dans les options.

