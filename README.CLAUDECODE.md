# 🚀 Claude Code — EverGreen Client (Mods Fabric)

Toute la conversation et le contexte du projet sont prêts pour Claude Code.

---

## 📂 Fichiers de Contexte Disponibles

### 📋 Lecture obligatoire en premier

1. **`CONTEXT-COMPLET.md`** ← START HERE
   - Vue d'ensemble du projet
   - Les 36 mods à créer (catégorisés)
   - Architecture launcher
   - Comment ça s'intègre

2. **`CLAUDE-CODE-BRIEF.md`**
   - Brief détaillé et technique
   - Spécifications précises de chaque mod
   - Priorités et scope
   - Questions pour démarrer

### 📚 Documentation Projet

3. **`JAVA.md`** — Java automatique (v1.3.0)
   - Comment fonctionne le téléchargement Mojang runtime
   - Replis de systèmes, priorités de résolution
   - Tests et sécurité

4. **`DESIGN.md`** — Design Visual v1.2.0
   - Palette de couleurs (lichen, ember, bark, frost)
   - Typographie (Bahnschrift, Cascadia Mono)
   - Le hub forestier

5. **`DEUX-INTERFACES.md`** — Flux Utilisateur
   - Interface launcher (8 onglets)
   - Interface jeu (où les mods s'affichent)
   - Intégration Electron ↔ Java

6. **`CHECKLIST.md`** — État Projet Global
   - ✅ Fait
   - 🔲 À faire
   - Dépendances

### 🗣️ Conversation Complète

7. **`TRANSCRIPT-COMPLETE.txt`** — 4406 lignes
   - Toute la conversation antérieure (JSON structuré)
   - Timestamps, échanges complets
   - Base pour comprendre les décisions

---

## 🎯 Prochaines Étapes avec Claude Code

### 1️⃣ Ouvrir Claude Code

```bash
# Depuis cette machine ou ta machine locale
cd /home/claude/eg
# Ouvrir avec Claude Code (tu peux faire :)
# - Copier le chemin : /home/claude/eg
# - L'utiliser dans Claude Code > Open Folder
```

### 2️⃣ Lire le Contexte (5 min)

1. Ouvrir `CONTEXT-COMPLET.md`
2. Comprendre le projet et les 36 mods
3. Regarder la structure Gradle à créer

### 3️⃣ Questions pour Claude Code (dès le démarrage)

**Le projet te posera ces questions, réponds :**

1. **Combien de mods ?**
   - Option A : Tous les 36 (basique fonctionnel) ~2-3h
   - Option B : Les 15 prioritaires (bien finis) ~1-1.5h

2. **Priorité ?**
   - Speed (volume maximum, itération rapide)
   - Quality (finition, tests, documentation)

3. **Tests ?**
   - Tester que le `.jar` compile
   - Vérifier que le launcher le détecte
   - Tester toggles on/off

### 4️⃣ Créer la Structure Gradle

```
mods-source/
├── build.gradle
├── settings.gradle
├── gradle/wrapper/
├── src/main/java/fr/evergreen/mods/
│   ├── EverGreenModsEntrypoint.java
│   ├── mods/
│   │   ├── FpsCounterMod.java
│   │   ├── PingDisplayMod.java
│   │   └── ... (36 fichiers)
│   └── mixins/
│       ├── GameRendererMixin.java
│       ├── HudMixin.java
│       └── PlayerMixin.java
└── src/main/resources/
    ├── fabric.mod.json
    └── evergreen.mixins.json
```

### 5️⃣ Implémenter les Mods

**Par catégorie, par priorité** :

- **Priorité 1** (doit-avoir) : FPS, Ping, Coords, Clock, Playtime, Combo, CPS, Keystrokes, Armor Status, Zoom, Freelook, Toggle Sprint, Waypoints
- **Priorité 2** (nice-to-have) : Les autres 23

### 6️⃣ Build et Test

```bash
gradle build
# Génère : build/libs/evergreen-mods-1.21.1.jar
# Copier dans : /home/claude/eg/assets/mods/
```

### 7️⃣ Validation

- ✅ Le JAR compile sans erreurs
- ✅ Le launcher détecte les mods
- ✅ Les toggles on/off marchent
- ✅ Les mods s'affichent dans le jeu

---

## 🔑 Points Clés à Retenir

### Architecture

- **Launcher** (Electron/JavaScript) → lire config `mods` → passer au JAR
- **JAR** (Fabric/Java/Mixins) → hooks dans Minecraft → affiche/modifie HUD
- **Config** : booléens simples (true/false) pour chaque mod

### Technologie

- **Fabric 1.21.1** (mod loader simple et performant)
- **Mixins** (injecter du code dans Minecraft)
- **Gradle** (build system)
- **Java 21** (version moderne)

### Patterns à Respecter

1. **Un fichier = un mod** (ex: `FpsCounterMod.java`)
2. **Un Mixin par "hook"** (GameRendererMixin, PlayerMixin, HudMixin, etc.)
3. **Pas de dépendances lourdes** (juste Fabric API)
4. **Config passée via properties** (comment à définir)

### Sécurité & Perfs

- ✅ Pas d'accès réseau depuis les mods (sauf screenshot/replay)
- ✅ Texte content seulement (pas de HTML/images brutes)
- ✅ Perf HUD : update une fois par tick (60 FPS max)

---

## 📞 Contacts & Données

- **Client ID Azure** : `4f39d714-ebc4-4a9d-a021-5440c76d5c5e`
- **Tenant ID** : `0f782240-d89c-4684-ac2e-23cababb496f`
- **Pseudo Minecraft** : OscarSonata
- **Version Launcher** : 1.3.0

⚠️ Les IDs Azure ne doivent PAS être en dur dans la build publique — laisser l'utilisateur les renseigner dans Options.

---

## 🎬 Structure du Dossier EverGreen

```
/home/claude/eg/
├── main.js              ✅ Launcher (Electron, sécurisé)
├── renderer/app.js      ✅ Interface (JavaScript pur)
├── launcher.js          ✅ Télécharge/lance Minecraft
├── runtime.js           ✅ Java automatique Mojang
├── auth.js              ✅ OAuth Microsoft
│
├── CONTEXT-COMPLET.md   📖 ← Lire PREMIER
├── CLAUDE-CODE-BRIEF.md 📖 Brief technique
├── JAVA.md              📖 Java automatique
├── DESIGN.md            📖 Palette visuelle
├── CHECKLIST.md         📖 État global
├── TRANSCRIPT-COMPLETE.txt 🗣️ Conversation complète
│
├── mods-source/         ❌ À créer avec Claude Code
│   ├── build.gradle
│   └── src/main/java/fr/evergreen/mods/
│       ├── mods/ (36 fichiers .java)
│       └── mixins/ (hooks Minecraft)
│
└── assets/mods/         📦 JAR générés
    └── evergreen-mods-1.21.1.jar (à générer)
```

---

## 🚀 Let's Go Claude Code!

1. Copie le chemin : `/home/claude/eg`
2. Ouvre dans Claude Code
3. Lis `CONTEXT-COMPLET.md`
4. Pose les 3 questions
5. Crée la structure Gradle
6. Commence par la priorité 1
7. Build et valide

**Scope réaliste** : Les 36 mods fonctionnels en ~2–3h avec Claude Code.

Allez-y! 🎯
