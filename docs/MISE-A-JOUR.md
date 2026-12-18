# Mise à jour du launcher

Différentielle (seuls les blocs qui changent sont téléchargés), authentifiée
(manifeste signé Ed25519) et réversible (l'échange remet l'ancienne version au
moindre échec). Code : `core/Updater.js`, `core/MajLanceur.js`, `main.js`
(section « Mise a jour du launcher »), relais `POST /v1/maj/lien`.

## Ce que voit le joueur

1. Le bandeau annonce une version plus récente → **Mettre à jour**.
2. Téléchargement avec taille, vitesse, temps restant, annulation possible. Le
   launcher reste utilisable. Un arrêt (coupure, fermeture) reprend là où il
   en était : les blocs vérifiés sont gardés.
3. **Redémarrer** → le launcher se ferme, un script échange les fichiers, puis
   relance. Jamais pendant une partie, jamais sans ce clic.
4. Au démarrage suivant : « Mise à jour terminée » ou, si l'échange a échoué,
   « ta version précédente a été remise en place ».

## Clé de signature

- Clé **publique** : `core/CleMaj.js`, gravée dans chaque launcher.
- Clé **privée** : fichier PEM hors dépôt (générée par `node tools/update-keygen.js`,
  ici `C:\Users\askyr\.oryven\update-signing.pem`). Son contenu va dans le secret
  GitHub **`ORYVEN_UPDATE_KEY`** du dépôt de travail. **Sauvegarde-la** : la perdre
  rend les launchers installés incapables d'accepter une mise à jour (il faut
  alors faire réinstaller depuis le site) ; la changer impose la même chose.
- Jamais dans le dépôt, jamais dans un journal.

## Publication

Le job `release` de `.github/workflows/build.yml` appelle
`tools/make-update.js` et joint à la release `vX.Y.Z` (dépôt de releases) :

| fichier | rôle |
| --- | --- |
| `update-manifest.json` | liste des fichiers et de leurs blocs (empreintes) |
| `update-manifest.sig` | signature Ed25519 du manifeste |
| `update-payload.bin` | les blocs, compressés, lus par plages (Range) |

Sans le secret, la release part **sans** ces trois fichiers (avertissement) et
les joueurs téléchargent l'installeur comme avant.

À la main : `node tools/make-update.js <dossier-version> <sortie> --version X.Y.Z --key <fichier.pem>`.

## Le relais

`POST /v1/maj/lien` `{ "nom": "manifeste" | "signature" | "charge" }`, session
relais exigée, répond `{ ok, version, url }` : un lien GitHub signé de quelques
minutes vers la **dernière version publiée dans le panneau**. Le launcher ne
choisit jamais un chemin. Le lien ne décide de rien : si le fichier n'est pas
authentique, la signature ou une empreinte échoue et rien n'est installé.

**À déployer au WebFTP** (un fichier à la fois) : `Noyau/Relais.php`,
`Noyau/Distribution.php`, `Providers/OryvenServiceProvider.php`. Tant que ce
n'est pas fait, le launcher reçoit 404 et affiche « le serveur de mises à jour
ne répond pas » ; le bouton du site reste disponible.

## Ce qui est refusé

Signature invalide ou d'une autre clé ; version pas **strictement** plus
récente (pas de retour en arrière) ; version en dessous de `minimum` ; chemins
hors de l'installation (`..`, absolus, lecteurs, noms réservés, doublons de
casse) ; transport non HTTPS ; octet altéré (empreinte de bloc puis de fichier) ;
dossier d'installation non modifiable (`Program Files`) ; version de
développement (`!app.isPackaged`).

## Limite assumée

Une coupure de courant au beau milieu de l'échange (quelques millisecondes)
peut laisser une installation incomplète : réinstaller depuis le site la
répare. Tant que le binaire n'est pas signé Authenticode (voir `SIGNATURE.md`),
Windows affiche « éditeur inconnu » à l'installation initiale ; la mise à jour
interne, elle, ne dépend pas de ce certificat.
