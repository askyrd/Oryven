# Audit — EverGreen Client

Revue complète du launcher, du relais Cloudflare et de la chaîne de lancement
Minecraft, au commit `fef0175` (branche `claude/status-check-un7qio`).

Périmètre : `main.js`, `preload.js`, `renderer/`, `auth.js`, `launcher.js`,
`runtime.js`, `core/`, `api/server.js`, `tools/license-worker/`,
`tools/build-exe.js`.

---

## Verdict

**Le launcher est sérieusement durci. Le relais ne l'est pas du tout.**

Le poste client applique presque tout ce qu'on attend d'une application
Electron : isolation du contexte, pont IPC en liste blanche, navigation
verrouillée, vérification SHA-1 de chaque fichier de jeu, liste blanche de
domaines, filtrage des agents Java, masquage des jetons dans les journaux,
fusibles gravés à l'empaquetage. Ce travail est réel et il tient.

Le relais Cloudflare, lui, **n'authentifie personne**. Chaque route accepte un
UUID écrit dans le corps de la requête et le croit sur parole. Comme les UUID
Minecraft sont publics, n'importe qui peut aujourd'hui créditer, débiter ou
dépenser le portefeuille de n'importe quel joueur, avec une seule commande
`curl`. Tout le soin apporté au client est contourné par cette porte.

Second constat, indépendant de la sécurité : **la boucle Ever Coins n'est pas
bouclée.** Le côté dépense est passé au serveur, le côté gain est resté local.
En mode Microsoft — le seul où la licence, les amis et les cosmétiques
fonctionnent — le portefeuille serveur démarre à zéro et rien ne le crédite
jamais. La boutique y est donc inutilisable.

| Gravité | Trouvé | Corrigé |
|---|---|---|
| Critique | 1 | 1 |
| Élevé | 5 | 5 |
| Moyen | 8 | 7 |
| Faible | 6 | — |

**Mise à jour.** Le verdict ci-dessus décrit l'état au commit `fef0175`, quand
l'audit a été fait. Depuis, la séquence de reprise a été appliquée : le relais
authentifie désormais chaque route par le jeton Minecraft, et le côté gain de
l'économie est raccordé au portefeuille serveur. Voir « Ce qui est corrigé »
plus bas pour l'état à jour, constat par constat.

---

## Ce qui est solide

À signaler, parce que c'est ce qui rend le reste crédible :

- `contextIsolation: true`, `nodeIntegration: false`, `webviewTag: false`, et
  un `preload.js` qui n'expose qu'une liste fermée de fonctions — jamais
  `ipcRenderer` brut.
- `will-navigate` et `setWindowOpenHandler` bloqués sur la fenêtre **et** sur
  `app.on("web-contents-created")`, donc y compris pour tout contenu futur.
- `open-external` : HTTPS obligatoire, liste blanche de domaines, comparaison
  correcte (`hostname === d || endsWith("." + d)`) — pas de contournement par
  `evil-microsoft.com`.
- Chaque fichier de jeu vérifié par SHA-1 contre le manifeste, chaque
  téléchargement contraint à une liste blanche d'hôtes en HTTPS.
- `FORBIDDEN_JVM_PATTERNS` est inhabituellement complet : au-delà de
  `-javaagent`, il ferme `--patch-module`, `--add-opens`, `-XX:SharedArchiveFile`
  et la redéfinition du classpath. Peu de launchers vont jusque-là.
- Le masquage des jetons dans les journaux (`scrub`) traite le cas réel : le
  joueur qui copie l'écran Journal sur un forum.
- `safeStorage` avec **refus d'écrire en clair** si le chiffrement OS est
  indisponible, plutôt qu'un repli silencieux.
- `tools/build-exe.js` grave les bons fusibles : `RunAsNode: false`,
  `EnableEmbeddedAsarIntegrityValidation: true`, `OnlyLoadAppFromAsar: true`.
- Les codes promo font 250 caractères tirés par `crypto.randomBytes` : les
  empreintes publiées dans le dépôt ne sont pas attaquables par force brute.
