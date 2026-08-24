# EverGreen Client - Les deux interfaces

## Interface 1 : LAUNCHER (EverGreen)

C'est celle qu'on vient de faire. Tu la vois en lançant `npm start`.

**Écrans disponibles :**

### Hub (accueil)
- Pseudo du compte et bouton Se connecter
- Boutons Solo / Multijoueur
- Grille : Client / Mods / Skins / Boutique
- Options / Sécurité / Quitter

### Jouer (Play)
- **Rail de versions** à gauche : défile les versions 1.8 à la dernière
- **Centre** : onglets Actualités / Changelog
  - Actualités : news du launcher
  - Changelog : les features de la version sélectionnée
- **Bas** : barre de progression, bouton JOUER
- Affiche ton pseudo, UUID, avatar Minecraft

### Mods
- 36 modules en 6 catégories (Navigation, PvP, Affichage, Jouabilité, Interface, Utilitaires)
- Toggle on/off pour chaque mod
- Bouton "Réglages recommandés" (active les mods essentiels)
- Bouton "Analyser le dossier mods" (scanne les .jar inconnus)

### Multijoueur
- Ajoute une adresse de serveur
- Affiche le MOTD, nombre de joueurs online/max, latence en ms (ping réel)

### Skins
- Lien vers minecraft.net pour changer ton skin

### Sécurité
- Audit en direct (13 contrôles)
- Option pour bloquer le lancement si un mod inconnu est présent
- Champ pour arguments JVM supplémentaires

### Compte
- Mode hors-ligne : UUID déterministe, solo uniquement
- Mode Microsoft : connexion device code, session automatique au prochain démarrage

### Console
- Journal en direct du jeu : tout ce que Minecraft affiche
- Bouton "Forcer la fermeture du jeu"

---

## Interface 2 : JEU (Minecraft)

C'est Minecraft lui-même. Tu y arrives quand tu cliques sur JOUER.

**Ce que tu vois :**
- Menu principal avec les boutons :
  - **Singleplayer** (Solo)
  - **Multiplayer** (Multijoueur)
  - **Realms** (si tu l'as acheté)
  - Options
  - Quitter le jeu

- Une fois dans une partie :
  - Monde solo ou connecté à un serveur multijoueur
  - Barre d'action en bas (inventaire, santé, faim)
  - Chat en bas à gauche
  - Ton pseudo visible quand tu te regardes

---

## Flux complet

```
[Lancer le launcher]
       ↓
[Interface 1 : Hub du launcher]
       ↓
[Connecter un compte ou rester hors-ligne]
       ↓
[Choisir une version (rail de versions)]
       ↓
[Activer/désactiver les mods que tu veux]
       ↓
[Cliquer JOUER]
       ↓
[Téléchargement et vérification des fichiers Minecraft]
       ↓
[Lancement de Java + Minecraft]
       ↓
[Interface 2 : Menu de Minecraft]
       ↓
[Singleplayer / Multiplayer / Options]
       ↓
[Monde de jeu]
```

---

## Fond d'écran

L'image Minecraft que tu as fournie s'affiche en 4K sur le fond du launcher avec un léger zoom/panoramique au fil du temps pour un effet cinématique.

Formats disponibles :
- `assets/background.jpg` (4K, 3840×2160)
- `assets/background_1080p.jpg` (1080p, 1920×1080)

Le launcher choisit automatiquement selon la résolution. Pas d'interface de choix du fond : c'est l'image Minecraft toujours active.

---

## Notes

- **Les mods ne s'affichent pas encore en jeu.** L'écran Mods enregistre tes choix, mais pour voir les HUD (FPS, Ping, etc.) dedans, il faudra un mod Java à développer ensuite (Fabric/Forge + Mixins).

- **Mode hors-ligne vs Microsoft.** En hors-ligne, tu peux jouer solo, mais les serveurs premium te refuseront l'accès. Mode Microsoft te connecte avec ton vrai compte : tous les serveurs te reconnaissent.

- **Anti-triche.** Le launcher vérifie le SHA-1 du jar client (décode les modifications) et refuse les arguments JVM d'injection. Ce n'est pas une protection absolue (rien ne l'est côté client), mais ça arrête les tricheurs les moins déterminés.
