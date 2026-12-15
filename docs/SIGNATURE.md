# Signature Windows d'Oryven Client

Aujourd'hui, **rien n'est signé**. Windows affiche « éditeur inconnu » (SmartScreen)
au premier lancement de l'installeur et de l'exécutable. Ce document dit comment
y remédier, sans rien prétendre qui ne soit pas fait.

## Ce qui existe déjà

- `tools/build-exe.js`, fonction `signer()` : signe `Oryven Client.exe` avec
  `signtool` quand `EVERGREEN_SIGN_PFX` et `EVERGREEN_SIGN_PASSWORD` sont posés.
  Sans eux, il avertit et continue. C'est le crochet pour un certificat classique
  (fichier `.pfx`).
- La CI (`.github/workflows/build.yml`) construit l'archive et l'installeur
  `Oryven-Client-Setup-x.y.z.exe`, calcule leurs empreintes SHA-256 et les met
  dans les notes de version. Une empreinte prouve l'intégrité du transfert, pas
  l'origine du fichier : seule une signature authentifie l'auteur.

## Les options réelles

| Option | Coût | Conditions | Effet SmartScreen |
|---|---|---|---|
| **SignPath Foundation** (recommandée) | gratuit | dépôt GitHub **public**, licence open source reconnue par l'OSI, build entièrement automatisé, 2FA sur GitHub et SignPath, aucun composant propriétaire | certificat au nom de la fondation ; la réputation se construit avec les téléchargements |
| Certum « Open Source Code Signing » | environ 50 à 70 € par an | vérification d'identité de la personne, carte ou signature à distance | idem, au nom du développeur |
| Azure Artifact Signing | environ 10 $ par mois | à ma connaissance, réservé aux organisations (et particuliers aux États-Unis et au Canada) : **à vérifier avant de s'engager** | bonne réputation dès le départ |
| Certificat EV classique | plusieurs centaines d'euros par an | société | réputation immédiate |

Aucune de ces options ne supprime l'avertissement le tout premier jour pour un
exécutable que personne n'a encore téléchargé : SmartScreen se fie aussi au
nombre de téléchargements. Un certificat le réduit nettement, il ne l'annule pas
instantanément.

## Chemin recommandé : SignPath Foundation

Ce qu'il faut faire, dans l'ordre :

1. **Rendre le dépôt public** : `github.com/askyrd/EverGreen-Client`. Avant :
   relire l'historique pour s'assurer qu'aucun secret n'y est passé
   (`tests/secrets-en-dur.test.js` le contrôle sur l'arbre actuel, pas sur
   l'historique ; une rotation des clés déjà exposées reste la seule garantie).
2. **Ajouter une licence OSI** (`LICENSE`, par exemple MIT ou Apache-2.0).
   Les composants non libres du dépôt (le cas échéant) doivent en sortir.
3. **Activer l'authentification à deux facteurs** sur le compte GitHub.
4. **Faire la demande** sur https://signpath.org (formulaire « Apply for free
   code signing »). Délai de validation : de quelques jours à quelques semaines.
5. **Poser la politique de signature** exigée : une page `CODE_SIGNING_POLICY.md`
   dans le dépôt (rôles, ce qui est signé, confidentialité) et la mention
   « Free code signing provided by SignPath.io, certificate by SignPath
   Foundation » dans le README et les notes de version.
6. **Brancher la CI** une fois le projet accepté (SignPath fournit alors
   l'identifiant d'organisation, le slug du projet et un jeton d'API) :
   - secrets/variables GitHub : `SIGNPATH_API_TOKEN`, `SIGNPATH_ORGANIZATION_ID` ;
   - téléverser l'artefact avec `actions/upload-artifact`, puis appeler
     `signpath/github-action-submit-signing-request` (épinglée par SHA comme les
     autres actions du dépôt) avec le slug du projet et de la politique ;
   - **signer dans cet ordre** : l'exécutable `Oryven Client.exe` **avant** le
     zip et l'installeur NSIS, puis l'installeur lui-même **après** sa
     construction ;
   - garder le contrôle `tests/livraison-a-jour.test.js` : l'archive publiée doit
     toujours correspondre à l'exécutable signé.

Cette dernière étape n'est volontairement pas écrite à l'avance : le slug du
projet, celui de la politique et la configuration d'artefact se définissent dans
l'interface de SignPath, et une étape de CI écrite à l'aveugle risquerait de
casser la publication des versions.

## Alternative : un certificat `.pfx`

Si le certificat est acheté (Certum ou autre) :

1. Poser dans les secrets GitHub `EVERGREEN_SIGN_PFX` (contenu en base64) et
   `EVERGREEN_SIGN_PASSWORD`.
2. Écrire le `.pfx` sur le runner Windows avant `npm run dist` — `signer()` s'en
   sert déjà pour l'exécutable.
3. Signer aussi l'installeur NSIS avec `signtool` après `makensis` (étape à
   ajouter dans le job de publication, qui tourne aujourd'hui sous Linux : il
   faudra le faire sur un job Windows).