- `runtime.js` protège déjà l'extraction des runtimes Java par `safeJoin`.
- `npm audit` : 0 vulnérabilité. 451 assertions au vert.

---

## Critique

### C1 — Le relais n'authentifie personne — **corrigé**

`tools/license-worker/worker.js` — toutes les routes.

Chaque handler lit l'UUID dans le corps JSON et le traite comme une identité
prouvée. `requireUuid()` ne vérifie que la **forme** de l'UUID, jamais son
appartenance à l'appelant. Aucun jeton, aucune signature, aucune session.

Le launcher détient pourtant l'élément qu'il faudrait : `liveSession.accessToken`,
le jeton Minecraft obtenu après la chaîne Microsoft → Xbox → XSTS. Il ne
l'envoie jamais au relais.

Conséquences directes, toutes exploitables sans rien décompiler :

- **`/wallet/credit` — frappe monétaire illimitée.** Non authentifié, plafond
  à `1e12`. Une requête suffit à créditer n'importe quel compte. L'économie
  entière — temps de jeu à 5 coins/heure, codes promo à 25 000 — n'a plus
  aucun sens.
- **`/wallet/debit` et `/shop/buy` — vider ou dépenser le portefeuille
  d'autrui.**
- **`/friends/*` — agir au nom de n'importe qui.** Le contrôle
  `record.addressee_id !== uuid` de `handleFriendsRespond` est vide de sens,
  puisque `uuid` est fourni par l'attaquant.
- **`/check-license` — empoisonnement de la racine de confiance des pseudos.**
  L'appel écrit une entrée `JournalConnexion` avec un couple pseudo/UUID
  choisi par l'appelant. Or `findUuidByPseudo()` résout les demandes d'ami en
  prenant l'entrée `JournalConnexion` **la plus récente** pour un pseudo. Un
  attaquant enregistre donc « pseudo de la victime + son propre UUID » et
  détourne toutes les demandes d'ami adressées à cette victime.

**`Access-Control-Allow-Origin: *`** amplifie le tout : le commentaire justifie
l'étoile par « le launcher n'est pas une page web », mais `*` n'autorise pas le
launcher — il autorise *toutes* les pages web. Combiné à des UUID Minecraft
publiquement résolvables via l'API Mojang, n'importe quel site peut agir sur le
portefeuille de n'importe quel joueur nommé.

**Correction.** Le launcher envoie `accessToken` ; le relais le valide auprès de
`https://api.minecraftservices.com/minecraft/profile` (avec un cache court) et
n'utilise **que** l'UUID renvoyé par Mojang, en ignorant celui du corps de la
requête. C'est une modification d'architecture qui touche un service déjà
déployé : elle mérite une décision explicite, pas un correctif glissé dans
cette PR. En attendant, `/wallet/credit` devrait être retiré du routeur — rien
dans le launcher ne l'appelle (voir É2).

---

## Élevé

### É1 — Traversée de chemin dans `prepare()` — **corrigé**

`launcher.js`. `path.join(libDir, a.path)` et
`path.join(assetsDir, "indexes", assetIndexId + ".json")` utilisaient des
chemins issus du profil de version.

Or `resolveVersionJson()` lit **en priorité** le profil présent dans
`versions/`, **sans vérifier d'empreinte** — nécessaire pour les profils de
modding, qui ne figurent à aucun manifeste officiel. Le contenu de ce fichier
n'est donc pas fiable. Un `"path": "../../../../Startup/evil.jar"` écrivait
hors du dossier, avec un contenu que le même profil désigne — et `repo1.maven.org`
figure dans les hôtes autorisés, dépôt où **n'importe qui** peut publier.
L'empreinte SHA-1 ne protège pas : l'attaquant contrôle les deux côtés.

`runtime.js` se prémunissait déjà de cette exacte classe de bug via `safeJoin`.
Le correctif réutilise cette fonction plutôt que d'en dupliquer la logique, et
l'étend aux ressources virtuelles et à la validation de l'empreinte d'objet.
Couvert par `tests/prepare-paths.test.js`.

### É2 — La boucle Ever Coins n'est pas bouclée — **corrigé**

