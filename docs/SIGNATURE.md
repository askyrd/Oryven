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

1. **Rendre le dépôt public** : `github.com/askyrd/Oryven-Client`. Avant :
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
6. **Brancher la CI.** C'est écrit, et **inactif** : les étapes de signature de
   `.github/workflows/build.yml` ne tournent que si la variable de dépôt
   `SIGNPATH_ORGANIZATION_ID` est posée. Tant qu'elle ne l'est pas, une release
   part non signée, exactement comme avant, et ses notes le disent. Une fois le
   projet accepté :
   - dans SignPath, créer le projet avec le slug `oryven-client`, une politique de
     signature `release-signing`, et deux configurations d'artefact, `executable`
     et `installeur` (modèles ci-dessous) ;
   - dans GitHub (Settings → Secrets and variables → Actions) : la **variable**
     `SIGNPATH_ORGANIZATION_ID` et le **secret** `SIGNPATH_API_TOKEN` ;
   - si tu choisis d'autres slugs dans SignPath, les changer dans le workflow : ce
     sont les lignes `project-slug`, `signing-policy-slug` et
     `artifact-configuration-slug`.

   Ce que fait la CI, dans cet ordre (et pourquoi l'ordre compte) :
   1. l'exécutable `Oryven Client.exe` est signé **avant** l'archive : l'archive,
      l'installeur et le manifeste de mise à jour en copient chacun les octets ;
   2. l'archive est faite avec l'exécutable signé ;
   3. l'installeur NSIS est construit à partir de cette archive, puis **signé à son
      tour**, avant le calcul des empreintes ;
   4. chaque fichier rendu par SignPath est contrôlé (un exécutable, plus gros que
      l'original) : si rien n'a été signé, la release s'arrête au lieu de sortir.

   Seules les étiquettes `v…` déclenchent une signature, conformément à la
   politique (`CODE_SIGNING_POLICY.md`) : rien n'est signé depuis un poste de travail.

   **Modèles de configuration d'artefact** (à coller dans SignPath ; à relire dans
   leur interface, qui fait foi) :

   ```xml
   <!-- executable -->
   <artifact-configuration xmlns="http://signpath.io/artifact-configuration/v1">
     <zip-file>
       <pe-file path="Oryven Client.exe">
         <authenticode-sign/>
       </pe-file>
     </zip-file>
   </artifact-configuration>

   <!-- installeur -->
   <artifact-configuration xmlns="http://signpath.io/artifact-configuration/v1">
     <zip-file>
       <pe-file path="Oryven-Client-Setup-*.exe">
         <authenticode-sign/>
       </pe-file>
     </zip-file>
   </artifact-configuration>
   ```

7. **Vérifier la première release signée** : dans l'explorateur Windows, clic droit
   sur l'installeur → Propriétés → Signatures numériques ; puis installer, lancer, et
   tester « Mettre à jour » depuis la version précédente (le manifeste de mise à jour
   est calculé sur l'exécutable signé, donc sur d'autres octets que ceux des builds
   précédents : la première mise à jour vers une version signée télécharge ce
   fichier en entier, c'est normal).

## Ce que la demande SignPath va réclamer

À préparer avant d'ouvrir le formulaire — **ce sont des actions à faire toi-même**
(création de compte, 2FA, validation) :

- un compte GitHub avec l'authentification à deux facteurs (obligatoire) ;
- le dépôt public `askyrd/Oryven-Client`, à jour (`node tools/publier-public.js`) ;
- la licence (`LICENSE`, MIT) et `CODE_SIGNING_POLICY.md` à la racine ;
- une page de présentation du projet et l'adresse de téléchargement
  (`oryven-client.com`) ;
- **binaires non signés** : le workflow ne dépose plus l'archive de build, dans le dépôt
  public, que sur une étiquette de version (`github.repository` testé dans
  `build.yml`). Les poussées ordinaires n'y laissent aucun lanceur à télécharger.
  Les artefacts déjà déposés avant ce changement expirent d'eux-mêmes (5 jours) et
  sont purgés par la tâche « ménage » à la poussée suivante. À relire malgré tout
  dans les conditions de la Fondation (`signpath.org`) avant d'envoyer la demande.

## Alternative : un certificat `.pfx`

Si le certificat est acheté (Certum ou autre) :

1. Poser dans les secrets GitHub `EVERGREEN_SIGN_PFX` (contenu en base64) et
   `EVERGREEN_SIGN_PASSWORD`.
2. Écrire le `.pfx` sur le runner Windows avant `npm run dist` — `signer()` s'en
   sert déjà pour l'exécutable.
3. Signer aussi l'installeur NSIS avec `signtool` après `makensis` (étape à
   ajouter dans le job de publication, qui tourne aujourd'hui sous Linux : il
   faudra le faire sur un job Windows).
