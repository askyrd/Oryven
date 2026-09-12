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
compromise...), il faut reposer le secret ici :

```bash
cd tools/license-worker
echo "NOUVELLE_CLE" | npx wrangler secret put BASE44_API_KEY
```

Aucune autre modification necessaire — `worker.js` ne contient jamais la
cle elle-meme, seulement `env.BASE44_API_KEY`.

## Ajouter ou retirer une licence

Pas d'interface pour l'instant : passe par le chat Base44 de l'appli
(`splendid-cloud-node-core`) et demande-lui de creer/modifier un
enregistrement `LicenceJoueur` (`minecraft_uuid`, `pseudo`, `licence`,
`actif`). Une interface d'administration est envisageable plus tard si la
liste des joueurs licencies grandit.

## Fail-closed

Si le relais est injoignable (Cloudflare en panne, quota depasse, Base44
indisponible...), `auth.checkLicense()` renvoie `licensed: false` — le
lancement en mode Microsoft est refuse plutot qu'autorise en silence. C'est
un choix deliberer : voir le commentaire dans `auth.js`.