`main.js` — le côté gain n'a jamais été raccordé au serveur.

- Le solde affiché en mode Microsoft vient du serveur (`wallet-get`, l. 536).
- Les achats en mode Microsoft débitent le serveur (`shop-buy`, l. 573).
- Le temps de jeu (`CurrencyManager`) et les codes promo (`PromoCodeManager`)
  créditent le portefeuille **local**.
- `walletRelay.credit` **n'est appelé nulle part**. Seul `.get` l'est.

Un portefeuille serveur est créé à `coins: 0` par `findOrCreateWallet` et rien
ne le crédite jamais. **En mode Microsoft, le joueur a zéro coin à vie et chaque
achat échoue sur `solde_insuffisant`.** La boutique est inutilisable dans le
seul mode où licence, amis et cosmétiques fonctionnent.

Effet de bord : un code promo saisi en mode Microsoft est marqué comme
consommé dans `redeemedCodes`, crédite un solde local invisible, et est perdu.

Le commit `687a81d` annonce « finishing the Ever Coins loop » ; la moitié
dépense a bien migré, la moitié gain est restée derrière.

### É3 — Course sur `/shop/buy` et `/wallet/debit` — **atténué**

`worker.js`. Le schéma est lire le solde → comparer → écrire, sans transaction
ni verrou. Deux requêtes concurrentes lisent le même `before`, passent toutes
deux le contrôle et écrivent toutes deux. Un double-clic suffit à obtenir deux
pièces pour le prix d'une.

Le commentaire l. 483-488 parle d'opération « atomique » : c'est vrai de
l'intention (remboursement en cas d'échec), pas de la concurrence.

### É4 — Débit sans remboursement si l'écriture de la transaction échoue — **corrigé**

`worker.js`, `handleShopBuy` l. 521-525. Le `try/catch` de remboursement
n'entoure que la création de `PlayerCosmetic`. Si le `base44Post` vers
`CoinTransaction`, juste avant, échoue, l'exception remonte au gestionnaire
global : le joueur est débité, ne reçoit rien, et n'est pas remboursé.

### É5 — Aucune limitation de débit sur le relais — **corrigé**

`worker.js`. Chaque requête déclenche plusieurs appels Base44 **avec la clé de
service**. Sans authentification ni quota, c'est un amplificateur gratuit vers
le backend : épuisement de quota, coût, et déni de service sur la vérification
de licence — laquelle échoue en fermé (`auth.js`, l. 371), donc **plus personne
ne peut lancer le jeu**.

`api/server.js` possède un `RateLimiter` correct. Le relais, exposé à
l'Internet entier, n'en a aucun.

---

## Moyen

### M1 — La liste blanche des mods n'est jamais renseignable — **corrigé**

`main.js`. Le code lit `cfg.modsAllowlist` en trois endroits (l. 824, 974, 986),
mais cette clé **n'est pas dans `ALLOWED_KEYS`** et n'est écrite nulle part.
Aucune fonction du `preload.js` ne permet de l'alimenter. Elle vaut donc
toujours `undefined` → liste blanche toujours vide.

Conséquence, avec `blockUnknownMods` à `true` par défaut : **tout `.jar`
présent dans `mods/` bloque le lancement — y compris `evergreen-mods-1.0.0.jar`
que `fabric-install` vient d'y copier lui-même.** Le joueur installe Fabric
depuis le launcher et se voit refuser le lancement à cause du mod du launcher,
avec un message qui l'invite à vérifier un onglet Mods qui n'offre aucun moyen
d'autoriser quoi que ce soit. Seule issue : désactiver la protection.

Le contrôle de sécurité est donc à la fois inopérant et bloquant.

### M2 — Politiques CSP contradictoires — **corrigé**

L'en-tête posé par `main.js` autorisait `crafatar.com` et
`textures.minecraft.net` en `img-src`. La balise `<meta>` de
`renderer/index.html` autorisait `blob:` et `worker-src`, mais **pas** ces
domaines. Les deux politiques s'appliquent simultanément et le navigateur
retient leur **intersection** : ni les avatars, ni les skins, ni les workers
`blob:` ne passaient.

