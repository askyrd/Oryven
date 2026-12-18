# Oryven Client

**A Windows launcher for Minecraft: Java Edition**, with built-in client mods, a
cosmetics shop, friends and chat, and one-click self-update. Free and open
source under the [MIT licence](LICENSE).

> Oryven Client is not an official Minecraft product and is not approved by or
> associated with Mojang or Microsoft.

*Le texte en français suit.*

- **Games supported**: Minecraft 1.8.9 (LegacyFabric) and 1.21.11 (Fabric).
- **Mods**: two Java source trees, [`mods-source`](mods-source) (1.8.9) and
  [`mods-source-1.21`](mods-source-1.21) (1.21.11), built by the same CI as the
  launcher and embedded in it.
- **Sign-in**: Microsoft account (the application is approved by Mojang) or an
  offline name.
- **Languages**: the launcher interface is available in French and English.
- **Updates**: each release publishes an update manifest signed with an Ed25519
  key; the launcher verifies it before applying an update, can apply it as a
  difference against the installed files, and can roll it back.
- **Code signing**: see [`CODE_SIGNING_POLICY.md`](CODE_SIGNING_POLICY.md) and
  [`docs/SIGNATURE.md`](docs/SIGNATURE.md). Until the signing service is active,
  releases are **not signed** and Windows shows an "unknown publisher" warning.
- **Privacy**: the launcher talks to the Oryven relay (`oryven-client.com`) for
  the licence check, friends and chat, the in-game currency and the optional
  presence feature; to Microsoft and Mojang to sign in and launch the game; and,
  only if enabled in Options, to the local Discord client for Rich Presence.
  It does not collect anything else.

---

## Télécharger

Les versions sont construites par GitHub Actions à partir de ce dépôt, sur une
étiquette `v…` posée par le propriétaire. Le téléchargement se fait depuis
**[oryven-client.com](https://oryven-client.com)** : la page de téléchargement
peut être fermée pendant la phase fermée du projet, auquel cas un lien
d'invitation est nécessaire.

L'installeur (`Oryven-Client-Setup-x.y.z.exe`) ne demande aucun droit
administrateur. Électron et Java sont gérés par le launcher lui-même. Une
archive `.zip` portable est publiée à côté.

Chaque release donne l'empreinte SHA-256 de ses fichiers. Elle prouve que le
transfert n'a pas été altéré ; seule une signature authentifie l'auteur.

> Tant que la signature n'est pas active, Windows affiche « éditeur inconnu » au
> premier lancement : *Informations complémentaires* → *Exécuter quand même*.

Ce dépôt **ne contient aucun binaire**, et son workflow ne dépose l'archive de
build que pour une étiquette de version : une simple poussée ne laisse aucun
lanceur non signé à télécharger.

---

## Ce que ce dépôt contient, et ne contient pas

| Dossier | Contenu |
|---|---|
| `main.js`, `preload.js`, `renderer/` | l'application Électron (processus principal, pont, interface) |
| `core/`, `api/`, `auth.js`, `launcher.js` | la logique : lancement du jeu, mods, boutique, mise à jour, API locale |
| `mods-source/`, `mods-source-1.21/` | les mods Java des deux versions du jeu |
| `installer/`, `build/`, `tools/` | l'installeur, l'empaquetage et les outils de génération |
| `tests/` | la suite de tests (`npm test`) |
| `assets/` | les ressources embarquées, dont les jars des mods |

**Absent de ce dépôt public, volontairement** :

- le relais du site (`site/`) : les règles de l'économie et de la détection des
  mods interdits n'ont pas à être publiques. Les tests qui le lisent sont retirés
  de `npm test` dans cette copie ;
- le fond vidéo et les fonds du menu dont la licence de redistribution n'est pas
  établie : le launcher public se construit avec un fond uni à la place ;
- les notes de travail et les journaux d'audit.

---

## Construire depuis les sources

```bash
git clone https://github.com/askyrd/Oryven-Client.git
cd Oryven-Client
npm ci
npm start          # lance le launcher depuis les sources
npm test           # toute la suite de tests
npm run dist       # produit dist/Oryven Client-win32-x64/
```

### Les jars des mods

Les mods sont compilés par Gradle et copiés dans `assets/mods/`, dossier que
l'application embarque. **Deux arbres, deux JDK** :

```bash
# 1.8.9  — demande un JDK 21
cd mods-source && ./gradlew build
cp build/libs/evergreen-mods-1.0.0.jar ../assets/mods/

# 1.21.11 — demande un JDK 25 (le bytecode reste en 21)
cd mods-source-1.21 && ./gradlew build
cp build/libs/evergreen-mods-mc1.21.11-1.0.0.jar ../assets/mods/
```

`npm test` échoue tant qu'un jar est en retard sur sa source
(`tests/mods-jar.test.js`, `tests/mods-jar-1-21.test.js`) : c'est voulu, un jar
périmé ferait disparaître des fonctions en jeu sans le moindre message. La CI
reconstruit les deux jars avant d'empaqueter.

### Publier une version

```bash
# 1. monter la version dans package.json et package-lock.json
# 2. npm test && npm run dist
git tag v1.2.3
git push origin master v1.2.3
```

La CI construit les jars, l'exécutable, l'archive et l'installeur, calcule les
empreintes, fabrique la mise à jour signée (clé Ed25519 dans le secret
`ORYVEN_UPDATE_KEY`) et publie la release. Toutes les actions tierces du workflow
sont épinglées par empreinte de commit. Voir
[`.github/PUBLIER-UNE-VERSION.md`](.github/PUBLIER-UNE-VERSION.md).

### Signer l'exécutable

La signature de production passe par SignPath (voir
[`docs/SIGNATURE.md`](docs/SIGNATURE.md)) et ne se fait jamais depuis un poste
de travail. Pour signer un build local avec son propre certificat, poser
`EVERGREEN_SIGN_PFX` (chemin du `.pfx`) et `EVERGREEN_SIGN_PASSWORD`, puis relancer
`npm run dist`.

---

## Licence et contribution

Code sous licence [MIT](LICENSE). Les règles de signature sont dans
[`CODE_SIGNING_POLICY.md`](CODE_SIGNING_POLICY.md). Les notes de conception du
rendu sont dans [`DESIGN.md`](DESIGN.md), celles des mods dans
[`JAVA.md`](JAVA.md).
