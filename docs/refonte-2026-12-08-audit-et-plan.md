# Refonte du client — audit et plan (08/12/2026)

Ce document suit l'ordre de la demande : audit, architecture, systèmes, interfaces, optimisation, tests.
Il dit ce qui est **fait**, ce qui est **à faire**, et pourquoi.

## 1. Audit

### Architecture actuelle

| Couche | Où | Rôle |
|---|---|---|
| Launcher | `main.js`, `preload.js`, `renderer/*`, `core/*` | Electron : compte, lancement, boutique, amis, mods, shaders, présence côté launcher |
| Relais | `site/plugins/oryven` (PHP, Azuriom, MySQL) | licences, portefeuille, boutique, amis, présence |
| Mod 1.8.9 | `mods-source` (LegacyFabric, JDK 21) | HUD, écrans en jeu, cosmétiques, présence en jeu |
| Mod 1.21 | `mods-source-1.21` (Fabric 1.21.11, JDK 25) | idem, port séparé |

Le pont entre le launcher et le jeu passe par l'API locale (`core/LocalApi.js`) et `config.json`.

### Problèmes trouvés

**Bugs**

1. **« Catalogue vide » dans Cosmétiques en jeu (1.8.9).**
   - L'écran Boutique sert aussi de coffre. En mode coffre, il ne garde que les pièces possédées.
   - Avec 0 pièce possédée sur 308, il affichait « Catalogue vide », ce qui fait croire à une panne.
   - **Corrigé.**
2. **Marque 1.21 restée « EverGreen ».**
   - Le renommage du commit 747c08b a oublié `EverGreenScreen` 1.21 : le titre, « EVERGREEN » dans le rail, « EVER COINS ».
   - Il a aussi oublié le badge « EverGreen — presence indisponible » des deux versions.
   - **Corrigé.**
3. **Présence à deux états seulement.**
   - Le relais ne connaissait que « vu en jeu » ou rien.
   - Un ami dont le launcher était ouvert apparaissait « Hors ligne ».
   - Ni la version, ni le serveur, ni la durée n'étaient montrés aux amis.
   - **Corrigé** : voir la section 3.

**Divergences entre 1.8.9 et 1.21** (la demande exige la même UX)

| Écran | 1.8.9 | 1.21 | État |
|---|---|---|---|
| Menu principal (`EverGreenScreen`) | 821 lignes, mise en page centrée « Oryven Client » | 602 lignes, ancien rail latéral | **À porter** |
| Multijoueur | 647 lignes + `AdresseServeur` | 466 lignes | **À porter** |
| Amis | 688 | 453 | **À porter** |
| Mods | 1345 | 1128 | à aligner |
| HUD | 831 | 753 | à aligner, puis ajouter les profils |
| Shaders | 377 | 315 | à refaire (bibliothèque) |
| Boutique / coffre | `EverGreenBoutiqueScreen` (907) | `EverGreenCosmetiquesScreen` (514) | **deux écrans différents** |

Cause : les deux arbres sont des copies écrites à la main, sans code commun.
Chaque correction faite dans l'un a dû être refaite dans l'autre, et ne l'a pas toujours été.

**Shaders / Iris**

- Le launcher (`core/ShaderManager.js`) détecte Iris ou OptiFine, gère `shaderpacks/` et écrit `config/iris.properties`.
- Il **n'installe pas** Iris : il dit seulement « manquant ».
- En **1.8.9** (LegacyFabric), aucun Iris n'existe. OptiFine 1.8.9 ne se charge pas sous Fabric.
  - Les shaders n'y sont donc pas possibles aujourd'hui.
  - L'écran doit le dire clairement plutôt que proposer un bouton qui ne fera rien.

**Points sains** (à garder)

- Pas de données inventées dans le launcher : un test (`interface-reliee`) le vérifie.
- La sécurité du relais : jetons signés, limites, tests (160 vérifications).
- Le cache du pont (`preload.js`) évite de rappeler le processus principal.

## 2. Architecture cible

- **Présence** :
  - une seule source, le relais, avec un état par joueur (`launcher` ou `jeu`), la version, le serveur et le début de l'état ;
  - le détail n'est donné qu'aux amis acceptés ;
  - `/v1/check`, qui est public, ne dit toujours que « en jeu ».
- **UX identique entre 1.8.9 et 1.21** : on porte les écrans 1.8.9 (les plus aboutis) vers 1.21.
  - Ce qui diffère entre les API de Minecraft reste isolé dans `Draw`, `compat/` et les mixins.
  - Les écrans eux-mêmes doivent devenir des copies conformes, avec un test qui compare les libellés des deux arbres.