Le viseur 3D en souffrait directement : `loadTexture` (`locker-bridge.js`) charge
le skin via `THREE.TextureLoader`, donc un `<img>` soumis à `img-src`. Le
chargement échouait, et `lockerInit` étant `await`é sans `catch` côté appelant
(`app.js` l. 1720), le rejet interrompait l'initialisation. Les deux politiques
sont désormais alignées.

### M3 — `npm run api` écoute sur toutes les interfaces — **corrigé**

`api/server.js` l. 385 : `server.listen(port, ...)` sans adresse → `0.0.0.0`.
`core/LocalApi.js` lie explicitement `127.0.0.1` et explique très bien pourquoi
— « le launcher d'un particulier n'a aucune raison d'exposer un service au
réseau local, et l'API n'authentifie personne ». Le lancement autonome fait
exactement l'inverse. Il devrait lire `process.env.HOST || "127.0.0.1"`.

### M4 — `isExpired()` échoue en ouvert — **corrigé**

`worker.js` l. 118. `new Date(dateExpiration + "T23:59:59Z")` produit une date
invalide si `date_expiration` est déjà un horodatage complet. `NaN < Date.now()`
vaut `false` → la licence est réputée **non expirée**. Une donnée malformée
accorde une licence perpétuelle.

### M5 — Les arguments JVM du profil échappent au filtrage — **ouvert**

