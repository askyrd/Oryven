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

---

## Empaqueter soi-même

```bash
npm test          # 1825 assertions
npm run dist      # produit dist/EverGreen Client-win32-x64/
```

Le binaire produit n'est pas signé. Pour le signer, poser `EVERGREEN_SIGN_PFX`
(chemin du certificat) et `EVERGREEN_SIGN_PASSWORD`, puis relancer.

---

## Ce qui marche, et ce qui attend

*Vérifié le 10/09/2026, en lançant réellement le jeu — pas déduit du code.*

| | État |
|---|---|
| Launcher, mods, boutique, cosmétiques (308 pièces, dont 84 capes illustrées) | fonctionnel |
| Menu EverGreen **en jeu** (remplace le menu vanilla) | fonctionnel |
| Réglage des mods en jeu (menu ou MAJ DROITE) | fonctionnel |
| **Boutique en jeu** — acheter et équiper sans quitter la partie | fonctionnel ; même portefeuille que le launcher |
| **Shaders en jeu** — choisir un pack | fonctionnel ; effet **au prochain lancement** |
| **Ajout d'un serveur en jeu** | fonctionnel |
| Ailes et cape rendues sur les **autres** joueurs | livré depuis le 13/09, **jamais vu en jeu** |
| Liste d'amis consultable en jeu | **exige une session Microsoft** |
| Relais Cloudflare (licence, monnaie, amis, présence) | **déployé et vivant** |
| Application Azure | configurée et valide |
| Connexion Microsoft | **bloquée par Mojang** — voir ci-dessous |
| Plugin serveur | non installé |
| Signature du binaire | demande un certificat |

Le mode hors-ligne fonctionne sans rien de tout cela.

### Le seul vrai blocage : l'approbation de Mojang

La chaîne d'authentification va maintenant jusqu'au bout — compte Microsoft,
Xbox Live, XSTS — et se fait refuser au dernier maillon :

```
POST https://api.minecraftservices.com/authentication/login_with_xbox
→ 403
```

Mojang exige que toute application tierce soit **approuvée** avant de pouvoir
authentifier des comptes Minecraft. Le formulaire
([aka.ms/AppRegInfo](https://aka.ms/AppRegInfo)) a été envoyé le 09/09/2026 ;
les demandes y sont examinées chaque semaine.

**Aucun réglage Azure ne contourne cela, et aucun code non plus.** Tant que
l'approbation n'est pas accordée, `liveSession` ne peut pas exister : les
amis, le portefeuille serveur et le badge de présence restent muets, et le
tableau de bord Base44 reste vide. Ce n'est pas une panne — c'est le
comportement attendu, et les écrans le disent.

En attendant, `EVERGREEN_DEV_OFFLINE=1` permet de tout tester hors ligne
(voir `npm start` plus haut).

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
n'est présenté. À lancer après chaque `wrangler deploy` :

```bash
node tools/smoke-relay.js                        # relais par défaut
node tools/smoke-relay.js https://mon-relais.workers.dev
```

Ce qu'il ne fait pas : vérifier qu'un vrai joueur peut jouer. Cela demande un
jeton Minecraft valide, qui ne s'obtient qu'en se connectant depuis le
launcher.