- **Système de design en jeu** :
  - `Draw` (couleurs, texte, cadres, pastilles) existe dans les deux arbres ;
  - on y ajoute les composants communs (carte, barre de recherche, puces de filtre, bouton primaire/fantôme, état vide) pour que chaque écran les réutilise au lieu de les redessiner.

## 3. Fait dans cette passe

### Présence à trois états

Les états : **En ligne** (launcher ouvert), **En jeu** (Minecraft lancé), **Hors ligne**.

- **Relais**
  - `presences` reçoit deux colonnes, `etat` et `depuis`.
  - Elles s'ajoutent seules sur la base existante (`Depot::mettreANiveau`), sans commande à lancer après l'envoi par WebFTP.
  - `/friends/list` rend `presence: {state, version, server, since}` pour chaque ami accepté, ou `null`.
  - `/v1/check` ignore les joueurs qui ne sont que sur le launcher.
  - Un retour au launcher efface le serveur de la partie précédente.
- **Launcher**
  - `majPresence()` annonce « launcher » quand le jeton arrive, passe à « jeu » au lancement, et revient à « launcher » à la fermeture du jeu.
  - Le statut Invisible coupe l'annonce **immédiatement**.
  - Pas de nouvelle minuterie : le seul battement est le renouvellement existant, toutes les 5 min.
- **Interface Amis**
  - Pastille verte (en jeu), ambre (en ligne) ou grise.
  - Libellé « En jeu — Minecraft 1.8.9 », puis « Serveur : X · en jeu depuis 40 min » quand c'est connu.
  - Tri : en jeu, puis en ligne, puis hors ligne.
- **Tests** : 9 vérifications ajoutées au relais (états, serveur oublié, durée, mise à niveau d'une ancienne base).

### Corrections

- « Catalogue vide » : le message dit maintenant « Tu ne possèdes encore aucun cosmétique — N pièces t'attendent dans la boutique ».
  - Un vrai catalogue vide a son propre message.
- Marque Oryven / Ory Coins en 1.21.

## 4. Plan des passes suivantes

Chaque passe se termine par : tests, jars recompilés, `npm run dist`, puis ton essai en jeu (je ne vois pas le jeu).

1. **Passe A — 1.21 au niveau de 1.8.9**
   - Porter le menu principal, Multijoueur (cartes : nom, adresse, statut, joueurs, ping, icône, rejoindre / ajouter / modifier / supprimer) et Amis.
   - Ajouter un test qui compare les écrans des deux arbres.
2. **Passe B — Mods**
   - Catégories, recherche, filtres, cartes avec état et bouton Options, dans les deux versions.
   - Audit du `ModManager` : doublons, mods sans effet (déjà listés par `CaptureEverGreen.INDISPONIBLES`).
3. **Passe C — Éditeur de HUD**
   - Sélection, déplacement, X/Y, taille, réglages, sauvegarde automatique, réinitialisation d'un élément ou de tout.
   - Profils Default / PvP / Practice / Personnalisé, stockés dans la config.
4. **Passe D — Shaders**
   - Bibliothèque dans le launcher et en jeu : pack actif, appliquer, désactiver, ouvrir le dossier, rafraîchir.
   - En 1.21 : installation d'Iris (et de Sodium) depuis Modrinth, avec vérification de l'empreinte SHA-512, de la version de Minecraft, des doublons et des mises à jour.
   - En 1.8.9 : écran honnête, « non disponible sur cette version ».
5. **Passe E — Cosmétiques**
   - Un seul écran « casier » pour 1.8.9 et 1.21 : catégories, recherche, filtres, grille, aperçu, équiper / retirer, pagination, prix, rareté.
6. **Passe F — Optimisation et vérification**
   - Tests aux résolutions 1280×720, 1600×900, 1920×1080 et 2560×1440.
   - Mesure du coût par image du HUD, puis revue globale.

## 5. Déploiement de cette passe

- **Relais** : envoyer `Relais.php` et `Depot.php` dans `httpdocs/plugins/oryven/src/Noyau/` par le WebFTP.
  - Rien d'autre à faire : les colonnes s'ajoutent à la première annonce.
  - **Ordre** : relais d'abord, sinon le launcher retombe sur l'ancien comportement à deux états. Il reste compatible dans les deux sens.
- **Launcher** : `npm run dist`, quand le launcher et le jeu sont fermés.
- **Jars** : recompiler les deux arbres, puis copier les jars dans `assets/mods`.
