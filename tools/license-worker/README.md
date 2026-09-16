# Relais de licence EverGreen

Petit Worker Cloudflare qui verifie la licence d'un joueur aupres de Base44,
sans que le launcher n'ait jamais a connaitre la cle Base44.

- **Deploye sur** : `evergreen-license-relay.asevergreenstudio.workers.dev`
- **Appele par** : `auth.checkLicense(uuid, pseudo)` dans `auth.js`, depuis
  `main.js` (`ipcMain.handle("game-launch", ...)`) — uniquement quand le
  compte est en mode Microsoft (`cfg.account.mode === "msa"`). Le mode
  hors-ligne n'est pas concerne.
- **Lit/ecrit dans Base44** : entites `LicenceJoueur` (lecture) et
  `JournalConnexion` (ecriture, journal d'audit), sur l'appli
  `splendid-cloud-node-core` (App ID `6a8c0e2378a8b69db89af254`).

## Redeployer apres une modification de worker.js

```bash
cd tools/license-worker
npx wrangler deploy
```

Ne redemande pas le secret : il reste attache au Worker d'un deploiement a
l'autre.

### Premier deploiement apres l'ajout du verrou de portefeuille

`wrangler.toml` declare depuis peu un objet durable, `WalletGate`. Il
serialise les ecritures du portefeuille d'un meme joueur — achat, code
promotionnel, versement de temps de jeu — la ou KV laissait passer deux
requetes simultanees.

Rien de particulier a faire : `npx wrangler deploy` joue la migration
`v1-wallet-gate` au premier deploiement, une seule fois. Elle apparait dans
la sortie de la commande.

Si tu deploies sans que la migration passe — compte sans objets durables,
migration refusee — **le relais continue de fonctionner** : le code retombe
sur l'ancien verrou KV. Tu perds le verrou strict, pas la boutique. Pour
savoir lequel des deux tourne, une detention refusee repond
`operation_en_cours` dans les deux cas ; c'est la sortie de `wrangler deploy`
qui tranche.

## Rotation de la cle Base44

Si la cle `ApiKey` cote Base44 est regeneree (rotation de securite, cle
compromise...), il faut reposer le secret ici. Le relais est le SEUL
consommateur en production : `worker.js` ne contient jamais la cle elle-meme,
seulement `env.BASE44_API_KEY`, et le launcher ne parle jamais a Base44 en
direct. Il n'y a donc qu'un endroit a changer.

L'ordre compte. Chaque etape existe parce que l'inverse a deja coute quelque
chose.

**1. Generer la nouvelle cle** dans le tableau de bord Base44. Il s'agit de
la cle de PLATEFORME, pas d'une cle applicative `lk_` — la confusion entre
les deux est detaillee en tete de `tester-cle-base44.js`.

**2. La verifier AVANT de l'installer :**

```bash
node tools/license-worker/tester-cle-base44.js
```

L'outil lit la cle sur l'entree standard et ne l'affiche jamais. Cette etape
n'est pas une precaution de principe : une cle insuffisante ne provoque
aucune erreur, Base44 repond 200 avec un tableau vide, et le relais rend
« en attente » a des joueurs dont la licence est active. Installer d'abord et
verifier ensuite revient a debuguer une panne silencieuse en production.

**3. L'installer, sans pipe :**

```bash
cd tools/license-worker
npx wrangler secret put BASE44_API_KEY
```

La commande demande la valeur et la lit au terminal. Ne PAS la passer par
`echo ... |` ni en argument : sous PowerShell, PSReadLine ecrit chaque
commande dans `ConsoleHost_history.txt`, en clair, sur le disque. Une
procedure de rotation qui inscrit la nouvelle cle dans l'historique compromet
celle qu'elle vient d'installer. C'est le meme raisonnement que celui qui
interdit l'argument de ligne de commande a `tester-cle-base44.js`.

**4. Verifier en production** que le relais lit de nouveau, puis seulement
apres, **5. revoquer l'ancienne cle** cote Base44. Dans cet ordre : revoquer
d'abord ouvrirait une fenetre pendant laquelle le relais n'a plus de cle
valide, et toutes les licences repondraient « en attente ».

## Ajouter ou retirer une licence

Pas d'interface pour l'instant : passe par le chat Base44 de l'appli
(`CloudNode Manager`) et demande-lui de creer/modifier un enregistrement
`LicenceJoueur` (`minecraft_uuid`, `pseudo`, `licence`, `actif`).

La file d'attente, elle, existe deja : le relais ecrit une ligne
`DemandeAcces` a CHAQUE lancement du launcher, pour tout joueur, licencie ou
non. Un joueur sans ligne `LicenceJoueur` recoit `status: "pending"` et ne
peut pas jouer. Ce qui manque n'est pas le mecanisme mais l'ecran — voir
`spec-panneau-demandes.md`, redige pour etre colle dans le chat Base44.

Attention en accordant une licence a la main : une licence n'est valable que
si `statut` vaut `acceptee` ET `actif` est vrai ET elle n'est pas expiree.
Poser l'un sans l'autre donne un joueur bloque sans rien d'anormal a l'ecran.

## Fail-closed

Si le relais est injoignable (Cloudflare en panne, quota depasse, Base44
indisponible...), `auth.checkLicense()` renvoie `licensed: false` — le
lancement en mode Microsoft est refuse plutot qu'autorise en silence. C'est
un choix deliberer : voir le commentaire dans `auth.js`.
