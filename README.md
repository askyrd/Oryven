# EverGreen Client

Launcher Minecraft **1.8.9** (LegacyFabric) avec 43 mods de confort intégrés,
boutique de cosmétiques, liste d'amis et contrôle de licence.

---

## Télécharger le launcher

Le `.exe` n'est **pas** dans le dépôt : c'est un artefact de construction de
près de 400 Mo, il n'a rien à faire dans l'historique.

### Le plus simple — la dernière version publiée

**[Page des releases](../../releases/latest)** → le `.zip` sous *Assets*.

Décompresse et lance `EverGreen Client.exe`.

> **Le dépôt est privé** (vérifié le 13/09/2026 : l'API GitHub répond 404
> sans authentification). Tant qu'il l'est, cette page n'est atteignable
> qu'en étant connecté à un compte qui y a accès — une release ne rend pas
> public un dépôt privé. Pour obtenir le lien ouvrable par n'importe qui,
> il faut passer le dépôt en public dans *Settings → General → Danger Zone*.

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

Publier une nouvelle version tient en une étiquette `v…` — voir
[Reprendre en local](#reprendre-en-local).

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

## Reprendre depuis une session distante — à lire en premier

Deux choses que l'environnement distant **ne peut pas faire**, et qu'il ne
faut donc pas retenter en boucle :

1. **Reconstruire le jar des mods.** `maven.legacyfabric.net`,
   `maven.fabricmc.net` et `*.mojang.com` répondent 403 au CONNECT derrière
   la politique réseau. Sans reconstruction, le jar livré prend du retard sur
   `mods-source/` et **les fonctions ajoutées n'existent pas en jeu, sans
   erreur ni avertissement** — c'est précisément ce que `npm test` transforme
   en test rouge (`tests/mods-jar.test.js`). Si ce test échoue, ne le
   contourne pas : il dit la vérité.
2. **Pousser autre chose que la branche de travail** (403 également).

Donc : toute modification de `mods-source/` doit être **compilée sur une
machine ordinaire** avant d'être jugée en jeu. Le travail du 09-10/09/2026 a
été fait ainsi, et chaque correction a été vérifiée dans le vrai Minecraft,
pas seulement compilée.

Autre piège rencontré : le manifeste Azure et l'éditeur du portail
**mentent sur ce qui est enregistré** — recharger l'URL ne recharge pas le
panneau. Vérifier une sauvegarde uniquement par *Abandonner* puis
*Télécharger*, jamais en relisant l'éditeur à l'écran.

---

## Reprendre en local

Tout le travail vit sur la branche **`claude/status-check-un7qio`**
([PR #1](../../pull/1)). L'environnement de développement distant ne peut ni
joindre les dépôts Maven de LegacyFabric, ni pousser autre chose que cette
branche — deux choses qu'une machine ordinaire fait sans difficulté.

```bash
git clone https://github.com/askyrd/EverGreen-Client.git
cd EverGreen-Client
git checkout claude/status-check-un7qio
npm ci
```

### Publier une version téléchargeable

C'est le geste qui manque, et il ne demande qu'une étiquette :

```bash
git tag v1.23.0
git push origin v1.23.0
```

La CI construit le jar, empaquette le `.exe`, et publie une **release** avec
l'archive attachée. Rien d'autre à faire — mais voir la réserve ci-dessus :
le lien ne devient réellement public que si le dépôt l'est.

> Cette commande échoue depuis l'environnement distant (`403`) : ses
> identifiants n'écrivent que sur la branche de travail. Depuis ton clone,
> elle passe.

### Lancer le launcher depuis les sources

```bash
npm start
```

Le jar des mods embarqué peut être en retard sur `mods-source/`. Pour le
reconstruire (demande un JDK 21) :

```bash
cd mods-source && ./gradlew build
cp build/libs/evergreen-mods-1.0.0.jar ../assets/mods/
```

`npm test` échoue tant que ce jar n'est pas à jour — c'est voulu
(`tests/mods-jar.test.js`) : ça évite qu'un jar périmé parte en production,
auquel cas les mods manquants n'existeraient pas en jeu, sans la moindre
erreur.

### Et le jar de la 1.21.11

Il y en a **deux**, et c'est le second qui se périme le plus souvent. Il a
son propre arbre, son propre Loom, et **son propre JDK** :

```bash
cd mods-source-1.21 && ./gradlew build        # demande un JDK 25
cp build/libs/evergreen-mods-mc1.21.11-1.0.0.jar ../assets/mods/
```

Un **JDK 25**, et non 21 : `fabric-loom 1.18.2` ne se résout pas sous une
machine virtuelle plus ancienne. Le mod reste compilé en 21 par la chaîne
d'outils — l'exigence porte sur le JDK qui *exécute* Gradle, pas sur la
cible du bytecode. `mods-source-1.21/settings.gradle` s'arrête tout de
suite avec un message qui le dit, plutôt que de laisser Loom échouer sur
une obscure « sélection de variantes ».

`tests/mods-jar-1-21.test.js` garde ce jar-là, exactement comme
`mods-jar.test.js` garde celui de la 1.8.9.

Cet arbre n'était construit **nulle part** jusqu'au 04/11 : son
`gradle-wrapper.jar` n'avait jamais été commité — un `.gitignore` imbriqué
l'écartait — et aucune tâche d'intégration continue ne le compilait. Tout
le Java qu'on y écrivait n'était donc vérifié qu'au lancement du jeu, ce
qui explique que les deux arbres aient divergé en silence.

---

## Empaqueter soi-même

```bash
npm test          # 1901 assertions
npm run dist      # produit dist/EverGreen Client-win32-x64/
```

Le binaire produit n'est pas signé. Pour le signer, poser `EVERGREEN_SIGN_PFX`
(chemin du certificat) et `EVERGREEN_SIGN_PASSWORD`, puis relancer.

---

## Ce qui marche, et ce qui attend

*Vérifié le 10/09/2026, en lançant réellement le jeu — pas déduit du code.*

| | État |
|---|---|
| Launcher, mods, boutique, cosmétiques (292 pièces, dont 84 capes illustrées) | fonctionnel |
| Menu EverGreen **en jeu** (remplace le menu vanilla) | fonctionnel |
| Réglage des mods en jeu (menu ou MAJ DROITE) | fonctionnel |
| **Boutique en jeu** — acheter et équiper sans quitter la partie | fonctionnel ; même portefeuille que le launcher |
| **Shaders en jeu** — choisir un pack | fonctionnel ; effet **au prochain lancement** |
| **Ajout d'un serveur en jeu** | fonctionnel |
| Ailes et cape rendues sur les **autres** joueurs | livré depuis le 13/09, **jamais vu en jeu** |
| Liste d'amis consultable en jeu | **exige une session Microsoft** |
| Relais du site oryven-client.com (licence, monnaie, amis, présence) | **déployé et vivant** ; Worker Cloudflare et Base44 supprimés le 06/12/2026 |
| Application Azure | configurée et valide |
| Connexion Microsoft | **fonctionnelle** — approuvée par Mojang le 13/09/2026 |
| Plugin serveur | non installé |
| Signature du binaire | demande un certificat |

Le mode hors-ligne fonctionne sans rien de tout cela.

### L'approbation de Mojang est arrivée

Elle a été le seul vrai blocage pendant des jours, et elle est levée. Le
formulaire ([aka.ms/AppRegInfo](https://aka.ms/AppRegInfo)) a été envoyé le
09/09/2026, accordé le 13/09/2026 — quatre jours.

La chaîne complète a été vérifiée le 13/09/2026 en la faisant tourner hors du
launcher, étape par étape :

```
1. Microsoft : demande du code      200
2. Microsoft : échange du jeton     200
3. Xbox Live                        200
4. XSTS                             200
5. Mojang : login_with_xbox         200   <- était 403
6. Mojang : possession du jeu       200
7. Mojang : profil                  200   -> Askyrd
```

Conséquence : `liveSession` peut enfin exister. Les amis, le portefeuille
serveur et le badge de présence ont de quoi fonctionner, et le tableau de bord
Base44 peut se remplir. **Attention au raccourci inverse** : un tableau de bord
vide ne se justifie plus par « personne ne peut se connecter ». Il signifie
désormais que personne n'a encore joué en mode Microsoft — ce qui se corrige en
jouant, et ce qui mérite d'être vérifié plutôt que supposé.

`EVERGREEN_DEV_OFFLINE=1` reste utile pour tester sans compte, mais n'est plus
le seul chemin.

> **Pour re-vérifier la chaîne un jour**, l'instrumenter au niveau de
> `https.request`, pas de `module.exports` : `auth.js` appelle ses helpers en
> interne, donc les remplacer sur l'export ne voit rien passer. Et attention
> aux noms de champs — `requestDeviceCode` rend du camelCase (`userCode`,
> `verificationUri`), `fetchProfile` rend `uuid` et non `id`.

### Trois mods déclarés indisponibles, après vérification un par un

`hitcolor`, `replay` et `screenshot` figuraient au catalogue comme
activables alors que leur code ne fait rien : `render()` et `tick()` vides
pour le premier, un chronomètre sans enregistrement pour le deuxième, une
méthode qui journalise sans capturer pour le troisième — et que personne
n'appelle. Ils restent **visibles mais non activables**, marqués
`INDISPONIBLE`.

`scoreboard`, lui, a été réparé plutôt que retiré : il lit désormais le vrai
tableau du serveur.

Le détail de chaque vérification est dans `renderer/app.js` (constante
`UNAVAILABLE`) et figé par `tests/remaining-mods.test.js` — un identifiant
quitte cette liste le jour où le mod fonctionne réellement.

---

## Documentation

| Fichier | Contenu |
|---|---|
| `AUDIT.md` | Vingt audits — sécurité, correction, stabilité, liaison base de données, équipe rouge, boutique, rendu, cosmétiques partagés |
| `GUIDE-AZURE.md` | Brancher la connexion Microsoft |
| `ETAT.md` | Ce qui a été vérifié, et ce qui ne l'a pas été |
| `JAVA.md` | Les mods : structure, portage 1.8.9 |

### Vérifier le relais après un déploiement

`tools/smoke-relay.js` contrôle qu'un relais déployé répond comme prévu — et
surtout que **les portes fermées le sont** : le relais répond (`/v1/health`),
les routes de crédit et de débit retirées renvoient bien `404 not_found`, et
les routes authentifiées refusent en `401 non_authentifie` quand aucun jeton
n'est présenté. À lancer après chaque envoi du plugin `site/plugins/oryven`
sur le site :

```bash
node tools/smoke-relay.js                        # relais par défaut (oryven-client.com)
node tools/smoke-relay.js https://autre-site.example/api/oryven
```

Ce qu'il ne fait pas : vérifier qu'un vrai joueur peut jouer. Cela demande un
jeton Minecraft valide, qui ne s'obtient qu'en se connectant depuis le
launcher.