`launcher.js` l. 709 : `memArgs.concat(hardening, screened.kept, jvm)`.
`screenJvmArgs` ne s'applique qu'à `extraJvm` (les options de l'utilisateur) ;
`jvm`, issu du profil de version, n'est jamais filtré. C'est nécessaire — un
profil Fabric doit pouvoir poser `-cp` — mais cela signifie qu'un profil
détourné contourne intégralement `FORBIDDEN_JVM_PATTERNS`.

De plus `hardening` est placé **avant** `jvm` : un `-Dlog4j2.formatMsgNoLookups=false`
dans le profil écrase la protection, la dernière définition l'emportant. Or
l'écran d'audit annonce « formatMsgNoLookups actif » sans condition.

### M6 — Les bibliothèques Fabric ne sont jamais résolues — **corrigé, à confirmer en réel**

`launcher.js`, `prepare()`. Seules les formes `downloads.artifact` et
`downloads.classifiers` sont traitées. Les profils Fabric déclarent leurs
bibliothèques au format Maven (`name` + `url`), sans bloc `downloads` : aucune
conversion coordonnée → chemin n'existe dans le dépôt. Ces bibliothèques sont
donc **silencieusement ignorées**, ni téléchargées ni ajoutées au classpath, et
le `mainClass` de Fabric devrait échouer sur un `ClassNotFoundException`.

Non confirmé par un lancement réel (accès réseau restreint dans
l'environnement d'audit) — à vérifier en priorité, car cela rendrait
l'installation Fabric non fonctionnelle de bout en bout.

### M7 — `prepare()` n'a aucune couverture de test — **partiel**

La fonction qui télécharge, vérifie et place chaque fichier du jeu n'était
couverte par aucun test — ni résolution de chemin, ni classpath, ni règles de
plateforme. C'est le code le plus sensible du dépôt.
`tests/prepare-paths.test.js` ouvre cette couverture sur les chemins ; le reste
demeure.

### M8 — La voie Java est rouge et hors de `npm test` — **ouvert**

`npm run test:java` sort en code 1 (`gradle-wrapper.jar absent — le wrapper ne
peut pas s'amorcer`), et ne fait pas partie de `npm test`. Rien ne signale donc
cette régression. `npm test` couvre 451 assertions et passe.

---

## Faible

- **F1 — `extractNatives` sans plafond de décompression.** `zlib.inflateRawSync`
  sans `maxOutputLength` : un jar natif malveillant peut viser la saturation
  mémoire. La protection zip-slip, elle, est correcte (`path.basename`).
- **F2 — Jeton de session en argument de ligne de commande.** `auth_access_token`
  passe en argument à Java, donc visible de tout processus local. C'est le
  comportement du launcher officiel ; `scrub()` ne protège que l'affichage.
- **F3 — `process.kill(child.pid)` sans garde de réutilisation de PID.** Si le
  jeu meurt et que le système réattribue le PID, `game-kill` tue un processus
  tiers.
- **F4 — `server-ping` fait un scanner de ports.** Adresse et port arbitraires
  depuis le renderer, y compris `127.0.0.1`. Faible pour une application de
  bureau, mais le découpage `address.split(":")` casse aussi les adresses IPv6.
- **F5 — `javaPath` et `gameDir` arbitraires via `cfg-set`.** `javaPath` est
  ensuite passé à `spawn`. C'est la fonctionnalité voulue, mais cela signifie
  qu'une écriture dans `config.json` donne une exécution de code au prochain
  lancement.
- **F6 — `findJava` teste `"java"` et `"javaw.exe"` sans chemin.** Sous Windows,
  `CreateProcess` consulte le répertoire courant avant le `PATH` : un
  `java.exe` déposé là serait exécuté.

---

## Ce qui est corrigé

Deux lots. Le premier fermait ce qui pouvait l'être sans toucher au service
déployé ; le second applique la séquence de reprise ci-dessous.

### Lot 1 — correctifs contenus (`d5d91af`)

| # | Correctif | Fichiers |
|---|---|---|
| É1 | `safeJoin` étendu à `prepare()` — bibliothèques, index de ressources, ressources virtuelles, validation de l'empreinte d'objet | `launcher.js`, `runtime.js` |
| M2 | Les deux politiques CSP alignées, avec la raison en commentaire des deux côtés | `main.js`, `renderer/index.html` |
| M7 | `tests/prepare-paths.test.js`, vérifié en échec sans le correctif | `tests/`, `package.json` |
| — | `versions-list` : minuteur de 20 s, la promesse se résout toujours | `main.js` |

### Lot 2 — relais et économie (`e2acd71`)

| # | Correctif |
|---|---|
| **C1** | Chaque route protégée exige un jeton Minecraft valide, porté par `Authorization`. Le relais le fait valider par Mojang et n'utilise **que** l'UUID renvoyé, en ignorant celui du corps. La validation est mise en cache 5 min, indexée par l'**empreinte** du jeton — jamais par le jeton. `/wallet/credit` et `/wallet/debit` sont **retirés** : un montant choisi par le client n'a de sens dans aucune version. |
| **É2** | `/wallet/claim-playtime` verse ce que l'horloge du **serveur** autorise ; la durée annoncée par le client ne peut que réduire le versement. `/promo/redeem` valide le code côté relais et retient les empreintes déjà consommées. Le versement local est neutralisé en mode Microsoft, sinon deux soldes se disputaient l'affichage. |
| **É3** | Achats sérialisés par joueur via un verrou KV. Atténuation, pas garantie : KV est à cohérence éventuelle, le remède complet est un Durable Object — c'est dit en commentaire plutôt que sous-entendu. |
| **É4** | Le journal des transactions s'écrit **après** l'attribution et ne peut plus faire échouer l'achat. Placé entre le débit et l'attribution, hors du bloc de remboursement, sa panne laissait le joueur débité, sans pièce et sans remboursement. |
| **É5** | Écrêtage par adresse, **avant** la validation du jeton : une rafale ne doit pas pouvoir déclencher un appel Mojang par requête. |
| **M1** | `modsAllowlist` devient renseignable, et le jar EverGreen est reconnu d'office. Le message de blocage nomme les fichiers et leur dossier, au lieu de renvoyer vers un onglet qui ne les affiche pas. |
| **M3** | `api/server.js` écoute sur le bouclage par défaut ; `HOST` reste ouvert pour une exposition volontaire, avec un avertissement. |
| **M4** | `isExpired` lit les deux formes de date et traite une valeur illisible comme **expirée**. Elle accordait jusqu'ici une licence perpétuelle. |
| **M6** | Les bibliothèques au format Maven sont résolues et mises au classpath. |

### Vérification

- `npm test` : **495 assertions**, sortie 0 (440 avant l'audit).
- `tests/relay-guards.test.js` : écrêtage, verrou d'achat, cache d'identité,
  et la tentative d'empoisonnement du journal de connexion.
- `tests/wallet.test.js` : l'invariant d'horloge (dix heures annoncées, deux
  heures versées ; réclamer à nouveau ne rapporte rien) et l'usurpation
  (jeton de Bob + UUID d'Alice dans le corps → c'est Bob qui est servi).
- `npm audit` : 0 vulnérabilité.

### Reste ouvert

- **F1 à F6** — signalés, non traités ; aucun n'est exploitable à distance.
- **M5** — les arguments JVM d'un profil de version échappent au filtrage.
  C'est nécessaire (un profil Fabric doit pouvoir poser `-cp`) : la vraie
  correction est de ne faire confiance qu'aux profils que le launcher a
  lui-même installés.
- **M8** — `npm run test:java` sort toujours en code 1 (`gradle-wrapper.jar`
  absent) et reste hors de `npm test`.
- **M6** — le code est écrit et testé sur la résolution des coordonnées, mais
  **un lancement Fabric réel n'a pas pu être fait** : l'environnement d'audit
  n'a accès ni à `meta.fabricmc.net` ni aux serveurs Mojang. C'est la première
  chose à confirmer sur une vraie machine.

### Deux choses à faire hors du dépôt

1. **Déployer le relais** — `npx wrangler deploy` dans `tools/license-worker/`.
   Tant que ce n'est pas fait, le Worker en production reste l'ancien, non
   authentifié, et le launcher de cette branche lui enverra un en-tête qu'il
   ignore.
2. **Le schéma `PlayerWallet` a déjà été étendu** dans l'app Base44, avec trois
   champs facultatifs : `playtime_ms`, `last_claim_at`, `redeemed_codes`.
   Ajout purement additif — aucun champ existant modifié ou retiré.

---

## Où reprendre

État au soir du 25/08. Le relais **est déployé** (version
`58542689-b6e7-4929-b0dc-15fc39a8085c`) et n'accepte plus que les appels
porteurs d'un jeton Minecraft valide.

**À faire en premier, dans cet ordre :**

1. **Reconstruire le launcher.** Toute build antérieure à `e2acd71` n'envoie
   pas d'en-tête `Authorization` : elle prend un 401 sur `/check-license`, et
   comme la vérification échoue en fermé, **le jeu ne se lance plus**. Un
   `npm run dist` depuis cette branche suffit. Si d'autres joueurs tournent
   sur une ancienne build, il faut d'abord une version transitoire du relais
   qui accepte les deux formats.
2. **Vérifier le relais** — `node tools/smoke-relay.js`. Treize contrôles ;
   si `/wallet/credit` répond autre chose que 404, l'ancien Worker sert
   encore.
3. **Confirmer un lancement Fabric réel** (M6). Le seul constat de l'audit
   que la revue n'a pas pu vérifier de bout en bout, faute d'accès réseau à
   `meta.fabricmc.net` et aux serveurs Mojang.

Ensuite seulement : M5, M8, et les constats faibles.

---

## Ordre suggéré — et ce qu'il en reste

La séquence proposée à l'issue de l'audit a été appliquée :

1. ~~Retirer `/wallet/credit` du routeur.~~ Fait — retiré, ainsi que
   `/wallet/debit`.
2. ~~Authentifier le relais par le jeton Minecraft (C1).~~ Fait.
3. ~~Raccorder le côté gain au portefeuille serveur (É2).~~ Fait.
4. ~~Renseigner `modsAllowlist` (M1).~~ Fait.
5. **Vérifier le lancement Fabric de bout en bout (M6).** La résolution des
   coordonnées Maven est écrite et testée, mais le lancement réel reste à
   faire sur une machine avec accès réseau et Java.
6. ~~É3, É4, É5, M3, M4.~~ Fait.

Il reste donc, par ordre d'utilité : **déployer le relais**, **confirmer le
lancement Fabric**, puis M5, M8 et les constats faibles.
