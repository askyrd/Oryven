# EverGreen Client

Launcher Minecraft **1.8.9** (LegacyFabric) avec 43 mods de confort intégrés,
boutique de cosmétiques, liste d'amis et contrôle de licence.

---

## Télécharger le launcher

Le `.exe` n'est **pas** dans le dépôt : c'est un artefact de construction de
près de 400 Mo, il n'a rien à faire dans l'historique.

### Le plus simple — la dernière version publiée

**[Page des releases](../../releases/latest)** → le `.zip` sous *Assets*.

Lien direct, sans compte GitHub, ouvrable depuis n'importe quel appareil.
Décompresse et lance `EverGreen Client.exe`.

### La toute dernière construction

Chaque poussée en produit une, mais son téléchargement **exige d'être
connecté à GitHub** — c'est la limite des artefacts Actions.

1. Onglet **[Actions](../../actions/workflows/build.yml)** du dépôt
2. Clique la dernière exécution **verte** de « Construire le client »
3. En bas de la page, section **Artifacts** → **EverGreen-Client-windows**
4. Décompresse, puis lance `EverGreen Client.exe`

> **Windows affichera « éditeur inconnu »** au premier lancement : le binaire
> n'est pas signé, faute de certificat. Clique « Informations
> complémentaires » → « Exécuter quand même ».

Les artefacts sont conservés 90 jours ; les releases, elles, ne périment pas.

### Publier une nouvelle version

Une étiquette `v…` déclenche la construction **et** la publication :

```bash
npm version minor --no-git-tag-version   # met à jour package.json
git commit -am "Version 1.24.0" && git push
git tag v1.24.0 && git push origin v1.24.0
```

### Pourquoi ça passe par la CI

Deux choses ne peuvent pas être produites depuis l'environnement de
développement :

- **Le jar des mods** — Fabric Loom télécharge ses mappings depuis
  `maven.legacyfabric.net` et le jar du jeu depuis Mojang. Sans
  reconstruction, le jar livré reste en retard sur la source, et les
  fonctions ajoutées n'existent tout simplement pas en jeu, sans erreur ni
  avertissement.
- **Le `.exe`** — trop volumineux pour transiter autrement.

Le workflow fait les deux, **dans cet ordre** : le jar d'abord, copié dans
`assets/mods/` avant l'empaquetage, parce que c'est ce dossier que le `.exe`
embarque.

---

## Construire soi-même

```bash
npm ci
npm test          # 1284 assertions
npm run dist      # produit dist/EverGreen Client-win32-x64/
```

Le jar des mods, lui, demande un JDK 21 et un accès réseau ordinaire :

```bash
cd mods-source && ./gradlew build
cp build/libs/evergreen-mods-1.0.0.jar ../assets/mods/
```

`npm test` échouera tant que ce jar n'est pas à jour — c'est voulu
(`tests/mods-jar.test.js`), et ça évite qu'un jar périmé parte en production.

---

## Ce qui marche, et ce qui attend

| | État |
|---|---|
| Launcher, mods, boutique, cosmétiques | fonctionnel |
| Réglage des mods **en jeu** (menu ou MAJ DROITE) | fonctionnel |
| Liste d'amis consultable en jeu | fonctionnel |
| Connexion Microsoft | **bloquée** — aucune application Azure valide (voir `GUIDE-AZURE.md`) |
| Relais Cloudflare (licence, amis, présence) | non déployé |
| Plugin serveur | non installé |
| Signature du binaire | demande un certificat |

Le mode hors-ligne fonctionne sans rien de tout cela.

---

## Documentation

| Fichier | Contenu |
|---|---|
| `AUDIT.md` | Sept audits de sécurité, constats et correctifs |
| `GUIDE-AZURE.md` | Brancher la connexion Microsoft |
| `ETAT.md` | Ce qui a été vérifié, et ce qui ne l'a pas été |
| `JAVA.md` | Les mods : structure, portage 1.8.9 |
