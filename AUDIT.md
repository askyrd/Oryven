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
| Moyen | 8 | 8 |
| Faible | 6 | 4 (2 non traités, volontairement) |

**Mise à jour.** Le verdict ci-dessus décrit l'état au commit `fef0175`, quand
l'audit a été fait. Depuis, la séquence de reprise complète a été appliquée :
le relais authentifie chaque route par le jeton Minecraft, le côté gain de
l'économie est raccordé au portefeuille serveur, la voie Java est verte et
dans `npm test`, et les quatre constats faibles qui le justifiaient ont été
corrigés. Le 26/08, un lancement réel sur la machine de l'utilisateur a
confirmé M6 — LegacyFabric installé sur Minecraft 1.8.9, mods EverGreen
compatibles, jeu lancé. **Sur les 20 constats d'origine, il ne reste plus que
F2 et F5**, documentés comme des compromis voulus, pas des bugs. Voir « Ce qui
est corrigé » plus bas pour l'état à jour, constat par constat.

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

### M5 — Les arguments JVM du profil échappent au filtrage — **corrigé**

`launcher.js`. `screenJvmArgs` ne s'appliquait qu'à `extraJvm` (les options de
l'utilisateur) ; `jvm`, issu du profil de version, n'était jamais filtré. Un
profil détourné contournait donc intégralement `FORBIDDEN_JVM_PATTERNS` — et
`resolveVersionJson()` lit ce profil localement sans vérifier d'empreinte dès
qu'il existe déjà sur le disque (nécessaire pour le modding), donc son contenu
n'est pas plus digne de confiance que celui de l'utilisateur.

Une redirection pure et simple vers `screenJvmArgs` était impossible : un
profil légitime (Mojang ou Fabric) contient toujours exactement une paire
`-cp`/`${classpath}`, que `screenJvmArgs` aurait rejetée à tort. La règle qui
s'applique au profil est plus fine : `screenProfileJvmArgs(list, trustedClasspath)`
n'autorise, après `-cp`/`-classpath`, que la valeur que **le launcher a
lui-même calculée** — tout doublon ou toute autre valeur est retiré, quelle
que soit sa position (un faux `-cp` placé *avant* le vrai, qui gagnerait sur
la ligne de commande à cause du « dernier gagne » de Java, est couvert). Tout
le reste de `FORBIDDEN_JVM_PATTERNS` (`-javaagent`, `--add-opens`, etc.)
s'applique par ailleurs sans changement.

Le durcissement était aussi placé **avant** `jvm` : un
`-Dlog4j2.formatMsgNoLookups=false` dans le profil écrasait silencieusement la
protection, la dernière définition d'une propriété système l'emportant sur la
ligne de commande. `hardening` est désormais placé en dernier — l'écran
d'audit annonçait la protection active sans que ce soit garanti ; ça l'est
maintenant réellement. Couvert par `tests/jvm-args.test.js` (nouvelle
section), y compris le cas du faux `-cp` placé avant le vrai.

### M6 — Les bibliothèques Fabric ne sont jamais résolues — **corrigé et confirmé en réel**

`launcher.js`, `prepare()`. Seules les formes `downloads.artifact` et
`downloads.classifiers` étaient traitées. Les profils Fabric déclarent leurs
bibliothèques au format Maven (`name` + `url`), sans bloc `downloads` : sans
conversion coordonnée → chemin, ces bibliothèques étaient **silencieusement
ignorées**, ni téléchargées ni ajoutées au classpath, et le `mainClass` de
Fabric aurait dû échouer sur un `ClassNotFoundException`.

Confirmé le 26/08 par un lancement réel, sur la machine de l'utilisateur :
installation de LegacyFabric sur Minecraft 1.8.9 depuis l'onglet Mods du
launcher (« Installé : oui », « Mods EverGreen : compatibles »), puis
lancement — le jeu s'ouvre. C'était le dernier constat de tout l'audit
d'origine qui restait à vérifier de bout en bout ; il l'est désormais.
Aucun environnement disponible pendant la revue elle-même n'avait accès à
`meta.fabricmc.net` ni aux serveurs Mojang pour le faire plus tôt.

### M7 — `prepare()` n'a aucune couverture de test — **partiel**

La fonction qui télécharge, vérifie et place chaque fichier du jeu n'était
couverte par aucun test — ni résolution de chemin, ni classpath, ni règles de
plateforme. C'est le code le plus sensible du dépôt.
`tests/prepare-paths.test.js` ouvre cette couverture sur les chemins ; le reste
demeure.

### M8 — La voie Java est rouge et hors de `npm test` — **corrigé**

`gradle-wrapper.jar` n'avait en réalité jamais pu être commité : la règle
`*.jar` du `.gitignore` de `mods-source/` l'excluait comme n'importe quel jar
construit, wrapper compris. `.gitignore` porte désormais une exception
explicite (`!gradle/wrapper/gradle-wrapper.jar`), et le jar — régénéré depuis
une distribution Gradle locale, sans réseau — est commité.

Une fois ce blocage levé, la compilation réelle (jusque-là jamais atteinte,
puisque `check-mods.py` s'arrêtait toujours avant) a mis au jour un second
problème, plus profond : `tools/make-api-stubs.py` reconstitue une API
Minecraft **moderne** (1.20+, Yarn), alors que `mods-source/` cible
exclusivement **1.8.9** (LegacyFabric) depuis le verrouillage documenté dans
`gradle.properties`. 75 erreurs de compilation en ont résulté — classes
entières absentes (`org.lwjgl.input.Mouse`/`Keyboard`, `Window`,
`DrawableHelper`), et accès par champ plutôt que par accesseur
(`player.x`/`y`/`z`/`yaw`, `stack.count`…) propres à cette version. Ce n'était
pas visible depuis le début : le wrapper manquant empêchait la compilation de
jamais s'exécuter.

Chaque ajout au stub a été dérivé de l'usage réel déjà écrit dans le dépôt
(mods, mixins, et surtout `fr.evergreen.mods.compat.DrawContext`, dont les
commentaires détaillés sur les nuances `protected`/`static` de
`DrawableHelper` trahissent un auteur qui avait accès aux vraies mappings
1.8.9) — jamais deviné de mémoire. Un vrai bug source a aussi été trouvé au
passage : `ArmorStatusMod.java` importait
`net.minecraft.entity.player.ClientPlayerEntity`, un chemin qui n'existe dans
aucune version de Minecraft (la bonne classe vit dans
`net.minecraft.client.network`) — corrigé, et vérifié en réintroduisant
temporairement la faute pour confirmer que le détecteur la retrouve.

`npm run test:java` sort maintenant en 0 (mods **et** plugin). Comme cette
voie exige Python 3 et un JDK — absents de toute machine qui ne touche qu'à
l'Electron/JavaScript — `tools/run-java-checks.js` l'intègre à `npm test` en
mode tolérant : elle s'exécute et peut faire échouer `npm test` si
l'outillage est présent, et s'annonce clairement ignorée (succès, pas
silence) sinon. Le rappel « pas plus de confiance qu'un simple contrat
explicite » reste vrai et documenté dans `make-api-stubs.py` : ceci prouve la
cohérence du code, pas sa conformité à Minecraft réel.

---

## Faible

- **F1 — `extractNatives` sans plafond de décompression — corrigé.**
  `zlib.inflateRawSync` prend désormais `{ maxOutputLength: 256 Mo }` :
  au-delà, une erreur explicite est levée plutôt que d'allouer un buffer sans
  limite. 256 Mo est très au-dessus de tout fichier natif légitime
  (quelques Mo au plus), mais borne le pire cas. La protection zip-slip,
  elle, était déjà correcte (`path.basename`) et n'a pas changé. Couvert par
  `tests/native-extract.test.js`, avec une vraie bombe (300 Mo compressés à
  quelques centaines d'octets) construite à la main.
- **F2 — Jeton de session en argument de ligne de commande — non traité,
  volontairement.** `auth_access_token` passe en argument à Java, donc
  visible de tout processus local. C'est le comportement du launcher
  officiel ; `scrub()` ne protège que l'affichage. Documenté comme tel dans
  l'audit d'origine — pas un bug à corriger.
- **F3 — `process.kill(child.pid)` sans garde de réutilisation de PID —
  corrigé.** `launcher.js` renvoie désormais l'objet `ChildProcess` réel
  (`process`), pas seulement son `pid`. `main.js` le conserve tel quel et
  appelle `.kill()` dessus, dans `game-kill` comme dans `before-quit` : Node
  sait déjà si ce processus précis s'est terminé (son gestionnaire interne
  devient nul) et n'envoie alors aucun signal à personne — un pid nu, lui,
  n'est qu'un numéro que le système peut avoir redonné à un autre processus.
- **F4 — `server-ping` fait un scanner de ports.** Toujours vrai et non
  changé — c'est inhérent à la fonctionnalité (interroger un serveur
  Minecraft arbitraire) sur une application de bureau, et l'audit d'origine
  le qualifiait déjà de faible pour cette raison. Ce qui *a été* corrigé :
  **le découpage `address.split(":")` cassait toute adresse IPv6.**
  `core/ServerAddress.js` (nouveau) analyse correctement la forme RFC 3986
  avec crochets (`[::1]:25565`) et la forme nue, et rejette explicitement ce
  qu'il ne sait pas interpréter plutôt que de deviner un hôte comme `"["`.
  Couvert par `tests/server-address.test.js`.
- **F5 — `javaPath` et `gameDir` arbitraires via `cfg-set` — non traité,
  volontairement.** C'est la fonctionnalité voulue (permettre de pointer
  vers un JDK ou un dossier de jeu précis) ; la documenter suffisait, la
  « corriger » reviendrait à supprimer la fonctionnalité.
- **F6 — `findJava` teste `"java"` et `"javaw.exe"` sans chemin — corrigé.**
  `resolveOnPath()` (nouveau) résout ces noms contre le `PATH`, et
  uniquement le `PATH`, avant de les transmettre à `execFile` — jamais un nom
  nu. Sous Windows, `CreateProcess` consulte le répertoire courant avant le
  `PATH` pour un nom sans chemin ; un chemin absolu, lui, n'est jamais
  réinterprété par rapport au répertoire courant, quel que soit l'OS. Un nom
  introuvable sur le `PATH` est simplement omis des candidats, plutôt que
  transmis tel quel. Couvert par `tests/resolve-on-path.test.js`.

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

### Vérification (lot 2)

- `npm test` : **495 assertions**, sortie 0 (440 avant l'audit).
- `tests/relay-guards.test.js` : écrêtage, verrou d'achat, cache d'identité,
  et la tentative d'empoisonnement du journal de connexion.
- `tests/wallet.test.js` : l'invariant d'horloge (dix heures annoncées, deux
  heures versées ; réclamer à nouveau ne rapporte rien) et l'usurpation
  (jeton de Bob + UUID d'Alice dans le corps → c'est Bob qui est servi).
- `npm audit` : 0 vulnérabilité.

### Lot 3 — M5, M8, et les quatre constats faibles actionnables

| # | Correctif |
|---|---|
| **M5** | `screenProfileJvmArgs(list, trustedClasspath)` (nouveau) filtre les arguments JVM **du profil de version**, jusque-là jamais passés par aucun filtre. Règle plus fine que `screenJvmArgs` : seule la valeur que le launcher a lui-même calculée peut suivre `-cp`/`-classpath`, peu importe la position d'un doublon malveillant. Le durcissement (`-Dlog4j2.formatMsgNoLookups=true`…) est déplacé en dernier, pour que sa valeur gagne toujours sur la ligne de commande. |
| **M8** | `gradle-wrapper.jar` n'avait jamais pu être commité — une règle `*.jar` trop large dans `.gitignore` l'excluait comme n'importe quel jar construit. Une fois régénéré et commité, la compilation réelle (jusque-là jamais atteinte) a révélé que `make-api-stubs.py` modélise une API Minecraft moderne alors que le projet cible exclusivement 1.8.9 : 75 erreurs, refermées en dérivant chaque ajout de l'usage déjà écrit dans le dépôt. Un vrai bug source trouvé au passage (`ArmorStatusMod.java`, mauvais paquet pour `ClientPlayerEntity`) et corrigé. `test:java` sort en 0 et entre dans `npm test` via `tools/run-java-checks.js`, qui s'efface proprement (succès, pas silence) sur une machine sans JDK. |
| **F1** | `extractNatives` : plafond de 256 Mo sur la décompression, au-delà une erreur explicite plutôt qu'une allocation sans limite. |
| **F3** | `launcher.js` renvoie l'objet `ChildProcess` réel, plus seulement son pid ; `main.js` l'utilise pour `.kill()` dans `game-kill` et `before-quit`, au lieu d'un `process.kill(pid)` qui pouvait viser un pid réattribué. |
| **F4** | `core/ServerAddress.js` (nouveau) remplace `address.split(":")`, qui cassait toute adresse IPv6 — la forme RFC 3986 avec crochets est maintenant comprise. |
| **F6** | `resolveOnPath()` (nouveau) résout `java`/`javaw.exe` contre le `PATH` avant de les passer à `execFile` ; sous Windows, un nom nu laissait `CreateProcess` consulter le répertoire courant avant le `PATH`. |

### Vérification (lot 3)

- `npm test` : **572 assertions**, sortie 0.
- Quatre nouveaux fichiers de test : `tests/jvm-args.test.js` (section
  étendue), `tests/native-extract.test.js`, `tests/server-address.test.js`,
  `tests/resolve-on-path.test.js` — chacun vérifié positif *et* négatif
  (l'ancien comportement fautif est reproduit puis montré corrigé, pas
  seulement « ça passe »).
- `npm run test:java` : sortie 0, mods et plugin. Vérifié en réintroduisant
  temporairement le bug `ArmorStatusMod.java` pour confirmer que
  `check-mods.py` le retrouve, avant de le corriger à nouveau.

### `npm run dist` — tenté, bloqué par le réseau de cet environnement

Le packaging complet (Electron) n'a pas pu être exécuté ici : le
téléchargement du binaire Electron par `@electron/packager` est interrompu
par le proxy sortant de cet environnement (la même restriction qui empêche
`meta.fabricmc.net` et les serveurs Mojang d'être joints ailleurs dans cette
revue). Ce n'est pas un défaut du code — `tools/build-exe.js` n'a pas été
modifié dans cette session. À faire depuis une machine avec accès réseau
complet.

### Reste ouvert

- **F2 et F5** — non traités, volontairement : compromis documentés,
  identiques au comportement du launcher officiel (F2) ou fonctionnalité
  voulue (F5), pas des bugs. Rien d'autre.

### Deux choses faites hors du dépôt

1. **Le relais est déployé** — fait le 25/08 (version
   `58542689-b6e7-4929-b0dc-15fc39a8085c`), vérifié fermé.
2. **Le schéma `PlayerWallet` a été étendu** dans l'app Base44, avec trois
   champs facultatifs : `playtime_ms`, `last_claim_at`, `redeemed_codes`.
   Ajout purement additif — aucun champ existant modifié ou retiré.

---

## État final — 26/08

Les 20 constats de l'audit d'origine sont traités : 18 corrigés (dont M6,
confirmé par un lancement réel le jour même), 2 documentés comme des
compromis voulus (F2, F5) plutôt que des bugs. Le relais est déployé et
vérifié fermé. `npm test` : 572 assertions, sortie 0 (633 après le portage du
menu en jeu documenté ci-dessous). `npm run test:java` : sortie 0.

Il ne reste rien d'ouvert dans ce rapport. `npm run dist` — tenté pendant la
revue, bloqué par le réseau restreint de cet environnement — a depuis été
exécuté avec succès par l'utilisateur : `EverGreen Client.exe` produit, avec
les fusibles Electron attendus (`RunAsNode`, `--inspect`, `NODE_OPTIONS`
désactivés ; intégrité d'`app.asar` exigée). Empaquetage confirmé, en plus du
lancement en `npm start` avec LegacyFabric qui avait déjà validé M6.

---

## Après l'audit — menu en jeu personnalisé (26/08)

Hors périmètre de l'audit de sécurité lui-même : une demande de fonctionnalité
faite juste après sa clôture. Au lancement, le joueur atterrissait sur le menu
principal vanilla de Minecraft plutôt que sur un menu aux couleurs
d'EverGreen. Le code existait déjà pour la 1.21 (`mods-source-1.21/`,
avant la réorientation du projet sur la 1.8.9) mais n'avait jamais été porté.
Portage complet demandé et fait : `screen/Draw.java`, `screen/
EverGreenScreen.java`, `screen/TitleScreenSwapper.java`, `CosmeticState.java`,
`mods/TitleScreenMod.java`, plus l'enregistrement dans `ModManager.java` et le
retrait de `titlescreen` de `UNAVAILABLE` dans `renderer/app.js`.

Écarts par rapport au code 1.21 d'origine, tous forcés par ce qui n'existe pas
en 1.8.9 :

- **Pas de `ClientTickEvents`** (absent de cette version, voir le commentaire
  de `EverGreenModsEntrypoint.java`) : la bascule d'écran n'est plus enregistrée
  auprès d'un événement Fabric mais appelée depuis `TitleScreenMod.tick()`, un
  `HudMod` ordinaire battant via `HudRenderer.tickHud()` — le même mécanisme
  que tous les autres mods de repères.
- **Pas de `DrawContext` (1.20+)** : `EverGreenScreen` le reconstitue
  localement dans `render()`, exactement comme `HudRenderMixin` le fait déjà
  pour le HUD, plutôt que de le recevoir en paramètre.
- **Coordonnées de souris entières, pas `double`** : le couple `(double,
  double)` pour `mouseClicked` date de la refonte HiDPI de 1.13, postérieure à
  1.8.9.
- **Pas de titre `Text` au constructeur d'écran** : ce concept aussi est
  postérieur à 1.8.9.
- **`record` → classes ordinaires** (`Hotspot`, `Piece`) : `build.gradle`
  compile en `--release 8`, qui n'accepte pas les `record` (Java 16+) quel
  que soit le JDK utilisé pour compiler.
- **Gson legacy** dans `CosmeticState.java` : `new JsonParser().parse(...)` et
  `.entrySet()` plutôt que `parseString()`/`.keySet()`, absents de la version
  2.2.4 embarquée par la 1.8.9 — même forme que `ModManager.loadConfig()`.

Comme pour M6 en son temps, ce portage ne peut pas être vérifié ici : ni
Minecraft ni fenêtre dans cet environnement, et les dépôts LegacyFabric
(`maven.legacyfabric.net`) sont inaccessibles depuis ce bac à sable, donc
`tools/make-api-stubs.py` reste une reconstitution de surface, pas la vraie
API. `python3 tools/check-mods.py` compile proprement contre ces déclarations
(33 mods, 0 erreur), et `tests/ingame-menu.test.js` (sorti de
`tests/deferred/`, adapté aux noms 1.8.9, ajouté à `npm test`) vérifie tout ce
qui est structurellement vérifiable — mais le point réellement incertain est
la signature exacte de `Screen.render()`/`mouseClicked()` telle que Yarn la
mappe pour cette version : si le nom ou la forme réelle diffère de ce qui est
supposé ci-dessus, `@Override` sera rejeté à la vraie compilation Gradle —
un échec bruyant, pas un plantage silencieux en jeu. À confirmer par un vrai
`./gradlew build` (réseau requis) puis un lancement réel, comme M6.

### Suite — premier vrai build, puis diagnostic (26-27/08)

Une session locale (réseau et Gradle réels, indisponibles ici) a fait tourner
`./gradlew build` pour la première fois et trouvé, comme prévu, de vraies
divergences avec les suppositions ci-dessus :

- `SettingsScreen`, pas `OptionsScreen` sous un sous-paquet `.option`
  inexistant.
- `Screen.shouldPauseGame()`, pas `shouldPause()` ; pas de
  `shouldCloseOnEsc()` du tout (méthode retirée du portage, rien à fermer).
- `mouseClicked(int, int, int)` renvoie `void` et est `protected`, pas
  `boolean public`.
- `TextRenderer.getStringWidth(String)`, pas `getWidth(String)`.
- `ClientPlayerEntity` vit dans `net.minecraft.entity.player`, pas
  `client.network` — **contredit et annule le correctif de M8** sur
  `ArmorStatusMod.java`, qui avait le mauvais paquet dans l'autre sens.

Tout corrigé dans le code réel par cette session locale, et repris ici côté
`tools/make-api-stubs.py` pour que la compilation simulée de ce bac à sable
reste alignée sur ce que le vrai compilateur a confirmé (au lieu de mes
propres suppositions initiales) — `Set.of(...)` évité pour `ALWAYS_ON`
(voir plus bas) au passage : introduit en Java 9, rejeté sous `--release 8`
même avec un JDK plus récent pour compiler.

Un second problème, de conception cette fois, a été repéré et corrigé par
cette même session : `TitleScreenMod` ne battait que via
`HudRenderer.tickHud()`, câblé sur `InGameHud.render(F)` — qui ne s'exécute
jamais avant d'avoir rejoint une partie. La bascule ne pouvait donc jamais se
déclencher pendant que l'écran à remplacer, `TitleScreen`, est justement
affiché. `ClientTickMixin` (nouveau, sur `MinecraftClient.tick()`, actif dès
le lancement) corrige ça, sans toucher `TitleScreen` lui-même.

**Toujours pas confirmé fonctionner en jeu** au moment d'écrire ceci : le
menu vanilla s'affichait encore lors du dernier essai réel après ce
correctif. Deux changements faits en réponse :

1. **`titlescreen` rejoint `ALWAYS_ON`** — obligatoire, non désactivable,
   masqué de l'onglet Mods du launcher plutôt qu'affiché comme carte
   verrouillée (`ModManager.java`, `renderer/app.js`). Décision produit
   demandée explicitement : l'identité du launcher ne doit pas dépendre d'un
   réglage qu'on pourrait laisser décoché sans le remarquer. Effet
   secondaire utile : élimine une hypothèse de panne (le mod pas activé).
2. **Diagnostic temporaire dans `TitleScreenSwapper.onTick()`** — un journal
   au tout premier appel (prouve que le mixin/battement est actif), un
   journal à chaque changement d'écran observé (prouve, ou non, que
   `TitleScreen` est bien vu), un détail de l'exception à chaque échec
   (plutôt qu'un seul message générique au bout de trois). Chaque point est
   gardé (une fois, ou sur changement d'état) pour ne pas noyer le journal —
   voir l'en-tête du fichier. À retirer une fois le portage confirmé.

Prochain test réel : regarder `logs/latest.log` (ou la console) pour les
lignes `[diagnostic menu]`. Absence totale → le mixin ne se déclenche pas.
Présent mais `TitleScreen` jamais vu → mauvais nom/moment observé. Vu mais
pas de bascule → exception à lire dans le détail de l'échec, maintenant
journalisé.

---

## Portage des mods restants (27/08)

Demande explicite, hors périmètre de sécurité comme le menu-titre : porter
tous les mods encore marqués indisponibles en 1.8.9, plutôt qu'un sous-
ensemble. Fait, sauf deux fonctionnalités qui n'existent pas dans le jeu
avant la 1.9 — pas des portages incomplets, rien à porter :

- **hitdelay** — le cooldown d'attaque qu'il affiche est une addition de la
  1.9 (Combat Update).
- **bossbar** — la barre de boss générique et multi-instances (`/bossbar`,
  plusieurs couleurs, plusieurs barres à l'écran) est elle aussi de la 1.9.
  Avant, seul le combat du Dragon de l'Ender affichait une barre, codée en
  dur pour ce seul affrontement — pas un système qu'un mod peut lire.

Les deux restent dans `UNAVAILABLE`, avec ce motif documenté au lieu de
« pas encore porté ».

### Ce qui est porté, par niveau de confiance

**Haute — aucun mixin, aucun réseau, seulement des méthodes déjà stables en
1.8.9 :**
- `nametag` (joueurs proches, distance/santé)
- `cosmeticfx` (particules : aura, traînée, empreintes)
- `cosmetickill` (gerbe de particules à l'élimination)
- `cosmeticcrosshair` (ornement de viseur)

**Moyenne — un changement de mécanisme connu, pas une hypothèse :**
- `autotext` — `KeyBindingHelper`/`KeyBinding` (API `fabric-key-binding-
  api-v1`, documentée inutilisable pour cette version dans `build.gradle`)
  remplacés par la lecture directe du clavier LWJGL2
  (`org.lwjgl.input.Keyboard.isKeyDown`), le même mécanisme que
  `FreelookMod`/`ZoomMod`, déjà en service. Contrepartie assumée : huit
  touches fixes du pavé numérique, non rebindables depuis Options — aucun
  module de liaison de touches disponible pour LegacyFabric 1.8.9.

**Basse — nouveaux mixins dont la cible réelle n'a jamais été confrontée à
un vrai build depuis cet environnement :**
- `tooltip` (`ItemStackTooltipMixin`, vise `ItemStack.getTooltip(PlayerEntity,
  boolean)` — la forme la plus ancienne connue de cette méthode, avant
  `TooltipContext`/`TooltipType`, ajoutés en 1.20.5)
- `chat` (`ChatHudMixin`, vise `ChatHud.addMessage(Text)`)
- `tabbadge` (`PlayerListHudMixin`, vise `PlayerListHud.getPlayerName(...)`)
- `cosmeticcape` (`PlayerCapeMixin`, vise `getCapeTexture()` — **pas** une
  reprise du `getSkinTextures()`/`SkinTextures` de la 1.21 : cette
  unification texture+cape+élytre en un seul objet est très probablement
  postérieure à 1.8.9, donc reprendre cette forme telle quelle aurait eu de
  bonnes chances d'être non seulement une mauvaise signature, mais un
  concept absent de cette version — d'où un objectif différent, pas juste
  une correction de nom)

**Nouveau filet de sécurité pour cette catégorie** : chaque injecteur de ces
quatre mixins passe `require = 0` (ajouté à la déclaration `@Inject`/
`@ModifyVariable` dans `tools/make-api-stubs.py`, absent du reste du
projet jusqu'ici). Sans lui, un mixin dont la cible ne correspond à rien de
réel ferait échouer l'application de **tous** les mixins du mod au
chargement — exactement le risque que ce projet évite partout ailleurs, mais
jusqu'ici seulement en évitant les cibles incertaines, jamais rencontré pour
une cible dont on ne peut pas confirmer l'existence du tout. `require = 0`
rend l'échec silencieux pour ce mixin précis : le mod entier continue de se
charger, seule cette fonctionnalité reste inerte.

**`tabbadge` s'appuie en plus sur `EverGreenPresence`**, réécrite pour Java
8 : `java.net.http.HttpClient`/`HttpRequest`/`HttpResponse` (utilisés par la
1.21) sont apparus en Java 11, absents du JDK 8 qu'impose `--release 8`
(voir `build.gradle`) quel que soit le JDK utilisé pour compiler. Remplacés
par `java.net.HttpURLConnection`, disponible depuis toujours. Le canal
réseau maison `EverGreenNetworking` (réception des diffusions du plugin,
API `PayloadTypeRegistry`/`CustomPayload` introduite en 1.20.5) n'est pas
porté : c'était déjà documenté comme une pure optimisation — « si aucune
diffusion n'arrive, le client continue simplement d'interroger l'API
lui-même ». Ce chemin de repli est désormais le seul chemin ; l'économie de
requêtes se perd, la fonction reste entière.

**`titlescreen` et `tabbadge` rejoignent `ALWAYS_ON`** (obligatoires,
masqués du catalogue Mods) — demandé explicitement : ce sont les deux mods
qui font qu'une partie se reconnaît comme EverGreen (menu, repère TAB),
contrairement aux cosmétiques achetés en boutique ou aux mods de confort
(tooltip, chat, nametag, autotext), qui restent des réglages ordinaires.

**Syntaxe Java 14+/16+** (`switch` expressions avec `->`, `instanceof` avec
motif) présente dans plusieurs fichiers 1.21 d'origine, remplacée
systématiquement par des formes Java 8 : `--release 8` les rejette
indépendamment de toute question d'API Minecraft, quel que soit le JDK
utilisé pour compiler.

### Vérification

`python3 tools/check-mods.py` : 82 classes, 0 erreur, contre des
déclarations d'API reconstituées et corrigées en conséquence
(`DynamicTexture`/`getCapeTexture` plutôt que `NativeImage`/
`SkinTextures`, `require()` ajouté sur `@Inject`/`@ModifyVariable`,
`PlayerListHud.getPlayerName`, `ChatHud.addMessage`,
`ItemStack.getTooltip`). `npm test` : 639 assertions, sortie 0.

**Rien de tout cela n'est confirmé en jeu.** Même limite que le menu-titre,
en pire : au moins quatre cibles de mixin sont des suppositions, pas des
corrections de détail sur une structure déjà vérifiée. `require = 0` change
ce que donne une supposition fausse — un mod inerte plutôt qu'un jeu qui ne
démarre pas — mais ne la rend pas juste. À confirmer par un vrai
`./gradlew build` puis un lancement réel, comme pour le menu-titre : les
deux portages attendent la même vérification, sur la même machine.

---

## Second audit — 27/08

Nouvelle revue demandée après le portage des mods, couvrant les trois
couches : launcher, relais Cloudflare, et **Base44 — jamais inspecté
jusqu'ici**, l'audit d'origine s'étant arrêté au relais qui le protège.

### N1 — `apiEndpoint` accepté sans aucun contrôle *(Élevé — corrigé)*

`cfg-set` (`main.js`) filtre chaque clé de configuration, mais `apiEndpoint`
tombait dans le cas générique : *n'importe quelle chaîne de moins de 2000
caractères*, saisie dans un champ de texte des Options.

Ce n'est pas un réglage anodin. Le launcher le recopie dans `config.json`,
que le mod lit **en jeu** pour y envoyer l'UUID du joueur, son pseudo et
l'adresse du serveur sur lequel il se trouve (`EverGreenPresence`). Une
valeur en `http://` expédiait donc cette identité **en clair**, lisible par
quiconque partage le réseau — un Wi-Fi public, une box familiale, un réseau
d'école. Une adresse pointant ailleurs l'expédiait à un tiers. Ni l'un ni
l'autre ne demandait plus que de coller une valeur qu'on a lue quelque part.

C'est le constat le plus concret de cette passe, et il est **né du portage
lui-même** : avant que `tabbadge` ne soit porté, `apiEndpoint` n'était lu
que par le launcher, qui parlait déjà en HTTPS au relais. Le mod Java est ce
qui a transformé un réglage inerte en canal de sortie d'identité.

Corrigé des deux côtés :
- `cfg-set` n'accepte plus que `https://`, avec `http://` toléré sur le seul
  bouclage (`127.0.0.1`, `localhost`, `[::1]`) — l'API locale du launcher y
  écoute en clair, et ce trafic ne quitte pas la machine.
- `EverGreenPresence.start()` refait le contrôle avant de programmer le
  moindre envoi. **Ce second contrôle n'est pas une redondance** :
  `config.json` est un fichier ordinaire, éditable à la main ou par un autre
  programme. Le mod ne peut pas se reposer sur le filtre du launcher.

`tests/api-endpoint.test.js` vérifie les deux côtés, et rejoue l'ancien
comportement pour montrer précisément ce qu'il laissait passer.

### N2 — Base44 : six entités sans règle d'accès explicite *(à traiter hors dépôt)*

**Ce que j'ai constaté**, en lisant les schémas de l'app `CloudNode Manager`
(`6a8c0e2378a8b69db89af254`) :

| Entité | Règle d'accès (`rls`) | Touchée par le relais |
|---|---|---|
| `ApiKey` | admin sur les 4 opérations | non |
| `LauncherVersion` | lecture publique, écriture admin | non |
| `PlayerWallet` | **aucune clé `rls`** | oui |
| `LicenceJoueur` | **aucune clé `rls`** | oui |
| `JournalConnexion` | **aucune clé `rls`** | oui |
| `PlayerCosmetic` | **aucune clé `rls`** | oui |
| `CoinTransaction` | `rls: {}` (vide) | oui |
| `Friendship` | `rls: {}` (vide) | oui |
| `User` | **aucune clé `rls`** | non |

L'asymétrie est ce qui interpelle : `ApiKey` porte une règle complète et
`LauncherVersion` une lecture publique manifestement voulue. Quelqu'un a
donc compris le mécanisme et l'a appliqué — mais les six entités qui portent
le portefeuille, les licences et le journal ne l'ont jamais reçue.

**Ce que je n'ai PAS prouvé, et ne peux pas prouver d'ici.** J'ai interrogé
`LicenceJoueur` par le connecteur applicatif et obtenu l'enregistrement.
Cela ne démontre rien : je suis authentifié comme **propriétaire de l'app**,
donc je passerais aussi bien un contrôle réservé aux admins. Savoir ce qu'un
compte quelconque peut faire demanderait un second compte, non-admin, que je
n'ai pas. `PlayerWallet` répond vide — table réellement vide, ou lecture
refusée : les deux se ressemblent, je ne peux pas trancher.

**Pourquoi cela reste à corriger malgré cette incertitude.** Le raisonnement
ne dépend pas de ce qu'est le défaut de la plateforme : faire reposer la
protection du portefeuille et des licences sur un défaut non vérifié est le
mauvais côté du pari. Si le défaut est permissif, n'importe quel compte peut
se créditer des Ever Coins ou s'octroyer une licence — et **toute la
correction C1 devient contournable**, puisqu'elle ne ferme que la porte du
relais, pas celle de Base44. Si le défaut est restrictif, écrire la règle ne
coûte rien et documente l'intention.

**Précaution avant d'appliquer.** Le relais parle à Base44 avec une clé de
service (`api_key`), qui *devrait* passer outre les RLS — c'est le principe
d'une clé serveur. Je n'ai pas pu le vérifier : aucune entité de cette app
ne combine à la fois une RLS restrictive et un accès par le relais, donc
aucune preuve empirique disponible. **Ne verrouille donc pas les six d'un
coup.** Commence par `PlayerCosmetic` seule : si la clé de service ne passait
pas outre, la boutique cesserait d'afficher les pièces possédées — visible
immédiatement, sans perte de données, et réversible en un clic. Une fois ce
test concluant, applique aux cinq autres.

Ne prends pas `JournalConnexion` comme test : son écriture est
volontairement non bloquante (`waitUntil` + `.catch`), donc un refus
n'apparaîtrait nulle part — le pire cas pour un test.

### N3 — `/v1/presence` reste ouvert *(Faible — accepté, inchangé)*

Les routes de présence n'exigent pas de jeton : le mod en jeu n'a pas celui
du launcher sous la main. Conséquence assumée et déjà documentée dans le
worker — n'importe qui peut s'annoncer sous un UUID valide, ou en supprimer
un par `DELETE`. Le badge dit donc « ce joueur s'est annoncé », jamais « ce
joueur utilise EverGreen », et **rien d'autre ne doit jamais en dépendre**.
Le TTL de 90 s borne les dégâts d'une suppression. Le portage de `tabbadge`
rend ce compromis visible en jeu pour la première fois, sans le changer.

### N4 — JSON construit à la main dans `EverGreenPresence` *(Faible — non corrigé)*

`escape()` ne traite que le guillemet et l'antislash, pas les caractères de
contrôle. Un pseudo est alphanumérique et le relais valide sa forme
(`PRESENCE_NAME_RE`) ; l'adresse de serveur est bornée côté relais. Le pire
cas réaliste est donc un JSON malformé → `bad_json` → annonce perdue, pas
une injection. Robustesse, pas sécurité — laissé tel quel plutôt que
d'ajouter une dépendance JSON pour deux champs.

### Vérifié et sain — ce qui n'a rien donné

Ces points ont été examinés et n'appellent aucune correction. Les consigner
évite de les rouvrir à chaque passe :

- **Aucune clé Base44 dans le client.** `grep` sur tout le dépôt hors
  `tools/license-worker/` : seuls les fixtures de test portent une clé
  factice. Le launcher ne joint jamais Base44 directement — tout passe par
  le relais. L'architecture voulue par C1 tient.
- **Traversée de chemin par `cape.style` : impossible.** `_copyTextures`
  construit `assets/capes/<style>.png`. Tous les `style` viennent de la
  constante `STYLES` du catalogue livré (32 mots alphanumériques) ; un
  identifiant absent du catalogue est ignoré avant d'atteindre le chemin.
- **`CapeTexture` et les bombes de décompression.** `ImageIO.read` sur
  `active.png`, sans plafond — mais ce fichier est une copie d'un asset
  livré avec le launcher, pas un fichier réseau. Différence de confiance
  nette avec F1 (natives téléchargées chez Mojang), qui justifiait le
  plafond. Accepté.
- **CORS `*` sur le relais.** Sans danger tant que l'autorisation passe par
  l'en-tête `Authorization` et jamais par un cookie : le navigateur n'ajoute
  pas l'en-tête tout seul. L'invariant est déjà écrit en commentaire dans le
  worker, à conserver.
- **Écrêtage avant authentification.** `rateLimited()` s'exécute avant
  `identify()`, donc une rafale ne déclenche pas d'appels chez Mojang.
- **Forme des réponses de présence.** `/v1/check` renvoie
  `{ count, users }` ; `EverGreenPresence` lit bien `users`. Vérifié parce
  qu'un décalage ici aurait rendu `tabbadge` inerte **sans aucun message**.

---

## Contrôle d'accès — refonte (27/08)

Demande : personne ne doit pouvoir utiliser le launcher sans licence, les
tentatives doivent être visibles côté Base44, et les licences restent
accordées à la main.

### Le trou qui vidait l'objectif de sa substance

**Le mode hors-ligne ne vérifiait aucune licence.** `main.js` ne lançait le
contrôle que dans la branche `mode === "msa"` ; la branche `else` fabriquait
une session `legacy` sans rien vérifier. Basculer le réglage dans les Options
suffisait donc à jouer sans licence — le contrôle entier était contournable
par un menu déroulant.

Pire : le barrage de licence que j'avais ajouté quelques heures plus tôt
offrait un bouton **« Passer en hors-ligne »**, soit le contournement en un
clic, proposé exactement à la personne qu'on venait de bloquer. Erreur de ma
part, retirée.

**Fermé** : le hors-ligne exige désormais d'avoir prouvé, *dans la session
courante du launcher*, une licence portant `admin: true`. Le drapeau vit en
mémoire (`adminVerifie`) et jamais dans `config.json` — un fichier se
modifie, l'état d'un processus non — et retombe à faux à chaque démarrage.

**Limite à ne pas se cacher** : aucun contrôle côté client n'arrête quelqu'un
qui modifie le launcher lui-même. Ceci ferme le contournement à portée de
réglage, pas celui à portée d'éditeur de texte. **Le seul contrôle qui tienne
vraiment est côté serveur Minecraft** (liste blanche / plugin), pas ici.

### Séparation demande / licence

L'inscription automatique écrite plus tôt dans `LicenceJoueur` a été
**retirée** : y créer une ligne, même `actif: false`, se lit comme « une
licence a été créée ». Nouvelle entité **`DemandeAcces`** à la place —
`LicenceJoueur` ne contient plus que ce qu'un administrateur a accordé
lui-même, et le relais n'y écrit jamais (vérifié : une seule référence,
en lecture).

`DemandeAcces` est le registre de **tout** compte ayant tenté une connexion,
licencié ou non. Écrire aussi pour les licenciés n'est pas un détail : sans
cela, un compte déjà licencié n'aurait aucune ligne où poser un
bannissement. Champs : uuid, pseudo, première et dernière tentative,
compteur, `banni`, `motif_ban`.

Créée avec une **RLS admin sur les quatre opérations** dès le départ —
contrairement aux six entités du constat N2. C'est aussi le test empirique
qui manquait à N2 : si le relais continue d'y écrire une fois déployé, la
clé de service passe bien outre les RLS, et les six autres peuvent être
verrouillées sans risque.

### Bannissement

`banni` est lu **avant** la licence. L'ordre inverse laisserait un banni
jouer jusqu'à ce qu'on pense aussi à lui retirer sa licence. Un ban ne
touche pas la licence : les deux états restent séparés, donc lever le ban
rend l'accès sans rien avoir à réaccorder.

Si le registre est injoignable, on **ne bloque pas** dessus : un bannissement
raté laisse passer un indésirable, alors que refuser tout le monde parce que
cette lecture échoue coupe le launcher à l'ensemble des joueurs. Le second
coût est le plus grand, et la licence reste vérifiée juste après.

### Statuts renvoyés

`pending`, `expired`, `banned`, `active` — plutôt qu'un « non »
indifférencié. Chacun appelle une action différente du joueur, donc un
message différent : patienter, demander un renouvellement, contester.

### Réserve — une voie jamais exercée en réel

Le compteur de tentatives passe par `base44Patch` (qui envoie un **PUT**),
signalé dans le worker comme **jamais exercé contre le vrai backend**. Si
Base44 attend autre chose, la mise à jour échouera silencieusement — elle est
non bloquante. Dégradation prévisible et bénigne : le joueur apparaît quand
même au registre (le `POST` de création, lui, est éprouvé), mais avec un
compteur figé à 1 et une « dernière tentative » qui ne bouge plus. À vérifier
au premier déploiement, en relançant deux fois avec un compte non licencié.

### Ce qui existait déjà

L'historique des tentatives demandé existe depuis le début :
`JournalConnexion` enregistre chaque vérification avec `autorise`/`refuse`,
l'horodatage et la licence au moment. Rien à ajouter.

`npm test` : 810 assertions, sortie 0.

---

## Troisième audit — sécurité ET protocoles (27/08)

Passe menée par flux plutôt que fichier par fichier : pour chaque canal, qui
prouve quoi, à qui, et ce qui arrive si l'un des deux ment.

### Les sept canaux, et ce que chacun garantit

| # | Canal | Preuve d'identité | Verdict |
|---|---|---|---|
| 1 | Launcher → Microsoft (device code) | — (client public) | Sain |
| 2 | Launcher → Xbox Live → Mojang | Jeton de la chaîne | Sain |
| 3 | Launcher → relais | Jeton Minecraft (Bearer) | Sain |
| 4 | Relais → Base44 | Clé de service | Sain, jamais côté client |
| 5 | Serveur MC → relais | Clé de serveur partagée | **Nouveau**, sain |
| 6 | Plugin → mod (canal Minecraft) | — | Sain mais **inerte** (N5) |
| 7 | Launcher → CDN Mojang/Fabric | — (HTTPS + liste blanche) | Résiduel documenté (N6) |

**Canal 1-2.** Le flux *device code* n'emploie ni PKCE ni `state`, et c'est
correct : sans redirection, il n'y a ni code à intercepter ni requête à
forger. Aucun `client_secret` — normal pour un client public, où il ne
serait de toute façon pas secret. Tous les points d'aboutissement sont en
`https://`. Le seul `http://` du fichier, `RelyingParty:
"http://auth.xboxlive.com"`, est un **identifiant protocolaire Xbox**, pas
une URL appelée : il doit rester tel quel.

**Canal 3.** `identify()` borne le jeton à 4096 octets avant de le hacher
(sinon un jeton géant coûte du calcul gratuitement), le valide réellement
auprès de Mojang, et ne met en cache que sous l'empreinte SHA-256 — jamais
le jeton en clair. Échoue en fermé à chaque branche. Le cache d'identité
dure 300 s : **un jeton révoqué reste donc accepté jusqu'à cinq minutes**.
Compromis raisonnable, mais à connaître si un compte doit être coupé
immédiatement.

**Canal 5 (nouveau).** Voir la section précédente. Le point qui compte :
son authentification est *délibérément différente* de celle du canal 3. Un
jeton prouve **qui** appelle ; la clé de serveur prouve le droit de demander
**pour autrui**. Les confondre laisserait n'importe quel joueur interroger
l'état de licence de tous les autres.

### N5 — Le plugin diffuse dans le vide *(fonctionnel, pas sécurité)*

Le plugin émet la liste des porteurs de badge sur `evergreen:presence`
toutes les quinze secondes. **Aucun mod 1.8.9 n'écoute ce canal** :
`EverGreenNetworking` n'a pas été porté (documenté), et rien ne l'a
remplacé.

Conséquence : la raison d'être historique du plugin — épargner à chaque
client d'interroger l'API — ne produit rien aujourd'hui. Tous les clients
sondent le relais directement, exactement comme si le plugin était absent.
Sur un serveur chargé, c'est la différence entre trois requêtes par minute
et trois par minute **par joueur**.

Le plugin n'est pas inutile pour autant : `LicenceGuard`, ajouté dans cette
passe, est désormais sa fonction réelle. Mais la diffusion, elle, tourne
pour personne. À trancher : porter la réception côté mod, ou retirer la
diffusion.

### N6 — Bibliothèques sans empreinte *(résiduel, documenté)*

`ensureFile()` vérifie le SHA-1 quand le manifeste le fournit et supprime le
fichier en cas d'écart. Mais `ensureFile(entry.url, localFile, entry.sha1 ||
null)` : **quand une entrée n'a pas de `sha1`, le fichier est téléchargé
sans vérification de contenu** — cas des bibliothèques Fabric, dont les
métadonnées Maven n'en fournissent pas toujours.

Ce qui reste : `assertHost()` impose `https:` et une liste blanche de
domaines. La protection est donc *de transport*, pas *de contenu*. Si
`maven.fabricmc.net` ou `maven.legacyfabric.net` servait un jar malveillant,
le launcher l'exécuterait.

Non corrigé : figer les empreintes serait à refaire à chaque publication
Fabric, et HTTPS + liste blanche est le niveau que tout launcher Minecraft
atteint. Nommé ici pour ne pas le redécouvrir.

### Vérifié sain — les impasses de cette passe

- **Aucun mécanisme de mise à jour n'existe.** L'entité `LauncherVersion`
  (avec `file_url`, `checksum`, `is_mandatory`) laisse croire le contraire :
  rien dans le launcher ne la consomme. Donc **aucune surface d'exécution de
  code distant** de ce côté. Si elle est câblée un jour, `checksum` devra
  être réellement vérifié — c'est le seul champ qui empêcherait un
  `file_url` détourné de devenir une prise de contrôle.
- **Le plugin n'ouvre aucun canal entrant.** Uniquement
  `registerOutgoingPluginChannel` : un client ne peut rien lui injecter.
- **Durcissement Electron complet.** `contextIsolation: true`,
  `nodeIntegration: false`, `will-navigate` et `window.open` bloqués,
  `will-attach-webview` refusé. `sandbox: false` est le seul assouplissement,
  requis par le preload, et documenté.
- **CSP stricte et identique des deux côtés.** `default-src 'none'`, ni
  `unsafe-inline` ni `unsafe-eval`, et surtout **`connect-src 'none'`** :
  l'interface ne peut émettre aucune requête réseau, tout passe par IPC.
- **API locale bornée.** Corps plafonné à 4 Ko, écoute sur 127.0.0.1 seul,
  et n'expose que la présence — ni portefeuille, ni licence.
- **Écrêtage avant authentification** dans le relais : une rafale ne
  déclenche pas d'appels chez Mojang.

### Ce qui protège vraiment, par ordre de solidité

À garder en tête, parce que l'ordre est contre-intuitif :

1. **Le contrôle serveur** (`LicenceGuard`) — se contourne en compromettant
   le serveur ou le relais. Réellement difficile.
2. **Le relais** — se contourne en volant la clé de service ou de serveur.
   Difficile.
3. **Le contrôle launcher** — se contourne en éditant `app.asar`. Le build
   n'étant **pas signé**, la protection d'intégrité que le fusible
   `EnableEmbeddedAsarIntegrityValidation` promet ne s'applique quasiment
   pas sur Windows. Facile.
4. **Ne pas utiliser le launcher du tout** — gratuit, et c'est bien pourquoi
   le point 1 était indispensable.

`npm test` : 833 assertions, sortie 0. `npm audit` : 0 vulnérabilité.

---

## Durcissement anti-« crack » (27/08)

Demande : rendre le contournement de licence beaucoup plus difficile, face à
des joueurs qui chercheront un « EverGreen crack ».

### Ce qui a été écarté, et pourquoi

**L'obfuscation du launcher.** Elle aurait été du théâtre. Un crack n'a même
pas besoin de modifier le launcher : il suffit de lancer Minecraft
autrement. Obscurcir le JavaScript se défait en minutes, et rend le
débogage plus difficile pour nous en permanence. Le coût est réel, le gain
imaginaire.

**Les auto-vérifications d'intégrité côté client.** Un client modifié
modifie aussi la vérification. On ne se contrôle pas soi-même.

Le seul contrôle qu'un crack ne peut pas emporter est celui que le joueur
ne détient pas — celui du serveur. C'est donc là que cette passe a porté.

### D1 — Le contrôle refuse de tourner en `online-mode: false`

Le trou le plus simple qui existait, et il ne demandait **aucune
modification de quoi que ce soit**.

Tout le contrôle repose sur l'UUID. Or en `online-mode: false`, Minecraft ne
reçoit pas l'UUID de Mojang : il le **dérive du pseudo**. Se connecter sous
le pseudo d'un joueur licencié suffisait donc à hériter de son accès — en
tapant un nom, sans rien casser.

Le plugin détecte désormais ce mode et **refuse d'activer le contrôle**, en
le disant au niveau `severe` avec la marche à suivre. Ne pas activer vaut
mieux que faire croire actif : un garde qu'on franchit en changeant de
pseudo est pire qu'un garde absent, parce qu'on cesse de surveiller.

Le test vérifie que la branche précède la construction du garde et
qu'elle appartient à la même chaîne `else if` — un contrôle placé après, ou
dans un bloc indépendant, laisserait le garde s'enregistrer quand même.

### D2 — Revue périodique des joueurs connectés

Le contrôle d'entrée ne disait rien de la suite. Bannir un joueur en pleine
partie ne produisait rien tant qu'il ne se déconnectait pas — et quelqu'un
qui vient d'être banni a toutes les raisons de rester connecté.

Une tâche périodique (calée sur la durée du cache) réexamine les connectés
et expulse ceux qui n'ont plus le droit d'être là.

Deux points de conception qui font toute la différence :

- **`revoir()` ne lit jamais le cache.** Passer par lui resservirait le
  verdict qui a laissé le joueur entrer, et le bannissement resterait sans
  effet jusqu'à expiration — la revue tournerait pour rien. Vérifié par un
  test, lui-même vérifié en réintroduisant la faute.
- **Une panne n'expulse personne.** `revoir()` renvoie `null` — « je ne sais
  pas » — distinct d'un refus, et l'appelant n'en fait rien. Sans cette
  nuance, une coupure du relais déclencherait une vague d'expulsions de
  joueurs parfaitement en règle.

L'expulsion elle-même repasse par le fil principal : toucher à l'état d'un
joueur depuis un fil secondaire est précisément ce qui corrompt un serveur
au lieu de l'aider.

### Où en est réellement la difficulté de contourner

| Voie | Coût pour l'attaquant | État |
|---|---|---|
| Se connecter sous le pseudo d'un licencié | Nul | **Fermé** (D1) |
| Rester connecté après un ban | Nul | **Fermé** (D2) |
| Basculer le launcher en hors-ligne | Nul | Fermé (passe précédente) |
| Éditer `config.json` | Faible | Fermé (contrôle en mémoire) |
| Patcher `app.asar` | Faible — build **non signé** | Ouvert, sans effet sur le serveur |
| Utiliser un autre launcher | Nul | Ouvert, sans effet sur le serveur |
| Voler la clé de serveur ou de service | Élevé | Ouvert |
| Écrire dans Base44 directement | **Inconnu — voir N2** | **À traiter** |

Les deux voies « ouvertes sans effet sur le serveur » le sont par
construction : elles donnent un launcher modifié, pas un accès. C'est
exactement ce que le contrôle serveur devait produire.

**Le maillon qui reste le plus faible n'est aucune de ces voies : c'est
N2.** Si un compte quelconque peut écrire dans `LicenceJoueur` par l'API de
Base44, il s'accorde une licence et tout ce qui précède tombe — le serveur
la lira comme authentique. Aucun durcissement côté launcher, plugin ou
relais ne compense cela.

`npm test` : 856 assertions, sortie 0. 43 mods et 7 mixins compilent.

---

## Quatrième audit — sécurité, stabilité, infrastructure (27/08)

Demande : « rien ne passe à travers notre sécurité ou notre œil », et « que
tout fonctionne ». Trois axes, donc, et le troisième — l'infrastructure —
n'avait jamais été regardé sérieusement. C'est là que se trouvaient les deux
constats les plus graves de la journée.

### N2 — la question ouverte depuis trois audits est tranchée

Les trois audits précédents la posaient sans pouvoir y répondre : un compte
Base44 quelconque peut-il lire et écrire les entités du launcher ? Elle
restait marquée « présumé, non vérifié », ce qui est une façon polie de dire
qu'on ne savait pas.

Elle est vérifiée. Le protocole, parce qu'il vaut la peine d'être répété :

Le compte `askyrdcom@gmail.com` a le rôle `user`, pas `admin` — l'admin est
`askyrdcommu6359@gmail.com`. Deux chemins d'accès existent donc côté outils :
l'API du constructeur, qui répond avec les droits du propriétaire, et l'API
applicative, qui répond « as the authenticated app user, with row-level
security enforced ». Les faire diverger, c'est mesurer la RLS.

| Entité | RLS | API constructeur | API applicative (rôle `user`) |
|---|---|---|---|
| `ApiKey` | admin seul | 1 ligne | **0 ligne** |
| `LicenceJoueur` | *aucune* | 1 ligne | **1 ligne** |

La RLS est donc bien appliquée — `ApiKey` le prouve — et `LicenceJoueur`
était bel et bien lisible par n'importe quel compte applicatif. Le constat
n'est plus une hypothèse.

Confirmation par un second test, en avant/après cette fois : `JournalConnexion`
rendait 4 lignes à un compte `user`. Après pose de la règle, la même requête
en rend 0. La règle mord, et ce qu'elle bloquait était bien accessible.

L'écriture n'a pas pu être testée — la sonde a été refusée par la politique
d'outillage. Le constat honnête est donc : **lecture ouverte, prouvée ;
écriture ouverte, très probable** (c'est le même bloc `rls` absent qui régit
les quatre opérations) mais non démontrée.

**Cinq entités fermées** en admin seul : `JournalConnexion`, `PlayerCosmetic`,
`PlayerWallet`, `CoinTransaction`, `Friendship`. Aucun joueur n'accède jamais
à Base44 directement — tout passe par le relais avec la clé de service — donc
admin seul est exactement la bonne règle.

**`LicenceJoueur` est volontairement laissée ouverte pour l'instant.** Ce
n'est pas un oubli, c'est le seul point de l'audit où j'ai refusé de prendre
le risque tout seul, et il faut dire pourquoi.

Le maillon non vérifié est celui-ci : *la clé de service du relais
contourne-t-elle la RLS ?* C'est la conception normale de Base44, et rien
n'indique le contraire — mais rien ne le prouve non plus, et je n'ai aucun
moyen de le tester d'ici (la clé n'est pas dans le dépôt, et c'est bien).

Or la vérification de licence **échoue en fermé**. Si la clé de service ne
contournait pas la RLS, verrouiller `LicenceJoueur` ne dégraderait pas le
service : il mettrait **tout le monde dehors, immédiatement**, toi compris.
Les cinq entités déjà fermées, elles, échouent proprement : les cosmétiques,
le portefeuille ou les amis cesseraient de fonctionner, le launcher
continuerait de lancer le jeu.

D'où la mise en scène : les cinq inoffensives d'abord, et `JournalConnexion`
comme canari. Le relais y écrit une ligne à **chaque** vérification de
licence, et cette écriture est délibérément non bloquante — un échec est
capté et journalisé, sans jamais faire échouer la vérification.

**Ce que tu as à faire, et c'est tout :** lance le launcher une fois, puis
dis-le-moi. Si une nouvelle ligne apparaît dans `JournalConnexion`, la clé de
service contourne la RLS, et je ferme `LicenceJoueur` dans la foulée. Si
aucune ligne n'apparaît, je lève les cinq règles et on prend un autre chemin.
Dans les deux cas rien n'est cassé entre-temps.

### N3 — le coût en opérations KV, ou la panne qui n'arrive qu'en cas de succès

Le constat le plus sérieux de l'audit, et celui qu'aucun test fonctionnel ne
pouvait révéler : la fonction de présence était correcte, elle rendait
toujours la bonne réponse — et elle épuisait le quota Cloudflare KV du plan
gratuit d'autant plus vite que le serveur avait du monde.

**Lectures — le coût croissait au carré du nombre de joueurs.** Chaque client
demande la présence de *tous* les joueurs du serveur, et KV n'a pas de lecture
groupée : une lecture par UUID. Avec P joueurs, ce sont P clients qui
demandent P UUID, toutes les 20 secondes.

```
P = 10   ->    18 000 lectures/h   quota (100 000/j) atteint en  5 h 30
P = 20   ->    72 000 lectures/h   quota atteint en                1 h 24
P = 50   ->   450 000 lectures/h   quota atteint en                  13 min
```

Un serveur qui marche bien tombait donc en une après-midi, et la cause
n'aurait ressemblé à rien de connu : tout le code est juste.

Correction : un cache de 30 s dans l'isolat du Worker. Les P clients demandent
les *mêmes* P UUID quasi simultanément ; une lecture par UUID et par fenêtre
les sert tous. Le coût redevient linéaire — **20 fois moins à 20 joueurs,
mesuré, pas estimé** (`tests/presence-quota.test.js`). L'annonce et le départ
invalident l'entrée, donc une arrivée comme un départ restent immédiatement
visibles.

Le cache vit dans un isolat que Cloudflare recycle sans prévenir. Les deux
protections doivent donc suffire **séparément**, sinon on n'en a qu'une en
croyant en avoir deux : le rafraîchissement du mod passe aussi de 20 s à 60 s.

**Écritures — deux annonceurs, et un compteur plus cher que ce qu'il gardait.**
Le launcher et le mod annonçaient chacun toutes les 45 s. Chaque annonce
coûtait deux écritures : l'entrée de présence, plus une écriture du compteur
de débit. Soit 160 écritures par joueur-heure, pour un quota d'environ mille
par jour — **six heures de jeu à un seul joueur** suffisaient à l'épuiser.

Le compteur de débit était le point absurde : sur la route au volume
structurellement le plus élevé, le garde coûtait exactement aussi cher que ce
qu'il gardait. `/v1/presence`, `/v1/check` et `/v1/health` ne touchent ni
Base44 ni Mojang — les abuser ne coûte que du temps processeur, déjà facturé
par Cloudflare. Elles passent à un compteur en mémoire d'isolat : imparfait
(il repart à zéro au recyclage), mais il écrête la rafale et n'écrit rien.

Cadence portée à 150 s pour un TTL de 330 s : **48 écritures par joueur-heure**
au lieu de 160, et deux annonces perdues tolérées avant l'oubli au lieu d'une
seule. Une requête perdue ne fait plus clignoter le joueur.

### N4 — le champ `server` était faux, sans conséquence, ce qui est le problème

Le launcher annonce `server: ""` (il ignore à quel serveur le joueur finira
par se connecter) ; le mod annonce le vrai. Les deux écrivent la même clé
pendant toute la partie : le dernier écrivain gagnait, et le champ valait ce
que valait l'ordonnancement.

Ce champ n'est lu nulle part aujourd'hui. La conséquence est donc nulle — et
c'est précisément pourquoi il fallait le corriger maintenant : le jour où
quelque chose s'en servira, la panne sera muette et personne ne pensera à
regarder là.

Une annonce sans serveur ne dit plus « aucun serveur », elle ne dit rien : la
valeur connue est conservée. Le départ explicite et l'expiration restent les
seules façons d'effacer.

### N5 — stabilité : le launcher pouvait s'évaporer sans laisser de trace

`main.js` n'installait aucun gestionnaire `unhandledRejection`. Depuis Node 15,
une promesse rejetée que personne ne rattrape **termine le processus**. Du
point de vue du joueur : la fenêtre disparaît, d'un coup, sans message, au
milieu de ce qu'il faisait. Et il ne reste rien à nous envoyer.

Chaque tâche de fond a bien son propre `catch` — vérifié une par une :
`ApiManager._announce`, `SaveManager.save`, `LocalApi.start`. Le filet ne les
remplace pas ; il couvre le chemin qu'on aura oublié, ou celui qu'une future
modification découvrira.

Les deux cas sont traités différemment, et c'est le fond du sujet :

- un **rejet** non rattrapé laisse le processus parfaitement sain. Rien ne
  justifie de tuer le launcher : on note, on continue ;
- une **exception** non rattrapée interrompt une pile au milieu de son
  travail. On note, on enregistre la progression, et on sort — continuer
  risquerait d'écrire des données à moitié modifiées.

Le journal (`erreurs.log`) est borné : une erreur qui se répète en boucle
remplirait sinon le disque du joueur en une nuit. Et l'écriture est protégée —
une exception dans le gestionnaire d'exceptions ne laisse aucune issue.

### Vérifications qui n'ont rien donné

Dites, parce qu'un audit qui ne liste que ses trouvailles ne dit pas où il a
regardé :

- **Câblage IPC** : 40 canaux exposés, 40 traités. Aucun orphelin des deux côtés.
- **Câblage DOM** : 107 identifiants référencés par `app.js`, tous présents
  dans `index.html`.
- **Tâches de fond** : chacune a son `catch`, et `SaveManager` écrit de façon
  atomique.
- **`LauncherVersion`** : l'entité porte `file_url` et `checksum`, mais rien ne
  la consomme. Aucune surface d'exécution de code distant aujourd'hui — à
  regarder de près le jour où la mise à jour automatique sera branchée.
- **Codes promotionnels** : aucun code en clair dans le dépôt (empreintes
  SHA-256 seulement).

### Deux points qui te reviennent

1. **Ton compte quotidien n'est pas admin.** `askyrdcom@gmail.com` a le rôle
   `user` ; l'admin est `askyrdcommu6359@gmail.com`. Comme `DemandeAcces` est
   réservée aux admins, **tu ne vois pas la liste d'attente** — celle que tu
   as demandée — depuis ton compte habituel. Même chose maintenant pour les
   cinq entités fermées. Soit tu passes par le compte admin, soit tu montes
   `askyrdcom@gmail.com` en `admin` dans le tableau de bord Base44.

2. **Ta ligne `LicenceJoueur` n'a pas `admin: true`.** Le champ a été ajouté
   après sa création, donc elle vaut `false` par défaut. Sans lui, le mode
   hors-ligne du launcher te refusera — c'est le seul mode qui contourne le
   contrôle de licence, et il est réservé aux comptes qui portent ce drapeau.

### Ce que l'audit n'a pas pu couvrir

- **L'écriture** sur les entités Base44 non protégées : sonde refusée par la
  politique d'outillage. Lecture prouvée, écriture supposée.
- **La clé de service face à la RLS** : non testable d'ici. C'est l'objet du
  canari décrit plus haut.
- **`base44Patch` (PUT)** : toujours jamais exercé contre le vrai Base44. Un
  échec y figerait silencieusement le compteur de tentatives de `DemandeAcces`
  à 1. Le premier lancement le dira aussi.
- **Le fichier de l'app Base44** : lecture réservée au plan Builder. L'audit a
  porté sur les schémas et les données, pas sur le code de l'app.

`npm test` : 912 assertions et deux fichiers neufs
(`tests/presence-quota.test.js`, `tests/process-guard.test.js`), sortie 0.
43 mods et 7 mixins compilent.

---

## Le menu EverGreen, repris de A à Z (27/08)

Demande : reprendre le menu en jeu, les fichiers, le routage, « pour être
sûr », et que tous les mods marchent.

Verdict, tout de suite : **le code du menu est juste, entièrement vérifié.
Ce qui ne va pas, c'est l'artefact livré.**

### La vérité terrain, enfin

Les fichiers du menu portaient tous la même mise en garde : « aucune de ces
hypothèses n'est vérifiable depuis cet environnement ». C'était vrai — le
proxy réseau refuse `maven.legacyfabric.net` (403 au CONNECT), donc pas de
mappings Yarn à télécharger.

Sauf qu'une source de vérité dormait dans le dépôt : `assets/mods/
evergreen-mods-1.0.0.jar` est de la **sortie Loom réelle**, construite contre
les vrais mappings. Son refmap et le bytecode de ses classes donnent la
correspondance exacte entre les noms Yarn du code source et l'intermediary.

Le refmap, d'abord — les trois mixins qui peuvent faire planter le jeu
(`require = 1`, donc échec = Minecraft ne démarre pas) :

| Cible source | Intermediary résolu |
|---|---|
| `MinecraftClient.tick()V` | `class_1600.method_2954()V` |
| `GameRenderer.getFov` | `class_524.method_1327(FZ)F` |
| `InGameHud.render(F)V` | `class_371.method_9420(F)V` |

Les trois résolvent. Aucun risque de plantage au démarrage de ce côté.

Le bytecode ensuite, pour le menu lui-même. Je redoutais surtout
`setScreen` : la 1.8.9 aurait pu utiliser `openScreen`, comme les versions
1.16–1.18. Réponse par désassemblage de `TitleScreenSwapper.class` :

| Appel dans le code | Intermediary réel |
|---|---|
| `MinecraftClient.getInstance()` | `class_1600.method_2965()` |
| `client.currentScreen` | `class_1600.field_3816` |
| `TitleScreen` | `class_624` |
| `client.setScreen(Screen)` | `class_1600.method_2928` |

`setScreen` est bien le nom LegacyFabric. Ma crainte était infondée.

Et `EverGreenScreen` : la classe étend `class_388` (Screen), et ses trois
surcharges ont toutes résolu — `shouldPauseGame()` → `method_1037()`,
`render(int,int,float)` → `method_1025(IIF)`, `mouseClicked(int,int,int)` →
`method_1026(III)`. Une `@Override` sur une méthode inexistante ne compile
pas : leur présence dans le jar les prouve réelles.

Le routage des boutons, enfin, lu dans les classes internes :

| Bouton | Écran ouvert |
|---|---|
| Solo | `class_376(Screen)` — SelectWorldScreen |
| Multijoueur | `class_391(Screen)` — MultiplayerScreen |
| Options | `class_383(Screen, GameOptions)` — SettingsScreen |
| Quitter | `class_1600.method_2949()` |

Tout est branché sur les vrais écrans du jeu. **Le menu est correct de bout
en bout.**

### La vraie cause : le jar livré est en retard de quatre commits

Le jar embarqué a été construit au commit `ef97246` (26/08). Quatre commits
ont modifié `mods-source/` depuis. **Seize classes de la source en sont
absentes :**

```
CapeTexture              mods/AutoTextMod          mods/CosmeticKillEffectMod
EverGreenPresence        mods/BossBarMod           mods/CosmeticParticlesMod
mixin/ChatHudMixin       mods/ChatMod              mods/ItemTooltipMod
mixin/ItemStackTooltip…  mods/CosmeticCapeMod      mods/NametagMod
mixin/PlayerCapeMixin    mods/CosmeticCrosshair…   mods/TabBadgeMod
mixin/PlayerListHudMixin
```

Deux conséquences qui expliquent tout :

1. **`EverGreenPresence` n'est pas livré.** Tout le système de présence et de
   badge en jeu — celui dont je viens de retravailler les cadences pour le
   quota Cloudflare — ne tourne pas. Le réglage était juste, le code n'était
   pas là.

2. **`TabBadgeMod` n'est pas livré**, alors que le launcher le force en
   « toujours actif » et le retire de la liste pour que le joueur ne puisse
   pas l'éteindre. Forcé *et* inexistant : la pire combinaison, parce qu'il
   ne reste aucune prise pour s'en apercevoir.

Et la raison pour laquelle le menu ne s'affichait pas : `titlescreen` n'est
passé en « toujours actif » qu'au commit `b85ba1e`, **après** la construction
du jar. Dans l'artefact livré, il dépendait encore de la configuration.

Rien ne signalait quoi que ce soit. Le launcher trouvait un fichier au bon
nom, l'installait, Minecraft le chargeait, les mods présents marchaient. Les
absents n'existaient simplement pas — sans erreur, sans avertissement, et
sans aucune différence observable entre « le mod manque dans le jar » et
« le mod ne marche pas ». On pouvait relire la source aussi longtemps qu'on
voulait sans trouver la cause, puisqu'elle n'y était pas.

### Le correctif : `tests/mods-jar.test.js`

Reconstruire le jar demande Gradle avec Loom, donc le réseau vers
LegacyFabric, Fabric et Mojang — impossible d'ici. Mais on peut rendre le
problème impossible à rater, et c'est le vrai correctif : la cause racine
n'est pas ce jar-ci, c'est que *rien n'empêchait un jar périmé de partir*.

Le test compare et refuse :

- chaque classe de la source doit être dans le jar ;
- chaque mixin déclaré doit être livré ;
- chaque mod forcé en « toujours actif » côté launcher doit exister comme
  classe **et** être présent dans le jar ;
- le nom du jar doit porter la version de `gradle.properties` ;
- chaque cible de mixin doit être **résolue dans le refmap**.

Ce dernier point mérite un mot, parce qu'il rattrape la panne la plus
sournoise du projet. Quatre mixins portent `require = 0` — leur cible n'a
pas pu être confirmée contre les vrais mappings. C'est le bon choix :
`require = 1` ferait planter Minecraft au démarrage, bien pire qu'une
fonction absente. Mais si le nom visé est faux, Loom ne résout rien,
l'injection ne s'applique à rien, et le jeu se lance normalement — chat sans
couleurs, TAB sans badge, capes invisibles, et pas une ligne dans le journal.
On chercherait le bug dans le mod, où il n'est pas.

Le refmap tranche : une cible résolue y figure, une cible fausse non. La
vérification devient automatique et tombe au bon moment — à la construction,
avant que le jar parte.

### Le reste des mods : cohérent

- 43 mods Java, 43 enregistrements dans `ModManager.registerAll()`, aucun
  orphelin dans un sens ni dans l'autre.
- 44 entrées côté launcher, soit les 43 plus `hitdelay`, correctement classé
  indisponible (le cooldown d'attaque est une addition de la 1.9 ; en 1.8.9
  il n'existe aucune valeur à afficher).
- **Aucune réflexion par nom de chaîne** dans tout `mods-source/`. C'était le
  risque le plus grave — les littéraux ne sont pas remappés, donc une
  réflexion sur un nom Yarn marche en développement et échoue sans bruit en
  production. Il n'y en a pas une seule.

### Ce que tu as à faire

`npm test` est maintenant **rouge**, et c'est voulu : le dépôt est
réellement dans cet état. Pour le remettre au vert :

```
cd mods-source && ./gradlew build
cp build/libs/evergreen-mods-1.0.0.jar ../assets/mods/
```

Cette construction a besoin du réseau vers `maven.legacyfabric.net`,
`maven.fabricmc.net` et Mojang — elle doit donc tourner chez toi.

Relance `npm test` ensuite. S'il reste rouge sur « ne résout AUCUNE cible »,
c'est qu'un des quatre mixins non confirmés vise une méthode qui n'existe
pas sous ce nom en 1.8.9 : dis-moi lequel, le message le nomme, et je
corrige la cible.

---

## L'écran multijoueur EverGreen (27/08)

Correction d'une méprise de ma part : j'avais repris l'**écran-titre**, alors
que la demande portait sur l'écran **multijoueur** — la liste de serveurs
vanilla qu'il fallait remplacer.

Cet écran n'existait nulle part. Ni en 1.8.9, ni dans la sauvegarde 1.21 :
`EverGreenScreen` n'a jamais été qu'un remplacement du menu principal, et son
bouton « Multijoueur » ouvrait le `MultiplayerScreen` d'origine — exactement
ce qui ne devait pas arriver. Il a donc fallu le construire.

### Une seule liste de serveurs, pas deux

Le point de conception qui compte. `ModManager` lit déjà le `config.json`
**du launcher** pour savoir quels mods activer. C'est le même fichier où
l'onglet Serveurs écrit sa clé `servers`.

L'écran lit donc cette clé. Il n'y a pas de seconde liste, pas de
synchronisation, pas d'import : un serveur ajouté dans le launcher apparaît
en jeu, un serveur retiré disparaît. Aucune divergence n'est possible parce
qu'il n'y a rien à faire diverger. Le `servers.dat` de Minecraft reste de
son côté ; on ne le lit pas et on n'y touche pas.

Le bouton « Actualiser » relit ce fichier — sans lui, ajouter un serveur
dans le launcher demanderait de redémarrer Minecraft pour le voir.

### Trois chemins menaient au vanilla, pas un

C'est ce qui rend le remplacement moins évident qu'il n'en a l'air :

1. le rail de navigation du menu EverGreen ;
2. le bouton central « MULTIJOUEUR » ;
3. **le retour automatique de Minecraft** — après une déconnexion, ou quand
   une connexion échoue.

Ne traiter que les deux premiers laisserait réapparaître la liste vanilla au
troisième, c'est-à-dire précisément au moment où le joueur la regarde le plus
attentivement. Les deux premiers ouvrent donc directement l'écran EverGreen,
et `TitleScreenSwapper` surveille en plus l'apparition du `MultiplayerScreen`
d'origine pour le remplacer.

Aucun risque de boucle : `EverGreenMultiplayerScreen` étend `Screen`
directement, pas `MultiplayerScreen`. Un écran déjà remplacé ne correspond
donc à aucun test du swapper. Le test le vérifie explicitement, parce que
l'erreur inverse — hériter de l'écran qu'on remplace — produirait un
clignotement infini plutôt qu'une erreur.

Et le parent passé au remplaçant est le menu EverGreen, jamais l'écran
vanilla qu'on vient d'écarter : sinon « Retour » y ramènerait, et il serait
remplacé au battement suivant — le joueur verrait un aller-retour au lieu
d'un retour.

### Pas de ping en jeu, et c'est délibéré

Un vrai ping demanderait `MultiplayerServerListPinger`, dont ni le nom ni la
forme ne sont confirmés pour la 1.8.9, et ouvrirait une connexion par serveur
depuis le fil de rendu. Le launcher mesure déjà la latence, depuis la même
machine, et l'affiche dans son onglet Serveurs.

Ajouter ici une API incertaine et du réseau sur le fil de rendu pour redire
ce qui est déjà affiché ailleurs n'en vaut pas le prix. L'écran sert à
**choisir** et à **rejoindre** ; ni l'un ni l'autre n'a besoin de la latence.

### L'analyse d'adresse, sortie de l'écran et testée

Le découpage hôte/port vivait d'abord dans la classe d'écran. Il n'y avait
rien à y faire : c'est de l'analyse de texte pure, et tant qu'il y était,
l'exercer demandait de charger une classe héritant de `Screen`, donc tout
Minecraft.

Il vit maintenant dans `AdresseServeur`, et `mods-source/tests/
AdresseServeurTest.java` l'**exécute réellement** — pas seulement le compile.
Les cas rejoués sont ceux de `tests/server-address.test.js` côté launcher,
parce que les deux implantations doivent tomber d'accord.

Le cas qui justifie tout ce soin : un `split(":")` coupe à *chaque*
deux-points, pas seulement à celui du port. `[::1]:25565` donnait un hôte
égal à `[`. Le launcher s'est déjà fait avoir exactement là, et le seul
symptôme était une connexion « injoignable » — rien qui pointe vers
l'analyse de l'adresse.

### Deux artefacts périmés, même forme de bug

En chemin, deux instances de la panne décrite dans la section précédente —
un artefact construit une fois, jamais revu, et plus rien qui signale
l'écart :

**Les bouchons d'API.** `check-mods.py` ne régénérait `build/apistubs` que
si le dossier **n'existait pas**. Ajouter une classe dans
`make-api-stubs.py` ne produisait donc rien tant que personne n'effaçait
`build/` à la main — on obtenait « cannot find symbol » sur une classe
pourtant déclarée juste à côté, et on la cherchait dans le générateur, où
elle était. Régénéré désormais dès que le générateur est plus récent.

**`WireTest.java`, supprimé.** Il confrontait l'encodeur du plugin au
décodeur du mod — `EverGreenNetworking`, une classe 1.21 jamais portée en
1.8.9. Il ne compilait plus depuis le portage et rien ne l'exécutait : il
ressemblait à de la couverture sans en être. Un test qui ne peut pas tourner
est pire qu'un test absent, il rassure à tort.

### Le seul point d'API non vérifié

`ConnectScreen`, l'écran d'attente pendant l'établissement de la connexion.
En 1.8.9 vanilla il s'appelle `GuiConnecting(GuiScreen, Minecraft, String,
int)`. Le nom Yarn retenu suit la convention moderne — la même que
`TitleScreen`, `MultiplayerScreen`, `SelectWorldScreen` et `SettingsScreen`,
tous **confirmés justes** par le désassemblage du jar produit par Loom. La
convention tient pour quatre écrans sur quatre, ce qui rend celui-ci probable
sans le rendre certain.

Si le nom ou la signature diffère, l'échec sera un refus de compilation au
`./gradlew build` : bruyant, immédiat, corrigeable en une ligne dans
`tools/make-api-stubs.py`. Ce n'est pas un risque de panne silencieuse en
jeu — c'est pourquoi on prend ce risque plutôt que de renoncer à la connexion
directe.

---

## Historique — la reprise, dans l'ordre où elle s'est faite

Trace de la séquence, pour qui veut comprendre comment on est arrivé à l'état
final ci-dessus plutôt que juste le constater :

1. Lot 1 (`d5d91af`) — traversée de chemin dans `prepare()`, CSP alignées.
2. Lot 2 (`e2acd71`) — relais authentifié, économie raccordée, É3-É5, M1, M3,
   M4, M6 (code écrit, pas encore confirmé en réel).
3. **Le relais déployé** par l'utilisateur (`npx wrangler deploy`),
   vérifié fermé.
4. Lot 3 (`c2b898e`) — M5, M8, F1, F3, F4, F6.
5. Le launcher reconstruit et lancé par l'utilisateur (`npm start`) sur la
   branche à jour, LegacyFabric installé depuis l'onglet Mods, jeu lancé —
   **M6 confirmé**, dernier point ouvert du rapport.

---

## Ordre suggéré

La séquence proposée à l'issue de l'audit d'origine a été appliquée, et
achevée, en entier :

1. ~~Retirer `/wallet/credit` du routeur.~~ Fait — retiré, ainsi que
   `/wallet/debit`.
2. ~~Authentifier le relais par le jeton Minecraft (C1).~~ Fait, et déployé.
3. ~~Raccorder le côté gain au portefeuille serveur (É2).~~ Fait.
4. ~~Renseigner `modsAllowlist` (M1).~~ Fait.
5. ~~Vérifier le lancement Fabric de bout en bout (M6).~~ Fait, confirmé le
   26/08 par un lancement réel.
6. ~~É3, É4, É5, M3, M4.~~ Fait.
7. ~~M5, M8, F1, F3, F4, F6.~~ Fait.

Il ne reste rien de cette séquence. F2 et F5 sont les deux seuls constats de
tout le rapport qui n'ont pas de correctif — et ils n'en attendent pas un,
étant des compromis voulus plutôt que des bugs.

---

# Cinquième audit — 28 août 2026

Version 1.22.0, commit `6257ae9`. Périmètre : la totalité du projet —
launcher Electron, relais Cloudflare, Base44, plugin Paper, mods Fabric,
chaîne de distribution.

## Le constat d'ensemble

**Le code client est solide ; l'infrastructure ne l'était pas.** Les trois
problèmes bloquants trouvés ne sont pas des failles de code : ce sont un
dimensionnement, une route laissée ouverte, et un artefact périmé.

Score global : **61/100** avant correction. Sécurité 15/20, stabilité 8/10,
tests 4/5 — mais infrastructure 3/10 et mises à jour 3/10.

## C1 — Le quota Cloudflare KV était dépassé par conception

`/v1/access` passait par le limiteur de débit *persistant* : une lecture et
une **écriture** KV à chaque appel, rien que pour compter. En face,
`LicenceGuard.revoir()` court-circuitait délibérément le cache — c'est
l'objet même de la revue périodique, sans quoi un bannissement prononcé en
pleine partie n'aurait aucun effet — et le plugin appelait donc une fois par
joueur connecté et par tour, toutes requêtes partant de la même adresse.

    3 joueurs   ->    864 écritures/jour   sous le seuil
    4 joueurs   ->  1 152 écritures/jour   quota gratuit dépassé
    20 joueurs  ->  5 760 écritures/jour   ~6× le quota
    60 joueurs  -> 17 280 écritures/jour   ~17× le quota

L'effet en cascade était le vrai danger : quand les écritures sont épuisées,
`rateLimited()` attrape l'erreur et laisse passer. L'écrêtage disparaissait
donc exactement au moment où le service était sous tension, laissant la clé
de service Base44 sans aucune protection de débit.

**Correction — en deux temps, et surtout pas celui qu'on croit.**

Le réflexe serait de faire respecter le cache par `revoir()`. C'était une
fausse bonne idée : cela aurait refermé le trou de quota en rouvrant celui
que la revue existe pour couvrir. Le coût ne venait pas de la fraîcheur du
verdict, il venait du **transport**.

1. `LicenceGuard.revoirTous()` porte toute la liste des joueurs en **une
   seule requête**. Aucun cache n'est consulté : la fraîcheur est identique,
   le coût est divisé par le nombre de joueurs. Un relais antérieur, qui
   ignorerait `uuids`, est détecté à l'absence de `results` et on retombe
   sur les appels unitaires plutôt que de croire la revue faite.
2. `/v1/access` passe au compteur **en mémoire** (`lecture: true`). La route
   est déjà verrouillée par une clé de serveur : un inconnu se fait refuser
   en 401 sans jamais toucher Base44. L'écrêtage n'y sert qu'à borner un
   serveur légitime mal réglé, ce que le compteur mémoire fait très bien —
   sans consommer une seule écriture.

Vérifié : vingt-cinq vérifications d'accès, **zéro écriture KV**.

## C2 — Écriture KV ouverte à tous sur `/v1/presence`

La route était non authentifiée, choix assumé et documenté : le badge est
décoratif, et le mod Java n'a pas le jeton du launcher sous la main. Le
raisonnement tenait sur le **contenu** mais pas sur le **coût**. Chaque
annonce est une écriture KV, protégée par un compteur en mémoire d'isolat —
240 par minute et par adresse, remis à zéro à chaque recyclage. Une seule
machine, sans compte ni jeton, épuisait le quota quotidien en quatre
minutes. Le `DELETE`, lui, acceptait un UUID arbitraire : effacer le badge
d'un autre joueur ne demandait qu'une requête.

**Correction.** Le relais frappe un **jeton de présence** lié à l'identité
déjà prouvée par Mojang (`POST /v1/presence-token`, authentifié). Le
launcher le dépose dans `config.json` ; le mod l'y lit et le présente. Ce
jeton n'a rien à voir avec le jeton Minecraft, et c'est délibéré : il finit
dans un fichier, il ne doit donc permettre qu'une chose. L'UUID et le pseudo
viennent désormais du jeton, jamais du corps — le paramètre `?uuid=` n'est
plus lu du tout.

Coût : une écriture KV par session de launcher, contre les 240 par minute
qu'un inconnu pouvait déclencher.

**Au passage, le volume.** TTL 330 s → 900 s, cadence 150 s → 300 s, et
surtout le relais ignore une annonce identique et récente. Les deux
annonceurs ne coûtent plus qu'une écriture par période :

    avant : 48 écritures/joueur-heure   ->  21 joueur-heures/jour
    après : 12 écritures/joueur-heure   ->  83 joueur-heures/jour

## C3 — Le jar de mods livré est périmé (NON CORRIGÉ)

Le garde-fou fait son travail : `npm test` sort en code 1 et nomme les 18
classes manquantes. **Le jar est cohérent en interne** — son propre
`evergreen.mixins.json` ne déclare que les 3 mixins qu'il contient, donc
Minecraft démarre normalement. Ce n'est pas un plantage, c'est une
régression fonctionnelle silencieuse.

Absents du produit distribué : `EverGreenMultiplayerScreen` et
`AdresseServeur` (l'écran multijoueur construit à la session précédente),
`EverGreenPresence` (l'annonce en jeu n'a jamais lieu), `TabBadgeMod` — que
le launcher force pourtant en « toujours actif » — les capes, les
cosmétiques, le chat, les infobulles, les nametags.

**Reconstruction impossible ici** : `fabric-loom 1.7.4` n'est résolvable ni
hors-ligne ni via les dépôts joignables depuis cet environnement. Vérifié,
le build échoue au chargement du plugin Gradle.

    cd mods-source && ./gradlew build
    cp build/libs/evergreen-mods-1.0.0.jar ../assets/mods/
    npm test          # doit être vert AVANT tout npm run dist

## Autres corrections apportées

**H1 — Il n'existait aucun mécanisme de mise à jour.** L'entité
`LauncherVersion` existait côté Base44 ; rien ne la lisait. Chaque
exemplaire installé était figé pour toujours, et aucun correctif de ce
rapport n'aurait pu atteindre un joueur. Ajouté : `GET /v1/version` et un
signalement au démarrage. **Volontairement pas de mise à jour automatique** :
tant que l'exécutable n'est pas signé, suivre une adresse de téléchargement
dictée par une réponse réseau donnerait la machine de tous les joueurs à
quiconque prendrait le contrôle de cette réponse. Une empreinte ne prouve
que l'intégrité du transfert, jamais l'origine du fichier.

**H2 — Exécutable non signé.** Le point d'accroche est en place dans
`build-exe.js` (`EVERGREEN_SIGN_PFX` / `EVERGREEN_SIGN_PASSWORD`), et la
construction le **dit bruyamment** quand il manque. Il reste à acquérir un
certificat — impossible depuis ici. Ce n'est pas cosmétique : sans
signature, le fusible `EnableEmbeddedAsarIntegrityValidation` perd son
ancrage, puisque rien n'empêche de modifier le binaire *et* l'empreinte
qu'il compare.

**H4 — Backend sur une URL `preview--`.** `BASE44_BASE_URL` se pose
désormais en variable d'environnement Worker ; la valeur en dur n'est plus
qu'un repli, et le commentaire dit pourquoi il faut s'en débarrasser.

**H5 — `javaPath` et `gameDir` sans validation.** `javaPath` était accepté
sur sa seule longueur, puis **exécuté**. La menace n'est pas le renderer —
c'est notre code, sous CSP stricte — elle est locale : tout processus
capable d'écrire dans `config.json` obtenait l'exécution d'un binaire de son
choix au prochain lancement, derrière un démarrage de jeu légitime.
Désormais : chemin absolu, sans métacaractères, nom de fichier vérifié.

Deux défauts ont été trouvés par les tests écrits pour l'occasion, et
corrigés dans le code plutôt que dans le test : une valeur non-chaîne
*effaçait* le réglage au lieu d'être ignorée, et `path.normalize()` résolvait
les `..` avant qu'on les cherche — `/home/x/../../etc` passait donc le
contrôle. Le `..` se cherche maintenant dans le chemin tel qu'écrit.

**M5 — `mods` accepté sans contrainte.** Objet de booléens, noms courts,
200 clés au plus.

**M7 — Bibliothèques sans empreinte.** Une empreinte est maintenant exigée
hors des serveurs Mojang. `repo1.maven.org` figure dans la liste blanche
parce que Fabric y puise ASM, mais Maven Central héberge tout ce que le
monde y publie : là, l'empreinte n'est pas un confort de détection de
corruption, c'est la seule chose qui dit quel fichier on accepte.

## Ce qui reste ouvert

| Constat | Pourquoi ce n'est pas corrigé ici |
|---|---|
| **C3** jar périmé | `fabric-loom` inaccessible depuis cet environnement — machine avec réseau requise |
| **H2** signature | Nécessite un certificat de signature de code ; le point d'accroche est prêt |
| **H3** rétention `JournalConnexion` | Demande une entité Base44 dédiée pour l'index pseudo → UUID ; le connecteur était indisponible |
| **M1** supervision | Sonde et alertes externes — hors dépôt |
| **M4** sauvegardes | Infrastructure — hors dépôt |
| **F2** CORS `*` | Compromis voulu, correct tant qu'aucune route ne s'authentifie par cookie ou par IP. **Invariant à préserver.** |

**Non vérifiable dans cette session** : les permissions RLS Base44 en
vigueur (connecteur déconnecté en cours d'audit — le verrouillage admin
avait été appliqué à une passe précédente mais n'a **pas** été reconfirmé en
direct), le comportement réel en jeu, les mesures de performance, la
configuration Cloudflare et DNS, la réaction de SmartScreen.

## État des tests

**1047 assertions passent** (988 avant), 3 en échec — toutes les trois sur
le jar périmé (C3). Couverture ajoutée : lecture de la revue groupée côté
plugin (débordement de bloc JSON, imbrication, joueur absent), authentification
de la présence (annonce et départ sans jeton, jeton inconnu, et surtout le
jeton d'Alice qui n'efface pas Bob), coût KV de `/v1/access`, plafond du lot,
et validation de `javaPath` / `gameDir` / `mods`.

---

# Durcissement du contrôle de licence — 28 août 2026

Demande : rendre le contournement de licence aussi difficile que possible.

## Ce qu'il faut établir d'abord

**Le contrôle côté launcher ne peut pas être rendu difficile.** Pas
« difficile à faire », *impossible en principe* : les fichiers du jeu sont
sur le disque du joueur, et le launcher officiel de Mojang lance le même
Minecraft et rejoint le même serveur. Il n'y a même pas à contourner quoi
que ce soit — il suffit de ne pas utiliser EverGreen. Obfusquer, chiffrer,
ajouter des vérifications d'intégrité dans le launcher ne déplace rien :
tout cela protège un chemin que l'attaquant n'emprunte pas.

Le serveur est le seul passage obligé. **Tout le durcissement va donc là**,
et c'est ce qui suit.

## La faille principale : le plugin croyait le transport

`LicenceGuard` acceptait tout corps HTTP 200 disant `"licensed": true`. Sa
seule garantie était TLS — or l'adresse du relais est un **réglage**,
`api.endpoint` dans `config.yml`, dont la valeur par défaut est un
`http://localhost:8787` **en clair**. Trois contournements en découlaient,
et aucun ne demandait de modifier une ligne de code :

1. pointer l'adresse vers un faux relais qui répond toujours oui ;
2. se placer sur le chemin réseau quand l'adresse est en `http` ;
3. détourner le DNS de l'hôte du relais.

Dans les trois cas le serveur accueillait n'importe qui, en croyant vérifier.

**Correction — signature HMAC-SHA256 des verdicts.** Le relais signe
`v1|nonce|uuid|licensed|banned|émis_à` avec la clé de serveur, déjà partagée
entre les deux. Le plugin vérifie avant de croire quoi que ce soit.

La confiance passe ainsi du **transport** vers un **secret que ni le relais
ni le plugin ne transmettent jamais** — la clé ne sert qu'à signer et à
vérifier. Un faux relais peut répondre ce qu'il veut : sans la clé, il ne
sait pas signer.

**Le nonce, contre le rejeu.** Signer seul ne suffirait pas : un verdict
« autorisé » capturé une fois pourrait être resservi indéfiniment. Le plugin
envoie un aléa à chaque requête, le relais l'inclut dans ce qu'il signe. Une
réponse ne vaut que pour la question qui l'a provoquée. Un horodatage borne
en plus l'âge accepté à deux minutes.

**Sens de l'échec.** Une signature absente ou invalide rend `null`, c'est-à-dire
« relais injoignable » — jamais « autorisé ». Un verdict qu'on ne peut pas
authentifier ne vaut pas mieux que pas de verdict du tout.

## La deuxième faille : la grâce était illimitée

`verdictPour()` prolongeait un verdict autorisé d'un cache entier **à chaque
échec**, sans limite. Il suffisait donc d'entrer une fois légitimement, puis
de couper le serveur du relais — une règle de pare-feu, une ligne dans
`/etc/hosts`, un enregistrement DNS — pour conserver son accès
indéfiniment. Le contrôle se sabotait tout seul : plus la panne durait, plus
il était permissif.

C'était, en pratique, le crack le plus simple contre un serveur en
production, et il ne demandait aucune compétence particulière.

**Correction.** La prolongation est comptée depuis la **première** panne
observée pour ce joueur, pas depuis la dernière, et plafonnée par
`licence.grace_seconds` (900 s par défaut). Passé ce délai, `strict` reprend
la main. Une réponse réussie remet le compteur à zéro.

## La troisième : l'adresse en clair était acceptée en silence

Le plugin refuse désormais d'activer le contrôle si `api.endpoint` n'est pas
en `https://` (sauf sur le bouclage), et le dit bruyamment au démarrage.
La signature couvre déjà ce cas — mais un réglage qui expose gratuitement
n'a aucune raison d'être accepté sans rien dire.

## Ce qui protège quoi, désormais

| Tentative | Ce qui l'arrête |
|---|---|
| Ne pas utiliser le launcher EverGreen | Contrôle serveur sur l'UUID Mojang |
| Se connecter sous le pseudo d'un licencié | Refus de démarrer en `online-mode: false` |
| Faux relais / DNS détourné / MITM | **Signature HMAC** — sans la clé, pas de verdict crédible |
| Rejouer un verdict « autorisé » capturé | **Nonce** par requête + âge maximal de 2 min |
| Couper le serveur du relais et rester | **Grâce bornée** à 900 s depuis la première panne |
| Rester connecté après un bannissement | Revue périodique, sans cache, toutes les 300 s |
| Modifier le launcher | Sans effet — le verdict vient du serveur |

## La limite, dite franchement

**Qui détient la clé de serveur peut fabriquer des verdicts.** C'est voulu :
la clé *est* l'autorisation d'exploiter un serveur EverGreen. Elle ne doit
exister que sur le serveur et dans les secrets du relais, et sa fuite est le
seul scénario qui remet tout en cause. C'est un secret d'exploitant, jamais
un secret de joueur.

De même, un exploitant peut toujours désactiver le plugin sur *son* serveur.
Aucun contrôle ne l'en empêchera — mais il ne compromet alors que le sien.

## Tests

**1071 assertions passent** (1047 avant). Le test qui compte le plus :
`plugin/tools/vecteurs-signature.mjs` produit des vecteurs avec le **vrai**
code du Worker, et `ContractTest` vérifie que le HMAC Java les reproduit à
l'identique — c'est le seul endroit du système où deux langages doivent
s'accorder au caractère près, et un désaccord ne se verrait pas autrement :
les signatures cesseraient simplement de concorder et le serveur se
fermerait à tout le monde.

Vérifié également : changer le nonce, le joueur, le verdict, l'horodatage ou
la clé change la signature ; une signature ne se transporte pas d'un joueur
à l'autre dans un lot ; un verdict capturé ne se replace pas sur un autre
nonce.

---

# Sixième audit — 3 septembre 2026

Périmètre : tout le code écrit depuis le cinquième audit (`f6ab829`), soit
2 152 lignes ajoutées sur 34 fichiers — dont deux commits d'une autre
session (`af69d39`, `4a95a69`) qui n'avaient jamais été relus.

État de départ : 1 104 tests au vert. État final : **1 147 au vert**.

## Le contexte a changé, et c'est le point important

Le cinquième audit concluait sur trois blocages, dont deux étaient des
limites d'environnement. Une session disposant d'un vrai accès réseau les a
levés : le jar de mods a été reconstruit contre le **vrai** jar 1.8.9 mappé,
et cinq bugs ont été trouvés — dont celui qui expliquait tout le reste : **le
launcher installait LegacyFabric mais lançait Minecraft vanilla**. Aucun mod
EverGreen n'avait jamais tourné, quels que soient les correctifs apportés au
code des mods.

Cet audit porte donc sur du code neuf, écrit vite, sous la pression d'un
diagnostic difficile — exactement le profil où les défauts subsistent.

## Ce qui a été trouvé

### 🟠 Le mauvais chargeur de mods était choisi

`main.js` triait les profils Fabric installés par `localeCompare`, puis
prenait le dernier. Or `localeCompare` compare des **caractères** :
« 0.19.3 » s'y classe **avant** « 0.9.0 », parce qu'au deuxième segment le
caractère « 1 » précède « 9 ». Le launcher retenait donc le chargeur le
**plus ancien** en croyant prendre le plus récent.

Invisible en pratique — un seul profil est installé aujourd'hui. Le défaut
se serait manifesté chez le premier joueur en ayant deux, sous la forme la
moins reconnaissable qui soit : des mods qui ne se chargent pas, sans que
rien n'indique que le launcher a simplement choisi le mauvais.

**Correction.** `comparerVersionsLoader()` dans `core/FabricInstaller.js`,
comparaison numérique segment par segment. L'écriture de son test a révélé
une seconde erreur, dans ma propre correction : je confondais « segment
absent » et « segment textuel ». La distinction s'inverse selon le contexte
— `0.19` < `0.19.1` (un segment de moins est antérieur) mais `1.0` > `1.0-rc`
(la version finale vient après sa pré-version). Corrigé dans le code, pas
dans le test.

### 🟠 Deux correctifs critiques sans aucun test

**La déduplication des bibliothèques** — le correctif du crash le plus
coûteux à diagnostiquer de tout le projet (deux LWJGL sur le classpath,
`IncompatibleClassChangeError` à l'ouverture de la fenêtre, après un
démarrage et un chargement de mods parfaitement normaux) — n'avait aucune
couverture. Une régression y serait à nouveau invisible jusqu'au tout
dernier instant.

`tests/version-merge.test.js` la couvre désormais, avec en particulier
l'assertion qui manquerait le plus : **les natives du profil parent
survivent**. Une déduplication trop large passerait tous les autres tests
tout en rendant le jeu impossible à lancer — Minecraft sans natives n'ouvre
pas de fenêtre.

**La porte `EVERGREEN_DEV_OFFLINE`** — un contournement de licence écrit
volontairement dans le code, inerte uniquement grâce à `!app.isPackaged` —
n'avait aucun garde non plus. Retirer cette condition ouvrirait le mode
hors-ligne à tous les joueurs, sans qu'aucun test ne bronche et sans que
rien ne change à l'écran.

`tests/dev-offline-gate.test.js` vérifie que les deux verrous restent
cumulatifs (jamais un `||`), que la valeur reste figée au démarrage
(`const`), que la porte n'apparaît qu'aux trois endroits attendus, qu'elle
ne court-circuite pas la vérification de licence Microsoft, et qu'aucun de
ces drapeaux n'atteint jamais `config.json`.

### 🟡 Documentation contredisant le code

`ensureFile` portait deux commentaires adjacents dont le second réfutait
explicitement la prémisse du premier (« les manifestes Fabric déclarent bien
un sha1 » — c'est faux, le profil LegacyFabric omet celui d'ASM). Dans un
projet dont les commentaires servent de registre de raisonnement, une
prémisse fausse documentée comme un fait est un vrai défaut. Réécrit en un
seul bloc qui dit ce que l'empreinte publiée par le dépôt apporte — et ce
qu'elle n'apporte pas : venant du même hôte que l'artefact, elle ne prouve
rien face à un dépôt hostile.

Deux commentaires des écrans nommaient encore `DynamicTexture` et
`registerTexture`, API remplacées depuis par `NativeImageBackedTexture` et
`loadTexture`. Plus important que le nom : ces commentaires affirmaient que
le dessin de texture est *invérifiable*. Ce n'est plus vrai — le build réel
existe maintenant. Le fond en image n'est plus un inconnu, c'est un travail
à faire.

## Ce qui a été vérifié sans rien trouver

- **Suivi des redirections** (nouveau) : `assertHost` est bien réappliqué à
  **chaque** saut, ce qui referme le contournement qu'une redirection
  offrirait sinon à la liste blanche. Nombre de sauts borné.
- **Politique d'empreinte** : Maven Central reste soumis à une empreinte ;
  seuls Mojang et les dépôts Fabric de première partie en sont dispensés.
- **CSP** : aucun attribut `style=` ni balise `<style>` inline ne subsiste
  dans le HTML — ils seraient silencieusement bloqués. Les 9 usages de
  `.style.` en JavaScript passent par le CSSOM, que la CSP autorise.
- **Cohérence de version** : `lastVersion` et l'annonce de présence portent
  bien la version nue, pas le profil Fabric — l'interface ne dérive pas.
- **Déduplication et natives** : `coordonnee()` préserve le classificateur,
  donc une native ne peut pas être écrasée par l'artefact nu.
- **Dépendances** : `npm audit --omit=dev` → 0 vulnérabilité.
- **Secrets** : aucun dans les 2 152 lignes nouvelles (la seule occurrence
  est une constante de test explicitement nommée « de-test »).

## Ce qui reste ouvert

Inchangé depuis le cinquième audit, et hors de portée depuis cet
environnement :

| Constat | Blocage |
|---|---|
| **Worker Cloudflare non déployé** | `api.cloudflare.com` bloqué, aucun identifiant |
| **Plugin non installé** | Demande un accès au serveur Minecraft |
| **Binaire non signé** (H2) | Demande un certificat ; le point d'accroche est prêt |
| **Rétention `JournalConnexion`** (H3) | Demande une entité Base44 dédiée |
| **Supervision, sauvegardes** (M1, M4) | Hors dépôt |

⚠️ **L'ordre de déploiement reste critique** : le Worker **avant** le
plugin. `./deploy.sh` l'impose et refuse l'ordre inverse.

---

# Septième audit — 3 septembre 2026

**Demande** : « Refait encore une fois, et met toute tes capacités sur la
sécurité. »

## Ce que cet audit dit de lui-même

Six constats, dont **quatre étaient les miens** : introduits par les
correctifs de sécurité des audits précédents, ou laissés ouverts par un
filtre que j'avais écrit et cru complet.

Ce n'est pas une coïncidence, et c'est le résultat le plus utile de ce
passage : un correctif de sécurité déplace une contrainte, il ne la supprime
pas. Le compteur de débit protégeait le backend en dépensant le quota KV. Le
jeton de présence fermait une route ouverte en la rendant coûteuse. Le filtre
d'arguments JVM interdisait des NOMS d'options, sans voir les mécanismes qui
n'en portent aucun.

Deux règles de méthode ont servi ici, et elles ont toutes deux payé :

- **Mesurer, pas déduire.** Les trois contournements JVM ont été reproduits
  contre un vrai JDK 21 avec un agent qui imprime une ligne au démarrage.
  Le coût KV a été compté sur le vrai Worker. Le bac à sable Electron a été
  vérifié en faisant tourner un vrai Electron.
- **Ne pas croire un commentaire qui justifie une faiblesse.** `sandbox:
  false` portait « requis pour le preload avec require ». C'était faux.

---

## S1 — Amplification d'écritures KV sur toutes les routes authentifiées 🔴

**Où** : `tools/license-worker/worker.js`, ancien `rateLimited()`.

**Ce qui se passait.** L'écrêtage tourne avant l'authentification, à raison :
valider un jeton coûte un appel chez Mojang, qu'une rafale ne doit pas
pouvoir déclencher en boucle. Mais le compteur **écrivait dans KV à chaque
requête admise**.

**Mesure** (script exécuté contre le Worker réel, un seul IP, jeton bidon) :

```
frappes acceptées en une minute depuis UNE adresse : 60
écritures KV consommées                            : 121
→ extrapolation sur 24 h                           : 174 240 écritures
→ quota du plan gratuit                            : 1 000 écritures/jour
→ quota épuisé en                                  : 0,1 minute
```

**Impact.** Le quota d'une journée entière part en dix-sept secondes, depuis
une seule adresse, **sans compte, sans licence, sans rien présenter**. Et une
fois KV en dépassement, le `catch` du compteur laisse passer : l'écrêtage
disparaissait au moment précis où il servait. Le service qui tombe avec le
quota inclut la vérification de licence — laquelle échoue en fermé côté
launcher, donc plus personne ne lance le jeu.

**Correctif.** Les deux plafonds passent au compteur en mémoire d'isolat.
Un garde qui se paie sur la ressource qu'il garde n'est pas un garde.

**Ce qu'on perd, dit franchement** : un attaquant réparti sur assez d'isolats
voit son plafond effectif se multiplier. Mais le compteur KV ne protégeait
pas de cela non plus — sa cohérence éventuelle le rend faux sous rafale
distribuée, et une attaque réellement distribuée change d'adresse, ce qui met
en défaut *tout* écrêtage par adresse, quel qu'en soit le support.

---

## S2 — Le jeton de présence coûtait une écriture et une lecture 🟠

**Où** : `handlePresenceToken` / `identitePresence`.

Frapper un jeton = 1 écriture KV. Chaque annonce = 1 lecture KV **rien que
pour relire l'identité**, avant l'écriture de la présence elle-même. Or
l'annonce est, par construction, la route au volume le plus élevé du relais.

**Correctif** : jeton **sans état**. Contenu et péremption portés par le
jeton, signés HMAC-SHA256 avec `PRESENCE_SECRET` (à défaut `SERVER_KEY`,
séparés par un préfixe de domaine `pt1|` contre `v1|`, de sorte qu'aucun
jeton de présence ne puisse servir de signature de verdict). Zéro écriture,
zéro lecture. Sans secret configuré : 503, pas de badge — jamais un jeton
signé par la chaîne vide.

**Ce qu'on perd** : la révocation avant échéance (12 h). Acceptable **ici et
nulle part ailleurs** — ce jeton n'ouvre que l'annonce d'un badge pour sa
propre identité ; portefeuille, boutique et licence passent tous par
`auth: true`, donc par le jeton Mojang, révocable. Et le stockage KV ne
protégeait pas davantage : rien n'y supprimait jamais une empreinte avant son
expiration.

---

## S3 — Trois contournements du filtre d'arguments JVM 🔴

**Où** : `launcher.js`, `FORBIDDEN_JVM_PATTERNS`.

Le filtre cherche des **noms** d'options : `-javaagent`, `--add-opens`,
`-Xbootclasspath`. Trois arguments n'en portent aucun et obtiennent le même
résultat. **Reproduits contre un vrai JDK 21**, avec un agent Java qui
imprime une ligne au démarrage :

| Argument | Mécanisme | Mesure |
|---|---|---|
| `@fichier` | la JVM remplace l'argument par le **contenu** du fichier, découpé en arguments | `AGENT EXECUTE` |
| `-XX:VMOptionsFile=` | même mécanisme, autre orthographe | `AGENT EXECUTE` |
| `-Djava.class.path=` | placée **après** le `-cp` du launcher, elle le remplace | la classe principale légitime devient introuvable |

Le troisième est le plus intéressant : la règle « seul le classpath calculé
par le launcher est accepté », posée au sixième audit, était contournable par
une simple propriété système.

**Quatrième trouvaille du même passage** : `-Djava.library.path` n'était
filtré **nulle part**. LWJGL y charge du code natif — le détourner vaut
exécution de code arbitraire sans passer par la moindre classe Java, donc
sans que rien du filtre ne s'en aperçoive.

**Correctif.** Les trois premiers sont interdits des deux côtés (options de
l'utilisateur et arguments du profil) : aucun profil Mojang, Fabric ou
LegacyFabric ne les emploie. `-Djava.library.path` est légitime dans un
profil — c'est `${natives_directory}` — donc il reçoit la règle du
classpath : seule la valeur que le launcher a lui-même extraite passe, et
sans dossier de référence on refuse plutôt qu'on admet.

`PROFILE_FORBIDDEN_PATTERNS` ne se dérive plus par un `filter` sur le
**source** des expressions régulières : ajouter un motif à la mauvaise liste
ouvrait une porte, ou fermait le jeu, sans que rien ne le signale.

---

## S4 — Le masquage des jetons lâchait sur les jetons longs 🟠

**Où** : `launcher.js`, relais des journaux du jeu vers l'écran Journal.

Trois défauts, tous invisibles à l'usage :

1. Le masquage se faisait **par morceau reçu** de stdout, dont les frontières
   sont arbitraires. Un jeton coupé entre deux événements `data` ne
   correspondait à aucune expression et passait en clair. Le détail qui rend
   la faille pénible : elle épargne les jetons courts et frappe les longs,
   qui sont justement les vrais — un essai à la main avec une valeur bidon de
   vingt caractères ne la reproduit jamais.
2. La règle « valeur derrière un mot-clé » n'admettait pas le guillemet
   **fermant** du mot-clé. Or la forme la plus courante dans un journal réel
   est un corps JSON recopié — `{"access_token":"…"}` — où le mot-clé est
   suivi d'un guillemet **avant** les deux-points. Elle ne mordait donc pas
   sur le cas fréquent, tout en mordant sur `access_token: …` que personne
   n'écrit. *Trouvé par le test, corrigé dans le code.*
3. Le jeton de présence (`pt1.…`) n'était couvert par aucune règle.

L'écran Journal est exactement ce qu'un joueur copie-colle pour demander de
l'aide sur un forum. Le jeton de session donne accès au compte Microsoft.

**Correctif** : relais **par ligne** avec vidage à la fermeture (la dernière
ligne d'un plantage est souvent la seule intéressante), guillemet fermant
admis, règle pour `pt1.`. Les deux fonctions vivaient à l'intérieur de
`launch()`, donc hors d'atteinte de tout test — c'est ce qui avait laissé
passer les trois. Elles sont au niveau du module et exportées pour cette
seule raison.

---

## S5 — Reliaison DNS sur l'API locale 🟡

**Où** : `api/server.js`.

L'API n'écoute que sur `127.0.0.1` et n'authentifie personne. Le raisonnement
« donc seuls les programmes de la machine y accèdent » est faux : une page
web ordinaire peut faire pointer **son propre domaine** vers `127.0.0.1`
(reliaison DNS), et le navigateur la considère alors de même origine.

Ce qui fuirait n'est pas anodin : `/v1/server` rend l'**UUID Minecraft et le
pseudo** des joueurs présents — donnée personnelle, remise à un site
quelconque visité pendant que le launcher tourne.

**Correctif** : contrôle de l'en-tête `Host`, que la reliaison ne peut pas
falsifier — il porte le nom écrit dans l'adresse, donc celui du site
attaquant. Liste fermée (`127.0.0.1`, `localhost`, `::1`), jamais un test par
sous-chaîne.

---

## S6 — Bac à sable Electron désactivé sur une justification fausse 🟡

`sandbox: false` portait en commentaire « requis pour le preload avec
require ». **Vérifié plutôt que cru** : un preload sous bac à sable a bien
accès à `require("electron")`, et `preload.js` ne demande rien d'autre — ni
`fs`, ni `path`, ni `process`. La contrainte invoquée n'existait pas ; seul
le coût de la vérifier l'avait fait accepter.

**Vérification faite** en lançant un vrai Electron avec ce preload sous
`sandbox: true` : les 49 fonctions du pont sont exposées et un aller-retour
IPC réel aboutit. *(La première sonde disait le contraire — elle interrogeait
`window.evergreen` et `getCfg`, quand le pont s'appelle `eg` et la méthode
`cfgGet`. C'était la sonde qui était fausse, pas le code. Consigné parce
qu'une sonde fausse qui annonce un échec fait abandonner un correctif
correct.)*

`contextIsolation` et `nodeIntegration: false` empêchent l'interface
d'**atteindre** Node. Le bac à sable suppose qu'elle y arrive quand même —
par une faille du moteur de rendu, seule voie sérieuse restante — et
l'enferme dans un processus privé de syscalls.

---

## Ce qui a été vérifié sans rien trouver

Chaque ligne ci-dessous a été ouverte et lue, pas supposée :

- **IDOR sur l'amitié** : `handleFriendsRespond` vérifie
  `record.addressee_id !== uuid → 403` ; `handleFriendsRemove` vérifie
  demandeur-ou-destinataire. Aucune route authentifiée ne lit l'identité de
  l'appelant dans le corps de la requête.
- **Injection dans les requêtes Base44** : les filtres passent par
  `JSON.stringify`, et toute valeur venue du corps est coercée par `String()`
  — un objet devient `[object Object]`, pas un opérateur.
- **Nonce des verdicts** : le plugin produit 32 caractères hexadécimaux, dans
  le jeu de caractères et sous la limite que le relais applique. La
  désinfection côté relais ne peut donc pas désaccorder les deux signatures.
- **Liste blanche des hôtes de téléchargement** : `assertHost` compare à un
  `Set` par égalité exacte — pas de `endsWith`, donc pas de
  `mojang.com.attaquant.net`.
- **Jeton de rafraîchissement** : `safeStorage` (DPAPI/Keychain), et **refus
  d'écrire en clair** si le chiffrement OS est indisponible.
- **Système de mise à jour** : informatif seulement. Tant que l'exécutable
  n'est pas signé, télécharger et lancer ce qu'une réponse réseau désigne
  reviendrait à donner la machine de tous les joueurs à qui prendrait le
  contrôle de cette réponse. Choix délibéré, correctement documenté.
- **`shader-select` / `shader-remove`** : le nom est cherché dans la liste
  réelle des paquets, jamais concaténé à un chemin. Pas de traversée.
- **Ouverture externe** : `https` exigé, liste fermée de domaines.
- **Plugin en clair** : refuse d'activer le contrôle de licence si
  `api.endpoint` n'est pas en `https` hors bouclage, et le dit bruyamment.
- **Grâce bornée** : comptée depuis la **première** panne, remise à zéro sur
  succès. Couper le serveur du relais n'offre plus d'accès perpétuel.
- **Secrets dans le dépôt** : aucun. La seule occurrence est une constante de
  test explicitement nommée.
- **Dépendances** : `npm audit --omit=dev` → 0 vulnérabilité.

## État des tests

**1 230 assertions, 0 échec.** Deux fichiers nouveaux :

- `tests/electron-hardening.test.js` (26 assertions) — aucun test ne pinnait
  les drapeaux de durcissement. Les retirer ne casse **rien de visible** :
  l'application démarre, l'interface s'affiche, tous les autres tests
  passent, et une faille du moteur de rendu atteint Node. C'est la définition
  d'une régression à rendre bruyante.
- `tests/log-scrub.test.js` — cinq formes de jeton masquées, six lignes de
  journal ordinaires laissées lisibles (un masquage trop large pousse à
  désactiver le journal), la coupure entre morceaux, le tampon qui ne fuit ni
  ne perd rien.

Et, dans les fichiers existants : le coût KV de la frappe et de l'annonce
figé à zéro, quatre refus de jeton forgé, le garde de reliaison exercé au
client HTTP brut, les six vecteurs JVM et leurs variantes de casse.

## Ce qui reste ouvert

Inchangé, et hors de portée depuis cet environnement :

| Constat | Blocage |
|---|---|
| **Worker Cloudflare non déployé** | `api.cloudflare.com` bloqué, aucun identifiant |
| **`PRESENCE_SECRET` non posé** | Se pose au déploiement (`wrangler secret put`) ; à défaut, `SERVER_KEY` sert |
| **Plugin non installé** | Demande un accès au serveur Minecraft |
| **Binaire non signé** | Demande un certificat ; le point d'accroche est prêt |
| **Rétention `JournalConnexion`** | Demande une entité Base44 dédiée |
| **Supervision, sauvegardes** | Hors dépôt |

⚠️ **L'ordre de déploiement reste critique** : le Worker **avant** le plugin.
`./deploy.sh` l'impose et refuse l'ordre inverse.

---

# Huitième audit — 10 septembre 2026

**Demande** : « Re-regarde tout, fais un audit, corrige et fais-le. »

Portée : tout ce qui a changé depuis le septième audit — le travail de la
session locale (boutique en jeu, shaders, ajout de serveur, échelle de rendu,
audit des 43 mods) et le mien (API locale authentifiée, écrans mods et amis,
CI, refonte du HUD).

## Ce que cet audit a trouvé

Deux constats, tous deux de **performance et de réactivité**, aucun de
sécurité. C'est en soi une information : les surfaces sensibles ajoutées
depuis — dont une qui *dépense des pièces* — ont tenu l'examen.

---

## A8-1 — Cinq mods travaillaient à chaque image 🟠

**Où** : `ScoreboardMod`, `PotionEffectsMod`, `NametagMod`, `ItemPhysicsMod`,
`BossBarMod`.

`render()` tourne à **soixante images par seconde**, `tick()` à vingt. Ces
cinq mods faisaient leur collecte dans `render()` :

| Mod | Ce qu'il refaisait 60 fois/s |
|---|---|
| Scoreboard | copie de liste + tri complet |
| PotionEffects | copie de liste + tri complet |
| Nametag | parcours de **tous les joueurs du monde** + tri par distance |
| ItemPhysics | parcours de **toutes les entités chargées** + comptage |
| BossBar | parcours des entités chargées, un `distanceTo()` par candidat |

**Le coût ne se voit nulle part dans le code.** Il se voit dans le compteur
d'images — qui est le mod phare de ce client. On lui faisait afficher un
chiffre que les autres mods faisaient baisser.

**Correctif** : la collecte passe dans `tick()`, `render()` ne fait plus que
dessiner. Rien n'a besoin d'aller plus vite que le jeu lui-même : durées,
scores et positions changent au rythme des battements, et un écart d'un
vingtième de seconde sur une distance affichée en mètres entiers est
invisible. La liste est **remplacée d'un bloc** plutôt que vidée puis
remplie, pour que `render()` ne tombe jamais sur un état à moitié construit.

Deux tiers du travail étaient jetés à chaque seconde. Pour Nametag et
ItemPhysics, c'était le parcours le plus cher du HUD, refait cinquante-neuf
fois pour rien.

---

## A8-2 — La boutique en jeu gelait le jeu au clic 🟠

**Où** : `EverGreenBoutiqueScreen.agir()`, `EverGreenShadersScreen.choisir()`,
et les constructeurs des deux écrans.

`agir()` est appelée depuis `mouseClicked()`, c'est-à-dire **du fil de
rendu**. Elle enchaînait deux requêtes bloquantes :

```java
String erreur = BoutiqueEverGreen.acheter(p.id);   // 3 s de délai
etat = BoutiqueEverGreen.etat();                   // 3 s de délai
```

Un clic sur « acheter » pouvait donc **figer le jeu six secondes**, sans rien
afficher qui l'explique. Le chargement du catalogue partait du
*constructeur* — donc pendant le clic qui ouvre l'écran.

Sur une machine où tout va bien, c'est une boucle locale et rien ne se voit.
Le gel arrive quand le launcher est fermé, occupé, ou que son port a changé —
précisément le moment où le joueur a besoin de comprendre. Et un gel de six
secondes ne se lit pas comme une attente : **il se lit comme un plantage**,
et le joueur ferme le jeu.

**Correctif** : `Fond.executer()`, sur le modèle déjà en service dans
`AmisEverGreen`. Fil démon — une requête en cours ne doit jamais retenir la
fermeture du jeu — état publié en `volatile`, `catch (Throwable)` pour qu'une
`Error` n'y disparaisse pas en silence, et un garde « un clic à la fois »
sans lequel deux clics rapides lancent deux achats.

---

## Ce qui a été vérifié sans rien trouver

- **Les huit routes d'écriture de l'API locale** exigent toutes le jeton.
  Les trois qui ne l'exigent pas (`/v1/presence` POST et DELETE, `/v1/check`)
  sont le canal de présence d'origine : mémoire seule, local, décoratif, et
  couvert par le contrôle d'hôte du septième audit.
- **Équiper vérifie la possession** — `cosmetics.owns(id)` avant
  `cosmetics.equip(id)`. Le jeu ne peut pas équiper ce qu'il n'a pas acheté.
- **L'ajout de serveur depuis le jeu** passe par le même `parseServerAddress`
  que l'interface, plafonne la liste et déduplique. Une adresse venue du jeu
  n'a pas droit à un contrôle plus indulgent que celle tapée dans le launcher.
- **Le choix de shader** est cherché dans la liste réelle des paquets, jamais
  concaténé à un chemin.
- **Aucune couleur sans alpha** n'atteint un remplissage — une couleur
  `0xRRGGBB` passée à `fill()` serait totalement invisible, alors que le
  moteur de texte, lui, corrige l'alpha silencieusement. Le piège était réel ;
  il n'est pas tombé.
- **`ArmorStatusMod`** : cinq libellés pour cinq emplacements, ordre correct.
- **La boussole** : `roses[(yaw + 22.5) % 360 / 45]` reste dans `[0,7]` pour
  tout `yaw` normalisé — pas de débordement d'indice.
- **Dépendances** : `npm audit --omit=dev` → 0 vulnérabilité.
- **Secrets** : aucun. Les deux occurrences sont des valeurs de test
  explicitement nommées dans `tests/log-scrub.test.js`.

## État des tests

**1 419 assertions, 0 échec.** Les deux constats sont figés :

- un test parcourt les 43 mods et échoue si un `render()` se remet à
  allouer, trier ou parcourir le monde — et vérifie que les cinq `tick()`
  correspondants ne sont pas vides, sans quoi le déplacement aurait
  simplement supprimé la fonctionnalité ;
- un autre parcourt les écrans et échoue si un appel réseau sort d'une tâche
  de fond, si un constructeur se remet à faire une requête, ou si le garde
  « un clic à la fois » disparaît.

## Ce qui reste ouvert

Inchangé, sauf une ligne :

| Constat | Blocage |
|---|---|
| **Connexion Microsoft** | **approbation Mojang** — dossier envoyé le 09/09, examiné chaque semaine. Aucun réglage ni code ne contourne |
| **Plugin serveur** | non installé |
| **Signature du binaire** | demande un certificat |
| **Rétention `JournalConnexion`** | demande une entité Base44 dédiée |
| **Supervision, sauvegardes** | hors dépôt |

L'application Azure, elle, n'est plus un blocage : elle est configurée et
valide depuis le 09/09.

## La limite de cet audit, dite franchement

**Le rendu n'est pas vérifié.** Ni Minecraft ni fenêtre dans cet
environnement. Le vrai build Gradle valide chaque signature d'API — c'est
beaucoup — mais il ne dit rien de l'aspect. Un fond à 55 %, une barre de
34 px, un fondu de 130 ms : ce sont des choix raisonnés, pas mesurés. Seul un
lancement réel les tranchera.

---

# Neuvième audit — 10 septembre 2026

Portée : le système de licence, de bout en bout — la route que le launcher
interroge (`/check-license`), celle que le plugin serveur interroge
(`/v1/server-access`), et la façon dont les deux choisissent la ligne qui
fait foi.

## Ce que cet audit a trouvé

Deux façons de laisser entrer un joueur sans licence. Aucune des deux ne
produisait d'erreur : la porte s'ouvrait en silence.

## A9-1 — Le filtre envoyé à Base44 n'était jamais vérifié 🔴

Les neuf lectures filtrées du relais suivaient toutes la même forme :

```js
const records = await base44Get(env, "/entities/LicenceJoueur", { minecraft_uuid: uuid });
const record  = records.length ? records[0] : null;
```

Le filtre `{ minecraft_uuid }` part au backend, et **rien ne vérifiait qu'il
avait été appliqué**. Si Base44 renvoie la collection entière — champ
renommé, évolution d'API, intermédiaire qui rogne la requête —, `records[0]`
devient *la licence d'un autre joueur*.

Mesuré avant correction, sur le vrai code du relais, avec un backend qui
cesse d'honorer `q` :

```
Joueur interrogé : 33333333-…  (aucune licence à son nom)
Réponse du relais : {"licensed":true,"status":"active","licence":"MembreEverGreen"}
```

Un compte sans aucune licence recevait `licensed: true` dès qu'une seule
licence active existait dans la table. Autrement dit : **tout le monde
devient licencié**, et ni les logs, ni le launcher, ni le plugin n'auraient
signalé quoi que ce soit.

Corrigé au point de passage plutôt qu'aux neuf appels — un correctif posé
appel par appel s'oublie au dixième. `base44Get` rejoue maintenant le filtre
localement, sur exactement les mêmes clés, et **journalise l'écart** quand le
backend n'a pas fait son travail : le garde-fou ne masque pas la panne qu'il
absorbe. Quand le backend filtre correctement, rien n'est retiré et le coût
est nul.

## A9-2 — Un bannissement pouvait ne jamais s'appliquer 🟠

`noterTentative` lit puis écrit sans transaction — le commentaire du fichier
l'assumait déjà pour le compteur de tentatives. La conséquence n'avait pas
été tirée : **deux lancements simultanés créent deux `DemandeAcces` pour le
même joueur**.

Le verdict prenait alors `demandes[0]`, donc l'ordre de la réponse du backend
décidait. Un bannissement posé par l'administrateur sur la ligne qui n'est
pas la première **ne s'appliquait jamais** — le joueur banni continuait
d'entrer, et la console d'administration affichait pourtant « banni ».

Même piège sur `LicenceJoueur` : entre deux lignes portant le même UUID, le
droit de jouer dépendait de l'ordre du backend.

La sélection est désormais explicite, et ne penche que d'un côté :

- `demandeRetenue()` — au moindre bannissement, la réponse est « banni » ;
- `licenceRetenue()` — la ligne effectivement valide est retenue s'il en
  existe une ; sinon la première, qui sert alors seulement à distinguer
  « expirée » de « jamais licencié ».

Les quatre points de décision (les deux routes × licence et bannissement)
passent par ces deux fonctions.

## Ce qui a été vérifié sans rien trouver

- **L'identité** — elle vient du profil Minecraft validé par Mojang, jamais
  du corps de la requête. C'est ce qui rend le verdict non forgeable, et ça
  tient : `identify()` refuse un jeton absent, trop long, ou dont le profil
  ne répond pas, et n'accepte un UUID que s'il passe `UUID_RE`.
- **Le cache d'identité** — 5 minutes (`IDENTITY_TTL_SEC = 300`). Fenêtre
  bornée et assumée : un jeton révoqué reste utilisable au plus 5 min.
- **La signature des verdicts au plugin** — nonce choisi par le plugin,
  horodatage, HMAC, comparaison en temps constant, âge maximal de 120 s.
  Rejouer un verdict signé ne marche pas. Inchangé, revérifié.
- **`isExpired`** — une date illisible refuse la licence au lieu de
  l'accorder. Le bon sens du refus par défaut, déjà en place.
- **Les sauvegardes `mods-source-1.21/` et `renderer-v1-backup/`** —
  candidates à la suppression au titre du poids mort. **Conservées** :
  `tests/deferred/LISEZMOI.md` les désigne comme la référence de trois tests
  différés en attente de portage. 588 Ko contre un mode d'emploi documenté,
  le calcul ne penche pas du côté de la suppression.
- **`tools/license-worker/node_modules` (250 Mo)** — déjà ignoré par git et
  non suivi. Rien à corriger.

## État des tests

`npm run test:base` : **1462 assertions, 0 échec** (1451 avant).

Le nouveau fichier `tests/licence-integrite.test.js` a été vérifié dans les
deux sens — il montre **7 échecs sur le code d'avant correction**, 0 après.
Un test de non-régression qui passe aussi sur le bug ne prouve rien.

## Ce qui reste ouvert

Inchangé. S'y ajoute un constat mineur, noté sans être corrigé :

| Constat | Blocage |
|---|---|
| **Portefeuilles en double** | `findOrCreateWallet` a la même course que `noterTentative` : deux achats simultanés sur un compte neuf peuvent créer deux `PlayerWallet`. Le filtrage local rend désormais la lecture correcte, mais le solde resterait réparti sur deux lignes. Demande une fusion côté Base44, pas un correctif de relais |

---

# Dixième audit — 10 septembre 2026

Portée : **le launcher lui-même** — `main.js`, `renderer/app.js`,
`launcher.js`, `api/server.js`, `preload.js` et les dix-huit modules de
`core/`, soit 9 708 lignes. Pas la sécurité du relais, déjà passée neuf fois
au crible : la correction, la stabilité et les fuites du code qui tourne sur
la machine du joueur.

Méthode : pour chaque famille de défaut, une mesure plutôt qu'une lecture.
Trois des quatre constats ci-dessous ont été **reproduits** avant d'être
corrigés, en exécutant le vrai `renderer/app.js` dans jsdom ou en lisant la
structure réelle du source.

## Ce que cet audit a trouvé

Un même piège, trois fois : **un garde placé avant un `await` ne garde rien.**
Le drapeau qu'il consulte n'est affecté qu'après l'aller-retour, si bien que
deux appels rapprochés le franchissent tous les deux.

## A10-1 — La Boutique se réinitialisait deux fois 🟠

`go("shop")` appelle `initShop()`, gardé par `if (shopMeta) return`. Mais
`shopMeta` n'est affecté qu'**après** l'aller-retour IPC : deux ouvertures
rapprochées — un double-clic sur l'onglet suffit — passaient toutes les deux.

Mesuré sur le vrai `app.js` dans jsdom, avant correction :

```
Appels a shopMeta()           : 2
Options dans le filtre Rarete : 5      (3 attendues)
```

Les trois listes de filtres affichaient leurs entrées **en double**, et chaque
écouteur était doublé lui aussi : un changement de filtre redessinait les 224
cartes deux fois, une frappe dans la recherche déclenchait deux rendus.

Corrigé en mémorisant la **promesse en cours**, pas seulement son résultat —
c'est elle qui manquait. Un échec la remet à `null`, donc rouvrir la Boutique
réessaie ; c'est vérifié par un test dédié, l'inverse aurait été une
régression silencieuse.

## A10-2 — Le verrou anti-double-lancement ne verrouillait rien 🟠

`ipcMain.handle("game-launch")` s'ouvrait sur `if (child) return { ok: false,
error: "Une partie est deja en cours." }`. Or `child` n'est affecté qu'à la
toute fin, **après le téléchargement et l'installation complets** — plusieurs
minutes au premier lancement. Pendant tout ce temps `child` vaut `null`.

Le garde du rendu (`running`) couvrait le cas courant, mais il vit dans la
fenêtre : un simple **rechargement de l'interface** le remet à `false` pendant
que le processus principal installe encore. Et rien ne l'empêche — le menu
Electron par défaut n'est pas neutralisé, `Ctrl+R` fonctionne (vérifié : ni
`setMenu(null)`, ni interception de `reload` dans `before-input-event`).

Conséquence de deux installations concurrentes : elles écrivent le **même**
fichier `.part` et se marchent dessus. La vérification SHA-1 faite après coup
les rattrape — c'est heureux, rien n'est corrompu en silence — mais le joueur
récolte un « empreinte SHA-1 invalide, fichier corrompu » incompréhensible sur
une installation neuve.

Le verrou est désormais posé **avant le premier `await`** et libéré dans un
`finally`. Le corps du lancement a été isolé dans `lancerPartie()` : c'est ce
qui permet au `finally` d'englober tous les retours, y compris la dizaine de
retours d'erreur précoces.

## A10-3 — Un repli annoncé mais jamais appliqué 🟠

Au démarrage :

```js
try { MOD_CATALOG = await eg.modCatalog(); } catch { MOD_CATALOG = []; }
if (!Array.isArray(MOD_CATALOG) || !MOD_CATALOG.length) {
  pushLog("Catalogue des mods illisible — l'ecran Mods restera vide.", "bad");
}
```

Le `catch` ne rattrape qu'un **rejet**. Un catalogue qui arrive bien mais n'est
pas un tableau — `core/mod-catalog.json` corrompu ou tronqué, chargé par
`require` côté principal et transmis tel quel — laissait `MOD_CATALOG` sur
cette valeur. Le contrôle le détectait, l'annonçait… puis `renderMods()`
appelait `.forEach` dessus deux lignes plus bas.

Le message promettait « l'écran Mods restera vide » ; encore fallait-il le
vider. À la place, une `TypeError` **interrompait tout le démarrage** :
`fillOptions()`, `renderBoard()` et `renderJava()` ne tournaient jamais et
l'interface restait à moitié initialisée.

Trouvé par accident, en écrivant le banc de test de A10-1 — le faux pont
rendait une forme inattendue et le démarrage s'est effondré. Reproduit ensuite
volontairement : c'est le troisième cas du nouveau fichier de test.

## A10-4 — Une déconnexion qui échoue sans le dire 🟡

`clearSecret()` supprimait le jeton de rafraîchissement dans un `try {} catch
{}` vide. Si la suppression échoue — fichier verrouillé par un antivirus,
droits refusés — le launcher affichait « déconnecté » avec le jeton toujours
sur le disque.

L'impact réel est limité : le jeton reste chiffré par `safeStorage`, et
`cfg.account` est retiré donc plus rien ne le lit. Mais un joueur qui se
déconnecte sur une **machine partagée** mérite de savoir que le fichier est
resté. `clearSecret()` rend maintenant un booléen, et la déconnexion remonte
un avertissement à l'interface plutôt que de prétendre avoir obéi.

## Ce qui a été vérifié sans rien trouver

Ces points ont été mesurés, pas parcourus du regard :

- **Surface IPC — 32 gestionnaires sur 32 valident leurs entrées.** Les deux
  seuls que l'analyse signalait (`auth-login`, `server-ping`) valident en
  réalité via `pseudoInvalide()` et `parseServerAddress()`.
- **Écouteurs accumulés dans l'interface** — 53 `addEventListener` examinés un
  par un. Hors le cas A10-1, tous sont soit au niveau module (câblés une fois),
  soit posés sur un élément créé au rendu, qui meurt avec lui. Rien qui
  s'empile.
- **Course au double-crédit sur les codes promo.** Suspectée, puis **écartée
  par vérification** : il n'y a aucun `await` entre le contrôle « déjà
  utilisé » et le crédit, et `save()`/`flush()` sont synchrones. Le bloc
  s'exécute donc d'un seul tenant. Aucune correction — un correctif ici aurait
  été du bruit.
- **Versement du temps de jeu.** `claimPlaytime()` avance son repère
  **avant** l'appel réseau : deux versements qui se chevauchent ne réclament
  pas deux fois la même durée. Déjà juste.
- **Achats.** `ShopManager.buy()` est entièrement synchrone ; côté serveur, le
  verrou KV posé à l'audit É3 tient. Pas de course.
- **Téléchargements.** Écriture dans `dest + ".part"` puis renommage, SHA-1
  vérifiée après coup avec suppression du fichier en cas d'écart, redirections
  repassées par la liste blanche d'hôtes à chaque saut, plafond de 5 sauts,
  délai de 60 s. Solide.
- **Écriture de `window.json` non atomique** — seule écriture d'état qui
  n'utilise pas temp+renommage. **Laissée telle quelle** : `loadState()`
  rattrape et retombe sur la géométrie par défaut, donc le pire cas est une
  fenêtre qui s'ouvre à sa taille d'origine une fois. Ajouter du code pour
  cela n'aurait rien apporté au joueur.
- **Minuteurs** — les cinq `setInterval` ont tous un `stop()`, appelé sur le
  chemin de sortie de partie et à la fermeture.
- **Journal de l'interface** — plafonné par `LOG_MAX`, pas de croissance sans
  fin.
- **`server-ping`** — `sock.on("error")` présent : un serveur injoignable, cas
  parfaitement normal, ne fait pas tomber le processus principal.

## Nettoyage

`codeSeul()` — la fonction qui retire commentaires et chaînes avant une
assertion sur la structure du code — était **copiée dans deux fichiers de
test**. Extraite dans `tests/helpers/code-seul.js`, avec la règle d'usage qui
a déjà été prise à l'envers dans les deux sens.

## État des tests

`npm run test:base` : **1476 assertions, 0 échec** (1462 avant).

`tests/reentrance.test.js` (nouveau) vérifié **dans les deux sens**, correctif
par correctif :

| Correctif remis à l'état d'avant | Résultat |
|---|---|
| `renderer/app.js` (A10-1) | 3 échecs — 2 chargements, 5 options au lieu de 3 |
| `renderer/app.js` (A10-3) | le banc **plante** sur `MOD_CATALOG.forEach is not a function` |
| `main.js` (A10-2) | 4 échecs |

## La limite de cet audit, dite franchement

**Le launcher n'a pas été lancé.** Ni Electron ni fenêtre dans cet
environnement : `renderer/app.js` a tourné pour de vrai, mais dans jsdom, et
`main.js` n'a été vérifié que sur sa structure. A10-2 en particulier est
démontré par le code, pas par deux lancements simultanés observés.

Le scénario de rechargement décrit ci-dessus est **déduit** de l'absence de
neutralisation du menu, pas constaté en exécutant le launcher empaqueté.

---

# Onzième audit — 10 septembre 2026
## Liaison Launcher ↔ API ↔ Base de données

Premier audit conduit **contre la vraie base**, et non contre le code qui la
suppose. Le schéma et le contenu ont été relevés en ligne, pas déduits.

## Le fait central

**Toutes les tables sont vides, sauf `LicenceJoueur` — une seule ligne, créée
à la main.**

| Entité | Lignes |
|---|---|
| LicenceJoueur | 1 (le compte fondateur, `created_by_id: anonymous`) |
| DemandeAcces | 0 |
| JournalConnexion | 0 |
| PlayerWallet | 0 |
| CoinTransaction | 0 |
| PlayerCosmetic | 0 |
| Friendship | 0 |

`JournalConnexion` et `DemandeAcces` s'écrivent à **chaque** vérification de
licence, réussie ou refusée. Zéro ligne signifie donc que `/check-license`
n'a **jamais** abouti contre cette base.

**Cause établie, dans le code :** `license-status` rend `applicable: false` et
sort *sans toucher au relais* dès que `authMode` n'est pas `"msa"`. Le
launcher n'a tourné qu'en hors-ligne — le mode qui ne vérifie aucune licence —
en attendant l'approbation Mojang.

La liaison n'est donc pas cassée. **Elle n'a jamais été exercée.** C'est une
distinction qui change tout : il n'y a pas de bogue de transmission à
chercher, il y a une chaîne jamais mise sous tension.

## A11-1 — Le double de test acceptait ce que Base44 refuse 🔴

`fake-base44.js` acceptait n'importe quelle forme d'enregistrement. Or les
écritures de trace du relais sont **volontairement non bloquantes** : une
panne du journal ne doit pas empêcher un joueur licencié de jouer.

Les deux mis bout à bout : une écriture violant le schéma est refusée par
Base44, l'erreur est avalée, et **rien** ne le signale — ni le launcher, ni la
réponse, ni un test.

Mesuré : en cassant une seule valeur d'énumération (`resultat: "autorise"` →
une valeur hors liste), **la suite entière restait verte** pendant que la
ligne n'était plus jamais écrite.

Corrigé en deux temps. Le double applique désormais les champs requis et les
énumérations relevés sur le schéma en ligne (`tests/helpers/schema-base44.js`,
daté). Et `base44-contrat.test.js` vérifie qu'après chaque flux **les lignes
attendues sont là, avec les bonnes valeurs** — ce que les tests existants ne
regardaient jamais, se contentant de la réponse rendue au launcher.

Même expérience après correction : `license-gate` reste verte, `base44-contrat`
devient rouge en annonçant `une ligne de JournalConnexion est ecrite (vu : 0)`.

## A11-2 — Aucun état « licence refusée » 🟠

Le modèle n'avait que `actif` (booléen). Une demande **examinée puis rejetée**
et une demande **jamais traitée** rendaient toutes deux `status: "pending"`,
donc le même message : « patiente, un administrateur doit t'accorder une
licence ». Un joueur refusé attendait indéfiniment quelque chose qui
n'arriverait pas.

Champs `statut` (`acceptee` / `en_attente` / `refusee`) et `motif_refus`
ajoutés. **Quand `statut` est absent, il est déduit de `actif`** — sans quoi la
seule licence réelle de la base, créée avant l'existence du champ, aurait été
refusée à la mise en service.

## A11-3 — La règle de validité était écrite deux fois 🟠

Le chemin launcher et le chemin plugin portaient chacun leur copie de
`record.actif === true && !isExpired(...)`. Deux copies d'une règle de
sécurité finissent par diverger — il suffit d'un correctif appliqué d'un seul
côté — et ajouter `statut` aurait introduit exactement cette divergence.

Elle vit maintenant dans `licenceValide()`, appelée par les deux.

## A11-4 — Le coffre ne savait pas oublier 🟠

`reconcileServerCosmetics` n'**ajoutait** que :

```js
for (const id of res.owned) {
  if (!cosmetics.owns(id)) cosmetics.grant(id);
}
```

Une pièce retirée par l'administration disparaissait de la base et restait
possédée par le launcher **pour toujours** : affichée comme acquise, et
équipable. Exactement l'incohérence à éviter — la base dit une chose, le
launcher en affiche une autre, et rien ne les rapproche.

`CosmeticManager` n'avait d'ailleurs aucun `revoke()` : le pendant de
`grant()` n'existait pas. Ajouté, et il **déséquipe** au passage — sans cela
le joueur porterait une pièce absente de son coffre, plus déroutant que le
problème d'origine.

Retirer étant irréversible là où ajouter ne l'était pas, trois garde-fous :

- `res.ok` — une réponse en échec ne prouve **rien** sur ce qu'on possède.
  Vider un coffre parce que le réseau a hoqueté serait pire que le mal.
- `Array.isArray(res.owned)` — une réponse malformée n'est pas une liste vide.
  Confondre les deux est la façon classique d'effacer des données sur un
  changement d'API.
- chaque retrait est journalisé **et remonte à l'interface** : une divergence
  silencieuse est précisément ce qu'on cherche à rendre impossible.

Le verrou était par ailleurs définitif pour la session (`if
(cosmeticsReconciledForUuid === uuid) return`) : une modification faite
pendant que le launcher tourne n'arrivait jamais — le cas d'usage normal de
l'administration. Remplacé par une temporisation d'une minute.

## A11-5 — L'outil de test mentait sur le code qu'il lisait 🟠

`codeSeul()` — qui retire commentaires et chaînes avant une assertion de
structure — ne connaissait que les guillemets **doubles**. Sur un source
JavaScript qui mélange les styles, un `"` à l'intérieur d'une chaîne en
apostrophes désynchronise l'appariement : la regex apparie ce guillemet avec
un autre, très loin, et fait disparaître tout le code entre les deux.

Constaté sur `main.js` : `clearSecret`, `reconcileServerCosmetics` et
`adminVerifie` étaient **invisibles** aux assertions, qui échouaient en
annonçant du code absent alors qu'il était bien là.

Réécrit en une passe unique (alternation balayée de gauche à droite), qui
garde les états synchronisés. Limite assumée et documentée : les littéraux
d'expression régulière ne sont pas reconnus.

## Ce qui a été vérifié sans rien trouver

- **Les six charges écrites par le relais satisfont toutes le vrai schéma**,
  énumérations comprises — les quatre valeurs passées à `ledger()` sont bien
  dans l'énumération de `CoinTransaction`. Vérifié champ par champ, puis
  rendu automatique par le double.
- **L'UUID est bien la clé partout** : `LicenceJoueur.minecraft_uuid`,
  `DemandeAcces.minecraft_uuid`, `PlayerWallet.user_id`,
  `PlayerCosmetic.user_id`, `Friendship.requester_id`/`addressee_id`. Un
  changement de pseudo ne casse rien. Les pseudos stockés sont documentés
  comme affichage seul.
- **Le launcher ne décide de rien de sensible** : coins, licence, cosmétiques
  et bannissement viennent tous d'une lecture serveur, et l'identité vient du
  jeton validé par Mojang, jamais du corps de la requête.

## Ce qui reste ouvert, et pourquoi

**La sécurité au niveau ligne n'a pas pu être tranchée.** `LicenceJoueur` est
la **seule** entité sans aucune règle ; toutes les autres exigent
`role: admin`. Et `LauncherVersion` porte un `read: {}` — une lecture rendue
publique délibérément.

Ces deux exceptions racontent la même histoire : quelqu'un a dû ouvrir ces
entités pour que le relais puisse les lire. Ce qui suggère que **la clé de
service du relais ne contourne pas la RLS**. Si c'est exact, le portefeuille,
les amis, la boutique, les cosmétiques et les deux journaux sont *tous*
inaccessibles au relais.

**Hypothèse, pas constat.** Elle n'est pas vérifiable depuis cette session :
le relais déployé est hors d'atteinte (403 de la politique réseau sur
`evergreen-license-relay.asevergreenstudio.workers.dev`), et la clé de service
est un secret Cloudflare.

Aucune RLS n'a donc été ajoutée sur `LicenceJoueur` : ce serait probablement
casser la seule chose qui fonctionne. La route `/v1/diagnostic` (nouvelle,
réservée aux administrateurs) sonde les huit tables en lecture, écrit une
ligne d'audit, et rend une conclusion en français. **Une requête suffit à
trancher**, une fois le relais redéployé.

Également relevé, **non corrigé volontairement** : l'entité `User` exige
`avatar_url`, `bio`, `ban_reason` et `last_login` à la création. Exiger un
motif de bannissement pour tout compte est manifestement une erreur, mais
`User` est l'entité d'authentification intégrée : la modifier sans pouvoir
tester la connexion serait imprudent.

## État des tests

`npm run test:base` : **1536 assertions, 0 échec** (1476 avant cet audit).

Trois nouveaux fichiers, chacun vérifié dans les deux sens.

---

# Douzième audit — 10 septembre 2026
## Les neuf modules jamais ouverts

Portée choisie par élimination : après onze audits, `AUDIT.md` ne mentionnait
**aucune fois** neuf modules de `core/` — environ 1 900 lignes.

| Module | Mentions en onze audits |
|---|---|
| `SaveManager.js` | 0 |
| `CurrencyManager.js` | 0 |
| `ShaderManager.js` | 0 |
| `CosmeticInstaller.js` | 0 |
| `WalletManager.js` | 0 |
| `FriendsManager.js` | 0 |
| `CosmeticCatalog.js` | 0 |
| `PromoCodeManager.js` | 0 |
| `ApiManager.js` | 0 |

Trois défauts réels y ont été trouvés, chacun **reproduit avant correction**.

## A12-1 — Basculer de Microsoft vers hors-ligne payait deux fois 🟠

En mode Microsoft, le temps de jeu est réglé par le relais dans le
portefeuille **serveur**. `_award()` sortait donc immédiatement :

```js
_award() {
  if (!this.shouldAward()) return;      // <- sort sans avancer le repère
  ...
  st.coinsAwarded = due;
```

Ce `return` semblait prudent. Il créait une **ardoise** : chaque heure jouée
en mode Microsoft restait marquée comme non réglée localement, et la moindre
bascule vers le hors-ligne la versait d'un coup.

Mesuré sur ces mêmes classes, avant correction :

```
Apres 100 h en mode Microsoft :   solde local 0    coinsAwarded 0
Apres bascule en hors-ligne,
   SANS jouer une minute de plus : solde local 500  coinsAwarded 500
```

**500 EC pour du temps que le serveur avait déjà payé.** Le portefeuille
hors-ligne alimente la boutique hors-ligne : c'est dépensable.

`coinsAwarded` compte désormais le temps **déjà réglé**, par le portefeuille
qui faisait foi à ce moment-là — pas le temps réglé localement.

## A12-2 — Le repère avançait avant le paiement 🟡

Dans la même fonction, `st.coinsAwarded = due` précédait le
`currency.credit()`. Un crédit refusé — le plafond de solde aujourd'hui,
n'importe quel motif ajouté demain — marquait donc le temps comme payé sans
l'avoir payé : **les coins disparaissaient définitivement**.

Le repère n'avance plus qu'après un crédit réussi, et un refus est journalisé.

## A12-3 — Un profil réparable était détruit 🟠

`SaveManager.validate()` a raison de signaler une pièce équipée mais non
possédée. En faire un motif de **rejet** mettait tout le profil en
quarantaine — solde, temps de jeu, collection entière — pour une incohérence
qui se corrige en retirant une entrée d'un objet.

C'est exactement le piège que l'auteur du fichier avait déjà identifié, deux
paragraphes plus haut dans le même code : *« la validation doit protéger la
progression, pas la détruire »*. La borne relative à l'âge du profil avait été
corrigée pour cette raison ; ce contrôle-ci était resté.

`SaveManager.repair()` (nouveau) tourne **avant** `validate()` et corrige
trois incohérences bénignes : pièce équipée non possédée (déséquipée),
doublons dans la liste d'achats, compteur de gains supérieur au dû. Il dit ce
qu'il répare, et la réparation est écrite — sinon elle serait refaite à chaque
démarrage.

Vérifié : un profil à 12 345 EC et 200 h de jeu portant une pièce orpheline
est désormais **chargé intact**, alors qu'il était intégralement mis en
quarantaine.

## A12-4 — `generateCode` pouvait figer le processus 🟡

```js
while (out.length < length) {
  const buf = crypto.randomBytes(length * 2);   // <- DANS la boucle
```

Deux défauts. La longueur n'était pas validée : `generateCode(1e9)` demandait
deux milliards d'octets aléatoires puis construisait une chaîne d'un milliard
de caractères — **processus figé puis tué** (constaté, sortie 144). Et
l'allocation était dans la boucle : chaque tour repayait `length * 2` octets,
alors qu'un tour ne retient qu'environ 94 % des octets tirés (rejet du biais
modulo), donc plusieurs tours sont normaux.

Longueur bornée à 256 — un code promotionnel se recopie à la main — et tirage
par blocs de taille fixe. `generateCode(1e9)` rend maintenant 256 caractères
en 1 ms.

## Ce qui a été vérifié sans rien trouver

- **Entrées hostiles sur toutes les fonctions pures.** Vingt valeurs
  agressives (`undefined`, `NaN`, `Infinity`, chaînes de 10 000 caractères,
  `../../etc/passwd`, objets dont `toString` lève) passées à chaque fonction
  exportée de `ServerAddress`, `SaveManager`, `FabricInstaller`,
  `CurrencyManager`, `ShopManager`, `CosmeticCatalog`, `PromoCodeManager`.
  **Aucune exception**, hors le cas `generateCode` ci-dessus.

  À noter honnêtement : la sonde a d'abord signalé 29 « défauts » sur
  `CosmeticCatalog.priceFor`. C'était un **artefact de la sonde** —
  `priceFor(cat, style)` prend deux arguments et n'en recevait qu'un. Cette
  fonction n'est appelée de nulle part ailleurs que son propre fichier.
- **Les écritures de fichiers sont toutes atomiques.** Les cinq
  (`SaveManager`, `ShaderManager`, `CosmeticInstaller`, `FabricInstaller`,
  `config.json`) écrivent dans un `.tmp` puis renomment. Vérifié fichier par
  fichier, pas supposé.
- **Le registre de présence de l'API locale ne fuit pas.** `_unindex()`
  supprime l'ensemble devenu vide, et le balayeur des sessions muettes passe
  bien par lui. Une adresse de serveur disparue ne laisse pas d'entrée
  fantôme.
- **Les deux comparaisons de versions sont justes.**
  `FabricInstaller.compare` compare segment par segment (et non
  lexicographiquement, où `"1.9" > "1.14"`), et `comparerVersionsLoader`
  distingue un segment **absent** d'un segment vide — distinction qui
  s'inverse selon ce qu'il y a en face, et qui est traitée correctement.
- **`SaveManager.save()`** : écriture atomique, signature HMAC liée à la
  machine, regroupement des écritures, vidage à la fermeture. La limite est
  documentée dans le fichier lui-même et reste vraie : la clé figure dans le
  code source, donc ce système rend la triche volontaire, pas impossible.
- **`auth.js`** : `fetchProfile` valide le statut HTTP et la présence de
  `id`, distingue le 404 « pas de profil Minecraft » avec un message utile.
  `checkEntitlements` est non bloquant sur non-200, choix documenté.

## État des tests

`npm run test:base` : **1570 assertions, 0 échec** (1536 avant).

`tests/modules-audites.test.js` vérifié dans les deux sens : **10 échecs sur
le code d'avant correction**, et la section `generateCode` n'était même pas
atteinte — le processus était tué avant, ce qui est la démonstration la plus
directe du blocage.

---

# Treizième audit — 11 septembre 2026
## Revue en équipe rouge : on attaque, on ne relit pas

Consigne reçue : chercher activement le moindre moyen de contourner la
sécurité du launcher. Méthode : construire les attaques et les exécuter, pas
lire le code en espérant repérer quelque chose.

## A13-1 — Toute la protection anti-triche tenait dans un nom de fichier 🔴

```js
const BUILTIN_MOD_RE = /^evergreen-mods.*\.jar$/i;
```

`scanModsFolder` écartait de la liste des jars inconnus **tout fichier dont
le nom** correspond à ce motif. Aucune empreinte, aucune vérification de
contenu. Et `main.js` refuse le lancement uniquement sur cette liste.

L'attaque complète :

```
### Attaque 1 : un nom honnete
  juges inconnus  : killaura.jar
  -> le launcher BLOQUE : true

### Attaque 2 : le MEME fichier, renomme
  jars vus        : evergreen-mods-1.0.0.jar, evergreen-mods-killaura.jar
  juges inconnus  : (aucun)
  -> le launcher BLOQUE : false
```

**Renommer `killaura.jar` en `evergreen-mods-killaura.jar` suffisait.** Pas de
modification de configuration, pas de droit particulier, rien à inscrire dans
la liste blanche. Fabric charge le jar, le launcher ne dit rien.

Et la surveillance en jeu ne rattrapait pas : `demarrer()` prend sa référence
par `empreinteDossier(this.modsDir)` **au lancement**. Tout ce qui est déjà
là devient la base de confiance. Vérifié : `alerte levee : NON`.

Les deux défenses annoncées — liste blanche puis surveillance — tombaient
donc ensemble, pour le prix d'un renommage.

**Correctif : la confiance porte sur le contenu.** Le launcher n'a aucun
besoin de croire un nom — il **installe lui-même** ce jar depuis
`assets/mods`. Il connaît donc l'empreinte SHA-256 du fichier authentique.

`scanModsFolder` rend maintenant une troisième liste, `usurpateurs` : les
jars qui portent le nom du mod EverGreen sans en avoir le contenu. Ils sont
distingués des mods inconnus parce qu'ils appellent un geste opposé — un jar
périmé se réinstalle, un usurpateur se supprime — et le message le dit.

Un usurpateur **bloque même si le joueur a désactivé le blocage des mods
inconnus**. Ce réglage dit « je choisis moi-même mes mods » ; il ne dit pas
« accepte qu'un fichier se fasse passer pour le tien ». Confondre les deux
était précisément le contournement.

Après correctif, les trois attaques sont bloquées — y compris le vrai jar
dont on modifie **un seul octet** — et un dossier sain passe toujours.

## Ce que l'attaque a confirmé sans rien casser

**La forge du profil local fonctionne, et ne sert à rien en ligne.**

Le fichier `SaveManager.js` documente honnêtement sa limite : la clé HMAC
dérive de `PEPPER` + plateforme + architecture + utilisateur + dossier
personnel, tous lisibles dans le code source. Vérifié en refaisant la clé et
en signant un solde de 999 999 999 EC : **le profil forgé est accepté**.

Mais cette fortune n'achète rien qui survive à une connexion. La
réconciliation bidirectionnelle ajoutée au onzième audit retire toute pièce
que le serveur ne connaît pas :

```
  piece obtenue hors-ligne : true
  apres synchro serveur    : false
```

C'est une propriété de sécurité réelle, et elle n'était pas là avant le
onzième audit : à l'époque la réconciliation n'ajoutait que.

## Les autres voies essayées, sans succès

- **Barrage de licence.** `auth.checkLicense` échoue **fermé** : relais
  injoignable, HTTP non-200, corps malformé, 401 — tous rendent
  `licensed: false`. Aucun chemin où une panne réseau ouvre la porte.
- **API locale.** `/v1/shop/buy` ne sait que *dépenser*, jamais créditer, et
  délègue au launcher qui applique prix et solde. Pas de voie vers l'argent
  gratuit. Le jeton local reste lisible par tout programme local — limite
  déjà documentée — mais il ne donne que le droit de dépenser l'argent du
  joueur, pas d'en créer.
- **Autres laissez-passer par le nom.** Recherche systématique dans
  `launcher.js`, `main.js`, `core/` et `api/server.js` : `BUILTIN_MOD_RE`
  était le seul.

## Ce qui reste vrai, et qu'aucun correctif ne changera

Le joueur est administrateur de sa machine. Il peut lancer Minecraft sans
passer par le launcher, modifier le jar du mod EverGreen après le contrôle,
ou attacher un débogueur. **Aucune protection côté client n'y résiste.**

Ce que ce correctif change : le contournement ne coûte plus un renommage. Il
demande de remplacer un fichier après son contrôle, ou de reconstruire le
mod. C'est la différence entre « n'importe qui » et « quelqu'un qui sait ce
qu'il fait », et c'est tout ce qu'un anti-triche local peut honnêtement
promettre.

**La seule frontière qui tient reste le plugin serveur** — toujours pas
installé.

## État des tests

`npm run test:base` : **1589 assertions, 0 échec** (1570 avant).

`tests/anti-contournement.test.js` rejoue chaque attaque. Vérifié dans les
deux sens : **8 échecs sur le code d'avant correctif**.

---

# Quatorzième audit — 11 septembre 2026
## Équipe rouge : plugin serveur, mods Java, protocole de présence

Les trois cibles jamais attaquées de cette façon. Méthode inchangée : on
construit l'attaque et on l'exécute.

## A14-1 — Le garde-fou « boucle locale » comparait un préfixe de chaîne 🔴

Le mod refuse de parler à une API locale qui ne serait pas sur la machine,
et son commentaire dit précisément pourquoi :

> *Boucle locale uniquement. Le jeton autorise à modifier les réglages :
> l'envoyer ailleurs qu'à 127.0.0.1 le remettrait à qui a soufflé l'adresse.*

Mais le contrôle était :

```java
adresse.startsWith("http://127.0.0.1:") || adresse.startsWith("http://localhost:")
```

Une URL n'est pas une chaîne plate. **Ce qui précède un `@` dans l'autorité
est de l'information d'utilisateur, pas un hôte.** Mesuré contre
`java.net.URL` :

```
garde=PASSE  hote reel=evil.example.com      http://127.0.0.1:8787@evil.example.com/v1/shop
garde=PASSE  hote reel=attaquant.example.com http://localhost:1@attaquant.example.com
```

`getUserInfo()` rend `127.0.0.1:8787`, `getHost()` rend `evil.example.com`.

**Ce que cela coûtait :** le jeton de l'API locale part chez l'attaquant. Il
autorise les achats, la modification des réglages, et `/v1/open` — l'ouverture
de dossiers sur la machine du joueur. Exactement ce que le commentaire
voulait empêcher.

`EverGreenPresence.isAcceptable` portait **le même défaut** : elle découpait
la chaîne à la main et coupait au premier `:`, si bien que la même adresse lui
paraissait pointer sur 127.0.0.1. Elle transporte le jeton de présence.

**Correctif :** `AdresseLocale` (nouvelle classe) analyse l'adresse, **refuse
toute information d'utilisateur**, et compare l'hôte réel. Deux règles
distinctes parce que les deux besoins le sont : l'API locale n'accepte que la
boucle en clair, le relais partagé accepte un https distant — mais aucun des
deux n'accepte une adresse qui se fait passer pour eux.

`mods-source/tests/AdresseLocaleTest.java` : 22 assertions, dont les quatre
variantes d'usurpation mesurées, et les cas légitimes qui doivent continuer
de passer (`[::1]`, casse, barre finale).

Vérifié au passage : **le côté JavaScript était déjà correct** — `main.js`
lit `u.hostname` depuis `new URL(...)`, et `tests/api-endpoint.test.js`
couvrait déjà `file:///etc/passwd`. Le défaut n'existait que dans les mods.

## Ce qui a tenu sous l'attaque

**Le plugin serveur.** C'est la frontière qui compte, et elle tient :

- La signature du verdict couvre nonce + UUID + verdict + horodatage, en
  HMAC, comparée en temps constant, fenêtre ±120 s. Un faux relais ne sait
  pas la produire.
- **Échec fermé** partout : relais injoignable, HTTP non-200, corps
  malformé, signature invalide — tous rendent `null`, traité comme une panne,
  **jamais comme un accord**.
- Le chemin **par lot** (`revoirTous`) vérifie **chaque bloc
  individuellement**, avec l'UUID dans la signature : les blocs ne se
  permutent pas. C'est l'endroit où ce contrôle saute d'habitude.
- La grâce en cas de panne est comptée depuis la **première** panne, pas la
  dernière — la voie « je coupe mon serveur du relais pour un accès
  perpétuel » était déjà fermée.
- `strict: true` par défaut, dans le fichier de configuration **et** dans le
  code (`getBoolean("licence.strict", true)`).

**L'API locale.** Quatre routes sont sans jeton (`/v1/presence` en POST et
DELETE, `/v1/server`, `/v1/check`, `/v1/health`), mais l'impact reste local —
forger une présence ne trompe que sa propre vue — et le registre est **borné**
(`MAX_SESSIONS = 50000`), limité en débit par adresse, corps plafonné à
4 ko, UUID et pseudo validés par expression régulière.

**Les mods.** `capeTexturePath()` est un chemin **fixe**
(`base/capes/active.png`) : aucune entrée externe, pas de traversée. Et
`postJson` — celui qui parle au relais partagé — **n'attache pas** le jeton
local ; seul `getLocal` le fait, et il ne sert que sur la boucle.

## État des tests

`npm run test:base` : **1618 assertions, 0 échec** (1589 avant — les deux tests portés sur `AdresseLocale` en ajoutent).
`check-mods.py` : **138 classes, aucune erreur**, et `AdresseLocaleTest`
tourne dans le harnais du projet — 22 assertions de plus côté Java.

---

# Quinzième audit — 11 septembre 2026
## « Hacker le launcher » : la crypto, l'identité, la base de données

Consigne : l'attaque la plus puissante possible, sur l'ensemble — sécurité,
base de données, tout. Méthode : forger, usurper, écrire — pas relire.

## A15-1 — JournalConnexion : la base grande ouverte 🔴

Relevé des règles d'accès (RLS) de la vraie base, entité par entité. Une
anomalie : **`JournalConnexion` n'avait AUCUN bloc `rls`**, alors que
toutes ses sœurs sensibles (LicenceJoueur, PlayerWallet, CoinTransaction,
DemandeAcces, PlayerCosmetic, AdminAction, ApiKey) exigent le rôle admin.

Son propre schéma dit pourtant : *« AUCUN joueur ne doit pouvoir le lire ni
l'écrire : il contient le pseudo et l'UUID de tous les comptes ayant lancé le
launcher »*. La règle était écrite en prose, jamais appliquée.

Ce que tout compte enregistré pouvait donc faire :

- **lire tout le journal** → énumérer l'UUID, le pseudo et les horaires de
  connexion de **toute la base de joueurs** ;
- **forger** des entrées ;
- **effacer** toute la piste d'audit.

## A15-2 — Détournement des demandes d'ami par le journal 🔴

La faille précédente en armait une pire. Le relais résolvait le pseudo cible
d'une demande d'ami en lisant `JournalConnexion`, **entrée la plus
récente** :

```js
async function findUuidByPseudo(env, pseudo) {
  const records = await base44Get(env, "/entities/JournalConnexion", { pseudo });
  ...
  return sorted[0].minecraft_uuid;   // le plus recent gagne
}
```

Combiné à A15-1, l'attaque tient en une écriture. L'attaquant forge :

```
{ pseudo: "Victime", minecraft_uuid: <son propre UUID>, horodatage: <futur> }
```

Désormais **toute demande d'ami adressée à « Victime » crée en réalité une
amitié avec l'attaquant.** Rejoué sur le vrai code du relais : avant
correction, `addressee_id` était l'UUID de l'attaquant.

**Deux correctifs, à deux niveaux.**

*La base :* `JournalConnexion` reçoit la RLS admin de ses sœurs — lecture,
création, mise à jour, suppression toutes réservées à l'administrateur. La
lecture ouverte, la forge et l'effacement sont clos.

*L'architecture :* résoudre une identité par un journal mutable était le vice
de fond — un pseudo appartient à Mojang, pas à nos traces. `findUuidByPseudo`
passe maintenant par l'API publique de Mojang (`api.mojang.com/users/
profiles/minecraft/<nom>`), l'autorité de la correspondance pseudo → UUID.
Le relais **ne lit plus du tout** JournalConnexion : le verrou admin ne casse
donc pas les demandes d'ami. Un pseudo hors-format Minecraft est rejeté avant
tout appel, ce qui ferme aussi l'injection de chemin (ATT-5).

Effet de bord assumé : on peut envoyer une demande à tout compte Minecraft,
pas seulement à un joueur déjà vu. Sans conséquence — la demande reste en
attente tant que la cible ne l'accepte pas depuis son propre compte.

## Ce qui a tenu sous l'attaque

- **ATT-1 — forger un verdict de licence.** Sans SERVER_KEY : clés devinées,
  SHA-256 nu de la chaîne canonique (publique), extension de longueur. Toutes
  repoussées. Le HMAC déplace la confiance sur la clé, que ni relais ni
  plugin ne transmettent.
- **ATT-2 — forger / rejouer un jeton de présence.** Deviner le secret,
  garder une vraie signature sur une charge modifiée, signer avec sa propre
  clé, rejouer un jeton expiré. Toutes repoussées. Signature avant décodage,
  comparaison en temps constant, domaine séparé (`pt1|`), expiration
  vérifiée.
- **Les analyseurs JSON manuels du plugin** (`champBooleen`, `champTexte`,
  `blocDe`, `egalConstant`) : la valeur utilisée pour vérifier la
  signature et celle utilisée pour décider sont lues par la MÊME fonction sur
  le MÊME bloc — aucune divergence exploitable. Le chemin par lot signe
  chaque bloc avec l'UUID dedans.
- **8 tentatives de forge cryptographique exécutées contre le vrai code du
  Worker, 0 brèche.**

Noté sans corriger : un secret VIDE (`PRESENCE_SECRET`/`SERVER_KEY`) fait
lever SubtleCrypto au lieu de signer. C'est le bon échec — une clé vide n'est
pas une clé, et la route tombe bruyamment en 502 plutôt que d'émettre un
jeton signé avec du vide. Rien à changer.

## État des tests

`npm run test:base` : **1635 assertions, 0 échec** (1618 avant).

`tests/attaque-base.test.js` rejoue le détournement d'ami sur le vrai code.
Vérifié dans les deux sens : **7 échecs sur le code d'avant correction** — la
demande visait alors l'UUID forgé par l'attaquant.

## Ce qui reste vrai

La RLS de `JournalConnexion` est maintenant identique à celle de ses sœurs,
mais **une seule chose reste non vérifiable d'ici** : si la clé de service du
relais ne contourne PAS la RLS, le relais ne peut plus écrire le journal.
C'est sans conséquence sur le jeu (l'écriture du journal est non bloquante) et
la route `/v1/diagnostic` le dira. La question ouverte du onzième audit sur
la clé de service reste la même, et se tranche de la même façon : une requête,
une fois le relais redéployé.

---

# Seizième audit — 11 septembre 2026
## Le processus principal Electron : évasion d'une page compromise

Menace posée : une page du launcher devient hostile. Elle ne devrait pas
l'arriver, mais c'est le seul niveau d'analyse sérieux — un pseudo, un MOTD de
serveur, une réponse réseau peuvent porter du balisage. Que peut faire une
page qui exécute du code choisi par un attaquant ?

## Résultat : aucune faille exploitable trouvée

Contrairement aux trois passes d'équipe rouge précédentes, celle-ci n'a rien
percé. Ce n'est pas un aveu de paresse — c'est le constat, appuyé par les
attaques ci-dessous, que la surface Electron est réellement close. Le dire
franchement vaut mieux que d'inventer un correctif pour justifier la passe.

Ce qui a été attaqué, et pourquoi ça tient :

- **Isolation.** `contextIsolation: true`, `nodeIntegration: false`,
  `sandbox: true`, `webviewTag: false`. Le pont (`preload.js`) passe par
  `contextBridge` et n'expose qu'un jeu FIXE de canaux nommés, chacun câblé
  sur un `invoke`/`send` précis — aucun passage de canal arbitraire. Le
  preload ne requiert que `electron`.

- **XSS DOM.** Un seul `innerHTML` dans tout le renderer (ligne 1583), et il
  est alimenté par le SVG du **catalogue embarqué** : `list()` itère le
  produit local catégories × styles, le serveur ne fournit qu'un booléen
  « possédé ». Vérifié en remontant la chaîne `it.icon` → `buildIcon(cat,
  style)` → tables de formes fixes + couleurs codées en dur. Aucune donnée
  réseau n'atteint ce sink.

- **CSP.** `default-src 'none'`, `script-src 'self'` (ni inline, ni eval),
  `connect-src 'none'` (le renderer ne peut faire AUCUNE requête sortante),
  `img-src` limité à Crafatar et aux textures Mojang. Même un balisage injecté
  serait inerte : c'est un second mur, indépendant du premier.

- **`open-external`** (le seul handler qui remet une URL à l'OS). Attaqué
  avec quinze URL : `file://`, `javascript:`, `http://`, sous-domaines
  trompeurs (`microsoft.com.evil.com`, `evilmicrosoft.com`), fragments
  (`evil.com/#.microsoft.com`), et l'astuce d'information d'utilisateur
  (`microsoft.com@evil.com`). **Toutes repoussées.** Il lit `u.hostname` d'un
  vrai `new URL(...)` — donc immunisé d'emblée au contournement par `@` qui
  avait, lui, percé les mods à la quatorzième passe. `https` uniquement.

- **Traversée de répertoire.** `shader-select`/`shader-remove` valident le nom
  contre la liste réelle du dossier avant toute opération de fichier —
  construire un chemin depuis la chaîne reçue est explicitement évité.
  `fabric-install` passe par `isNumeric` (`\d+\.\d+`) AVANT de bâtir le
  moindre chemin, et `encodeURIComponent` protège ses URL. `skin-url` borne le
  pseudo à `[A-Za-z0-9_]{3,16}`, encode, et revalide l'UUID reçu.

- **RCE par la configuration.** `cfg-set` filtre `javaPath` (chemin absolu,
  aucun métacaractère d'interpréteur, nom de fichier `java`/`java.exe`/
  `javaw.exe`) et `gameDir` (absolu, traversée refusée sur la chaîne brute).
  Déjà couvert par `cfg-validation.test.js` ; revérifié, tient.

- **Pollution de prototype.** `cfg-set` n'itère que des clés d'une liste
  blanche ; l'objet `mods` est recopié clé à clé dans un littéral neuf, et
  assigner `__proto__` à un booléen est un no-op en JavaScript. Pas de voie.

## Ce que la passe laisse derrière

Deux invariants que j'ai attaqués et qui tenaient n'étaient pas encore figés
par un test. Ils le sont maintenant, dans `tests/electron-hardening.test.js` :

1. **`open-external` doit dériver l'hôte d'un `new URL`**, jamais d'un préfixe
   de chaîne. C'est exactement la classe de bug trouvée dans les mods : un
   refactor vers `url.startsWith("https://microsoft.com")` rouvrirait le
   contournement par `@`. Le test échoue désormais si le préfixe revient.

2. **Le renderer ne doit avoir qu'un seul `.innerHTML =`** — le sink d'icône
   documenté, alimenté par le catalogue. Tout nouveau sink de balisage brut
   (`innerHTML`, `insertAdjacentHTML`, `outerHTML`, `document.write`) fait
   échouer le test, forçant sa revue. `eval`/`new Function` sont interdits de
   même.

## État des tests

`npm run test:base` : **1643 assertions, 0 échec** (1635 avant — les huit
nouveaux fils-pièges de la seizième passe).

---

# Dix-septième passe — audit complet de la boutique

Périmètre : tout ce qui touche à la boutique, d'un bout à l'autre. Catalogue
et prix (`core/CosmeticCatalog.js`), possession et équipement
(`core/ShopManager.js`), monnaie et temps de jeu (`core/CurrencyManager.js`),
persistance (`core/SaveManager.js`), codes promotionnels
(`core/PromoCodeManager.js`), relais d'achat (`core/CosmeticRelay.js`,
`core/WalletManager.js`), autorité serveur (`tools/license-worker/worker.js`),
les **quatre portes** d'accès (IPC du launcher, API locale du jeu, écran en
jeu Java, routes du relais) et l'installation des cosmétiques
(`core/CosmeticInstaller.js`).

## Ce qui tient

Le socle est sain, et pour de bonnes raisons, pas par chance :

- **Le prix ne vient jamais du client.** `/shop/buy` ne reçoit qu'un
  identifiant ; le relais lit le prix dans son propre exemplaire du
  catalogue. Mieux : les deux côtés importent **le même module**
  (`worker.js` l. 37 → `core/CosmeticCatalog.js`), donc ils ne peuvent pas
  diverger par construction.
- **L'UUID non plus.** Il est dérivé du jeton Minecraft, jamais déclaré.
- **Le temps de jeu est arbitré par l'horloge du serveur.**
  `handleClaimPlaytime` verse `min(écoulé_serveur, déclaré_client)` : un
  client qui ment ne peut que réclamer *moins*. `last_claim_at` avance
  exactement du temps payé — ni perte par arrondi, ni double versement. Une
  horloge qui recule ne crée pas de monnaie.
- **Les codes promotionnels** sont hachés en SHA-256, l'empreinte et le solde
  sont écrits **dans la même écriture** — une panne entre les deux permettrait
  le rejeu.
- **La réconciliation ne pousse rien.** Le launcher ne fait que *tirer* la
  liste du serveur, et sait retirer autant qu'ajouter. Un coffre local gonflé
  hors ligne est donc ramené à la vérité du serveur dès la connexion.
- **Économie vérifiée** : 224 pièces, 115 675 EC au total, aucun prix nul ou
  négatif, aucun identifiant en double, toutes les raretés attribuées. Un code
  à 25 000 EC représente 21,6 % du catalogue — conforme à l'intention écrite.

## B1 — La boutique en jeu débitait le mauvais portefeuille — **corrigé**

`main.js`. La boutique a deux portes : l'onglet du launcher (IPC `shop-buy`)
et l'écran en jeu (API locale → `onAchat`). L'IPC bascule sur le relais dès
qu'une session Microsoft existe. `onAchat` était `(id) => shop.buy(id)` —
**sans condition**.

En mode Microsoft, acheter depuis le jeu débitait donc le solde **local**,
celui-là même que `PlaytimeManager` cesse d'alimenter dans ce mode
(`shouldAward = () => !liveSession`). Deux issues, toutes deux fausses :

- solde local à zéro → « il te manque N Ever Coins » alors que le
  portefeuille serveur est plein ;
- s'il restait des coins d'une période hors ligne → l'achat réussit en local,
  puis `reconcileServerCosmetics` **révoque la pièce**, que le serveur ne
  connaît pas. Coins débités, pièce reprise, aucun message.

`onBoutique` annonçait de surcroît `currency.balance` : l'écran en jeu
affichait un solde différent de celui du launcher, pour le même joueur.

Ce qui rend ce défaut instructif, c'est que le code énonçait lui-même la
règle qu'il enfreignait — « deux chemins d'achat divergeraient un jour sur le
prix ou sur la garde » — et que le commentaire de `onAchat` décrivait le bon
comportement, jamais écrit.

Correction : un seul chemin (`acheterPiece`) et une seule source de solde
(`portefeuille()`), appelés par les deux portes. L'écran en jeu resynchronise
désormais la possession comme l'onglet, sans quoi il affichait un coffre
périmé.

## B2 — Le verrou du portefeuille était plus étroit que le risque — **corrigé**

`worker.js`. La course lire-comparer-écrire sur le portefeuille est connue
(É3, sixième passe) et atténuée par `withBuyLock`. Mais ce verrou ne couvrait
que `/shop/buy`, alors que **trois** routes écrivent le portefeuille de cette
façon : `/shop/buy`, `/promo/redeem` et `/wallet/claim-playtime`.

Sérialiser les achats entre eux laissait donc passer le croisement le plus
facile à déclencher — un achat contre un versement — depuis **un seul
client**, sans avoir à viser deux centres de données. Selon l'écriture qui
arrive la dernière :

- le versement écrase le débit → la pièce est acquise et payée par personne ;
- l'achat écrase le crédit → les coins du temps de jeu sont détruits, alors
  que le serveur a consommé le `last_claim_at` correspondant.

Les trois routes prennent maintenant le même verrou (`withWalletLock`).
Refuser n'est jamais destructeur : l'achat n'a pas eu lieu, et le versement
n'avance son repère qu'en cas de succès — la durée reste due.

**Ce que cela ne corrigeait pas, et qui l'est depuis** : KV reste à cohérence
éventuelle, et son schéma lire-puis-écrire n'est pas atomique — deux requêtes
simultanées y lisent toutes deux « libre ». Voir B3.

### Le test a d'abord menti

La première version de la régression passait **aussi bien avec le correctif
que sans**. Le faux Base44 répond en mémoire : les deux requêtes ne
s'entrelaçaient jamais, et le test affirmait un invariant vrai sans rien
démontrer. Une latence d'aller-retour y est désormais simulée, et la
vérification a été refaite dans les deux sens — sans le verrou, le test
échoue en nommant les 5 coins détruits.

L'invariant retenu ne suppose aucun ordre : quel que soit celui qui l'emporte,
aucune pièce de monnaie n'est créée ni détruite.

## Ce qui reste accepté, et pourquoi

- **Hors ligne, le coffre et le solde sont modifiables** en éditant le fichier
  de sauvegarde. Il n'y a pas d'identité à protéger dans ce mode, et rien de
  ce qui est gagné hors ligne n'atteint le serveur : la réconciliation le
  ramène à la vérité serveur dès la connexion.
- **`affordable` de `shop-list`** est calculé sur le solde local même en mode
  Microsoft. Sans conséquence : l'achat est revalidé côté serveur. C'est un
  affichage qui peut retarder d'un cran, pas une garde.

## État des tests

`npm run test:base` : **1734 assertions, 0 échec** (1643 avant).

## B3 — Le verrou devient strict : un objet durable par joueur — **corrigé**

`worker.js`, `wrangler.toml`. B2 avait rendu au verrou la portée qu'il devait
avoir, sans changer sa nature : KV est à cohérence éventuelle et ne propose
pas d'écriture conditionnelle, si bien que le motif lire-puis-écrire n'y est
pas indivisible.

`WalletGate` est un objet durable : Cloudflare garantit **une seule instance
au monde** pour un identifiant donné, et son gestionnaire s'exécute sans
concurrence. Le contrôle d'occupation et la prise ne comportent aucun `await`
entre eux — ils sont donc indivisibles. C'est un verrou au sens strict.

La détention porte une **date**, pas un drapeau. Si le Worker disparaît entre
la prise et la remise — exception non rattrapée, instance recyclée — un
drapeau resterait levé pour toujours et le joueur ne pourrait plus jamais
acheter. Passé 15 s, la détention est considérée comme abandonnée : même
durée que le TTL du verrou KV qu'elle remplace.

**Le repli n'est pas décoratif.** Le binding exige une migration dans
`wrangler.toml`. Déployer le code sans elle donnerait, sans repli, un relais
dont *toutes* les routes de portefeuille tombent en panne. `withWalletLock`
essaie donc l'objet durable, et retombe sur le verrou KV s'il est absent ou
injoignable : le pire cas est le comportement d'hier, jamais une panne.

### Les tests exercent la vraie classe, et ont été cassés exprès

Le faux d'objet durable ne reproduit pas la logique de `WalletGate` — il
instancie **la vraie classe** et ne fournit que ce que Cloudflare fournit :
un annuaire d'instances par nom. Un faux qui réimplémenterait la prise
validerait la copie, pas le code livré.

Trois mutations, trois assertions distinctes en échec :

| Mutation | Ce qui tombe |
|---|---|
| la prise accorde toujours | la course revient : monnaie créée, et plus aucun refus |
| la remise est oubliée | le second achat du même joueur est bloqué à jamais |
| le repli KV est supprimé | la course revient sur le chemin sans binding |

La troisième compte autant que les deux autres : elle prouve que le repli est
réellement emprunté par les tests, et pas seulement présent dans le code.

## État des tests

`npm run test:base` : **1739 assertions, 0 échec** (1734 avant).

---

# Dix-huitième passe — le coût des 84 capes illustrées

Périmètre : le code écrit dans cette même session — capes illustrées, ailes
modelées, verrou de portefeuille, chemin d'achat unifié. C'est le code le
moins relu du dépôt, et celui qu'aucune passe n'avait encore regardé.

Aucune faille de sécurité n'y a été trouvée. Deux défauts de **coût**, en
revanche, tous deux introduits par les capes illustrées, et tous deux
invisibles aux tests existants.

## Une mesure fausse, d'abord

La première mesure annonçait `buildCatalog()` à **254 ms**. C'était faux :
le chronomètre englobait le démarrage de Node et la compilation JIT. Mesurée
correctement, la construction prend **10 ms** au premier appel, 5 ms ensuite.

Il n'y a donc **pas** de problème de temps de démarrage, contrairement à ce
qui avait été annoncé. Le constat est corrigé ici plutôt que laissé au
dossier : un audit qui garde une mesure fausse vaut moins que pas d'audit.

## C1 — Le relais gardait 805 Ko d'icônes qu'il ne regarde jamais — **corrigé**

`worker.js`. Le relais ne dessine rien : il lui faut le prix pour débiter et
le nom pour que le launcher ait quelque chose à afficher. Il retenait
pourtant le catalogue entier.

Depuis les capes illustrées, chaque icône porte le dessin complet de la cape
en rectangles SVG — 6 Ko pièce contre 396 octets pour la grille. Conséquences
mesurées :

- **805 Ko** vivaient dans chaque isolat, pour 33 Ko utiles ;
- chaque réponse d'achat renvoyait **6 Ko d'icône** au client — pour une
  image qu'il possède déjà, puisque le catalogue est embarqué dans le
  launcher.

Le relais ne retient plus que six champs. 805 Ko → **33 Ko**.

## C2 — 805 Ko traversaient le pont à chaque frappe — **corrigé**

`ShopManager.list()`, `main.js`, `preload.js`, `renderer/app.js`.

La boutique n'a pas de pagination : elle affiche les 308 pièces et se
redessine à chaque changement de filtre, donc à chaque caractère tapé dans
la recherche (avec 160 ms de temporisation). Chaque liste emportait les
icônes — **97 % du transfert** — alors qu'elles ne dépendent ni des filtres,
ni de la possession, ni du solde. Ce sont des constantes du catalogue.

Elles sont désormais servies **une seule fois**, par un canal dédié, et
gardées par l'interface. Par frappe : 805 Ko → **109 Ko**.

### Ce que le correctif ne règle pas

Le DOM, lui, ne bouge pas : les 84 capes apportent toujours ~9 500
rectangles SVG à reconstruire à chaque rendu. Une fusion en deux dimensions
a été mise en place — elle ne gagne que 12 %, l'illustration étant trop
détaillée pour de grands aplats. Le vrai remède serait la pagination ou la
virtualisation de la grille ; c'est un changement d'interface, pas un
réglage, et il n'est pas fait ici.

## Les tests ne voyaient rien, et c'est le plus instructif

La suite est passée **verte** après le retrait des icônes de `shop.list()`.
Rien ne vérifiait que l'interface irait les chercher ailleurs : sans le
câblage, les 308 cartes se seraient affichées **vides**, sans une erreur.

Cinq maillons sont maintenant gardés — le processus principal sert le canal,
le pont l'expose, l'interface le demande, le garde, et ne lit plus l'icône
depuis la liste. Trois mutations, trois assertions distinctes en échec :
cache non rempli, liste qui reprend les icônes, relais qui reprend le
catalogue entier.

Une de ces assertions était elle-même **creuse** : « le bloc du relais ne
contient pas le mot *icon* » passait sur la version fautive, qui ne nomme
aucun champ — elle passe l'objet entier. Elle mesure désormais la forme réelle
du défaut.

## État des tests

`npm run test:base` : **1785 assertions, 0 échec** (1773 avant).

---

# Dix-neuvième passe — la grille pose ses cartes par lots

*12 septembre 2026*

Le seul reliquat de la passe précédente : **308 cartes construites d'un coup,
à chaque changement de filtre** — donc à chaque caractère tapé dans la
recherche. Depuis les capes illustrées, dont l'icône porte le dessin complet
de la cape, cela représentait environ **9 500 rectangles SVG** à analyser et
poser dans le document, pour une poignée de cartes réellement visibles.

## Le correctif

`renderShop()` pose désormais un lot de 48 cartes, puis les suivants à mesure
que le joueur descend. Une sentinelle (`div.shop-sentinelle`, une ligne de
grille de 1 px) est placée après la dernière carte ; un `IntersectionObserver`
avec `rootMargin: "400px 0px"` prévient un peu **avant** qu'elle n'entre dans
le champ, pour que le lot suivant soit posé quand le regard y arrive.

Ce qui ne change pas : le filtrage, le tri et la recherche restent entiers
côté launcher. On ne montre pas moins de pièces — on les pose au fur et à
mesure.

Deux points de robustesse :

- **Sans `IntersectionObserver`** — un environnement de test, un navigateur
  ancien — la fonction pose **tout** plutôt que de laisser la grille amputée.
  Mieux vaut une page lourde qu'une page incomplète.
- **L'observation s'arrête avant de vider la grille.** Sans cela la sentinelle
  du rendu précédent reste observée alors qu'elle n'est plus dans le document,
  et `insertBefore` ne la trouve plus : le rendu se rompt sur une
  `DOMException`, grille vide.

## Ce que le test de mutation a appris

Quatre pannes injectées dans `renderer/app.js`, chacune devant faire rougir
`tests/boutique-lots.test.js`. La dernière est la plus instructive :

| Mutation | Assertion en échec |
|---|---|
| M1 — tout posé d'un coup | « seule une partie du catalogue est posée : 308 / 308 » |
| M2 — observation non coupée avant de vider | « la grille repart au premier lot : 0 » |
| M3 — sentinelle jamais retirée | « la sentinelle a été retirée » |
| M4 — observateur jamais coupé (**fuite silencieuse**) | « au plus une observation en vie : 2 (créées 2, coupées 0) » |

**M4 ne casse rien de visible** : la grille se remplit, les sentinelles
partent bien. Un observateur par rendu, jamais coupé, donc un de plus à chaque
caractère tapé — seul le compteur d'observations en vie le voit. C'est la
mutation qui prouve que ce garde-fou n'est pas une assertion de décor.

## Trois doubles plus permissifs que la réalité

Le motif de cette session, une fois de plus. Chacun a fait dire au test une
chose fausse :

1. **Le faux `IntersectionObserver` ignorait `disconnect()`.** Il se contentait
   d'oublier sa cible ; `declencher()` appelait encore la fonction de rappel,
   ce qu'un vrai observateur ne fait **jamais** après coupure. Le test accusait
   le code d'un défaut qui n'existait pas.

2. **Un scénario de fuite qui ne pouvait pas fuir.** Le second filtre ne
   renvoyait que dix pièces : le rendu les posait toutes et ne créait aucun
   observateur. Le scénario prétendait mesurer une accumulation qu'il rendait
   impossible. Porté à 200 pièces.

3. **Le récolteur de rejets a avalé la rupture du test lui-même.** Ajouté pour
   que la panne M2 se lise comme un échec nommé plutôt qu'en `DOMException`
   nue, il absorbait aussi les erreurs du scénario : M1 et M2 sont
   **repassées vertes sur du code cassé**, le processus sortant en 0 sans
   avoir rien vérifié. Vert parce que mort. Le `.catch()` du scénario rend
   désormais sa propre rupture fatale et nommée ; seuls les rejets de fond
   sont récoltés, et comptés comme échecs.

Le premier diagnostic de M2 — « la mutation n'est pas rattrapée » — était lui
aussi faux : la substitution de texte ne trouvait pas sa cible et **ne mutait
rien**. Chaque mutation vérifie maintenant que sa cible existe exactement une
fois, et que le fichier a réellement changé, avant de conclure.

## Au passage

Le compteur de collection affichait `0 / 224` en dur dans
`renderer/index.html`. `refreshWallet()` l'écrase dès que le portefeuille
arrive, mais le nombre restait faux le temps du chargement — et il était
périmé depuis les capes illustrées (308). Remplacé par un tiret cadratin, qui
ne peut pas se périmer.

## État des tests

`npm run test:base` : **1804 assertions, 0 échec** (1785 avant).

---

# Vingtième passe — les cosmétiques se voient entre joueurs

*13 septembre 2026*

Demande : « fait en sorte que tout marche, se voient entre joueurs, même
launcher EverGreen ». Le premier constat n'était pas celui attendu.

## Ce qui ne marchait pas, et pourquoi ce n'est pas un bug

Les cosmétiques étaient **strictement locaux**, et c'était écrit noir sur
blanc en tête de `CosmeticState.java` : *« un autre joueur, même utilisateur
d'EverGreen, ne verra rien. »* Le launcher écrivait la cape dans le dossier de
jeu, le mod la dessinait sur son propre joueur, rien ne sortait de la machine.

Plus gênant : **le badge TAB ne fonctionne pas non plus aujourd'hui**, et pour
une raison qui n'a rien à voir avec le code de la présence.

```js
// main.js:1706
if (liveSession && !presenceToken) await obtenirJetonPresence();
```

`liveSession` n'existe qu'en mode Microsoft. En hors-ligne : pas de jeton de
présence, pas d'annonce, pas de badge. Le canal de présence est **le même**
que celui emprunté ici pour les cosmétiques. Tout le « se voir entre joueurs »
est donc derrière le 403 de Mojang, exactement comme les amis et le
portefeuille serveur. La chaîne a été construite quand même : elle doit
exister de toute façon, et l'examen d'appID du 11 septembre a peut-être déjà
tranché.

## L'architecture retenue

Le canal de présence plutôt qu'un second canal : même jeton, même cadence,
même cache par isolat. En ouvrir un deuxième aurait doublé le coût KV pour une
donnée qui voyage avec les mêmes joueurs, au même moment.

**Le corps n'annonce que des identifiants.** Ni emplacement, ni style, ni
chemin de texture — le relais les résout dans *son* catalogue. Un client
modifié ne peut donc ni inventer une pièce, ni faire pointer les autres
clients vers un fichier de son choix.

**La possession est vérifiée**, sinon n'importe quel client modifié
afficherait la cape légendaire à tout le serveur sans l'avoir payée. Relue
seulement quand l'ensemble annoncé *change* : un renouvellement à l'identique
ne coûte rien de plus qu'avant. Base44 injoignable rend « indécidable », pas
« rien » — on garde l'ensemble déjà validé. Ni ouvert, ni fermé.

`presenceVue` rendait un **booléen** : l'enregistrement lu était jeté
aussitôt. La lecture KV était déjà payée, seule sa valeur était perdue.

Côté launcher, le mod ne peut pas deviner la texture de la cape d'autrui :
`CosmeticInstaller` écrit la bibliothèque complète (116 textures, 480 Ko) et
un index identifiant → chemin. Le relais ne dicte ainsi **aucun** chemin de
fichier ; c'est le launcher, qui connaît le catalogue, qui dit où regarder.

## Le défaut que la première moitié a introduit

L'index n'indexait que les pièces **à texture**. Donc
`CosmeticLibrary.piece("aura.fire")` rendait `null`, et `wornBy(uuid, "aura")`
aussi : **les particules des autres joueurs ne pouvaient pas fonctionner**. Et
rien n'aurait levé d'erreur — une aura absente est indistinguable d'une aura
non équipée.

Les 308 pièces sont maintenant indexées avec leur emplacement et leur
**style** ; seules les 116 qui en ont portent un chemin. Une aura n'a pas de
fichier : le jeu la dessine avec ses propres particules, choisies d'après le
style.

## Deux tripwires trop étroits pour leur propre intention

**« l'emplacement X est lu par du code Java »** ne cherchait que
`CosmeticState.get/has`. C'était le seul moyen de lire un emplacement tant que
les cosmétiques étaient locaux ; il accusait désormais un code correct. Il
exige maintenant que l'emplacement soit **argument** d'une vraie lecture — pas
seulement présent quelque part dans un fichier, ce qui passerait sur un
commentaire.

**« les ailes ne sont dessinées que sur soi-même »** figeait comme invariant
la **limitation** qu'on venait de lever : un test qui rougit quand on répare
le défaut qu'il décrit. Il vérifie maintenant le partage des sources, et
qu'une entité non-joueur reste sans ailes.

## La boutique

Le badge « Visible en jeu » existait déjà par carte, mais on ne pouvait pas
filtrer dessus — avec 308 pièces dont 80 que rien ne dessine, le lire pièce
par pièce ne sert à rien. Deux filtres ajoutés (**rendu**, **budget**) et une
ligne de résumé qui suit le filtre : le compteur d'en-tête dit la collection
entière et ne bouge pas quand on filtre, il ne répond donc jamais à la
question qu'on se pose en filtrant.

`ShopManager` importe `RENDERABLE_SLOTS` au lieu d'en tenir une troisième
copie. L'interface en avait déjà une ; deux listes qui doivent rester
d'accord finissent toujours par diverger en silence.

## Vérification

Onze mutations, onze assertions distinctes en échec. **Quatre passaient
d'abord pour la mauvaise raison** : la cape non possédée était en fait écartée
par l'unicité d'emplacement, l'identifiant inconnu par la possession, et le
changement de cape n'était jamais observé. Une cinquième ne mutait rien —
l'unicité par emplacement vient de la clé de la `Map`, pas du `continue` qui
la précède, et le commentaire l'affirmait à tort.

`CosmeticLibraryTest` attaque la validation de chemin sur 23 cas. Retirer la
regex fait passer `/etc/passwd`.

**Limite assumée** : tout le Java est vérifié ici contre des déclarations
d'API reconstituées, pas contre les vraies classes de Minecraft. Seule la CI
le prouve, et seule une partie réelle prouvera le rendu.

## Le mensonge qui restait

Le badge de la boutique ne connaissait que deux états : « Visible en jeu » ou
« Launcher seulement ». Le second était **faux pour 64 pièces sur 80**.
`nametag`, `animation`, `hat`, `emote` ne font rien — ni en jeu, ni dans le
launcher. Seuls les 16 fonds sont réellement appliqués.

Un joueur achetait un chapeau 400 Ever Coins, lisait « Launcher seulement », et
ne voyait rien nulle part, sans aucun moyen de savoir que la pièce était
inerte. Le dépôt avait déjà tranché ce type de cas — trois mods dont le code ne
faisait rien ont été marqués INDISPONIBLE plutôt que laissés activables. Même
règle : **228 en jeu, 16 dans le launcher, 64 pas encore actives**, et la carte
le dit.

L'interface tenait par ailleurs sa propre copie de la liste des emplacements
rendus (`INGAME_SLOTS`), qu'un test devait comparer en permanence à
`RENDERABLE_SLOTS`. Elle a disparu : le cœur dit désormais, pièce par pièce, ce
qu'elle fait. Mieux vaut une source que deux listes à tenir d'accord — et
celle-ci ne connaissait de toute façon que deux états sur trois.

Au passage, le panneau d'aperçu promettait « S'affiche en jeu, **pour toi
seul** ». Ce n'est plus vrai depuis cette passe.

## État des tests

`npm run test:base` : **1876 assertions, 0 échec** (1804 avant).

---

# Vingt-et-unième passe — le registre avait cessé de suivre

*8 octobre 2026*

Demande : « revoit tout ton code encore et encore. améliore le. » Les passes
qui suivent ce document n'y figuraient plus.

## Le constat qui a motivé cette entrée

Ce fichier s'arrêtait à la vingtième passe, le 13 septembre. **Soixante-dix-huit
commits** ont atterri depuis. Plus personne ne pouvait dire ce qui avait été
passé au crible.

Ce n'est pas une négligence de forme : le dépôt se SERT de ce registre. L'en-tête
de `tests/modules-audites.test.js` raisonne dessus noir sur blanc — *« Neuf
d'entre eux — environ 1 900 lignes — n'avaient aucune mention dans AUDIT.md
après onze audits »*. Un registre périmé rend cette question insoluble : la
passe suivante refait le travail, ou saute une zone en croyant l'avoir vue.

Et aucun test ne s'en plaignait, parce qu'aucun ne le lisait.

## Ce qu'on ne fait pas, et pourquoi

On ne reconstitue pas les soixante-dix-huit entrées manquantes.

Les messages de commit de ce dépôt sont déjà des comptes rendus complets — ils
nomment le défaut, la mesure, l'épreuve et ce qui a été refusé. Les recopier ici
donnerait **deux sources pour une vérité**, c'est-à-dire exactement le défaut
que ces passes passent leur temps à retirer. Deux récits du même correctif
divergent au premier amendement, et l'on ne sait plus lequel fait foi.

Ce document reprend donc le rôle qu'il tenait réellement : le registre de ce qui
a été COUVERT, et l'index de là où le raisonnement se lit. Le détail est dans
`git log`.

## Ce que les sept passes du 7 et 8 octobre ont couvert

Les cinq premières répondaient à des demandes précises ; les deux dernières à
« revois tout ». Par zone, et dans l'ordre où le balayage les a prises :

| Zone | Résultat |
|---|---|
| Jeton de session dans `latest.log` | fermé — le jeu l'écrivait lui-même |
| Livraison empaquetée (`dist/`) | **quatre jours de travail n'arrivaient pas dans la partie** |
| Code mort JS, canaux IPC | 2 éléments morts sur 142 fichiers ; 65 canaux câblés des deux côtés |
| Méthodes publiques Java sans appelant | 43 → 6, chacune des six documentée |
| Imports inutiles | 13 retirés, aucun restant |
| Divergences entre les deux arbres | lissage des FPS, remise à zéro du combo, vignette, limite des repères, filtrage de la grille, `HitDelayMod` |
| Lecteur de code des tests (`codeSeul`) | **cachait les deux tiers de `main.js`** |
| Identifiants DOM, classes et jetons CSS | modale sans style ; 5 jetons inexistants, 31 emplois |
| Palette en deux langages | `LICHEN_D` divergeait ; le trio des seuils était désaccordé de 1,75× |
| Relais Cloudflare | **sain** — aucune fonction morte, onze routes rendues compte |
| Plugin Paper | **sain** — deux accesseurs sans appelant, documentés comme tels |
| Assertions creuses, tranches muettes | huit gardes se taisaient au lieu de tomber |
| Bornes de part et d'autre de la frontière | une borne écrite six fois, dont cinq sans nom |

Les deux lignes marquées **sain** comptent autant que les autres : une absence de
défaut, vérifiée, évite à la passe suivante de refaire le même balayage.

## Ce qui reste non balayé

- la logique interne des vingt-six modules de `core/`, au-delà du code mort ;
- celle de `renderer/`, au-delà du câblage vers le document et la feuille de
  style ;
- les neuf scripts de `tools/`.

## Le garde

`tests/journal-des-passes.test.js` compare la dernière date du registre à celle
du dernier commit — deux dates du DÉPÔT, jamais celle du jour, pour qu'un dépôt
au repos ne dérive pas tout seul. Au-delà de vingt-et-un jours de silence, il
rougit en disant quoi ajouter.

Il vérifie aussi que la numérotation des passes reste continue, sans doublon, et
que la dernière entrée du fichier porte le plus grand numéro : c'est la seule
chose qu'on puisse se tromper en ajoutant une entrée, et ce document est plein de
renvois d'une passe à l'autre.

Sa première version réclamait six passes titrées là où le document en titre
quatre — il mélange « audits » et « passes » — et rougissait donc sur un fichier
parfaitement sain. Un garde mal calibré se fait désarmer ; celui-ci ne compte
plus, il vérifie la continuité.

## État des tests

`npm run test:base` : **3625 assertions, 0 échec** (1876 à la vingtième passe).

Le nombre a presque doublé, et la moitié de cette hausse n'est pas du code neuf :
ce sont des gardes posés sur des chaînes qui existaient déjà et que rien ne
tenait.

---

# Vingt-deuxième passe — une intention enregistrée comme un fait

*9 octobre 2026*

Demande : « revoit tout ton code encore et encore. améliore le. », puis
« continue ». La vingt-et-unième passe nommait quatre modules de `core/` que
chacun **un seul fichier de test** couvrait, et les désignait comme la veine à
suivre. Elle est close.

## Le défaut de cette passe

Les cinq trouvailles sont une même phrase sous cinq formes : **le programme
inscrit ce qu'il voulait obtenir, et le relit comme ce qu'il a obtenu.**

C'est le cousin direct du défaut de signature de ce dépôt — une chaîne branchée
d'un seul côté. Là, un maillon manquait ; ici, le maillon écrit avant de savoir
si le suivant a tenu.

| Zone | Trouvaille |
|---|---|
| `core/DossiersJeu.js` | deux troncatures silencieuses : une liste plafonnée à 400 et une mesure arrêtée à 4000 entrées, toutes deux présentées comme complètes |
| `core/SkinInstaller.js` | **le profil annonçait le skin demandé avant de l'avoir** : un réseau coupé au moment d'un changement de skin figeait l'ancienne image pour toujours |
| `core/SurveillanceMods.js` | **une lecture qui échoue valait une preuve** : un jar verrouillé le temps d'un antivirus arrêtait la partie du joueur |
| `core/ProfilsMods.js` | **un profil nommé `__proto__` s'annonçait enregistré et ne l'était pas** ; trois noms hérités faisaient lever `appliquer` |
| `core/ShaderManager.js` | la même cause, un étage plus bas : une clef `__proto__` du fichier de shaders disparaissait à la réécriture — sous un en-tête qui promet de préserver les clefs non gérées |

### Ce qui distingue les deux moitiés

Les deux premières lignes trompent **l'affichage** : un chiffre inexact, une
liste amputée. Le joueur cherche ailleurs un monde qui est là, ou croit sa
partie presque vide.

Les trois suivantes trompent **le programme lui-même**, qui relit son propre
enregistrement comme un fait établi. Celle de `SurveillanceMods` est la plus
coûteuse, parce que ce module tue la session : il ne connaissait que deux
réponses — identique, différent — là où il lui en faut trois. La troisième est
« ne sait pas », et le module l'écrivait comme « a changé ».

## Les trois noms que l'objet JavaScript avale

Le nom d'un profil de mods est ce que le joueur tape. Or `profils["__proto__"]
= { … }` ne range rien : il remplace le prototype. `JSON.stringify` n'écrivant
que les propriétés propres, l'enregistrement rendait `{ ok: true }`, réécrivait
`config.json`, affichait une réussite — et ne gardait rien.

Trois conséquences de la même cause : `Object.keys` ne voyait pas ce profil,
donc la borne des douze pouvait être dépassée d'un cran ; tout nom hérité
d'`Object.prototype` (`constructor`, `toString`, `valueOf`…) rendait un objet
non nul, et `appliquer` — seule des trois fonctions à conclure l'existence
d'une lecture indexée, là où ses voisines demandent `hasOwnProperty` — levait
sur un `hud` absent ; et `Object.assign({}, src)`, qui écrit par affectation,
perdait une bascule portant ce nom.

`Object.create(null)` rend ces noms à leur condition de clefs. Le balayage qui
a suivi a montré que `main.js` était **sain** sur ce point : ses trois chemins
d'écriture exigent déjà `hasOwnProperty` avant d'indexer. Le résidu demande un
`config.json` édité à la main et coûte un réglage, pas une faille : il est
nommé ici plutôt que corrigé au prix d'une retouche de `readCfg`.

## Ce que les épreuves ont appris, et c'est le plus utile

Quatorze injections de défaut. **Quatre n'ont d'abord rien fait rougir**, et
chacune pour une raison différente :

- *la source du skin écrite avant le téléchargement* — l'injection était
  infidèle : mes propres chemins d'échec réécrivaient aussitôt la bonne
  valeur. Le défaut d'origine remis tel quel rougit trois assertions ;
- *la chaîne « illisible » rendue à la surveillance* — mes gardes donnaient le
  sentinelle à la main à `comparer`. Les deux moitiés étaient justes et rien ne
  vérifiait qu'elles se rejoignent : le défaut même que ce dépôt passe son
  temps à trouver ailleurs, dans le test cette fois. La lecture est devenue
  injectable, parce qu'un jar verrouillé ne se fabrique pas dans un test ;
- *`Object.assign` rendu à la copie des profils* — aucune de mes cartes
  d'essai ne portait de clef piégée ;
- *le test de vérité rendu à `appliquer`* — il **passe**, et c'est juste : la
  carte n'a plus de prototype, donc plus rien à confondre. Ce qui est gardé
  n'est pas le comportement, déjà porté par `Object.create(null)`, mais la
  symétrie des trois fonctions — pour qu'un lecteur n'ait pas à remonter
  jusqu'au prototype, et qu'une évolution de `lire` ne fasse pas revenir
  l'exception. Le dire vaut mieux que laisser croire à une couverture.

Et une épreuve a trouvé un manque dans un correctif de cette passe : le garde
des deux minuteurs du téléchargement de skin a vu que la réponse non-200
rejetait sans annuler l'échéance globale.

## Deux bornes de plus, sous un seul nom

`TAILLE_MAX` valait `512 * 1024` dans `SkinInstaller`, sous un commentaire qui
affirmait « même borne que la vérification de PNG ». C'était vrai et rien ne le
tenait ; le test portait **sa propre copie** du littéral. La borne s'appelle
`TAILLE_SKIN_MAX`, vit avec la vérification dans `auth.js`, et le test confronte
désormais les deux côtés au lieu de recopier le nombre. Même geste que la
vingt-et-unième passe sur les bornes de part et d'autre de la frontière Java.

De même, `BUDGET_PARCOURS` est nommé et exporté par `DossiersJeu` : un test qui
porte son propre `4000` cesse de prouver quoi que ce soit le jour où le budget
change.

## Le second balayage : une promesse qui ne répond jamais

Une promesse qui ne se résout ni ne se rejette ne produit ni erreur, ni
message, ni trace. L'interface attend, et le joueur n'a rien à signaler d'autre
que « ça ne marche pas ».

Le dépôt connaissait ce défaut et le disait noir sur blanc — le commentaire de
`versions-list`, dans `main.js`, le décrit mot pour mot et pose le minuteur qui
l'évite. Les dix-huit `new Promise` du code livré ont donc été passés un par
un, et **trois** n'avaient pas de filet.

| Site | Ce qui restait en suspens |
|---|---|
| `server-ping` (main.js) | le minuteur était désarmé **avant** la mise en forme : une `description` d'une forme inattendue, et la carte du serveur tournait sans fin |
| `getJson` (launcher.js) | **aucun minuteur**, et il est attendu par le lancement : un portail captif qui prend la connexion sans répondre laissait le launcher sur « Lancement… » pour toujours |
| `readBody` (api/server.js) | ni `end` ni `error` n'arrivent quand un client se tait après ses en-têtes ; la promesse survivait à la requête |

Le premier a été trouvé en remontant la liste des `catch` vides : 42 portent une
explication écrite, 6 n'en portaient pas, et cinq de ces six sont justes. Les
deux autres ont été trouvés par le garde lui-même — mon balayage manuel les
avait manqués, et celui d'`auth.js` que je croyais nu portait en réalité son
minuteur.

### Le garde est transversal, et c'est le point

Les trois défauts sont corrigés, et chacun pourrait avoir son assertion. Mais
c'est le **quatrième site**, celui que personne n'a encore écrit, qui compte :
une promesse se crée en une ligne, et rien ne rappelle au moment de l'écrire
qu'il lui faut une sortie garantie.

`tests/promesses-tenues.test.js` énumère donc tous les `new Promise` du code
livré et exige de chacun soit un minuteur, soit **une raison nommée** de s'en
passer. Les six dispenses — une liaison TCP locale, un flux de fichier,
`execFile` et son `timeout`, les deux modales qui attendent un humain, la
requête entrante qui reçoit toujours `close` — portent chacune son explication,
et le garde vérifie qu'elles visent encore du code : une dispense qui ne vise
plus rien dispenserait en silence un site disparu pendant que le vrai, déplacé,
repasserait inaperçu.

La dispense des modales ne se contente pas d'affirmer : un bloc vérifie que les
quatre sorties — Valider, Annuler, le voile, Échap — passent toutes par
`askFermer`, et que rien d'autre ne pose le résolveur.

Éprouvé en ajoutant une promesse neuve et nue dans `core/WalletManager.js` : le
garde la nomme, avec son fichier et sa fonction.

### Deux fautes dans le garde, trouvées par lui-même

Sa première version cherchait la première accolade après `new Promise(` — ce qui
marche pour `(resolve) => { … }` et pas du tout pour `(r) => setTimeout(r, ms)`,
qui n'en a aucune : elle attrapait l'accolade de la fonction suivante et rendait
vingt-six lignes étrangères. Le garde a donc signalé `sleep`, qui est pourtant un
minuteur à lui tout seul, et c'est ainsi que l'erreur s'est vue. Le comptage se
fait maintenant sur les parenthèses.

Et son bilan s'imprimait dans le `then` du dernier bloc asynchrone, alors que
deux blocs en portent : l'ordre des micro-tâches le voulait bien, mais un échec
arrivé après le bilan n'aurait été compté nulle part. Un test dont l'échec peut
passer inaperçu est exactement ce que ce fichier traque ailleurs.

## Le troisième balayage : le relais, écrit neuf fois

### Une origine, neuf copies

`https://evergreen-license-relay…workers.dev` était écrite **neuf fois dans six
fichiers** : les trois clients de `core/` (portefeuille, cosmétiques, amis), la
vérification de licence dans `auth.js`, quatre routes dans `main.js`, et le
script de fumée.

Le jour où le Worker passe derrière un nom de domaine — ce qui est déjà
envisagé, puisqu'il sert les versions — huit de ces neuf copies devraient être
retrouvées à la main. Celle qu'on oublierait ne produirait ni erreur ni
message : la fonctionnalité concernée continuerait simplement à interroger
l'ancien hôte, et paraîtrait « ne plus marcher » sans raison.

Elle vit maintenant dans `core/Relais.js`, seule, et un garde refuse la
dixième copie.

### Et la même fonction, trois fois, déjà divergée

Les trois clients portaient la même `call` de quatorze lignes, recopiée. Deux
des trois répandaient le corps de la réponse **après** avoir posé le verdict :

```js
return { ok: false, error: …, ...res.body };   // l'ordre était faux
```

Un corps portant `ok: true` sous un statut d'échec remettait donc `ok: true`
par-dessus, et le message d'erreur subissait le même sort. Le code appelant
lisait une réussite dans une réponse en échec — et il s'agit du **portefeuille
et de la boutique**.

Le répandage lui-même était voulu : le relais renvoie des champs utiles à côté
de l'erreur, un solde, un délai d'attente, et les perdre appauvrit ce qu'on
montre au joueur. Seul l'ordre est inversé. La troisième copie, celle des amis,
ne répandait rien : elle était correcte et perdait ces champs — trois copies
d'une vérité, trois comportements.

Au passage, `claimPlaytime` écartait bien `NaN` et les négatifs mais laissait
passer `Infinity`, que `JSON.stringify` écrit `null` : la réclamation partait
avec un champ illisible et échouait sans que le joueur sache pourquoi son temps
de jeu n'a rien rapporté.

### Le garde de livraison était branché d'un seul côté

Celui-là mérite d'être écrit en entier, parce qu'il est de ma main et qu'il
porte le défaut qu'il existe pour attraper.

`tests/livraison-a-jour.test.js` a été écrit à la dix-neuvième passe après que
**quatre jours de travail n'étaient jamais arrivés dans la partie**. Il
énumérait l'archive `app.asar`, puis vérifiait que chaque entrée correspondait
au fichier du disque.

Un module **neuf**, présent sur le disque et jamais empaqueté, n'était donc pas
dans l'archive — donc pas énuméré — donc pas comparé. Invisible. Or c'est la
panne la plus brutale possible : un module requis au démarrage et absent du
paquet fait planter le launcher à l'ouverture, alors que les sources tournent
parfaitement.

Le défaut s'est vu en créant `core/Relais.js` : le garde a signalé les cinq
fichiers modifiés et **n'a rien dit du nouveau**. Il compare maintenant dans
les deux sens, et éprouvé en déposant un module non livré, il le nomme.

### Et un garde qui tenait une orthographe

`chaines-relais` reconnaissait les appels relais de `main.js` au littéral
`workers.dev/…`. L'origine disparue, l'assertion a rougi sur un dépôt plus sain
qu'avant. Le marqueur est devenu `relais.url("/…")`, qui dit la même chose en
mieux — il nomme une intention au lieu de reconnaître un hôte. C'est le
troisième garde de ce genre repris cette semaine, et le motif est toujours le
même : une assertion qui porte une **orthographe** au lieu d'une propriété.

## Ce qui reste non balayé

- la logique interne de douze des vingt-cinq modules de `core/`, et les voici
  pour que la passe suivante n'ait pas a les recompter : `ApiManager`,
  `CosmeticCatalog`, `CosmeticInstaller`, `CurrencyManager`, `FabricInstaller`,
  `LocalApi` (dont seule la promesse a ete verifiee), `ModsParVersion`,
  `Profils`, `PromoCodeManager`, `SaveManager`, `ShopManager`, `cape-pack` ;
- `renderer/`, au-delà du câblage vers le document et la feuille de style ;
- les neuf scripts de `tools/`.

## Ce qui n'appartient pas au code

- La **signature de l'exécutable** reste absente, par décision explicite du
  propriétaire : il ne paie pas pour un certificat aujourd'hui. `npm run dist`
  le dit à chaque empaquetage, et le contrôle d'intégrité d'`app.asar` reste
  sans ancrage tant que c'est le cas.
- La **vérification en partie** ne peut pas être faite d'ici : lancer *Jouer*
  appartient au joueur.

## État des tests

`npm run test:base` : **3865 assertions, 0 échec** (3625 à la vingt-et-unième
passe).

La hausse tient presque entièrement à des gardes posés sur des chemins d'échec
— réseau coupé, fichier verrouillé, dossier illisible, nom avalé par le langage.
C'est là que ces cinq modules se taisaient.

---

# Vingt-troisième passe — la validation protégeait tout sauf la progression

*3 novembre 2026*

Demande : « continue la ou tu t'en était arrêter », puis une question sur l'état
de la boutique.

> Le balayage du relais, fait le même jour, est consigné à la fin de la
> vingt-deuxième passe : il y a été rangé avant que cette entrée existe.

## `SaveManager` — un champ décoratif coûtait cent heures de jeu

Le commentaire de `repair()` énonce la règle de ce module : **« la validation
doit protéger la progression, pas la détruire »**. Elle avait été appliquée au
temps de jeu et à l'équipement, et laissée de côté sur deux champs. Or un rejet
n'est pas un avertissement : `_recover` met le fichier **entier** en quarantaine
et repart à zéro — solde, temps de jeu, collection.

| Champ | Ce qu'il coûtait |
|---|---|
| `createdAt` illisible | le profil entier, pour une date qui « sert à l'affichage et à d'éventuelles migrations » de l'aveu du commentaire qui l'accompagne |
| `redeemedCodes` non tableau | le profil entier — alors que son **seul** consommateur, `PromoCodeManager`, le répare déjà de son côté en une ligne |

Deux modules, deux avis sur le même champ, et c'est le plus destructeur qui
parlait le premier. Les deux sont maintenant réparés avant validation, et le
reste du contrôle est intact : un solde négatif reste un rejet.

## `_recover` ne tenait pas la promesse de son propre en-tête

Il promet qu'on conserve le fichier fautif, « et que l'utilisateur qui perd sa
progression mérite au moins qu'il existe encore ». Le code essayait **un**
renommage, avalait l'échec dans un `catch` vide documenté comme un plus, puis
`save()` écrasait l'original.

Sous Windows le renommage échoue dès qu'un antivirus ou un autre processus tient
le fichier ouvert : le fichier à diagnostiquer disparaissait précisément quand
quelque chose allait mal. Deux tentatives désormais — renommage, puis copie, qui
n'a pas besoin de détacher le fichier de son nom — et si les deux échouent, le
retour porte `conserve: false` au lieu de se taire.

## Le taux de gain, et le bug que mon correctif a introduit

`repair()` plafonne le compteur de gains avec un `* 5` nu : **troisième**
écriture d'un taux nommé `COINS_PER_HOUR` ailleurs (`CurrencyManager`, et le
Worker). Si le taux changeait, le plafond serait calculé avec l'ancien — le
joueur recrédité pour du temps déjà payé, ou privé de tout gain futur.

En le prenant à sa source, je n'ai d'abord importé que le taux, laissant
`MS_PER_HOUR` indéfini : le calcul rendait `NaN`, la comparaison devenait
fausse, et **le plafond ne s'appliquait plus du tout**, en silence. La
vérification manuelle l'a vu ; aucun test ne l'aurait fait. D'où deux
assertions au lieu d'une : la valeur, et le fait qu'elle s'applique.

## État des lieux de la boutique

292 articles : treize catégories de seize styles, plus 84 capes illustrées.

| Rendu | Articles | Besoin en images |
|---|---|---|
| Texture plate | 116 (capes illustrées, ailes, chapeaux) | **116 fournies, aucune manquante** |
| Particules et dessin procédural | 160 (auréoles, particules, compagnons, émotes, éliminations, traînées, empreintes, animations, étiquettes, viseurs) | aucun |
| Dégradé dans le launcher | 16 fonds | aucun (images possibles plus tard) |

### Une erreur de cette passe, corrigée le jour même

J'ai d'abord écrit ici que les **fonds de launcher** étaient « achetables,
équipables, et ne font rien ». **C'était faux**, et il faut le dire plutôt que
de l'effacer : la fausse piste aurait coûté à la passe suivante le temps de
re-chercher, et au propriétaire seize images inutiles.

`applyTheme()`, dans `renderer/app.js`, pose bien un dégradé sur `#bgTint`
depuis les deux couleurs du style, plus un liseré sur le rail. Elle est appelée
à quatre endroits — au démarrage, et après chaque équipement. `#bgTint` existe
dans le document, le CSS l'anime, et `tests/run.js` vérifie déjà que le dégradé
est posé puis retiré. **La chaîne est complète et gardée.**

Ce qui m'a égaré : `core/CosmeticInstaller.js:88` renvoyait à une fonction
nommée `appliquerFond`, qui n'a jamais existé sous ce nom. J'ai cherché ce nom,
ne l'ai pas trouvé, et j'ai conclu de son absence celle de la fonctionnalité —
**en prenant une orthographe pour une propriété**, le défaut même que les trois
dernières passes ont corrigé dans des tests. Le renvoi est maintenant juste.

Un renvoi périmé coûte plus cher qu'un renvoi absent : il se vérifie, et il
répond faux.

### Ce qui reste, vérifié cette fois

| Famille | Rendu réel | Ce qui manque |
|---|---|---|
| Ailes | texture posée sur un `PlaneGeometry` | aucun volume |
| Compagnons | **une seule particule en orbite** | la créature que le nom promet |
| Viseurs | **4 formes** (`BRACKETS`, `CARDINALS`, `RING`, `CORNERS`) pour 16 articles | 12 articles ne diffèrent que par la couleur |

Et seize **capes classiques** dorment dans `assets/cosmetics/capes/`, déclarées
par un `assets/cosmetics/index.json` que **personne ne lit** et absentes du
catalogue : seize textures dessinées, livrées au joueur, invisibles en boutique.
Celle-là demande une décision du propriétaire, pas du code : ce sont ses
dessins.

# Vingt-quatrième passe — les compagnons deviennent des créatures

*3 novembre 2026.*

Ligne du tableau précédent : « Compagnons — une seule particule en orbite — la
créature que le nom promet ». Elle est à moitié tenue, et c'est la moitié qu'il
faut nommer précisément.

### La livraison, et ce que valait ma vérification

Quarante-huit modèles voxel sont arrivés : seize styles × trois silhouettes
(`sprout`, `guardian`, `wisp`), chacun une liste de dix boîtes et un atlas
64×64. Ils vivent dans `assets/cosmetics/pets/`, leurs scripts de peinture dans
`tools/pets-sources/` — qui ne part pas dans la livraison.

À la passe précédente j'avais validé un atlas en **comptant** ses pixels
opaques : 460 là où le dépliage en exigeait 460. C'était insuffisant, et je ne
l'avais pas dit. Un compte juste par coïncidence passe. Le contrôle compare
maintenant **l'ensemble** des pixels peints à l'ensemble réclamé par le patron :
ni trou, ni débordement. Sur les 48 atlas, 4860 contrôles, zéro écart.

Et le vérificateur a été **éprouvé** : sept altérations délibérées — un `uv`
décalé d'un pixel, une boîte poussée hors de l'atlas, un `box_net` qui ne suit
plus sa boîte, un pixel du patron laissé transparent, un pixel peint hors du
patron, une silhouette recopiée, un manifeste qui ment — rougissent toutes les
sept. Un contrôle qui ne rougit jamais ne prouve rien ; celui-là, si.

### Le dépliage était déjà écrit, et c'était tout l'enjeu

La contrainte imposée au fournisseur était la convention « Box UV » de
Minecraft. Ce n'était pas une préférence : `limbUV`, dans
`renderer/character-viewer.js`, l'applique **depuis toujours** aux parties du
corps, parce que c'est le format des skins. `attacherCompagnon` n'écrit donc
aucun code UV — il appelle `applyBoxUV(geo, limbUV(...))`, exactement comme une
jambe.

La même règle vit maintenant à quatre endroits : le viewer, `zonesDepliage`
dans `core/ModelesCompagnons.js`, `uvrect` dans l'exporteur Blender, et un
**témoin littéral** dans `tests/modeles-compagnons.test.js`, recopié de la
spécification. Les trois premiers sont comparés au quatrième. La duplication est
volontaire : vérifier le code avec lui-même ne prouve rien.

### L'asymétrie qu'il faut garder sous les yeux

**L'aperçu de la boutique affiche la créature. Le jeu, non.** Il en reste à
`emitPet` et à sa particule. Porter les modèles côté mod demande une passe Java
— un `ModelPart` par boîte, une texture enregistrée, un rendu accroché au
joueur — **et une reconstruction du jar par Gradle**, sans quoi rien n'arrive
chez le joueur : `tests/mods-jar-1-21.test.js` existe précisément parce que ce
défaut s'est produit deux fois.

Écrire du Java sans reconstruire le jar aurait été le défaut maison dans sa
forme la plus pure : une chaîne branchée d'un seul côté. L'asymétrie est donc
inscrite dans l'en-tête de `core/ModelesCompagnons.js` et gardée par un test
qui tombera le jour où le mod rendra les modèles.

### Une limite des textures, à dire plutôt qu'à découvrir

Les atlas sont **ombrés, pas dessinés** : chaque face reçoit un aplat, une arête
claire, une arête sombre et un pixel de rehaut. **Sans yeux ni museau.** À la
taille où un compagnon est vu — sept pixels, en orbite — c'est lisible ; de près
c'est une bestiole sans visage. Ce n'est pas un bogue de rendu, et quelqu'un le
chercherait comme tel.

### Le choix de la silhouette, et pourquoi il n'est pas dans le catalogue

`CosmeticCatalog` croise 13 catégories × 16 styles ; il ne connaît pas la
notion de silhouette. La table vit donc dans `core/ModelesCompagnons.js` :
`guardian` pour les styles qui portent une armure (`emerald`, `ice`, `dragon`,
`mystic`, `cyber`), `wisp` pour ceux qui ne touchent pas le sol (`fire`,
`galaxy`, `crystal`, `shadow`, `lightning`, `ocean`), `sprout` pour les cinq
autres. Les **32 silhouettes restantes** ne sont pas perdues : elles sont sur le
disque, vérifiées par la suite, et deviennent des articles le jour où le
propriétaire le décide.

### Trouvé en passant : le même viseur, deux dessins selon la version

En vérifiant une ligne du tableau précédent — « Viseurs : 4 formes pour 16
articles » — j'ai regardé les **deux** arbres de mods au lieu d'un seul. Ils ne
dessinent pas la même chose :

| | Ornements | Styles nommés |
|---|---|---|
| `mods-source` (1.8.9) | **huit** | les seize, un par un |
| `mods-source-1.21` | **quatre** | douze, cinq tombant dans le `default` |

**Neuf styles sur seize** changent donc de forme selon la version du jeu.
`sakura` donne des pétales en 1.8.9 et un anneau en 1.21 ; `emerald` un losange
d'un côté, des crochets de l'autre. Même pièce, même nom, même prix.

Et les deux fichiers se justifient mutuellement du contraire. La 1.21 écrit
« inventer seize formes distinctes lisibles sur une vingtaine de pixels
donnerait surtout seize taches » ; la 1.8.9, « huit formes pour seize styles,
accordées à la nature du style ». La seconde a été écrite après, et rien n'est
remonté vers la première.

La 1.21 porte en plus un `case "ember"` qui ne peut jamais correspondre : la
pièce s'appelle `crosshairs.fire`. Branche morte, et signe que la table a été
écrite de mémoire plutôt que depuis le catalogue.

**Ma propre ligne « 4 formes » était donc fausse** — exacte pour la 1.21, fausse
pour la 1.8.9. J'avais lu un arbre et conclu pour les deux. Le libellé
`"CosmeticCrosshairMod": "quatre ornements déjà dessinés à la main"` dans
`tests/hud-style.test.js` disait la même chose, en décrivant le fichier 1.8.9
qui en a huit. Corrigé.

### Pourquoi je n'ai pas corrigé le Java

Porter les quatre formes manquantes est une poignée de lignes. Mais le jar livré
est construit par Gradle, et `tests/mods-jar-1-21.test.js` compare la source
embarquée dans le jar à la source écrite sur le disque. Tentative faite, échec
nommable :

```
Could not resolve net.fabricmc:fabric-loom:1.18.2
Dependency requires at least JVM runtime version 25. This build uses a Java 21 JVM.
```

Le registre notait déjà un blocage de ce genre en septembre (loom 1.7.4, réseau
absent) ; celui-ci est différent et plus net : **il manque un JVM 25**. Le JDK 21
présent compile les mods contre les stubs — `npm run test:java` passe — mais il
ne peut pas faire tourner Loom.

Écrire du Java sans reconstruire le jar aurait donné une correction qui n'arrive
jamais chez le joueur, un test rouge, et l'illusion du travail fait. Donc :
mesuré, nommé, gardé. `tests/viseurs-deux-arbres.test.js` chiffre l'écart style
par style et refuse qu'il grandisse ou qu'on l'oublie — le jour où la 1.21
reçoit les quatre formes, il réclamera lui-même qu'on vide sa table.

C'est la même raison qui laisse les compagnons hors du jeu. Un JDK 25 débloque
les deux d'un coup.

### Et un défaut que j'ai introduit dans mon propre test

Mon premier contrôle « les modèles partent dans la livraison » cherchait la
chaîne `assets` dans le texte de la liste `IGNORE` de `build-exe.js`. Il la
trouvait **dans un commentaire**, et rougissait sur une livraison correcte.
Encore une orthographe prise pour une propriété. Le contrôle extrait maintenant
les motifs réels et les applique à de vrais chemins.

## État des tests

`npm run test:base` : **3987 assertions, 0 échec**.

---

# Vingt-cinquième passe — deux filtres câblés partout sauf au milieu

*3 novembre 2026.*

Au tour de `core/ShopManager.js`, le module qui porte le travail de boutique de
la passe précédente. Ce que j'y cherchais : les chaînes branchées d'un seul
côté, puisque c'est le défaut maison. J'en ai trouvé une, et elle était
exemplaire.

### Le défaut : cinq maillons, le troisième cassé

La boutique a deux filtres ajoutés en septembre — « Visible en jeu » et « Dans
mon budget ». Voici leur chaîne :

| maillon | ce qu'on y lit | état |
|---|---|---|
| `renderer/index.html` | `<select id="shopRendu">` | le choix existait |
| `renderer/app.js` | `shopQuery()` → `{ effet, affordable }` | ils étaient lus |
| `main.js` → `shop-list` | six champs recopiés sur huit | **ils étaient jetés** |
| `core/ShopManager.list()` | `if (q.effet)`, `if (q.affordable)` | ils étaient implémentés |
| `tests/boutique-filtres.test.js` | `shop.list({ effet })` | ils étaient testés |

Le pont recopiait la requête champ par champ et en avait oublié deux. Mesuré sur
le vrai catalogue : choisir « Actif dans le launcher » rendait les 292 pièces au
lieu de 16 ; « Dans mon budget », les 292 au lieu de 88 avec trois cents coins.
Le joueur cliquait, rien ne bougeait, et rien ne s'affichait comme une erreur —
puisqu'il ne s'était rien passé.

### Pourquoi le test ne pouvait pas le voir

`tests/boutique-filtres.test.js` monte le vrai `index.html`, le vrai `app.js`
dans jsdom et la vraie boutique derrière. Son préambule dit « un double du
catalogue mentirait sur les nombres ». Il a raison sur le catalogue. Mais il
branchait :

```js
shopList: async (q) => shop.list(q),
```

Un double de pont **plus généreux que le vrai**. Il éprouvait l'interface, le
balisage, le cœur et les nombres — tout sauf le seul maillon cassé. Un test
complaisant est pire qu'un test absent : il occupe la place.

### La correction : une seule liste, et le vrai pont dans le test

La liste des champs vit désormais dans `requeteSure()`, exportée par
`ShopManager`. `main.js` l'appelle, le double de pont des tests l'appelle. Il
n'y a plus deux listes à garder d'accord — ce qui est la seule correction qui
tienne, parce qu'« ajouter le champ manquant » aurait laissé le prochain ajout
tomber exactement de la même façon.

`tests/boutique-chaine-filtres.test.js` garde la chaîne. Il **n'écrit nulle part
la liste des filtres** : il la déduit de trois endroits — ce que `shopQuery()`
produit, ce que `requeteSure()` garde, ce que `list()` lit — et exige l'accord
dans les deux sens. Un filtre ajouté à l'un des trois sans les autres le fait
rougir, quel que soit son nom.

Et il **appelle le vrai pont**, extrait de `main.js` par un nouveau
`extraireHandlerIpc()` dans `tests/helpers/source-js.js`, plutôt que d'en lire
l'orthographe. `chaines-ipc.test.js` vérifie depuis longtemps que chaque canal
invoqué existe ; il ne pouvait pas voir qu'un canal existant *perd la moitié de
ce qu'on lui confie*.

### Quatre autres choses trouvées en chemin

**Un filtre mort.** `list()` lisait aussi `q.rendered`, en booléen, que personne
n'envoyait : `effet` l'avait remplacé sans qu'il soit retiré. Deux filtres pour
une idée, dont un inerte.

**« 296 / 292 » affiché au joueur.** `stats()` comptait le coffre pour `owned`
et le catalogue pour `total` et `value`. Les deux bases divergent dès qu'une
pièce quitte le catalogue sans quitter le coffre — ce que `oublierPiecesDisparues()`
fait **exprès** quelques lignes plus haut, et à raison : le joueur a payé. Mais
`stats()` n'avait pas été mis au courant. Quelqu'un qui possédait les seize
capes unies lisait « 296 / 292 » dans l'en-tête et un avancement de 101 %. Tout
compte sur la même base désormais, et `horsCatalogue` dit à part les pièces
payées que le catalogue ne propose plus — les taire aurait effacé de l'écran une
chose qui a coûté des coins.

**L'ordre des raretés écrit deux fois.** Une table `{ common: 0, rare: 1, … }`
en dur dans `list()`, doublant `RARITIES` — dans le fichier qui s'ouvre sur
« deux listes qui doivent rester d'accord finissent toujours par diverger en
silence ». Une rareté ajoutée et oubliée ici ne levait rien : `RANG[x]` valant
`undefined`, la différence donnait NaN, le `|| a.price - b.price` l'avalait, et
la pièce se faisait trier **au prix** contre les autres — un comparateur non
transitif, donc un ordre qui dépend de l'algorithme de tri.

**Une pièce qui disparaissait sans un mot.** Quand le serveur annonce une pièce
que le catalogue embarqué ne connaît pas, `grant()` la refusait, la boucle de
retrait ne la voyait pas non plus — elle n'est pas dans le coffre local — et
aucune ligne n'en gardait trace. Elle est journalisée maintenant, une fois par
liste et non à chaque relevé.

### Des nombres qui avaient vieilli sans bruit

« 308 pièces dont quatre-vingts que rien ne dessine » : juste le jour de son
écriture, faux des deux côtés ensuite. Le retrait des seize capes unies a ramené
le catalogue à **292**, et le rendu de soixante-quatre pièces a ramené les
non-dessinées à **16** — les fonds de launcher, et eux seuls. Même chose pour
« 224 cartes », qui datait des quatorze catégories. Corrigé dans sept fichiers.

Le garde ne vérifie pas une orthographe : il exige que **tout nombre présenté
comme un compte de pièces corresponde à un compte réellement mesurable** sur le
catalogue. « 208 pièces » (la grille) et « 276 pièces » (celles que le jeu
dessine) passent donc ; 224 et 308 ne correspondent à rien et rougissent. Sa
limite est nommée dans le fichier : il ne lit que les chiffres, et deux « trois
cent huit » s'étaient glissés en lettres.

### Les dix épreuves, dont une qui m'a corrigé

Chaque défaut a été remis en place pour vérifier que le test le voit. Dix sur
dix rougissent — mais pas du premier coup.

Mon contrôle sur les raretés était `!/const rank = \{/.test(shopSrc)`. L'épreuve
l'a pris en défaut : remettre la table en dur **anonyme**, à l'intérieur du
comparateur, passait. Il mesurait l'absence d'un nom, pas la présence d'une
règle. Il ajoute maintenant une rareté à `RARITIES` pour de bon, recharge le
module, trie, et restaure.

Et la correction de ce contrôle a elle-même échoué une fois : mes trois pièces
d'essai donnaient `mythique` à dix coins, si bien que le repli sur le prix la
plaçait en tête — **à la bonne place, pour la mauvaise raison**. Les prix sont
désormais choisis contre le résultat attendu.

## État des tests

`npm run test:base` : **4056 assertions, 0 échec**.

---

# Vingt-sixième passe — les compagnons ouvrent les yeux

*3 novembre 2026.*

Première étape de la feuille de route : les visages. La passe précédente avait
livré quarante-huit créatures sans yeux ni museau, et c'était écrit noir sur
blanc dans le registre. C'est fait, et sans attendre personne.

### Il n'y avait pas besoin d'un fournisseur extérieur

Le retour préparé pour ChatGPT demandait une passe de détail sur les
quarante-huit atlas. Elle n'exigeait en réalité rien d'autre que savoir écrire
un PNG : `zlib` est dans la bibliothèque standard de Node, un PNG non filtré
tient en trente lignes. `tools/png-io.js` lit et écrit, et refuse bruyamment
tout ce qui n'est pas du 8 bits RGBA non entrelacé — un décodeur qui devine
rend des pixels faux sans le dire, et c'est le pire défaut possible pour un
outil qui réécrit le fichier qu'il vient de lire.

`tests/helpers/png.js` reste à sa place, et reste **indépendant**. Vérifier le
travail d'un outil avec le décodeur de cet outil ne prouve rien : une erreur de
lecture commune aux deux passerait inaperçue. Les deux décodeurs ont été
confrontés sur un même fichier avant toute écriture — 668 pixels opaques, zéro
désaccord.

### La contrainte, et pourquoi elle tient

La passe ne change **que des couleurs**, à l'intérieur de pixels déjà peints.
Aucune boîte, aucun `uv`, aucun pixel hors du patron. Le contrôle fort de la
passe précédente — l'ensemble exact des pixels opaques doit égaler celui que le
dépliage réclame — est donc resté vert sans une retouche, ce qui était tout
l'intérêt de le formuler ainsi.

L'outil ne s'en remet d'ailleurs pas au test : il refuse lui-même de peindre un
pixel transparent. Mieux vaut un visage incomplet et signalé qu'un atlas
invalide.

### Trois erreurs que l'aperçu et le test m'ont fait corriger

**La bouche sur l'arête d'ombre.** Ma règle « descendre la bouche d'un cran
quand elle touche la ligne des yeux » la posait, sur une tête de quatre de
haut, exactement sur l'arête sombre que les scripts de base peignent en bas de
chaque face. Elle s'y confondait. Yeux et bouche adjacents valent mieux : à
quatre pixels de haut, il n'y a pas la place de faire autrement.

**Le placement des yeux, jugé trois fois sur planche-contact.** Un visage se
juge à l'œil, pas au tableau de mesures. J'ai donc assemblé les quarante-huit
faces agrandies en une planche et regardé :

| placement | mesure | ce que montre la planche |
|---|---|---|
| marge nulle, yeux écartés au maximum | le meilleur contraste | l'œil au bord se confond avec le contour : une **encoche**, un coin arraché |
| marge d'un pixel, avec bouche, sur une tête de 4 | correct | l'intérieur ne fait que 2×2 : yeux et bouche l'occupent en entier, un **carré uniforme** |
| marge d'un pixel, **sans** bouche sous cinq de large | correct | deux yeux dans une tête qui garde son relief — retenu |

Le chiffre disait oui à la première, l'image disait non. C'est l'image qui
tranche. Sur une face de quatre de large il n'y a pas la place d'un museau, et
le dire vaut mieux que de produire un bloc illisible : trente-deux compagnons
ont deux yeux et pas de bouche, seize ont les deux.

**L'œil invisible.** Le défaut le plus intéressant, et c'est le test qui l'a
trouvé. La couleur était dérivée de la **dominante de la face** — qui ne dit
rien de ce qui touche le pixel. Or les arêtes sont justement ce qui s'écarte le
plus de la dominante, et l'œil, placé à un pixel du bord, en touche toujours
une. Mesures avant correction :

| compagnon | écart de luminance avec le voisin |
|---|---|
| `pets.dragon.guardian`, œil gauche | **0** — fondu dans l'arête d'ombre |
| `pets.sakura.guardian`, bouche | **4** — autant dire rien |

La couleur se choisit désormais **contre les voisins réels** : les deux
directions sont essayées à tous les paliers, et celui qui maximise l'écart
minimal gagne. J'avais d'abord verrouillé la direction, par peur qu'une
optimisation libre ne donne un gris moyen — mathématiquement le plus éloigné de
tout, et qui ne ressemble à rien. La peur était mal placée : les candidats ne
sont pas une plage continue mais quelques paliers francs, dont aucun n'est un
gris. Le verrou, lui, coûtait cher — sur une face de quatre par quatre les deux
arêtes occupent six pixels chacune, la dominante se décidait à l'égalité, et
`pets.ocean.sprout` recevait un œil presque blanc à vingt-trois points de son
voisin quand un œil sombre en obtenait cinquante-trois.

Après correction : **l'œil le moins contrasté garde 42 points**, la bouche la
moins marquée 27. Les deux yeux de chaque créature ont la même couleur — elle
est calculée contre les voisins des **deux**, parce qu'une bête avec deux yeux
de couleurs différentes est un défaut plus visible que celui qu'on corrige.

Et l'identité est tenue : trente couleurs d'œil distinctes pour seize styles,
chacune dérivée de sa palette. Œil blanc sur le dragon magenta, œil noir sur
l'océan clair, jamais un noir universel plaqué sur tout le monde.

### Le piège de l'idempotence, et pourquoi elle ne suffisait pas

Ma première écriture dérivait la couleur du pixel **qu'on recouvre** : juste au
premier passage, faux au second, puisque le pixel local était alors déjà l'œil.
La référence est donc devenue la dominante de la face, calculée en excluant les
positions du visage — elle ne bouge pas d'un passage à l'autre. Vérifié au
niveau des octets.

**Et cela ne suffisait pas.** La passe repartait de l'atlas livré, ce qui est
idempotent tant que les positions ne changent pas. Le jour où j'ai déplacé les
yeux — dès la première relecture de la planche — les anciens sont restés :
`pets.sakura.sprout` s'est retrouvé avec **quatre yeux**, deux neufs sur les
arêtes et deux résidus presque noirs au centre, que plus rien ne venait
effacer.

Le contrôle ne le voyait pas, et il avait raison de son point de vue : rejouer
la passe ne touchait pas aux résidus, puisqu'ils ne sont pas aux positions du
visage. Une propriété vraie — l'idempotence — en cachait une fausse.

Les quarante-huit atlas **sans visage** sont donc archivés sous
`tools/pets-sources/<style>/<variante>/base_atlas.png`, à côté du script qui
les a produits. La passe lit la base, peint, écrit dans `assets/` : le résultat
ne dépend que du code, jamais de ce qui s'y trouvait avant, et déplacer un œil
redevient sans conséquence.

Le test compare donc l'atlas livré à **`passe(base)`**, et non plus à
`passe(livré)`. Il vérifie en plus qu'aucune base n'est déjà peinte — sans
quoi tout serait vrai pour une mauvaise raison. Un atlas régénéré par son
script Python, qui ne connaît pas les visages, fait rougir la suite avec la
commande à taper dans le message d'échec.
`tools/pets-sources/LISEZ-MOI.txt` décrit les deux étages de la chaîne.

### Une limite levée laisse un test, pas un commentaire

Le contrôle de la passe précédente cherchait la phrase « sans yeux ni museau »
dans ce registre. Il serait **encore vert** aujourd'hui : le journal garde ce
constat à sa date, et c'est normal — on ne réécrit pas un journal. Il
garderait donc une affirmation devenue fausse, exactement ce que ce document
reproche ailleurs au code. Il vérifie maintenant que le garde des visages
existe et qu'il tourne dans la suite.

### Les dix épreuves

Atlas régénéré sans visage, résidu d'un ancien visage dans la face, œil qui
cesse de contraster, visage glissé sur l'arête d'ombre, œil posé sur l'arête
latérale, yeux asymétriques, passe non idempotente, garde pixel retiré, chaîne
de production effacée du LISEZ-MOI, un seul œil au lieu de deux : les dix
rougissent.

Trois ne rougissaient pas au premier essai, et le diagnostic valait chaque
fois la peine, parce que **mes altérations étaient inopérantes, pas le test
aveugle** :

- supprimer l'exclusion du visage du calcul de la dominante ne changeait
  aucune couleur sur ces quarante-huit cas ;
- calculer les voisins d'un seul œil donnait le même palier que les deux ;
- faire repartir la passe du résultat précédent ne produit de résidu que si
  les positions changent — sans quoi le résultat est identique.

Il a fallu écrire les vraies pannes pour éprouver quoi que ce soit : la couleur
dérivée du pixel recouvert, une couleur calculée par œil, et un pixel parasite
posé à la main dans la face. Une épreuve qui ne produit pas le défaut qu'elle
annonce ne prouve rien, et son vert est tentant à compter comme une réussite.

### Ce qui reste, et ce qui bloque

Les créatures ont un visage dans l'**aperçu de la boutique**. En jeu, elles en
sont toujours à leur particule : le rendu des modèles voxel demande du Java, et
`fabric-loom 1.18.2` exige un JVM 25 quand la machine a un JDK 21. Rien n'a
changé de ce côté, et rien ne changera avant cette installation.

## État des tests

`npm run test:base` : **4079 assertions, 0 échec**.

---

# Vingt-septième passe — la cape remplaçait le skin, et le Java se compilait depuis toujours

*3 novembre 2026.*

Le propriétaire a lancé le jeu et envoyé une capture : ailes visibles, compagnon
en fumée, **cape activée et invisible**. Les deux premiers points étaient connus
et écrits. Le troisième était un bogue.

### Ce que j'avais écrit, et qui était faux

Deux passes durant, le registre a porté ceci : « aucun Java n'est livrable,
`fabric-loom 1.18.2` exige un JVM 25 et la machine a un JDK 21 ». J'avais
mesuré l'échec sur `mods-source-1.21` et conclu pour **les deux** arbres.

Les deux arbres n'utilisent pas le même Loom :

| arbre | loom | JVM exigé | compile ici |
|---|---|---|---|
| `mods-source` — LegacyFabric 1.8.9 | **1.7.4** | 21 | **oui** |
| `mods-source-1.21` — Fabric 1.21.11 | 1.18.2 | 25 | non |

Un seul `./gradlew build --offline` dans l'autre dossier suffisait, et il rend
zéro. Le joueur joue en 1.8.9 — l'arbre qui compile. J'ai donc écarté pendant
deux passes des chantiers parfaitement faisables, en invoquant un blocage que
je n'avais jamais vérifié de ce côté-là. C'est le défaut maison dans sa forme
la plus coûteuse : une conclusion tirée d'un seul bout d'une chaîne qui en a
deux, et le plus gênant est que je passe mon temps à corriger cette forme-là
chez les autres.

### La cape : le mixin s'appliquait sur la mauvaise méthode

Tout était juste côté launcher, vérifié un par un : `capes/active.png` écrit et
conforme au patron, `equipped.json` déclarant la pièce, `modelPart_cape:true`,
mod `cosmeticcape` activé, mixin résolu par le refmap.

Le défaut est dans le mapping yarn de LegacyFabric 1.8.9, qui **inverse deux
noms**. Relevé au désassembleur sur le jar mappé :

```
getCapeId()  ->  PlayerListEntry.getSkinTexture()     le SKIN
getSkinId()  ->  PlayerListEntry.getElytraTexture()   la CAPE
```

« getElytraTexture » ne désigne aucune élytre — elles n'existent pas en 1.8.9 ;
c'est le champ de la cape sous un nom d'une version ultérieure. Et
`CapeFeatureRenderer.render()`, le code qui dessine réellement la cape, appelle
`getSkinId()` **deux fois** et n'appelle jamais `getCapeId()`.

Le mod remplaçait donc le skin. La cape ne pouvait pas apparaître.

### Pourquoi rien ne le voyait

Trois gardes ont regardé ce mixin sans rien dire, et chacun avait sa raison :

- le **refmap** résolvait la cible : `getCapeId` existe, donc aucune erreur ;
- `require = 0` rend une cible manquée silencieuse — mais ici elle n'était pas
  manquée, elle était **atteinte**, au mauvais endroit ;
- `mods-jar.test.js` compare la source au jar : les deux étaient d'accord sur
  la mauvaise cible.

Pire, `remaining-mods.test.js` **affirmait** : « vise getCapeId(), le nom réel
de l'Identifier de cape en 1.8.9 ». Une croyance encodée en test. Elle
n'empêchait pas l'erreur, elle empêchait de la corriger.

`tests/mixin-cible-cape.test.js` ne vérifie plus un nom : il désassemble
`CapeFeatureRenderer` dans le jar Minecraft et exige que le mixin vise la
méthode que ce renderer appelle vraiment, quel que soit son nom dans le mapping
du jour. Quand le jar mappé est absent de la machine, il le **dit** au lieu de
se déclarer vert.

### Les seize capes classiques reviennent

Elles étaient sorties du catalogue sur décision du propriétaire, pour un motif
juste : leur vignette était un dégradé à deux couleurs quand les capes
illustrées montrent leur dessin. Le motif portait sur la **vignette**, pas sur
la texture — les seize PNG portent chacun un vrai motif, 372 pixels au patron
exact d'une cape, de dix-sept à quarante couleurs.

Leur vignette montre désormais ce dessin, par le même chemin que les illustrées.
Le catalogue repasse à **308 pièces**, la grille à 224.

Deux gardes avaient remplacé un contrôle de collision par un constat
d'absence — « il n'y a plus deux sources à départager » — en annonçant
eux-mêmes ce qui arriverait si une catégorie revenait. Elle est revenue. Le
contrôle original est rétabli, et il est plus fort : `capes.emerald` et
`capesart.emerald` coexistent, leurs fichiers ne doivent jamais se confondre,
et le test l'éprouve dans les deux sens.

Trois tests désignaient par ailleurs `capes.lightning` ou `capes.emerald` comme
« pièce disparue du catalogue ». Ces identifiants sont redevenus vivants, et les
tests rougissaient sur un catalogue sain. Ils emploient maintenant des
identifiants qui ne peuvent pas ressusciter.

## État des tests

`npm run test:base` : **4013 assertions, 0 échec**.

---

# Vingt-huitième passe — les compagnons deviennent des animaux

*3 novembre 2026.*

Le propriétaire a mis côte à côte l'aperçu de sa boutique et les compagnons
d'un gros serveur : un carlin, un shiba, un panda, un pingouin. Puis sa
question : « c'est quoi ce compagnon ? ».

Il avait raison. Les quarante-huit modèles livrés étaient **trois silhouettes
abstraites** — un noyau, une tête, des rubans — déclinées en seize couleurs. Le
mot « compagnon » promet un animal, pas un assemblage de cubes recoloré.

### Quatorze espèces, décrites comme des anatomies

`tools/animaux/especes.js` décrit des **anatomies**, pas des couleurs : renard,
loup, carlin, chat, panda, ourson, manchot, hibou, lapin, dragonnet, tortue,
axolotl, singe, et un seul esprit non figuratif pour les styles qui n'ont pas
d'animal évident.

Chaque boîte porte un **rôle** — corps, museau, patte, accent — et c'est le
rôle qui prend sa couleur dans la palette du style. Un renard est un renard
dans les seize styles sans être décrit seize fois.

Le générateur calcule ce qui ne doit jamais être écrit à la main : le placement
des faces dans l'atlas (un rangement en étagères, tri total pour que deux
exécutions donnent le même fichier) et l'ombrage — arête claire en haut, sombre
en bas. Les `uv` écrits à la main, c'était quarante-huit occasions de se tromper
d'un pixel.

### Ce qu'un tableau de mesures ne dit pas

La leçon de la passe précédente a servi : un chiffre ne dit pas si un renard
ressemble à un renard. `tools/apercu-compagnons.js` projette les modèles et
peint leur atlas réel — une erreur de dépliage se verrait.

La première planche était en vue de **face**, et c'était l'erreur : de face,
tous les quadrupèdes se ressemblent. De profil, on voit le museau, les pattes,
la queue. Trois défauts sont apparus aussitôt :

| vu sur la planche | corrigé |
|---|---|
| les queues partaient à l'horizontale comme des perches | queue de chat **dressée**, queue de renard courte et relevée |
| `shadow` disparaissait sur le fond sombre de la boutique | plancher de luminosité sur la couleur principale, **teinte conservée** |
| l'axolotl était une galette | corps et tête relevés d'un pixel |

### Une règle qui n'est écrite qu'une fois

Les animaux à museau n'ont **pas** de bouche peinte : le museau est une boîte
posée devant la tête, il masque exactement l'endroit où la bouche se dessine.
Elle serait peinte pour rien.

Cette règle a d'abord vécu dans `peindre()`, pendant que le test la
recalculait de son côté — et mesurait le contraste d'une bouche qui n'existait
pas, trouvant zéro. Elle vit maintenant dans `positionsVisageDuModele()`, que
la peinture et le test appellent tous les deux.

### Des tests qui nommaient le jour

Trois blocs référençaient `pets.emerald.guardian` en dur. L'identifiant a cessé
d'exister et ils sont tombés sur un fichier absent, alors que rien n'était
cassé. Ils dérivent maintenant leur témoin du catalogue.

Et le contrôle de variété exigeait « les trois silhouettes sont utilisées » —
un plancher à trois qui était aussi le plafond. Il demande désormais **huit
espèces distinctes au moins**, et qu'aucune n'en écrase d'autres : attribuer un
renard aux seize styles serait le défaut d'avant sous un autre nom. Neuf
espèces servent les seize styles, la plus employée en sert trois.

### Ce qui reste

Les quarante-huit animaux sont dans l'aperçu de la boutique. **En jeu, le mod
en est toujours à sa particule** — et cette fois ce n'est plus un blocage, mais
un chantier : l'arbre 1.8.9 compile.

## État des tests

`npm run test:base` : **4015 assertions, 0 échec**.

---

# Vingt-neuvième passe — le compagnon entre dans le jeu

*3 novembre 2026.*

La boutique montrait une créature, le jeu une particule. Deux images pour une
même pièce selon l'écran où on la regarde — et c'est la boutique qui
promettait. Cette asymétrie était écrite dans le registre depuis deux passes,
avec un blocage pour l'expliquer. Le blocage n'existait pas : **l'arbre 1.8.9
compile.**

### Il manquait les deux bouts

Le launcher n'envoyait **rien** : `dossierSource()` ne connaît pas
l'emplacement `pet`, donc aucune texture ne partait, et les quarante-huit
modèles vivaient dans la boutique et nulle part ailleurs. Et le mod n'avait
rien pour en lire un.

`_writeModelesCompagnons()` dépose désormais, pour chaque style, le JSON de la
variante retenue et son atlas sous `evergreen/pets/<style>.json`. Le mod ne
connaît donc ni les quarante-huit variantes ni la table qui en choisit une :
une seconde table dans le Java finirait par diverger de celle du launcher, et
personne ne saurait laquelle fait foi.

### Le piège de repère, qui ne se voit pas

Les deux côtés ne comptent pas dans le même sens :

```
le JSON pose l'origine au sol et monte    Y vers le haut
Minecraft dessine vers le bas             Y vers le bas
```

Une boîte de `oy` à `oy + h` se construit donc en
`addCuboid(ox, -(oy + h), oz, w, h, d)`. **Oublier ce signe ne fait pas
disparaître la créature** : elle apparaît à l'envers, sous les pieds du
joueur, ce qui se lit comme un défaut de position et non comme un défaut de
repère — on chercherait des heures du côté de l'orbite.

`tests/compagnon-en-jeu.test.js` vérifie donc que l'aperçu three.js et le mod
placent la même boîte au même endroit, en nombres : la boîte « corps » occupe
3–8 d'un côté, −8–−3 de l'autre. Les deux décrivent le même intervalle.

### La particule reste, et devient une traînée

`emitPet` n'a pas été retiré : il orbite exactement sur les mêmes valeurs —
rayon 0,85, vitesse 0,16, oscillation 0,12 — et fait désormais une traînée à
la créature.

Mais seulement si les deux tournent **à la même hauteur**. Le renderer partait
à 0,9 quand la particule est à 1,25 : on aurait vu une créature et, au-dessus
d'elle, une lueur indépendante — deux compagnons pour une pièce. La hauteur est
alignée, et un contrôle relit les deux fichiers pour que cet accord ne se perde
pas.

### Ce qui protège le jeu

Ce code tourne à chaque image du rendu d'un joueur. Trois précautions, toutes
vérifiées :

- `catch (Throwable)` et non `Exception` — une API absente lève
  `NoClassDefFoundError`, qui n'est pas une `Exception`, et une erreur qui
  remonterait interromprait l'affichage du personnage entier ;
- un modèle construit est gardé en cache : le reconstruire coûterait un
  parsing JSON et un chargement de texture soixante fois par seconde ;
- un style **sans** modèle est mémorisé comme absent, sinon on relirait le
  disque à chaque image pour y retrouver le même vide.

## État des tests

`npm run test:base` : **4039 assertions, 0 échec**.

---

# Trentième passe — les deux viseurs se rejoignent

*4 novembre 2026.*

Le registre portait cet écart depuis la vingt-quatrième passe, avec un obstacle
pour l'expliquer : **neuf styles sur seize changeaient de forme selon la
version du jeu**. Sakura donnait des pétales en 1.8.9 et un anneau en 1.21 —
même pièce, même nom, même prix. La 1.21 ne connaissait que quatre des huit
formes, et son `default` absorbait le reste.

L'obstacle a été levé : Temurin 25 installé, l'arbre 1.21 compile ici comme en
intégration continue.

### Le portage, et ce qu'il n'était pas

Quatre formes à écrire : `DIAMOND`, `STAR`, `PIPS`, `CHEVRONS`. Une seule
différence entre les deux arbres — la 1.8.9 appelle `DrawContext.fill` en
statique, la 1.21 `ctx.fill` sur l'instance qu'elle reçoit. Les coordonnées
sont recopiées au caractère près, et c'est voulu : deux dessins qui
*ressemblent* au même viseur finiraient par diverger d'un pixel, puis de deux.

La table style → forme de la 1.21 est désormais celle de la 1.8.9. Son
`case "ember"` est retiré : aucun style de ce nom n'existe au catalogue, donc
ce cas ne pouvait **jamais** être atteint.

Résultat mesuré : **0 divergence sur 16 styles, 8 formes atteintes des deux
côtés.**

### Le test avait prévu son propre dépassement

`viseurs-deux-arbres` refusait une divergence de plus — elle passerait
inaperçue — **et aussi une ligne qui ne correspond plus à rien**. C'est ce
second refus qui a réclamé qu'on vide sa table, et il a rougi exactement
quand il le fallait :

```
ECHEC  divergence(s) corrigée(s) — retire-les de DIVERGENCES :
       crystal, cyber, dragon, emerald, galaxy, mystic, nature, neon, sakura
```

Une table d'écarts périmée est le mensonge qu'elle était censée empêcher.

### Deux contrôles devenus trompeurs, remplacés

**« La 1.8.9 reste l'arbre le plus riche (8 vs 8). »** Juste tant que la 1.21
traînait ; absurde une fois l'égalité atteinte. Il exige maintenant
l'**égalité** — la vraie propriété — plus un plancher de huit formes, sans quoi
deux arbres également pauvres passeraient.

**« AUDIT.md nomme l'obstacle : fabric-loom veut un JVM 25. »** L'obstacle
n'existe plus, et ce contrôle resterait vert indéfiniment : le registre garde
ses entrées à leur date. Il garderait donc une affirmation périmée. On vérifie
à la place la propriété qui compte — que l'intégration continue **construise**
l'arbre 1.21 avec un Java ≥ 25. Sans cela, le Java d'un arbre n'est vérifié
qu'au lancement du jeu, et c'est précisément ce qui a laissé neuf divergences
s'installer.

### Les cinq épreuves, dont une qui m'a corrigé

Sakura qui reperd sa forme, un ornement proposé sans être dessiné, un `case`
sur un style inexistant, l'énumération ramenée à quatre, la CI privée de son
JDK : les cinq rougissent.

La dernière ne rougissait pas au premier essai. Mon contrôle cherchait la
chaîne « JDK 25 » **n'importe où** dans le workflow, et mon altération
renommait l'étape — la chaîne subsistait dans le commentaire juste au-dessus.
Je mesurais un libellé, pas un réglage. Il lit maintenant `java-version` dans
le job du jar 1.21 et compare le nombre.

## État des tests

`npm test` : **4262 assertions, 0 échec**, suite complète et jars compris.

---

# Trente-et-unième passe — les ailes gagnent une épaisseur

*4 novembre 2026.*

Une aile était **un quad de profondeur zéro**, dans les deux arbres :

```
1.8.9     addCuboid(0, -8, 0, 32, 32, 0)
1.21.11   cuboid(0, 0, 0, 10, 16, 0.0f, …)
```

De face elle paraissait correcte. De profil elle disparaissait — le joueur
voyait deux traits. Le commentaire du rendu 1.8.9 l'avouait à demi-mot :
*« deux plans qui pivotent sur un seul axe restent deux plans »*. Il le disait
pour justifier le relevé des ailes ; le vrai problème était en dessous.

### Pourquoi pas une vraie profondeur

Le dépliage Box UV donne à une boîte `(w, h, d)` un rectangle de `2(d+w)` sur
`(d+h)`. Passer `d` de 0 à 1 fait grandir la zone de texture :

| | quad plat | profondeur 1 |
|---|---|---|
| 1.8.9, boîte 32×32 | 32 de large | **66** — la texture en fait 64 |
| 1.21, boîte 10×16 | 20 de large | 22, sur une moitié qui en fait 32 |

Les seize PNG d'ailes sont dessinés pour des quads plats. Un pixel d'épaisseur
coûterait de les redessiner tous les seize.

### Ce qui a été fait

La **même face est empilée** trois fois, reculée d'un cran et pivotée d'un
cran de plus à chaque couche, autour de l'attache. Le dépliage ne change pas,
les textures restent intactes, et l'aile gagne à la fois une épaisseur réelle
et un galbe — une aile plate qui se courbe se lit bien mieux qu'une aile plate
tout court.

Trois vérifications ont rendu ce choix possible :

- les seize textures ne portent **aucun pixel semi-transparent** — 11 928
  pixels, tous à 0 ou 255. Superposer ne change donc aucune couleur ; avec des
  bords adoucis, chaque couche les aurait assombris ;
- le pivot est l'**attache**, pas le centre. Une aile qui tourne autour de son
  milieu s'enfonce dans le torse d'un côté pendant qu'elle s'en écarte de
  l'autre ;
- le galbe s'ouvre **vers l'extérieur des deux côtés**. Un signe commun aux
  deux ailes donnerait une paire tordue : l'une s'ouvre, l'autre rentre dans
  le dos.

### Deux pièges nommés dans le garde

**L'unité.** `EPAISSEUR` est en pixels de modèle, les translations en unités
du monde. Oublier le facteur d'échelle ne casse pas la compilation : ça pose
l'aile un bloc et demi derrière le joueur, ce qui se lit comme un défaut de
position.

**Les parties partagées.** En 1.21, les `ModelPart` sont construits une fois
et réutilisés pour tous les joueurs visibles. Les laisser au galbe de la
dernière couche décalerait le joueur suivant — un défaut qui ne se voit qu'à
plusieurs, donc jamais en test solo. Les angles sont remis après la boucle.

### Les sept épreuves

Divergence de couches entre arbres, retour au quad unique, divergence de
galbe, épaisseur non convertie (des deux côtés), galbe rentrant dans le dos,
parties laissées décalées : les sept rougissent.

Une ne rougissait pas au premier essai, et c'était mon **ancre** qui était
fausse : je découpais le fichier après le dernier `matrices.pop()` pour y
chercher la remise en état, alors que ce `pop` ferme la matrice posée au début
du rendu et vient donc après. Le code était correct, le test regardait à côté.

### Ce qui reste à vérifier, et que je ne peux pas vérifier

L'épaisseur est **simulée, pas modélisée** : vue de très près et de profil,
une aile reste trois plans superposés, sans tranche ni bord dessinés. C'est
écrit dans les deux fichiers.

Et les valeurs — trois couches, 1,5 pixel d'écart, 3,5° de galbe — n'ont été
jugées sur aucune image. Aucun test ne peut dire si une aile est belle.

## État des tests

`npm test` : **4285 assertions, 0 échec**, suite complète et jars compris.


---

# Trente-deuxième passe — personne ne regardait les écrans

*4 novembre 2026.*

Changement de cap demandé par le propriétaire : laisser les cosmétiques,
auditer **le launcher et les mods**.

### Ce que le balayage a dit

Deux comparaisons mécaniques d'abord, sur tout le code hors boutique :

| contrôle | résultat |
|---|---|
| les 45 mods communs aux deux arbres : options lues, constantes, identifiants, taille | **1 écart**, et il est justifié |
| modules `core/` : exports sans appelant, lectures de fichier hors `try` | 0 lecture nue ; les exports orphelins sont des constantes internes |

L'écart : `BossBarMod` lit `seuil` en 1.8.9 et `lignes` en 1.21. Justifié par
le jeu — la 1.21 reçoit la liste des barres de boss, la 1.8.9 doit les
deviner à la vie maximale, et un seuil n'aurait aucun sens là où le jeu dit
déjà ce qui est un boss.

Le code est sain de ce côté. Les passes précédentes ont fait leur travail.

### Ce que personne ne regardait

**Les écrans.** Tous les tests de ce dépôt lisent du CODE : qu'un canal
existe, qu'un réglage soit lu, qu'une table soit cohérente. Aucun ne regarde
ce que le joueur a sous les yeux.

`tools/apercu-launcher.js`, écrit en session distante, était **inutilisable
ici** : il exige `playwright`, absent de cette machine. Il sert désormais
l'interface sans lui — le pont simulé est inséré dans la page servie au lieu
d'être posé par le navigateur — et n'importe quel navigateur l'ouvre.

Les dix écrans ont été parcourus à 1280×800, 1024×640 et 820×560 : aucun
débordement, aucun texte hors cadre, aucune section absente.

### Le faux positif que j'ai failli corriger

L'écran Mods affichait **« compilés spécifiquement pour Minecraft
undefined »**. J'allais corriger le launcher.

Le défaut venait du BANC : son pont rendait `fabricStatus: { installe: true }`
là où `FabricInstaller.status()` rend onze champs. Un banc qui ment sur la
forme des données fait chercher des défauts qui n'existent pas — c'est pire
que de ne rien regarder. Le pont sert maintenant le vrai module, le vrai
catalogue de mods, le vrai catalogue de cosmétiques.

### Le vrai défaut, trouvé juste derrière

En rendant le banc fidèle, une autre valeur est apparue : `minMods` valait
`"1.8.9"` **pour toutes les versions**.

```js
/* Conservee pour ce qui n'affiche qu'une version de reference. */
const MODS_VERSION = "1.8.9";
```

Le commentaire avouait la dette. La constante datait du temps où il n'y avait
qu'un arbre de mods ; depuis, la 1.21.11 a le sien, et elle a continué
d'annoncer la 1.8.9 toute seule. Un joueur sur une version non couverte lisait
que les mods sont faits **pour la 1.8.9**, et pouvait redescendre en 1.8.9 en
croyant que c'était le seul moyen de les avoir.

`MODS_VERSIONS` est maintenant **déduite** de la table des jars, et le message
énumère : « les mods EverGreen sont compilés pour Minecraft 1.8.9 et
1.21.11 ». Ajouter un arbre met à jour ce que l'interface annonce.

**Deux tests gelaient cette limitation.** `fabric.test.js` exigeait
`MODS_VERSION === "1.8.9"` sous le libellé « version des mods explicite », et
`types-minecraft.test.js` la lisait par expression régulière. Le premier
vérifie désormais la propriété — la liste annoncée est exactement celle des
jars livrés — au lieu de la valeur.

### Le garde, et l'épreuve qui l'a élargi

`tests/ecrans-sains.test.js` monte les dix écrans et refuse `undefined`, `NaN`
et `[object Object]` dans ce qu'ils affichent. Il emploie le pont de
l'aperçu, pas un second écrit pour lui : c'est précisément un pont divergent
qui a produit le faux positif ci-dessus.

Une épreuve l'a élargi. Remettre un `undefined` dans le message des mods le
laissait **vert** — ce message ne s'affiche que lorsque les mods ne couvrent
PAS la version choisie, et le banc n'en visitait qu'une, où ils la couvrent.
Il en visite trois désormais, dont `1.20.1`, la branche qui manquait.

Sa limite est écrite : jsdom ne calcule aucune mise en page. Ce test voit les
textes, pas les débordements. Pour ceux-là, il faut regarder —
`node tools/apercu-launcher.js` sert l'interface, pont compris.

## État des tests

`npm test` : **4296 assertions, 0 échec**, suite complète et jars compris.


---

# Trente-troisième passe — la 1.21 ne voyait pas tes serveurs

*4 novembre 2026.*

Suite de l'audit du launcher et des mods, côté **menus en jeu**.

### L'écart, mesuré avant d'être comblé

Les deux arbres n'ouvrent pas les mêmes écrans depuis leur menu :

| | 1.8.9 | 1.21.11 |
|---|---|---|
| écrans atteignables | 7 | 6 |
| Shaders | oui | **non** |
| Multijoueur | le **nôtre** | celui **du jeu** |

Le second écart était le plus coûteux. L'écran multijoueur de la 1.8.9 lit la
liste de serveurs du **launcher** — le même `config.json` que les mods, clé
`servers`, celle qu'écrit l'onglet Serveurs. Son commentaire dit pourquoi :
*« il n'y a pas deux listes »*.

La 1.21 ouvrait `MultiplayerScreen`, celui de Minecraft, qui lit
`servers.dat`. **Un joueur en 1.21 ne voyait aucun des serveurs qu'il avait
ajoutés dans le launcher.** Deux listes, aucune passerelle, et rien qui le
dise.

`ModManager` de la 1.21 ne lisait d'ailleurs pas du tout la clé `servers`.

### Ce qui a été porté

La lecture des serveurs d'abord — même analyse qu'en 1.8.9, même plafond de
260 caractères que `core/ServerAddress.js`, même `try` par élément pour qu'une
entrée abîmée n'emporte pas les autres.

Puis l'écran. Il reprend le langage visuel des autres écrans 1.21 et ouvre la
liste du jeu par un bouton, pour qui veut l'autre.

**Ce qui n'est pas porté est dit** : aucun des deux arbres ne pingue les
serveurs depuis le jeu. Le ping ouvrirait une connexion par serveur depuis le
fil de rendu, et la 1.8.9 ajoute que le pingueur du jeu n'y est confirmé ni de
nom ni de forme. Le launcher, lui, mesure la latence depuis la même machine et
l'affiche dans son onglet Serveurs.

> Ce paragraphe affirmait le contraire — « la 1.8.9 mesure la latence de
> chaque serveur, pas la 1.21 » — jusqu'à la trente-sixième passe, qui le
> corrige et explique comment cette phrase est née.

### Deux erreurs de ma part, dans le garde puis dans le code

**Une équivalence trop généreuse.** J'avais écrit dans la table du test
`MultiplayerScreen: "EverGreenMultiplayerScreen"`, et il a aussitôt annoncé
l'écart comblé. Ce ne sont pas les mêmes écrans : l'un lit `servers.dat`,
l'autre la liste du launcher. Les rapprocher masquait exactement le défaut que
ce fichier existe pour montrer. Une équivalence trop large ne simplifie pas un
test — elle l'aveugle.

**Une signature devinée.** `mouseClicked(double, double, int)` ne compile plus
en 1.21.11, qui passe un objet `Click`. Le compilateur l'a dit parce que
`@Override` était là ; sans lui, la méthode aurait compilé sans rien redéfinir,
et l'écran serait resté **muet au clic** — sans la moindre erreur. La signature
vient maintenant d'un écran de cet arbre qui compile, pas d'une supposition.

### Le garde

`tests/menus-deux-arbres.test.js` relève les écrans que chaque menu ouvre et
refuse une divergence de plus **comme** une ligne qui ne correspond plus à
rien. Il a réclamé lui-même qu'on retire le multijoueur de sa table dès que le
portage a compilé.

Il vérifie aussi qu'aucun écran n'est orphelin — un écran présent que plus
rien n'ouvre est du code mort que le compilateur accepte très bien — et que
les deux menus traitent Échap et la mise en pause, le défaut que le
propriétaire décrivait par « ça me fait quitter le serveur ».

Cinq épreuves, cinq rouges.

## État des tests

`npm test` : **4308 assertions, 0 échec**, suite complète et jars compris.


---

# Trente-quatrième passe — les shaders depuis le jeu, en 1.21 aussi

*6 novembre 2026.*

Le dernier écart que la passe précédente avait mesuré et laissé ouvert.

### L'état de départ

La 1.8.9 avait son module `ShadersEverGreen` et son écran depuis le début. La
1.21 n'avait **ni l'un ni l'autre** : son menu ne proposait pas les shaders, et
changer de pack demandait de rouvrir le launcher, donc de quitter le plein
écran.

La table de `tests/menus-deux-arbres.test.js` portait cette ligne. Elle est
vide désormais — et c'est le test lui-même qui a réclamé son retrait dès que
le portage a compilé.

### Ce qui a été porté, et ce qui ne l'est pas

Le module et l'écran, avec les mêmes routes de l'API locale
(`/v1/shaders`, `/v1/settings/shader`), les mêmes verdicts et les mêmes
messages. Seul l'outillage change : `HttpClient` et un fil démon, là où la
1.8.9 emploie `HttpURLConnection` faute de mieux sous Java 8.

Deux choses sont reprises telles quelles parce qu'elles font tout l'intérêt de
cet écran :

**La phrase permanente.** « Le choix prend effet au prochain lancement du
jeu. » L'écran écrit le choix, il ne l'applique pas — le mod de shaders lit sa
configuration au démarrage. Sans cette phrase, un joueur qui ne voit rien
changer conclut que son clic n'a pas marché, et recommence.

**Les trois cas de liste vide**, distingués au lieu d'être confondus : le
launcher ne répond pas, aucun mod de shaders n'est installé, ou le dossier de
packs est vide. Chacun appelle une action différente, et les montrer tous
comme une liste vide enverrait chercher au mauvais endroit.

Et « Aucun (shaders éteints) » reste **en tête** de liste : éteindre est un
choix à part entière, pas l'absence de choix. En fin de liste, il deviendrait
introuvable dès qu'on a quelques packs.

### Un détail qui aurait fini par mordre

La 1.8.9 construit le corps de sa requête par concaténation, avec une fonction
d'échappement maison. Le portage emploie Gson : un nom de pack contenant un
guillemet ou une barre oblique inverse produirait sinon un JSON invalide, que
le launcher rejetterait sans qu'on sache pourquoi. Les noms de dossiers de
shaders sont libres, et celui-là arrive un jour.

### Où en sont les deux arbres

**Sept écrans atteignables de chaque côté.** La table d'écarts du garde est
vide pour la première fois : Accueil, Solo, Multijoueur, Mods, Shaders, Amis,
Cosmétiques et Paramètres existent dans les deux versions.

Cinq épreuves, cinq rouges.

## État des tests

`npm test` : **4308 assertions, 0 échec**, suite complète et jars compris.


---

# Trente-cinquième passe — un compte rendu qui comptait faux

*6 novembre 2026.*

Les modules de `core/` que trente-quatre passes n'avaient jamais relus :
`OptionsJeu`, `Profils`, `ModsParVersion`, `CertificatMojang`,
`Notifications`.

### Les quatre premiers sont sains

`OptionsJeu` écrit par fichier temporaire et renommage, conserve les CRLF
d'origine, retire les doublons de `fullscreen:` et refuse un fichier
anormalement gros. `Profils` valide chaque champ comme le fait `cfg-set`,
avec cette phrase qui dit tout : *« un profil est une entrée de configuration
comme une autre, et le fait qu'il vienne d'un fichier plutôt que de
l'interface ne le rend pas plus digne de confiance »*.

Le dire vaut mieux que d'inventer des corrections.

### Trois défauts dans `Notifications`

**Le compte rendu comptait faux.** `observer()` documente rendre *« le nombre
de notifications ajoutées »* ; il comptait ses propres appels à `ajouter`,
un par un. Or `ajouter` filtre les doublons et ne crée alors rien. Un retour
de trois pour zéro notification posée.

Personne ne lisait ce retour, et c'est exactement ce qui rendait l'écart
invisible : la documentation promettait une chose, le code en faisait une
autre, et aucun appelant ne les confrontait. Le premier à s'en servir —
« afficher une pastille si `observer() > 0` » — aurait hérité du défaut sans
jamais soupçonner ce module.

**Une branche que rien ne pouvait atteindre.** Le message de débannissement
portait `vu.licence === "active" ? "Ta licence est active." : …`. Le cas
`banned → active` est capté plus haut par « Licence accordée » : cette
condition était morte. Elle ne levait rien, et se relisait comme une
intention tenue.

**Une règle écrite deux fois.** `titre` et `note` étaient nettoyés une fois
pour le filet anti-doublon, une fois pour l'objet rangé. Tant que les deux
calculs donnent le même résultat, rien ne se voit ; le jour où l'un change —
une limite de longueur ajustée, un `trim()` ajouté — le filet compare autre
chose que ce qui est stocké et **cesse de filtrer sans qu'aucun test ne
tombe**.

### Le dépôt a attrapé mon propre test

Mon contrôle de la branche morte cherchait l'expression dans une tranche de
source. Deux fois pris en défaut :

- il la trouvait **dans le commentaire** qui explique sa suppression — une
  orthographe mesurée au lieu d'une propriété, le défaut que ce fichier
  corrige ailleurs. Les commentaires sont retirés avant la recherche ;
- puis `tranches-sures.test.js` a rougi : « cette expression n'est pas dans
  ce texte » est **trivialement vrai d'un texte vide**, et mes deux `indexOf`
  peuvent rendre −1 si le code change de forme. Il exige une preuve que la
  tranche n'est pas vide. Le garde du dépôt a attrapé le test que j'écrivais
  pour garder le dépôt.

### Et un piège d'outillage, noté pour la prochaine fois

Deux épreuves sont passées pour « ancre introuvable » avant qu'on comprenne :
ce dépôt est en **CRLF**, et un motif multi-lignes écrit avec des `
` ne s'y
retrouve jamais. Ça se lit comme un test absent alors que c'est l'outil qui
regardait mal.

Quatre épreuves, quatre rouges.

## État des tests

`npm test` : **4322 assertions, 0 échec**, suite complète et jars compris.

# Trente-sixième passe — une capacité attribuée au mauvais écran

J'ai dit au propriétaire, et écrit dans la trente-troisième passe, que **« la
1.8.9 mesure la latence de chaque serveur, pas la 1.21 »**. C'était faux, et
la contradiction dormait dans le dépôt depuis le début : l'en-tête de
`mods-source/.../EverGreenMultiplayerScreen.java` porte une section intitulée
**« Pas de ping en jeu, et pourquoi »**, et explique qu'un vrai ping
demanderait un pingueur dont ni le nom ni la forme ne sont confirmés pour la
1.8.9, et qu'il ouvrirait une connexion par serveur depuis le fil de rendu.

Aucun des deux arbres ne pingue. La latence que le joueur voit est mesurée
par le **launcher**, dans son onglet Serveurs (`renderer/app.js`, via
`eg.serverPing`). J'avais lu cet écran-là, et attribué sa capacité au mod.

## Pourquoi c'est le défaut de la maison, encore

Une intention — « il faudrait pinguer en jeu » — consignée comme un fait
établi, puis recopiée. La phrase est partie du commentaire que j'avais écrit
en tête de l'écran 1.21, elle est passée dans `AUDIT.md`, puis dans un compte
rendu au propriétaire, et dans un message de commit poussé. Trois reprises,
zéro vérification : à aucun moment une mesure ne pouvait la contredire, parce
qu'aucune mesure ne regardait le ping.

C'est exactement ce qui s'est produit avec les neuf viseurs : la divergence
n'était pas cachée, elle était simplement non mesurée.

## Ce qui est corrigé

**Le commentaire de l'écran 1.21** ne présente plus la mesure de latence
comme un acquis de la 1.8.9. Sa section s'appelle maintenant « Pas de ping en
jeu, et dans AUCUN des deux arbres », dit le choix des deux côtés, et garde
trace de ce qu'elle affirmait avant.

**La trente-troisième passe** est corrigée sur place, avec une note qui
renvoie ici plutôt que de réécrire l'histoire en silence.

**Le garde**, dans `tests/menus-deux-arbres.test.js` : une section « Le ping
en jeu : les deux arbres font pareil » qui, à chaque passage, **affiche** ce
que chaque arbre fait et refuse l'asymétrie. Si un arbre gagne le ping,
l'autre doit suivre ou l'écart doit se déclarer dans `MANQUE_EN_121`.

C'est la forme qui compte : le test ne vérifie pas une orthographe de
commentaire, il mesure le comportement et l'imprime. La prochaine fois que
j'écrirai une asymétrie de ping, la sortie du test sera sous mes yeux au même
moment.

## Les épreuves

Quatre altérations, quatre rouges :

| Altération | Ce que le garde a dit |
|---|---|
| le ping arrive en 1.8.9 seule | `ASYMETRIE : un arbre pingue et pas l'autre` |
| le ping arrive en 1.21 seule | `ASYMETRIE : un arbre pingue et pas l'autre` |
| les deux pinguent | `la latence affichée au joueur vient du launcher` |
| l'écran 1.21 se vide | `l'ecran multijoueur a bien ete lu` |

La quatrième compte autant que les autres : une assertion d'absence sur une
tranche vide passe toujours. Le garde prouve d'abord qu'il a lu l'écran.

## État des tests

`npm test` : **4326 assertions, 0 échec**, suite complète et jars compris.

# Trente-septième passe — un commentaire tenait le décor en otage

Le fond du menu en jeu était un dégradé de deux couleurs. Le commentaire qui
l'accompagnait disait :

> Seul endroit a changer le jour ou le dessin de texture sera confirme en
> 1.8.9.

Ce jour était passé depuis longtemps. `Draw.pastilleCompte` — appelé par ce
menu même, une dizaine de lignes plus bas — dessine le visage du joueur avec
`DrawableHelper.drawTexture` et une matrice d'échelle, et cela compile depuis
des mois. La limitation était levée ; le commentaire l'ignorait, et c'est lui
qui a tenu le fond en l'état.

**Une limitation périmée coûte plus cher qu'une limitation réelle**, parce que
personne ne la revérifie. C'est la même famille que la latence de la passe
précédente : une phrase écrite une fois, jamais confrontée à une mesure, qui
finit par décider à la place de celui qui la lit.

## Ce qui remplace le dégradé

Un paysage : ciel en dégradé à trois arrêts, étoiles qui scintillent, lune
carrée — comme celle du jeu —, deux rangées de nuages qui dérivent à des
vitesses différentes, montagnes lointaines claires, collines proches sombres
avec leurs arbres, sapins de premier plan qui ferment le cadre, et un voile
qui calme le tout.

**Pas une image, et c'est un choix, pas un repli.** Une image devrait être
produite, livrée dans le profil, chargée, redimensionnée pour chaque fenêtre
— et elle serait floue dès que l'échelle ne serait pas entière. Un décor en
blocs se redimensionne exactement, pèse zéro octet, et Minecraft est fait de
blocs.

## Un seul fichier pour les deux versions

`FondEverGreen.java` ne nomme aucune classe du jeu. Il ne parle qu'à
`Peintre`, une interface à une méthode. C'est ce qui permet au **même fichier,
octet pour octet**, de vivre dans les deux arbres — et `tests/fond-menu.test.js`
le refuse autrement.

Les neuf viseurs ont divergé pendant des mois parce que le même dessin
existait en deux exemplaires. La parade n'est pas la discipline, c'est
l'unicité du fichier. Le test mesure aussi la propriété qui la rend tenable :
qu'un seul import du jeu entre dans ce fichier, et il cesserait de compiler
dans l'autre arbre — on en ferait deux copies, et tout recommencerait.

## Jugé sur une image, pas sur une description

`tools/apercu-fond.js` rend le décor hors du jeu, à n'importe quelle taille et
à n'importe quel instant de l'animation. Ce n'est pas une réimplémentation :
le fichier des mods est appelé tel quel, avec un autre pinceau — le mélange
alpha de `Graphics2D` en SrcOver est celui qu'OpenGL applique.

C'est ce qui a permis de corriger trois défauts de composition que personne
n'aurait vus autrement :

| Vu sur l'image | Pourquoi |
|---|---|
| une seule silhouette là où le code en traçait deux | les montagnes lointaines étaient **plus basses** que les collines, donc entièrement recouvertes. Un relief lointain qui ne dépasse pas le relief proche n'existe pas à l'écran, quelle que soit sa couleur |
| une rangée de poteaux clairs sur la crête | les arbres avaient un tronc clair. Un objet **devant** un relief plus clair ne peut pas être plus clair que lui ; ce qui dépasse la crête se détache sur le ciel, donc en silhouette |
| une barre nette d'un bord à l'autre | le talus était un rectangle plein. Une ligne parfaitement droite dans un paysage ne se lit pas comme un sol, mais comme un défaut d'affichage |

Les ailes et les quarante-huit compagnons ont été livrés sans qu'aucune image
soit produite, et ils attendent encore un regard. Ici l'image sort en trois
secondes.

## Le coût, compté plutôt que supposé

Chaque rectangle est un appel de dessin, et le décor est recalculé à chaque
image — pas de cache, parce qu'un cache invalide est un défaut silencieux de
plus.

Première mesure : 398 rectangles en 854×480, **942 en 2560×1440**. Le coût
suivait la résolution pour montrer exactement la même chose. Tous les pas du
décor passent maintenant par une borne proportionnelle à la largeur :

| | avant | après |
|---|---|---|
| 854×480 | 398 | 447 |
| 1280×720 | 559 | 559 |
| 2560×1440 | 942 | 565 |
| 3840×2160 | — | 598 |

`PLAFOND_RECTS = 640` est posé juste au-dessus du maximum mesuré, et le test
vérifie **aussi** que le plafond reste proche de la mesure : un plafond deux
fois trop large ne garde rien.

## `delta` traversait les deux menus sans être lu

`render(.., float delta)` le passait à `dessiner(.., float delta)`, qui ne le
lisait jamais — dans les deux arbres, la même chaîne câblée d'un seul côté.
Un paramètre qu'on fait suivre sans l'employer laisse croire que quelque chose
s'anime là.

Le décor s'anime, lui, mais sur l'horloge murale qu'il lit lui-même. C'est
nécessaire : `delta` est une fraction de tick, il vaut la même chose quand le
jeu est en pause, et **un menu EST un écran de pause**. Une animation pilotée
par delta s'arrêterait précisément là où on la veut.

## Les épreuves

Sept altérations, sept rouges :

| Altération | Ce que le garde a dit |
|---|---|
| les deux arbres divergent d'un caractère | `LES DEUX ARBRES ONT DIVERGE` |
| le décor se lie à une classe du jeu | `FondEverGreen nomme le jeu` |
| un menu cesse de peindre le décor | `le menu peint le decor partage` |
| `delta` revient traverser un menu | `dessiner recoit encore un float que personne ne lit` |
| le coût explose | `669 rectangles (plafond 640)` |
| le décor se recompose à chaque image | `le decor se recompose d'une image a l'autre` |
| le décor est figé | `rien ne distingue t=0 de t=5200` |

## Ce que le propriétaire doit encore juger

Le décor a été jugé sur une image, pas en jeu. Ce que l'image ne montre pas :
le décor **avec** les boutons, les panneaux et le texte par-dessus. La
lisibilité a été travaillée pour cela — valeurs basses, voile, centre laissé
libre — mais elle se vérifie à l'écran.

## État des tests

`npm test` : **4351 assertions, 0 échec**, suite complète, jars et `dist/`
compris. Les deux arbres compilent.

# Trente-huitième passe — ce que `delta` cachait derrière lui

`delta` traversait le menu sans être lu. Plutôt que de le corriger là et de
passer à autre chose, j'ai cherché **le motif** dans les deux arbres : un
paramètre qu'une méthode privée reçoit et que son corps ne mentionne jamais.

Cinquante-sept résultats. En écartant les *records* — dont les composants
passent par des accesseurs — et les mixins — dont la signature est imposée par
la méthode cible —, il en restait **onze vrais**, et deux d'entre eux ne
sont pas des scories de style.

## Le défaut qui atteignait le joueur

`Cosmetiques.rafraichir()` oublie les caches quand le launcher réécrit les
fichiers : l'état équipé, l'index du catalogue, la cape, le chapeau, les
ailes. **Pas le compagnon.**

`CompagnonRenderer.invalidate()` existait, son commentaire disait « à appeler
quand le launcher a réécrit les fichiers » — et personne ne l'appelait.

Pour le joueur : il change de compagnon dans le launcher pendant que la partie
tourne, la cape suit, le chapeau suit, les ailes suivent, **le compagnon garde
son ancienne forme** jusqu'au redémarrage du jeu. Pire pour un compagnon tout
neuf : `CompagnonRenderer` retient aussi les styles dont il n'a *pas* trouvé de
modèle, pour ne pas relire le disque à chaque image — donc un compagnon
installé en cours de partie restait **invisible**, sans rien pour l'expliquer.

C'est le symptôme que l'en-tête du fichier décrit mot pour mot : *« un
cosmétique à moitié rafraîchi — la cape change, le chapeau reste »*. Il le
décrivait, et il l'a laissé arriver.

## Pourquoi le garde ne l'a pas réclamé

Le même en-tête promettait : *« le compilateur ne réclamera pas cette ligne —
d'où le test qui la réclame à sa place »*.

Ce test portait **une liste écrite à la main**. Une liste tenue à la main ne
peut réclamer que ce qu'on y a déjà mis : elle ne signale jamais un oubli, elle
le recopie. Quand le compagnon est arrivé, ni `rafraichir()` ni la liste n'ont
reçu leur ligne, et le garde n'avait aucun moyen de s'en apercevoir.

La liste est maintenant **dérivée de l'arbre** : toute classe exposant une
`invalidate()` ou une `load()` statique publique est un cache que le launcher
peut périmer, et doit être reprise. Six en 1.8.9, cinq en 1.21. Celui qui
ajoutera le prochain cosmétique n'a plus rien à penser — le test rougira.

Avec un filet : si la dérivation ne trouve presque rien, elle le dit. Une
liste vide passe toutes les assertions de reprise, et c'est le faux vert qu'on
traque partout ailleurs.

## L'erreur de diagnostic qui allait avec

Une erreur réseau était **reçue et jetée**. `noteFailure(String phase,
Exception e)` journalisait « Presence EverGreen indisponible (annonce) —
badges masqués » et n'écrivait jamais `e` : ni délai dépassé, ni refus du
relais, ni nom introuvable, ni certificat. Le message sort une fois par
épisode de dégradation, et il ne disait rien d'actionnable.

Corrigé dans les deux arbres, avec la cause racine quand elle diffère. Rien de
secret ne peut passer par là : le jeton de présence voyage dans un en-tête, pas
dans l'URL, et l'URL est déjà journalisée en clair au démarrage.

## 185 lignes que plus rien n'appelait

`EverGreenTitleScreen` habillait l'écran-titre vanilla. L'entrypoint le dit
lui-même : *« l'ancien habillage (EverGreenTitleScreen) se contentait de
repositionner les boutons vanilla ; il est remplacé par un écran maison »*.
Remplacé, et laissé en place.

`tests/rien-de-mort.test.js` ne l'a pas vu, et pour une raison instructive : il
cherche le **nom nu** de chaque méthode publique dans tout le corpus. La
méthode s'appelait `register()`. Un nom pareil apparaît forcément ailleurs —
`EverGreenNetworking.register()`, `TitleScreenSwapper.register()` — et la
méthode passait pour vivante.

Supprimée, avec le commentaire périmé de `TitleScreenMod` qui décrivait encore
le mécanisme remplacé.

## Le reste, aligné

- `delta` retiré de `dessiner()` dans les **cinq** autres écrans 1.8.9. L'arbre
  1.21 ne le transportait nulle part : c'était aussi une asymétrie.
- `drawEntete(ctx, mouseX, mouseY)` en 1.8.9 ne lisait ni l'un ni l'autre ; la
  1.21 prend `drawEntete(ctx)`. Aligné sur la 1.21.
- `dessinerVignette(ctx, …)` ne lit pas `ctx` — cette méthode lie une texture
  et la dessine avec `GlStateManager`, elle ne pose pas de rectangles.
- `voile(…, horizon)` dans mon propre `FondEverGreen`, écrit une heure plus
  tôt. Le motif ne prévient personne.

## Un test qui épelait au lieu de mesurer

Retirer `ctx` a fait rougir `hud-un-seul-dessin`, qui exigeait
`dessinerVignette(ctx, p.id,` **mot pour mot**. Rien ne s'était cassé : la
propriété voulue est « chaque carte demande sa vignette, pour sa propre
pièce ». C'est elle qu'il mesure maintenant.

## Les épreuves

Trois altérations sur le garde dérivé, trois rouges :

| Altération | Ce que le garde a dit |
|---|---|
| le compagnon retombe hors du rafraîchissement | `CompagnonRenderer.invalidate() est reprise` |
| un cache neuf arrive, personne ne l'inscrit | `CacheTestEphemere.invalidate() est reprise` |
| la dérivation devient muette | `la derivation n a trouve que 2 cache(s) — le dossier a-t-il bouge ?` |

## Ce qui reste ouvert

Vingt-quatre méthodes statiques publiques ne sont appelées que depuis leur
propre fichier — elles devraient être privées. Et `CosmeticState.count()` est
morte en 1.21 alors qu'elle sert en 1.8.9 à la carte « COLLECTION » du menu :
**ce panneau n'existe pas en 1.21**, et `menus-deux-arbres` ne le voit pas
parce qu'il compare les écrans ouverts, pas les panneaux.

## État des tests

`npm test` : **4272 assertions, 0 échec**, suite complète, jars et `dist/`
compris. Les deux arbres compilent. Le compte baisse de 79 : c'est ce que
coûtaient en assertions les 185 lignes mortes.

# Trente-neuvième passe — le garde cherchait un nom, pas un appel

La passe précédente a supprimé `EverGreenTitleScreen` : cent quatre-vingt-cinq
lignes remplacées par `TitleScreenSwapper` et laissées en place. Le garde
`rien-de-mort` ne l'avait pas vu, et la raison méritait d'être traitée plutôt
que contournée.

Il cherche le **nom nu** de chaque méthode publique dans tout le corpus. C'est
voulu : une référence de méthode — `HudRenderer::renderHud` — n'a pas de
parenthèse, et ne compter que la syntaxe d'appel déclarait mort le dessin
entier du HUD 1.21.

Mais ce choix ouvre un trou : **un nom courant passe toujours**. La méthode
s'appelait `register()`, dans un arbre qui enregistre des canaux, des
événements et des écrans.

## Ce que ferme la règle qualifiée

Pour une statique **publique**, le trou se referme sans rien perdre : depuis un
autre fichier, on ne peut l'atteindre que qualifiée — `Classe.methode`,
`Classe::methode`, ou un import statique. Le nom nu ne suffit plus.

Vingt-cinq méthodes n'étaient appelées que depuis leur propre fichier.
Vingt-deux sont passées en privé, et **les deux arbres compilent** : aucune
n'était atteinte autrement. Trois étaient vraiment mortes, et chacune racontait
quelque chose.

## `EmoteReseau.oublier()` — l'intention qui ne s'exécutait pas

Son commentaire disait « vide la file ; à la déconnexion, ces émotes ne
concernent plus personne ». Aucun appel, nulle part.

En cherchant où la brancher, j'ai trouvé mieux que la déconnexion : **le
remplissage ne regardait pas si le mod était allumé**. Le mixin de réception
rangeait les émotes dans la file sans condition. Émotes désactivées, la file se
remplissait jusqu'à son plafond ; on les rallume, et le premier battement
rejoue d'un coup tout ce qui s'y était accumulé — une salve que personne n'a
demandée, de joueurs parfois partis depuis longtemps.

Le garde est posé dans `recevoir()`, pas dans le mixin : les deux arbres ont
deux chemins de réception différents et un seul `recevoir`. `oublier()` y est
appelée, et redevient privée.

## `CosmeticState.count()` — une divergence qui n'est pas la mienne à trancher

Morte en 1.21, vivante en 1.8.9 où elle alimente la carte « COLLECTION » du
menu. J'allais ajouter la carte à la 1.21 — puis j'ai lu le commentaire de
`drawIdentite` : *« les deux panneaux de droite ayant disparu, ce coin était
vide »*. Ils ont été retirés **exprès**.

Je n'ai donc pas défait un choix de mise en page. La méthode morte est retirée,
et la question reste posée au propriétaire : **en 1.21, le joueur ne voit nulle
part combien de pièces il possède**, là où la 1.8.9 le lui dit sur le menu.

## La bévue que la voie Java a rattrapée

Mon balayage ne lisait que `src/main/java`. Il a donc réclamé qu'on rende
privée `CosmeticLibrary.cheminSur()` — que `mods-source/tests/CosmeticLibraryTest.java`
appelle. `npm run test:java` a refusé de compiler, en deux lignes claires.

Deux corrections, pas une : la méthode redevient publique, **et le garde lit
désormais aussi les tests Java de l'arbre**. Un garde qui pousse à casser un
test est un garde à corriger — il jugeait sur un corpus plus étroit que la
réalité.

## Le balayage qui a produit la passe précédente devient un garde

« Un paramètre privé qu'on reçoit est un paramètre qu'on lit. » Cent
quatre-vingt-deux signatures examinées en 1.8.9, cent soixante-dix en 1.21.

Records et mixins exclus, et pour une raison : la signature d'un mixin est
imposée par la méthode cible, les composants d'un record passent par des
accesseurs. Sans ces deux exclusions, le balayage rendait quarante-six faux
positifs pour onze vrais.

Avec un filet des deux côtés : le nombre de signatures examinées est affiché et
vérifié. Un balayage qui ne voit rien passe toutes les assertions.

## Les épreuves

| Altération | Ce que le garde a dit |
|---|---|
| une statique redevient publique sans appelant | `rends-la privee, ou retire-la : Draw.marque` |
| un écran remplacé mais laissé en place (le cas exact qui avait échappé) | `rends-la privee, ou retire-la : EcranFantome.register` |
| `delta` revient dans un écran | `1 parametre(s) recu(s) et jamais lu(s)` |

La deuxième a d'abord été mal construite : le fichier fantôme n'était pas
suivi par git, et le garde liste les fichiers via `git ls-files`. Elle mesurait
la visibilité du fichier, pas la règle. Le code mort réel, lui, est toujours
commité.

## État des tests

`npm test` : **4284 assertions, 0 échec**, voie Java comprise, jars et `dist/`
à jour. Les deux arbres compilent.

# Quarantième passe — « Échelle du HUD : 120 % », et au lancement suivant, 100 %

Même famille que les deux passes précédentes, variante plus coûteuse : non pas
une valeur qu'on reçoit sans la lire, mais **un résultat qu'on jette**.

`ModManager.setEchelle()` et `setEchelleMenus()` renvoient un booléen. Ce
booléen n'est pas décoratif : c'est le résultat de `persisterHud`, autrement
dit **« le réglage a-t-il été enregistré »**. Il vaut `false` quand l'écriture
échoue, et aussi quand aucun mod connu n'est enregistré — il n'y a alors aucune
route par où faire passer la persistance.

L'écran du HUD jetait ce résultat et affichait la nouvelle valeur dans tous les
cas.

## Pourquoi c'est pire qu'une simple erreur avalée

La valeur **est** appliquée en mémoire. Le joueur voit son HUD changer de
taille, le bandeau confirme « Echelle du HUD : 120 % », tout est cohérent — et
au lancement suivant l'échelle est revenue à sa valeur d'avant, sans que rien
ne l'explique.

L'en-tête de `Cosmetiques.java` nomme déjà cette forme, à propos d'un autre
défaut :

> L'écran annonçait donc une réussite exacte — le launcher avait bien
> enregistré — pour un résultat invisible. C'est la forme de défaut la plus
> coûteuse : celle qui affirme que tout va bien.

Le message dit maintenant ce qui s'est réellement passé : *« appliqué, mais NON
enregistré — perdu au prochain lancement »*. Annoncer un échec serait faux : le
réglage est bien pris en compte pour cette partie.

Corrigé dans les deux arbres, qui avaient le même défaut aux mêmes deux
endroits.

## Le garde

« Un booléen qui dit *enregistré* doit être lu. » Une méthode booléenne dont
**tous** les appels sont en position d'instruction — une ligne qui l'appelle et
met un point-virgule, sans que rien ne reçoive le résultat.

Un seul appel qui lit la réponse suffit à la sortir de la liste : on ne traque
pas l'oubli ponctuel, on traque la méthode dont la réponse n'intéresse
personne.

Les prédicats sont écartés par leur nom — `is…`, `has…`, `est…`, `should…`,
`can…`, `equals` : les appeler sans lire leur réponse est absurde plutôt que
dangereux, et leur présence noierait le signal. Trente-neuf méthodes examinées
en 1.8.9, soixante et une en 1.21.

La table d'exceptions est **vide, et doit le rester** : une méthode booléenne
qu'on appelle seulement pour son effet de bord ne devrait pas renvoyer de
booléen. C'est la méthode qu'il faut changer, pas la liste qu'il faut
allonger.

## L'épreuve

| Altération | Ce que le garde a dit |
|---|---|
| le résultat de `setEchelle` redevient jeté | `1 booleen(s) que personne ne lit — soit l'appelant doit en tenir compte, soit la methode ne doit rien renvoyer` |

## État des tests

`npm test` : **4370 assertions, 0 échec**, voie Java comprise, jars et `dist/`
à jour. Les deux arbres compilent.

# Quarante-et-unième passe — le même défaut, côté launcher

La passe précédente a trouvé un écran qui affirmait avoir enregistré un
réglage que le disque ne portait pas. Le launcher avait exactement le même, au
même endroit logique, sur le chemin le plus visible : **la liste des
serveurs**.

## Ce que `cfg-set` ne dit pas

Le handler ne se contente pas d'enregistrer, il **filtre** :

| clé | ce qui est écarté, en silence |
|---|---|
| `servers` | toute adresse de 260 caractères ou plus ; au-delà de la centième entrée |
| `mods` | ce qui n'est pas un booléen ; les noms de 64 caractères ou plus ; au-delà de deux cents |

Ce qui est refusé l'est par un `continue` : aucune erreur, aucun message.

Mais le handler **renvoie `publicCfg()`** — l'état réel après filtrage. Il
suffisait de le lire. L'interface le jetait et réaffichait sa propre liste :

```js
cfg.servers.push(v);
await eg.cfgSet({ servers: cfg.servers });   // réponse jetée
renderServers();                              // affiche l'état LOCAL
```

Le joueur ajoutait un serveur, le voyait apparaître, et le retrouvait absent au
lancement suivant sans un mot.

## Corrigé

Les deux chemins de serveurs — ajout et retrait — se recalent désormais sur la
réponse, et l'ajout **dit pourquoi** quand l'adresse n'a pas été retenue :
trop longue, ou liste pleine.

Les trois boutons de mods passent par une seule fonction, `enregistrerMods()`,
plutôt que de recopier la même ligne : trois copies d'un même geste sont trois
occasions de diverger.

## Le garde

Tout appel à `eg.cfgSet` portant une clé que le main peut filtrer doit être en
position d'**expression** — son résultat affecté à quelque chose — et non
d'instruction.

Les autres clés ne sont pas concernées : `lastVersion` ou `winSize` sont des
valeurs simples que le main garde telles quelles. Exiger le recalage partout
rendrait la règle pénible sans rien protéger de plus, et **une règle pénible
finit contournée**.

Deux filets, parce qu'une règle qui ne garde rien passe toujours :

- `main.js` filtre-t-il encore ces clés ? Si la réponse devenait non, le garde
  protégerait une porte qui n'existe plus.
- Y a-t-il au moins un appel à surveiller ? Un fichier sans aucun `cfgSet`
  satisferait la règle sans rien prouver.

## Les épreuves

| Altération | Ce que le garde a dit |
|---|---|
| la réponse des serveurs redevient jetée | `reponse de cfg-set jetee pour : servers — l'ecran affichera un etat que le disque ne porte pas` |
| la réponse des mods redevient jetée | idem, pour `mods` |

## État des tests

`npm test` : **4376 assertions, 0 échec**, voie Java comprise, jars et `dist/`
à jour.

# Quarante-deuxième passe — six pastilles pour deux profils

## Ce que la passe cherchait

Trente-huit canaux de `main.js` savent répondre `ok: false`. Quand l'appelant
jette la réponse, l'échec n'arrive jamais jusqu'au joueur : il clique, rien ne
se passe, et rien ne le dit.

Deux trouvés :

**`game-kill`** rend `{ ok: false }` quand il n'y a aucun processus, et quand
`.kill()` lève. Le journal écrivait « Arrêt forcé demandé » dans tous les cas —
y compris quand le jeu continuait de tourner.

**`versions-list`** était **attendu** au chargement et sa réponse jetée. Le
commentaire de `VERSIONS` promettait pourtant qu'il servait « ne serait-ce que
pour vérifier que Mojang répond ». Il ne vérifiait rien : personne ne lisait la
réponse. Et hors ligne, il retardait l'affichage de **vingt secondes** — le
minuteur du handler — pour un résultat dont on ne faisait rien.

Il est désormais lancé sans être attendu, et sa réponse est lue : savoir que
Mojang est injoignable *avant* de cliquer sur Jouer vaut mieux que de
l'apprendre au milieu d'un téléchargement.

## Ce que la passe a provoqué, et qui valait plus que ce qu'elle cherchait

Ne plus attendre Mojang a resserré la séquence de démarrage. Un test a aussitôt
rougi : **six pastilles pour deux profils**.

`renderProfilsMods` vidait sa boîte **avant** d'attendre. Un vidage posé avant
une attente ne protège de rien : deux appels rapprochés vident chacun la boîte,
puis ajoutent chacun leurs éléments dans la même boîte déjà vidée. Le défaut
était **latent** — il suffisait que deux rendus se croisent ; il est devenu
systématique au démarrage.

L'en-tête de `tests/reentrance.test.js` annonçait pourtant vérifier « les deux
endroits où ce piège était réellement présent ». Il y en avait **six**. Les
autres dormaient parce que personne ne les avait cherchés : on avait corrigé
des cas, pas un motif.

Les cinq autres — `renderJava`, `loadAudit`, `renderFabric`, `renderShaders`,
`ouvrirReglagesVersion` — passent maintenant par `nouvelleDemande()`, une seule
implémentation pour toutes les vues. Cinq copies d'un même compteur seraient
cinq occasions de diverger.

Le vidage reste où il est : il donne au joueur le signe immédiat que quelque
chose se recharge. C'est l'**écriture** qui est gardée.

## Trois fois où l'outil regardait mal

Cette passe a produit plus de faux positifs que de défauts, et chacun a été
corrigé dans l'outil plutôt que toléré dans le rapport.

**Un appel passé en argument n'est pas une instruction.** La première version du
balayage IPC cherchait « début de ligne, appel, point-virgule » par expression
régulière. Trois faux positifs, tous de la forme `frAgir(() => eg.friendsRemove(f.id), "…")` :
le joker traversait la parenthèse fermante. On équilibre désormais les
parenthèses et on regarde ce qui suit vraiment la fin de l'appel.

**Un vidage avant attente n'est dangereux que s'il y a un ajout après.**
`renderServers` remplit tout avant son premier `await` et sortait pourtant de la
liste. Trois conditions, pas deux.

**Le garde mesurait un mot, pas un mécanisme.** Il cherchait la présence de
« encoreMoi » dans le corps. Les épreuves sont passées au vert : en retirant la
*déclaration* et en laissant le *test*, le mot était toujours là. Il vérifie
maintenant les trois éléments **dans l'ordre** — demande ouverte avant
l'attente, vérifiée après, et avant le premier ajout.

Et une quatrième, dans l'épreuve elle-même : l'ancre `const encoreMoi = nouvelleDemande("java")`
frappait l'**exemple du commentaire** du helper plutôt que le code. L'épreuve
passait au vert sans rien changer de ce qui s'exécute — un faux vert produit par
l'épreuve.

## Une épreuve qui doit rester verte

`renderProfilsMods` n'a pas été corrigée par un compteur mais par le
**déplacement** de son vidage après l'attente : le doublement y devient
impossible par construction. Retirer son compteur ne doit donc pas faire rougir
le balayage — sinon il réclamerait un garde là où le problème n'existe plus, et
pousserait à empiler des protections au lieu de reconnaître une correction.

## Les épreuves

| Altération | Attendu | Obtenu |
|---|---|---|
| l'arrêt forcé redevient aveugle | rouge | `game-kill (1/1)` |
| la liste des versions redevient jetée | rouge | `versions-list (1/1)` |
| un appel passé en argument | **vert** | vert |
| la demande n'est plus ouverte | rouge | `ReferenceError: encoreMoi is not defined` |
| la demande ouverte, jamais vérifiée | rouge | `renderJava (demande ouverte, jamais verifiee)` |
| la vérification passe avant l'attente | rouge | `renderJava (verifiee AVANT l'attente : ne garde rien)` |
| le compteur des profils disparaît | **vert** | vert |

## État des tests

`npm test` : **une seule ligne rouge, et elle est exacte** — « 1 fichier(s) en
retard : renderer\app.js ». Le `dist/` n'a pas pu être reconstruit : le
launcher empaqueté était ouvert (EBUSY), et il n'appartient pas à l'audit de
fermer l'application du propriétaire pendant qu'il s'en sert.

**À faire avant de jouer** : fermer « EverGreen Client », puis `npm run dist`.
Tout le reste de la suite passe.

# Quarante-troisième passe — « Enregistré », sauf que non

## Trois listes qui ne se parlent pas

`cfg-set` a trois listes qui devraient coïncider et qu'aucun code ne confronte :

| | ce qu'elle décrit |
|---|---|
| `ALLOWED_KEYS` | ce que l'interface a le droit d'**écrire** |
| `publicCfg()` | ce que l'interface peut **lire** |
| `eg.cfgSet({…})` | ce que l'interface **essaie** d'écrire |

Le relevé est rassurant sur un point : aucune clé écrite par l'interface
n'est hors de la liste permise. Deux clés sont permises sans être lisibles —
`apiEndpoint` et `clientVersion` — mais toutes deux sont posées par `main.js`
lui-même, pas par l'interface, et aucun écran ne les touche.

## Le réglage le plus facile à rater

L'écran des options enregistre cinq réglages d'un coup, puis affiche
« Enregistré ». `cfg-set` les valide un par un et **écarte en silence** ce qui
ne passe pas.

Le plus exposé est le chemin de Java. Il doit pointer sur le **binaire** :

```js
const base = path.basename(brut).toLowerCase();
if (base !== "java" && base !== "java.exe" && base !== "javaw.exe") continue;
```

Un chemin collé depuis l'explorateur — `C:\Program Files\Java\jdk-21\bin` —
se termine par `bin`. Refusé, sans un mot, et l'écran affichait « Enregistré ».
Le joueur repartait avec un réglage qu'il croyait posé, et retrouvait l'ancien
au lancement suivant.

L'écran compare maintenant ce qu'il a demandé à ce que la config relue
contient, nomme les réglages non retenus, et **n'affiche plus « Enregistré »
quand il ne l'est pas**. Pour le chemin Java, il dit pourquoi : « le chemin
doit mener au binaire (java.exe), pas à son dossier ».

C'est la troisième fois que cette forme apparaît — après l'échelle du HUD et
la liste des serveurs. Une interface qui affirme que tout va bien.

## Un test qui contraignait la prose

Deux fois dans la même séance, `lecture-du-code` a rougi parce qu'un
commentaire que je venais d'écrire citait `await eg.` ou `function`.

Son but est juste : vérifier qu'aucune ligne de code ne disparaît au
nettoyage. Mais il exigeait l'**égalité stricte** entre le brut et le nettoyé,
alors qu'un jalon cité dans un commentaire **doit** disparaître — c'est le
travail de la lecture, pas une perte. Il interdisait donc, de fait, de
mentionner une forme de code dans un commentaire.

Il compte désormais séparément les occurrences en commentaire, et vérifie
`brut = ce qui reste + ce qui était en commentaire`. L'égalité redevient
exacte, la prose redevient libre, et la propriété centrale tient toujours :
deux altérations du nettoyeur — qu'il se mette à manger `await ` ou
`function ` — le font rougir aussitôt.

## État des tests

`npm test` : **4382 assertions, 0 échec**, voie Java comprise, jars et `dist/`
à jour.

# Quarante-quatrième passe — j'ai cherché des erreurs avalées, il n'y en avait pas

Cette passe n'a presque rien trouvé, et c'est son résultat.

Le motif cherché était celui qui a produit les trois passes précédentes, dans
sa forme la plus brutale : une erreur attrapée puis jetée sans un mot. Un
`catch` vide **commenté** est un choix — quelqu'un a décidé que l'échec
n'importait pas, et a dit pourquoi. Un `catch` vide **nu** ne distingue pas
« je sais que ça peut échouer et ça ne change rien » de « je n'y ai pas
pensé ».

## Ce que le relevé a donné

Cinq cent vingt-neuf `catch` dans le dépôt, cent quarante-huit vides. Vingt
semblaient muets. Après examen, **un seul l'était vraiment**.

Les dix-neuf autres étaient des faux positifs de mon outil, de deux sortes :

- **La convention Java.** `catch (Exception ignored) { }` autour d'un
  `in.close()` : le nom du paramètre *est* l'explication, et elle est plus
  lisible qu'un commentaire répété trente fois.
- **Le commentaire au-dessus du bloc.** C'est là que les gens écrivent. Un
  outil qui ne regarde qu'à l'intérieur du `catch` mesure ses propres
  habitudes, pas le dépôt.

Le seul vraiment nu : la sauvegarde de la position de la fenêtre. Il porte
maintenant sa raison — journaliser un disque plein remplirait le fichier de
log pendant qu'on étire la fenêtre, pour une conséquence qui tient en une
phrase : au prochain lancement, la fenêtre reprend sa taille par défaut.

## Le résidu trouvé en chemin

Le ping de serveur portait encore une trace du défaut que son propre
commentaire décrit. Celui-ci explique, longuement et justement, pourquoi la
réponse se construit **avant** `clearTimeout` : sinon une mise en forme qui
lève laisse la promesse pendante, minuteur déjà retiré, et la carte du serveur
tourne sans fin.

Mais entre le désarmement et la résolution, il restait `sock.destroy()`. Il ne
lève pas en pratique — le raisonnement, lui, ne tient que si **rien** ne peut
lever une fois le filet retiré. On résout d'abord, on ferme ensuite.

## Deux faux positifs de ma part, signalés pour mémoire

`saveState()` m'a d'abord paru n'être appelée nulle part. Elle l'est, deux
lignes plus bas — **par référence** : `win.on("close", saveState)`. Mon `grep`
cherchait `saveState()`. C'est exactement l'erreur que `rien-de-mort`
documente depuis longtemps dans son propre code, et je l'ai refaite à la main.

Et mon affinage du détecteur n'a rien changé au compte : je l'ai cru appliqué
sans le vérifier. Le relevé suivant l'a démenti.

## Le garde

« Un catch vide dit pourquoi il se tait. » Trois façons de s'expliquer, toutes
acceptées : un commentaire dans le `catch`, un commentaire juste avant le
`try`, ou un paramètre nommé `ignore` / `ignored` / `unused`.

Deux exclusions, justifiées plutôt que tolérées : `renderer/vendor/` est du
code tiers minifié — exiger sa prose serait exiger qu'on le réécrive ; et
`tests/`, où un `catch` vide est souvent la mesure elle-même (« ceci ne doit
pas lever »).

Il maintient une discipline qui existait déjà. Les cinq derniers `catch` nus
de `main.js` disent désormais **ce qui est perdu** quand ils se déclenchent —
les dernières minutes de jeu, l'écriture différée, un jeu qui survit au
launcher — parce que la question qu'on se pose en relisant un `catch` vide
n'est pas « est-ce volontaire » mais « qu'est-ce que ça coûte ».

## Les épreuves

| Altération | Ce que le garde a dit |
|---|---|
| un catch vide perd son explication | `1 catch vide(s) et muet(s) : main.js:1188` |
| un catch neuf arrive sans un mot | `1 catch vide(s) et muet(s) : main.js:1015` |

## État des tests

`npm test` : **4385 assertions, 0 échec**, voie Java comprise, jars et `dist/`
à jour.

# Quarante-cinquième passe — « le compagnon, c'est de la fumée »

Le propriétaire l'avait dit en trois mots, il y a longtemps. C'était exact, et
ça l'est resté plus longtemps d'un côté que de l'autre.

## Ce que le relevé a montré

En confrontant les quatorze emplacements du catalogue aux classes qui les
rendent dans chaque arbre :

| emplacement | 1.8.9 | 1.21 |
|---|---|---|
| pet | `CompagnonRenderer`, `CosmeticParticlesMod` | `CosmeticParticlesMod` |

Les deux arbres émettent la même orbite de **particules**. L'arbre 1.8.9 a reçu
en plus un vrai modèle — `CompagnonRenderer`, qui lit le fichier déposé par le
launcher dans `evergreen/pets/<style>.json` et le dessine en volume. L'arbre
1.21 ne l'avait pas : **les quarante-huit animaux y sont restés un nuage**.

Tous les autres emplacements étaient symétriques.

## Pourquoi rien ne le voyait

`menus-deux-arbres` compare les **écrans** ouverts. `catalogue-deux-arbres`
compare les **pièces** offertes. Un emplacement présent des deux côtés, vendu
au même prix, et rendu différemment tombait exactement entre les deux.

C'est la famille des neuf viseurs : la divergence n'était pas cachée, elle
était non mesurée.

## Ce qui est porté

`CompagnonFeature`, sur le patron de `WingsFeature` qui fonctionne déjà :
`FeatureRenderer` enregistré sur le renderer du joueur, modèle construit par
`ModelData` / `TexturedModelData`, texture chargée par `NativeImage`.

**Le fichier lu est le même, octet pour octet** — même dossier, même JSON, même
atlas. C'est le launcher qui l'écrit, et il n'a pas à savoir quelle version du
jeu le lira. Seule l'API de rendu change, et elle n'a rien de commun : la 1.8.9
empile des matrices avec `GlStateManager` et appelle `ModelPart.render(échelle)`.
C'est pourquoi ces deux-là ne peuvent pas être partagés comme l'est
`FondEverGreen`.

L'inversion du repère est reprise telle quelle : le JSON pose l'origine au sol
et monte, Minecraft descend. L'oublier ne donne pas un compagnon de travers,
il le donne à l'envers, enfoui sous ses propres pattes.

**Et son oubli de cache est branché dans le même geste.** `CompagnonFeature.invalidate()`
est reprise dans `Cosmetiques.rafraichir()` dès son écriture — l'arbre 1.8.9 a
vécu des mois avec la même méthode que personne n'appelait. Le garde dérivé de
la trente-huitième passe a d'ailleurs reconnu le nouveau cache tout seul et
vérifié qu'il était repris : c'est exactement ce pour quoi il avait été écrit.

## Le garde

`tests/rendus-deux-arbres.test.js` : pour chaque emplacement, le **nombre** de
rendus dédiés doit être le même des deux côtés.

Pas les mêmes **noms** — `WingsRenderer` d'un côté, `WingsFeature` de l'autre,
et c'est normal ; exiger un nom identique obligerait à mentir sur l'un des
deux. Ce qui doit coïncider, c'est qu'un joueur payant la même pièce voie la
même chose.

Les écrans sont exclus : ils dessinent des **aperçus de boutique**, pas le
cosmétique sur le personnage. Les compter ferait passer pour « rendu » un
emplacement qu'on peut seulement regarder dans une vitrine.

Quatre emplacements sont rendus autrement, et chacun porte sa raison —
`cape` passe par `getSkin()` et un mixin, `crosshair` se dessine dans le HUD,
`nametag` remplace l'étiquette du jeu, `background` est un fond de launcher qui
n'a rien à rendre en jeu.

## Une limite trouvée par l'épreuve

La deuxième épreuve est restée **verte** alors que le compagnon avait cessé de
fonctionner. Le garde comptait la **présence** d'un rendu, pas son
**branchement** : en 1.21, un `FeatureRenderer` que personne n'enregistre
compile parfaitement et ne dessine jamais. C'est le défaut
d'`EverGreenTitleScreen`, 185 lignes remplacées et laissées en place.

Une section vérifie donc maintenant que chaque `*Feature` de l'arbre est bien
enregistrée sur le renderer du joueur.

## Les épreuves

| Altération | Ce que le garde a dit |
|---|---|
| la 1.21 reperd son compagnon en volume | `1.21 : un modele a boites lit l'emplacement « pet »` |
| la Feature existe mais plus personne ne la branche | `1 Feature(s) que rien n'enregistre — elles compilent et ne dessinent jamais` |

## Ce qui reste à l'œil du propriétaire

**La taille et la position du compagnon en 1.21.** Elles dépendent de
l'échelle que le pipeline d'entités applique autour d'un `FeatureRenderer`, et
aucune suite de tests ne fait tourner de rendu. Les valeurs reprennent celles
de la 1.8.9, réglées en jeu. Si le compagnon apparaît trop gros ou trop petit,
c'est `ECHELLE` qu'il faut reprendre, et rien d'autre — c'est dit ici plutôt
que découvert plus tard.

## État des tests

`npm test` : **4407 assertions, 0 échec**, voie Java comprise, jars et `dist/`
à jour. Les deux arbres compilent.

# Quarante-sixième passe — un champ qu'on lit et que personne n'écrit

*8 novembre 2026.*

Dans le gestionnaire d'achat de `main.js` :

```js
const r = await acheterPiece(id);
...
if (Number.isFinite(r.coins)) observerNotifs({ coins: r.coins });
```

`acheterPiece` nomme ce champ **`balance`**. `coins` est le nom que le
**relais** emploie, et c'est `acheterPiece` elle-même qui traduit l'un en
l'autre, à la ligne `balance: r.coins`. La lecture rendait donc `undefined`,
`Number.isFinite` était faux pour toujours, et la ligne ne s'exécutait jamais.

Le commentaire juste au-dessus annonçait pourtant exactement la bonne
intention :

> « Le solde qui suit est aussi porté au repère, sinon la baisse serait
> comparée au tour suivant contre un solde d'avant l'achat. »

C'est le motif de ce dépôt dans sa forme la plus pure : **une intention
consignée comme un fait**. Il ne manquait pas une idée, il manquait un mot.

## Ce que ça coûtait au joueur

`Notifications.observer()` n'annonce une variation de solde que si elle
**monte**, et seulement au-delà de `SEUIL_CREDIT` — deux cents coins, le
seuil qui sépare le temps de jeu d'un geste d'administrateur.

Le repère restant au solde d'**avant** l'achat, la suite se déroule ainsi :

| | solde réel | repère | ce qui est dit |
|---|---|---|---|
| départ | 15 000 | 15 000 | |
| achat d'une cape à 1 500 | 13 500 | **15 000** | rien — le report n'a pas lieu |
| un administrateur crédite 1 000 | 14 500 | 15 000 | rien : 14 500 < 15 000 |

Le cadeau n'est **jamais annoncé**, et le repère se réaligne sans un mot. Une
pièce chère achetée masquait ainsi tout crédit inférieur à son prix. Rien ne
plantait, rien n'était journalisé : une condition simplement fausse.

## Le garde

`tests/champs-fantomes.test.js`. Pour chaque `const x = f(...)` du code de
production, les champs lus sur `x` doivent figurer parmi ceux que `f` rend.

`f` n'est retenue que si sa forme est **entièrement** connue : tous ses
`return` sont des littéraux d'objet, ou des relais vers une fonction
elle-même entièrement connue. Les relais sont suivis — `acheterPiece`
commence par `return shop.buy(id)` — et `shop.buy` est résolue par son
receveur, en retrouvant `const shop = new ShopManager(...)`.

Tout le reste est écarté exprès : un nom défini deux fois, un `...reste`, une
clé calculée, un retour conditionnel. Un garde qui se tait est pénible ; un
garde qui crie à tort est supprimé au bout de trois semaines.

Sur les quarante fichiers de production : **cinquante-deux** fonctions de
forme résolue, **soixante-dix** lectures examinées, **une** fantôme.

## La leçon est dans l'outil, pas dans le défaut

La première version de ce relevé portait son propre découpage lexical et ne
connaissait pas les littéraux d'expression régulière. Sur cette ligne de
`main.js` :

```js
if (/[;&|`$\n\r<>"']/.test(brut)) continue;
```

elle prenait l'accent grave pour l'ouverture d'un gabarit et avalait la suite
du fichier. `acheterPiece` n'existait plus pour elle. **Le relevé ne trouvait
rien, et ce silence se lisait exactement comme un résultat propre** — j'ai
cru un instant le dépôt propre sur ce motif.

C'est le piège que `tests/helpers/code-seul.js` documente et a déjà fermé,
sur cette ligne précise, avec cette mesure précise. J'ai jeté mon découpeur
et utilisé le sien. Deux découpeurs qui doivent rester d'accord auraient
divergé ; c'est la phrase d'ouverture de `ShopManager.js`.

Et le garde porte maintenant le filet correspondant : les accolades doivent
s'équilibrer dans chacun des quarante fichiers lus. Si le découpage se
désynchronise, `bloc()` rend n'importe quoi, le relevé se vide — et un relevé
vide est un faux vert.

## Les épreuves

| Altération | Ce que le garde a dit |
|---|---|
| le défaut d'origine remis (`r.coins`) | `main.js lit r.coins — acheterPiece() ne rend que : balance, error, item, message, missing, ok` |
| un champ fantôme ailleurs (`v.raison` sur `validerNom`) | `core/ProfilsMods.js lit v.raison — validerNom() ne rend que : error, nom, ok` |
| le découpeur redevenu aveugle aux régexes | `decoupage desynchronise sur : launcher.js, main.js, ... — le releve ci-dessous ne vaut plus rien` |

La troisième est la plus parlante. Avec le découpeur aveugle, la section
principale déclare **« les 59 lectures portent toutes sur un champ rendu »** —
onze lectures avaient disparu, dont celle du défaut — et c'est le filet des
accolades, lui seul, qui refuse de laisser passer ce vert.

## Ce que j'ai cassé en chemin, et réparé

`sed -i` a converti `main.js` et `core/ProfilsMods.js` en LF. L'arbre de
travail est **mixte** — mesuré : soixante-dix fichiers en CRLF, cent trente en
LF — mais ces deux-là étaient intégralement en CRLF, et `main.js` est le
fichier sur lequel les passes précédentes ont le plus souvent buté, faute
d'ancres aux bonnes fins de ligne.

Invisible pour git : `core.autocrlf` vaut `true`, l'index est en LF de toute
façon, et `git diff` ne montrait rien. C'était donc exactement un piège posé
pour plus tard, du genre que cet audit passe son temps à retirer. Remis en
CRLF, diff vérifié : seize insertions, deux suppressions, rien d'autre.

## État des tests

`npm test` : **4414 assertions, 0 échec**, sortie 0. Sept de plus que la passe
précédente, toutes dans le nouveau garde. `dist/` reconstruit — le
propriétaire joue le paquet, pas les sources, et `livraison-a-jour` l'a dit
avant moi.

# Quarante-septième passe — le launcher accusait quelqu'un à sa place

*8 novembre 2026.*

Hors ligne, le launcher verse des Ever Coins pour le temps de jeu et laisse
acheter avec. À la première connexion Microsoft, `reconcileServerCosmetics`
retire du coffre tout ce que le serveur ne connaît pas — **et il a raison**.
Accepter l'inverse laisserait farmer des coins hors ligne puis réclamer les
pièces sur son compte.

Mais l'interface annonçait alors :

> « N pièce(s) ont été retirées de ton coffre **par l'administration**. »

Personne ne l'avait retirée. Elle n'a jamais existé côté serveur. Le launcher
**accusait un tiers innocent d'un changement de mode**, devant le joueur.

Et il gardait les coins. Mesure faite sur le vrai code, avant toute
modification :

```
achat hors ligne de crosshairs.nature (70 EC) : reussi
solde apres achat : 49930
revoke() rend : {"ok":true,"id":"crosshairs.nature","desequipee":false}
solde apres retrait : 49930
```

La pièce **et** le prix, avec un message faux par-dessus.

## Pourquoi aucun message ne pouvait être juste

Les deux causes étaient **indiscernables**. Mesure faite, là encore : une
pièce achetée hors ligne et une pièce octroyée par le serveur tombaient dans
le même tableau `owned`, et rien d'autre ne les distinguait.

```
owned = ["crosshairs.nature","pets.galaxy"]
```

Un message ne peut pas choisir entre deux causes quand le code n'en garde
qu'une trace. Le défaut n'était pas dans la phrase, il était dans ce que la
sauvegarde ne notait pas.

## Ce qui est posé

L'origine, notée à l'achat, dans le cœur où elle est éprouvable :

- `grant(id, local)` inscrit l'identifiant dans `ownedLocal` quand c'est le
  launcher seul qui l'accorde — tout achat de `ShopManager.buy`, puisque
  `acheterPiece` n'y passe qu'en l'absence de session ;
- `revoke(id)` **rend** cette origine, lue avant le retrait : après, elle a
  disparu avec l'entrée ;
- `retirer(id)` retire, et rend les coins **locaux** d'un achat local.

Le remboursement ne peut rien rapporter à personne : on rend exactement ce
qui a été débité, dans le portefeuille hors ligne. Acheter puis se connecter
revient à n'avoir rien fait. Une pièce confirmée par le serveur n'est pas
remboursée en local — son prix a été débité ailleurs, et la rembourser ici
serait frapper de la monnaie.

Une sauvegarde d'avant ce champ n'a pas d'origine : on ne devine pas, et le
comportement y reste celui d'avant. Inventer une origine serait le même
défaut dans l'autre sens.

## Deux défauts que la correction a réveillés

**Le premier, je l'ai introduit.** Le remboursement est le premier crédit
local à session vivante — la réconciliation ne tourne qu'en ligne. Et
`currency.onChange` poussait le solde **sans condition** vers la pastille :
mon remboursement y aurait envoyé le portefeuille hors ligne à la place du
solde serveur. Vingt-huit coins au lieu de quinze mille, le défaut exact
qu'`annoncerSolde` existe pour fermer. L'auditeur se tait maintenant quand
une session fait foi, et ce silence est le bon : ce qui a changé n'est pas à
l'écran.

**Le second attendait depuis longtemps.** `let liveSession` était déclarée
**mille cinq cents lignes sous** les fermetures qui la lisent — le `shouldAward`
du temps de jeu depuis toujours, mon garde de pastille désormais. Une `let` a
une zone morte : si l'une de ces fermetures tournait pendant l'évaluation du
module, elle levait une `ReferenceError` au lieu de lire `null`.

Personne ne les appelle si tôt, et c'est ce qui rend le piège patient : il ne
tient qu'à cet ordre, qu'une ligne ajoutée plus haut suffirait à rompre. Le
dépôt avait déjà fermé le même piège sur `SEUIL_CREDIT` et dans
`renderer/app.js`, en le nommant. Il restait celui-ci.

## Une tranche devenue vide, et le garde qui a crié

Déplacer la déclaration a cassé `offline-pseudo.test.js`, qui découpait
`main.js` **jusqu'à la position de `let liveSession`** — une déclaration prise
pour une borne. `indexOf` l'a trouvée avant le début de la tranche, et `slice`
a rendu une chaîne **vide**.

L'assertion d'absence qui suit est alors passée sur du néant. C'est le défaut
que `tests/tranches-sures.test.js` nomme — et c'est son remède qui a joué :
l'assertion de **présence** appariée, sur la même tranche, a crié. J'ai
soupçonné un trou dans ce garde ; il n'y en avait pas, il a tenu exactement
comme il avait été conçu pour tenir.

La borne est désormais structurelle — la fin d'un gestionnaire est le début du
suivant — et la tranche prouve sa longueur.

## Un garde qui épelait, remplacé

`coherence-cosmetiques` exigeait `cosmetics.revoke(` dans la réconciliation.
Il est tombé le jour où le retrait a pris un détour **légitime**. Un garde qui
épelle interdit de réécrire ce qu'il garde. Ce qui doit tenir, c'est que la
fonction parcoure le coffre local et sache en retirer ; c'est ce qu'il mesure
maintenant.

Son commentaire disait aussi « reproduction fidèle de la boucle de main.js » —
ce n'était plus vrai. Il dit désormais ce qu'il couvre et où est le reste,
plutôt que d'entretenir une seconde réplique qui diverge.

## Les épreuves

| Altération | Ce que les gardes ont dit |
|---|---|
| l'origine d'un achat local n'est plus notée | huit échecs en cascade, dont `et le joueur est rendu entier : 48050 (depart 50000)` |
| le remboursement est retiré | `le retrait rend 0 EC sur 1950 dus` |
| l'auditeur repousse le solde local en ligne | `l'auditeur envoie le solde local sans verifier la session` |
| la déclaration retombe après ses lecteurs | `« liveSession » est declaree APRES l'auditeur qui la lit (zone morte)` |
| l'interface accuse l'administration pour un achat hors ligne | `« par l'administration » apparait 2 fois : la cause est affirmee pour plus d'un cas` |

La deuxième n'a fait tomber **qu'une** assertion, et c'est juste : les coins
étaient bien rendus, seul le montant annoncé était faux. Le garde distingue
l'argent qui bouge de ce qu'on en dit.

## État des tests

`npm test` : **4450 assertions, 0 échec**, sortie 0. `dist/` reconstruit.

# Quarante-huitième passe — le même défaut, de l'autre côté du pont

*8 novembre 2026.*

La 46ᵉ passe a trouvé `r.coins` lu sur une fonction qui rend `balance`, dans
un seul fichier. La question suivante s'imposait : **et à travers le pont ?**

`chaines-ipc` vérifie beaucoup — chaque invocation a son gestionnaire, chaque
envoi son écoute, chaque `eg.X` appelé est exposé, un canal faillible n'est
pas invoqué sans qu'on lise sa réponse. Il ne vérifie **jamais la forme** de
cette réponse. Le renderer écrit `if (r.message)` et rien au monde ne dit que
le gestionnaire produit un `message`. Deux fichiers, deux processus, un pont
qui ne connaît aucun type.

C'est l'endroit où ce défaut se cache le mieux. Dans un même fichier, on finit
par voir les deux lignes ensemble ; de part et d'autre d'un pont, jamais.

## Le résultat : rien

**Vingt-huit canaux de forme entièrement connue, cinquante-six lectures de
champ, zéro fantôme.** Le pont est juste.

Ce « rien » n'a de valeur que parce que les deux chiffres sont là. Un relevé
qui ne trouve rien et un relevé qui ne lit rien rendent la même phrase, et
c'est cette confusion qui m'a occupé l'essentiel de la passe.

## Deux fois, mon outil a dit « rien » en ne lisant presque rien

**La première fois, par mélange d'index.** Il faut deux choses de `main.js`
qui ne viennent pas de la même lecture : le **nom** du canal est une chaîne,
que `codeSeul()` vide ; la **structure** du corps demande d'apparier des
accolades, et `codeSeul()` est la seule lecture dont elles s'équilibrent.
J'ai cherché la structure à partir d'un index trouvé dans l'autre lecture.
Les longueurs diffèrent. Je retombais sur le corps d'un autre gestionnaire,
et je n'ai vu **six canaux sur soixante-et-un** — sans un mot.

**La seconde, par forme de gestionnaire.** `ipcMain.handle("shop-meta", () =>
shop.meta())` est une flèche à corps d'expression. Chercher « la première
accolade après la virgule » sautait au corps du gestionnaire **suivant**.

Les deux fois, le relevé s'est tu, et son silence était indistinguable d'un
dépôt propre. C'est le motif de la 46ᵉ passe appliqué à mes propres outils,
pour la seconde passe d'affilée.

## L'appariement, et sa preuve

Les deux lectures sont donc appariées **par rang**, jamais par index. Et la
première section du garde prouve que c'est légitime : les deux voient le même
**nombre** de `ipcMain.handle(`, aux mêmes **numéros de ligne**.

Ce filet n'est pas décoratif. L'épreuve qui glisse dans `main.js` une simple
chaîne `'ipcMain.handle("faux-canal"'` — que `sansCommentaires` garde et que
`codeSeul` vide — décale tous les rangs d'un cran, et le relevé se met
aussitôt à dénoncer **trois faux fantômes** : `profils-list` portant la forme
de `profil-set`, et réciproquement. Un garde qui crie à tort est supprimé au
bout de trois semaines ; celui-ci dit d'abord que son appariement est cassé.

## Une seule machinerie, pas deux

Toute la résolution de formes vit maintenant dans
`tests/helpers/formes-de-retour.js`, partagée par les deux gardes. Je l'avais
écrite deux fois, et la seconde copie avait **déjà divergé** de la première
avant d'être relue. C'est la phrase d'ouverture de `core/ShopManager.js` :
« deux listes qui doivent rester d'accord finissent toujours par diverger en
silence. » Les chiffres de `champs-fantomes` sont identiques après la refonte
— 40 fichiers, 52 formes, 70 lectures — ce qui est la seule preuve qui vaille.

## Un risque mesuré, et laissé en place

`sansCommentaires()` **garde** les chaînes — c'est son rôle, et l'en-tête de
`helpers/code-seul.js` dit clairement que pour une assertion de **structure**
c'est `codeSeul()` qu'il faut. Or six tests apparient des accolades ou des
parenthèses sur `sansCommentaires`.

Le code livré porte **cent neuf chaînes** qui déséquilibrent un appariement.
`main.js` seul finit à `-1` sur les accolades, à cause d'un `"}"` ligne 4083.

J'ai failli réécrire ces six tests. Je les ai mesurés d'abord : pour les
**dix-huit** corps de promesse que `promesses-tenues` découpe, les deux
lectures donnent **exactement la même portée**. Les chaînes fautives vont
presque toutes par paires qui s'annulent — `"… ("` suivi de `")"` dans la même
concaténation de message.

**Zéro écart. Aucun défaut.** Le risque est réel en principe, nul en pratique
aujourd'hui, et réécrire six gardes verts sur une hypothèse aurait été du
bruit — exactement ce que l'en-tête de `tranches-sures` refuse quand il dit
ne pas toucher aux deux cent dix-huit autres tranches du dossier. C'est écrit
ici pour que la prochaine passe n'ait pas à le remesurer.

## Les épreuves

| Altération | Ce que le garde a dit |
|---|---|
| l'interface lit un champ que `game-kill` ne rend pas | `lit r.raison (eg.gameKill -> « game-kill »), or le gestionnaire ne rend que : error, ok` |
| une chaîne de `main.js` imite un gestionnaire | `codeSeul en voit 61, sansCommentaires 62 — l'appariement par rang n'est plus legitime` |
| le corps des gestionnaires devient introuvable | `0 canaux de forme entierement connue` **et** `0 lectures de champ examinees` |

La troisième est la leçon de la passe. Avec les corps introuvables,
l'assertion principale déclare :

> `ok  les 0 lectures portent toutes sur un champ rendu`

Un vert parfait, sur rien. Seuls les deux filets de non-vacuité le refusent.

## État des tests

`npm test` : **4458 assertions, 0 échec**, sortie 0. Aucun fichier livré
modifié, `dist/` reste à jour — vérifié par `livraison-a-jour`.

# Quarante-neuvième passe — le pont qui change de langue

*8 novembre 2026.*

Les deux passes précédentes ont posé la même question à deux endroits : un
champ lu que personne n'écrit, dans un fichier, puis de part et d'autre du
pont Electron. Il restait un troisième pont, et c'est le seul où les deux
côtés ne sont même plus dans le même langage : des **mods Java** appellent
des routes **JavaScript** — l'API locale du launcher (`api/server.js`) et le
relais Cloudflare.

C'est là que ce défaut vit le plus longtemps. Dans un même fichier, on finit
par voir les deux lignes ensemble. De part et d'autre d'un pont, jamais. Et
quand les deux côtés changent de langage, aucun outil ne regarde les deux à
la fois.

## Ce qui était cassé : les cosmétiques des autres, en 1.21, dans les deux sens

Quatre défauts, tous dans `mods-source-1.21`, tous muets, et **aucun** dans
l'arbre 1.8.9 qui fait la même chose correctement depuis le début.

**La clé de l'aller, lue sur le retour.** `EverGreenPresence` lisait
`root.has("cos")` sur la réponse de `/v1/check`. `cos` est le nom du champ
qu'on **envoie** ; la réponse s'appelle `cosmetics`. La condition était
fausse à chaque tour, la boucle ne tournait jamais. C'est exactement
`r.coins` sur une fonction qui rend `balance` — la 46ᵉ passe, transposée.

Et le commentaire juste au-dessus affirmait le contraire, avec assurance :
« Le relais renvoie DÉJÀ ce bloc dans la même réponse — la 1.8.9 le lit
depuis longtemps. Côté 1.21, personne ne le lisait, donc aucun cosmétique
d'un autre joueur ne pouvait s'afficher. » La correction avait été écrite,
expliquée, et **mal épelée**.

**Le jeton que le relais exige, jamais envoyé.** L'annonce 1.21 ne posait
aucun `X-EverGreen-Presence`. `handlePresenceAnnounce` commence par
`if (!id) return unauthorized()`. Chaque annonce d'un joueur en 1.21
répondait **401**. Et `ModManager`, de son côté, ne lisait même pas
`presenceToken` dans `config.json` : le jeton n'existait pas dans cet arbre.

**Le champ `cos`, jamais envoyé.** Même avec le jeton, le corps de l'annonce
1.21 était `{uuid, name, version, server}`. Le relais ne redistribue que ce
qu'on lui donne : ce que portait un joueur en 1.21 n'aurait de toute façon
jamais atteint personne.

**Et un champ fantôme de plus**, trouvé par le garde en naissant :
`AmisEverGreen` (1.21) lisait `reason` avant `error`. Aucune route d'amitié
ne rend ce champ — ni l'API locale, ni le relais. Une ligne qui ne pouvait
pas s'exécuter, sans conséquence pour le joueur, mais qui finissait par
servir de preuve que le champ existe.

Bilan pour un joueur en 1.21 : il ne voyait les cosmétiques de personne, et
personne ne voyait les siens. Les deux bouts d'une fonction qui s'affiche à
l'écran.

## Le silence, et pourquoi il était possible là et pas ailleurs

Le code de réponse de l'annonce était **jeté** :

```java
http.send(req, HttpResponse.BodyHandlers.discarding());
noteSuccess();
```

Un 401 comptait donc comme un succès. `noteSuccess()` remettait le compteur
d'échecs à zéro, le mode dégradé ne s'armait jamais, et rien n'entrait dans
le journal. Une chaîne cassée d'un bout à l'autre se présentait en bonne
santé. `refresh()`, **vingt lignes plus bas**, vérifiait ce code depuis
toujours.

Les deux arbres n'emploient pas le même client HTTP, et cela décide de la
discrétion de la panne :

| | client | un 401 |
|---|---|---|
| 1.8.9 | `HttpURLConnection` | `getInputStream()` **lève** |
| 1.21 | `java.net.http` | `send(..., discarding())` **rend normalement** |

Le second est plus moderne, et plus silencieux. Ce n'est pas une anecdote :
c'est la raison pour laquelle ce défaut ne pouvait apparaître que de ce
côté-là. D'où une section du garde qui refuse qu'un `send(` abandonne sa
réponse.

## Pourquoi aucun garde ne le voyait

Trois gardes couvraient cette fonction, et chacun en couvrait une moitié :

- `canal-presence` vérifie le canal de paquets du plugin serveur
  (`EverGreenNetworking`), pas le canal HTTP ;
- `cosmetiques-partages` pilote le **relais** avec un faux client, puis
  vérifie les **rendus** — tous pris dans l'arbre 1.8.9 ;
- `cosmetiques-des-autres` vérifie que les rendus 1.21 résolvent bien par
  joueur, jamais que la donnée arrive jusqu'à eux.

Le relais était vert, les rendus étaient verts, et le seul maillon entre les
deux — le client HTTP 1.21 — n'appartenait à personne.

## Le garde

`tests/pont-java.test.js`. Il lit les deux côtés et croise quatre choses :

1. **ce que chaque route rend** — table `ROUTES` du relais résolue vers ses
   gestionnaires par leur nom, et branches d'`api/server.js` regroupées
   jusqu'à porter une réponse (trois routes peuvent partager une branche
   `A || B || C`, et découper entre deux marques donnerait une tranche vide
   dont le silence se lirait comme « cette route ne rend rien ») ;
2. **ce que chaque route exige** — `identitePresence()` dans le gestionnaire
   du relais, `jetonValide()` dans la branche locale. L'exigence n'est pas
   déclarée dans la table : elle est dans le corps, donc on la lit là ;
3. **ce que le Java envoie et lit** — pour chaque client HTTP des deux
   arbres, les routes citées, les en-têtes posées, et les clés lues **sur la
   racine** d'une réponse analysée, jamais sur une forme imbriquée ;
4. **ce qu'il fait du code de réponse**.

Mesuré aujourd'hui : **38 routes de forme connue, 10 clients HTTP Java, 14
routes citées, 24 lectures de clé, 8 appels `send(`, zéro fantôme.**

### Un seul lexeur, et la preuve qu'il tient

Tout passe par `sansCommentaires()` du dépôt : il faut les **chaînes**
(chemins, clés, en-têtes) et pas la prose. Ce lexeur est écrit pour
JavaScript et sert ici sur du Java. Ce n'est pas une approximation admise
sans preuve : les quatre extractions ont été comparées, sur les **215
fichiers Java** des deux arbres, à celles d'un retrait de commentaires écrit
pour Java — **860 comparaisons, zéro écart**. Java n'a pas de littéral
d'expression régulière, qui est la seule heuristique de ce lexeur. Tenir un
second lexeur aurait créé une deuxième vérité, qui aurait dérivé.

## Mon propre outil a menti, une fois de plus

`grep -c $'\r'` pour compter les CRLF. Il a rendu « 427 CRLF, 0 LF » pour
`EverGreenPresence.java`, qui est **entièrement en LF** : le motif cherché
était la lettre `r`, qui figure sur presque toutes les lignes. Deux mesures
plausibles, un résultat faux, et des ancres multi-lignes écrites avec `\r\n`
qui ne trouvaient rien — « ANCRE INTROUVABLE » se lisant comme « rien à
corriger ».

Seul le désaccord de `file` l'a révélé. L'éditeur d'ancres **prend** désormais
la fin de ligne du fichier au lieu de la supposer, et refuse un fichier
mixte. Réalité mesurée : `ModManager.java` est en CRLF, les trois autres
fichiers du même dossier sont en LF.

Troisième passe d'affilée où le défaut que je traque est dans mon propre
outillage. Ce n'est plus une coïncidence : c'est que le même genre de mesure
— plausible, silencieuse, non recoupée — est partout.

## Les épreuves

| Altération | Ce que le garde a dit |
|---|---|
| 1.21 relit `cos` sur la réponse | `lit « cos », qu'aucune de ses routes ne rend (/v1/presence /v1/check)` |
| le jeton de présence est retiré | `appelle /v1/presence sans X-EverGreen-Presence` |
| l'annonce abandonne sa réponse | `réponse jetée : …:~167 — un 401 y passerait pour un succès` |
| le mod des amis lit un champ inventé | `lit « motif », qu'aucune de ses routes ne rend` |
| les racines de réponse Java deviennent introuvables | `0 lectures de clé sur la racine d'une réponse` **et** `ok les 0 lectures portent toutes sur une clé rendue` |
| le côté JavaScript devient illisible | `0 routes dont on connaît les clés rendues` **et** `routes citées sans forme connue : … — le relevé ne vaut plus rien pour elles` |

Les deux dernières sont la leçon. Avec les lectures aveuglées, l'assertion
principale déclare un vert parfait sur rien — seuls les compteurs le
refusent. Et dans l'autre sens, la première version criait **vingt-trois
faux fantômes** : le relevé se tait maintenant quand il n'a aucune forme
sûre, et porte le nombre d'écartées dans sa propre ligne verte. Un garde qui
se tait est pénible ; un garde qui crie à tort est supprimé au bout de trois
semaines.

## Ce qui reste à l'œil du propriétaire

Rien de tout cela ne se voit sans **deux** joueurs, dont au moins un en
1.21, sur le même serveur. Une seule machine ne peut pas le vérifier : deux
API locales ne se parlent jamais. C'est la nature du problème, pas une
limite du correctif.

## État des tests

`npm test` : **4481 assertions, 0 échec**, sortie 0. Le jar 1.21 a été
reconstruit (JDK 25) et reposé dans `assets/mods/`, puis `npm run dist`
relancé — le joueur lance `dist/`, pas les sources.

# Cinquantième passe — un fichier qu'un seul côté écrit

*9 novembre 2026.*

Les trois passes précédentes ont posé la même question à trois endroits : un
champ lu que personne n'écrit dans un fichier (46ᵉ), de part et d'autre du
pont Electron (48ᵉ), puis de part et d'autre du pont Java / JavaScript
(49ᵉ). Il restait un quatrième pont, et c'est le plus large des quatre parce
qu'il n'est pas un appel : c'est un **fichier**.

```
main.js  --écrit-->  config.json  --lu par-->  main.js
                                               les modules du launcher
                                               l'interface (via publicCfg)
                                               mods-source      (1.8.9)
                                               mods-source-1.21
```

Le code le nomme lui-même, à quatre endroits : « le launcher reste seul
écrivain de config.json », « config.json est le seul canal qui existe entre
eux ». Un canal unique est une bonne chose. Un canal unique que personne ne
mesure aux deux bouts est un endroit où une clef peut vivre des mois sans
lecteur.

## Trois défauts, une seule forme

**`bgMode` traversait tout le pont sans consommateur.** Elle figurait dans
`ALLOWED_KEYS`, donc le renderer pouvait l'écrire ; `cfg-set` la validait ;
`publicCfg` la renvoyait à l'interface avec « photo » par défaut. Et rien,
dans tout le dépôt, ne la lisait : ni `main.js`, ni les modules, ni
l'interface, ni aucun des deux arbres de mods. Un seul fond existe
(`#bgPhoto`) : il n'y avait pas de second mode vers lequel basculer. Une
fixture de test la portait, ce qui lui donnait l'apparence d'un réglage réel.

Retirée plutôt que câblée : inventer un choix de fond serait une décision
d'interface, pas une correction.

**`clientVersion` était écrite pour les deux arbres et lue par un seul.** La
1.8.9 en tire la marque annoncée aux serveurs — « EverGreen Client 1.24.0 »
plutôt que « fabric ». L'arbre 1.21 n'avait ni la lecture, ni
`MarqueEverGreen`, ni `ClientBrandMixin` : **un joueur en 1.21 s'annonçait
« fabric »**. Deux clients du même launcher, deux identités aux yeux du même
serveur — et la clef bien présente dans le fichier, comme une preuve que la
chaîne était complète.

**`assets/background_1080p.jpg` était produite et livrée sans lecteur.**
`tools/prepare-background.py` fabrique deux fichiers, un 4K et un 1080p ; la
feuille de style ne nommait que le 4K. Deux mégaoctets dans l'application, à
chaque build, réclamés par personne. Exactement la même forme : quelque chose
est préparé d'un côté, personne ne le prend de l'autre, et comme les deux
moitiés fonctionnent séparément, rien ne le signale.

## La marque en 1.21 : une cible mesurée, pas devinée

Recopier le mixin de la 1.8.9 aurait produit un mixin qui ne s'applique
jamais. Depuis la 1.20.2, la connexion passe par une phase de
**configuration** avant la phase de jeu, et la marque y part — donc plus tôt,
et depuis une autre classe. La cible vient du jar mappé 1.21.11+build.6,
celui-là même que le build emploie :

```
112: invokevirtual ClientConnection.send(Packet)        <- EnterConfiguration
122: invokevirtual ClientConnection.transitionOutbound(NetworkState)
129: new           CustomPayloadC2SPacket
133: new           BrandCustomPayload
137: invokestatic  ClientBrandRetriever.getClientModName()
```

soit `ClientLoginNetworkHandler.onSuccess`, et non `onGameJoin`.

`require = 0`, comme en 1.8.9 : une cible manquée ne doit jamais empêcher
Minecraft de démarrer. Mais cette garde qui rend l'échec **inoffensif** le
rend aussi **muet** — d'où le relevé ci-dessus dans le fichier, plutôt
qu'une cible plausible. Vérification après compilation : le remappeur a
traduit `onSuccess` en `method_12588` et `@Mixin(ClientLoginNetworkHandler)`
en `class_635`. Il ne traduit que ce qui existe dans les mappings.

## Le fond 1080p : mesuré dans le moteur livré

`image-set()` refusé laisserait le repli 4K en place — c'est-à-dire un
correctif qui ne corrige rien, en silence. Mesure dans Electron 43, celui
qui est livré :

```
dpr = 1
background-image: image-set(url(".../background_1080p.jpg") 1dppx,
                            url(".../background.jpg") 2dppx)
jpg demandés : ["background_1080p.jpg"]
```

Le 4K n'est pas téléchargé du tout. Le repli est déclaré **avant**
`image-set()` : un moteur qui l'ignore garde exactement le comportement
d'avant, jamais une image plus petite.

## Le garde

`tests/pont-config.test.js` croise ce que le launcher peut **écrire** (liste
blanche + affectations directes), ce que `publicCfg` **expose**, ce que
chaque arbre **lit de la racine**, et ce qui, dans tout le code de
production, **consomme** chaque clef.

Mesuré : **34 clefs écrivables, 24 exposées, 15 lues par chaque arbre, zéro
sans consommateur, zéro divergence entre les deux arbres.**

Il n'y a pas de liste d'exceptions pour la symétrie des deux arbres, et
c'est délibéré : `config.json` est un fichier, écrit par un launcher, pour
deux arbres qui offrent les mêmes fonctions. Une divergence légitime peut
exister un jour, et celui qui la créera devra modifier ce test et y écrire sa
raison. `clientVersion` a vécu précisément parce que rien n'obligeait
personne à l'écrire quelque part.

### Un relais n'est pas un lecteur

La première version de mon relevé comptait

```js
bgMode: cfg.bgMode || "photo",        // dans publicCfg
```

comme une **lecture** de `bgMode` par `main.js`, et concluait « aucune clef
sans lecteur ». Faux, et faux dans le sens le plus dangereux : un vert.
`publicCfg` ne consomme rien, il recopie. Les trois tranches de plomberie —
le littéral `ALLOWED_KEYS`, le corps de `publicCfg`, le corps de `cfg-set` —
sont donc retirées du corpus, et comme un découpage raté rendrait tout
« consommé » en silence, le garde refuse de conclure s'il ne sait pas les
retirer.

### Et une clef peut se consommer par un autre canal

`winSize` ne se lit nulle part comme `cfg.winSize` hors de la plomberie :
l'écran Options la passe à `eg.winSize(...)`, un canal IPC distinct, et
`main.js` la reçoit comme **argument**. Un contrôle qui n'aurait cherché que
`cfg.<clef>` l'aurait accusée à tort — je l'ai failli. La règle est donc
volontairement large : une clef est consommée si son nom paraît quelque part
dans le code de production hors plomberie. C'est conservateur, et c'est
voulu ; `bgMode` échouait sans la moindre ambiguïté, avec zéro mention dans
tout le dépôt.

## Les épreuves

| Altération | Ce que le garde a dit |
|---|---|
| `bgMode` remise dans `ALLOWED_KEYS` | `sans consommateur : bgMode` |
| le bloc `clientVersion` retiré de la 1.21 | `« clientVersion » : lue en 1.8.9, pas en 1.21` |
| `image-set()` retiré de la feuille de style | `le repli 4K est declaré avant image-set()` → ÉCHEC |
| la 1.21 lit une clef inventée | `1.21 lit « couleurPreferee », jamais écrite` |
| `publicCfg` change de nom | `les tranches de plomberie de main.js sont introuvables` |
| le corpus des consommateurs vidé | `il reste 12 caractères de main.js à interroger` → ÉCHEC |

La cinquième est la leçon habituelle : un découpage raté ne doit pas produire
un vert. La sixième aussi : avec le corpus vidé, l'assertion principale
déclarerait « tout est consommé » sur rien, et seuls les compteurs le
refusent.

**Et ma deuxième épreuve était fausse.** Elle remplaçait la condition par
`if (false)` en laissant le `root.get` deux lignes plus bas : le garde
mesure un accès par **nom**, il voyait donc toujours la lecture, et il est
passé au vert. La régression réelle — celle dans laquelle l'arbre 1.21 se
trouvait — est le bloc **absent**, et celle-là est attrapée. La limite est
écrite en tête du fichier plutôt que couverte par un contrôle de flot
bricolé qui donnerait l'illusion de la traiter.

## Le dépôt a attrapé mon mixin, et son garde avait tort

`tests/mixins-1-21.test.js` compare les **types** d'une cible, pas seulement
son nom — il existe parce qu'un `onMouseButton` dont la signature avait
changé a arrêté Minecraft au démarrage. Il a refusé `ClientBrandMixin` :

```
ECHEC  ClientBrandMixin : onSuccess — attendu (LoginSuccessS2CPacket), declare ()
```

Il avait raison de regarder, et tort de conclure. Ce contrôle était écrit
pour `@Inject`, dont le gestionnaire porte les paramètres de la **méthode
cible**, et appliqué à tout. Un `@Redirect` sur un `INVOKE` a un autre
contrat : son gestionnaire porte la signature de **l'appel redirigé**.
`getClientModName()` ne prend rien, donc le gestionnaire ne prend rien.

Le seul `@Redirect` de l'arbre y échappait **par accident** : il vise
`<init>`, que `javap` n'écrit pas sous ce nom, donc la cible restait
introuvable et le contrôle passait son tour. Un garde confiant, faux, et muet
sur le seul cas qui aurait pu le détromper.

Corrigé : le garde lit maintenant quelle annotation porte la cible, analyse
le descripteur JVM de l'appel redirigé, et accepte les deux formes — avec ou
sans receveur — parce qu'un descripteur ne dit pas si la méthode est statique
et que `ClientBrandRetriever` appartient au chargeur Fabric, pas au jar du
jeu. Il s'abstient sur ce qu'il ne peut pas savoir au lieu de trancher au
hasard. Il couvre désormais **un mixin de plus** qu'avant.

Deux épreuves : un paramètre de trop au gestionnaire, puis une signature
changée côté appel redirigé. Les deux refusées.

## Un garde ne voit que ce que git suit

`rien-de-mort` a réclamé qu'on rende privée `ModManager.versionLauncher()`,
que `MarqueEverGreen` appelle — parce que les deux fichiers neufs n'étaient
pas encore suivis par git, et que son corpus est `git ls-files`. C'est le bon
choix pour ce garde, mais il vaut d'être su : un fichier non suivi est
invisible à la moitié des contrôles de ce dépôt.

## Et le registre lui-même avait le défaut

Chaque passe porte une date sous son titre, et `journal-des-passes` mesure la
dérive entre la plus récente du document et le dernier commit. Les passes
**46 à 49 n'en portaient aucune** — mes trois précédentes comprises. Le
contrôle mesurait donc la 35ᵉ passe, vieille de quinze entrées. Il restait
vert parce qu'elle datait de trois jours, et il aurait rougi dix-huit jours
plus tard pour une raison sans aucun rapport avec la fraîcheur du registre.

La forme habituelle : deux moitiés qui marchent séparément — la date existe
quelque part, le titre existe quelque part — et plus rien qui les tienne
ensemble. Les cinq dates sont posées, d'après les dates de commit, et le
garde exige maintenant que la **dernière** passe titrée porte la sienne,
seule façon de garantir que la mesure parle bien d'elle. Épreuve : date
retirée, garde rouge.

## Ce qui reste à l'œil du propriétaire

La marque ne se vérifie qu'en rejoignant un serveur qui l'affiche : le
message « a rejoint avec … » doit dire « EverGreen Client » et non
« fabric ». Si le mixin manquait sa cible, il n'y aurait **aucun signe** —
c'est le prix de `require = 0`, et c'est pour cela que la cible a été relevée
dans le bytecode plutôt que supposée.

Le fond du launcher, lui, est mesuré : sur un écran en densité 1, c'est le
1080p qui est chargé, et plus le 4K.

## État des tests

`npm test` : **4520 assertions, 0 échec**, sortie 0. Le jar 1.21 a été
reconstruit (JDK 25) et repose dans `assets/mods/`, puis `npm run dist`
relancé — le joueur lance `dist/`, pas les sources.

# Cinquante-et-unième passe — la bascule Oryven, et ce qu'un script a cassé en silence

*5 décembre 2026.*

Le client change de nom : EverGreen devient **Oryven**, le site
oryven-client.com existe, et la demande est de refaire le visuel du launcher
en s'en inspirant sans le recopier. Cette passe fait la **palette** et la
**marque** des trois surfaces — la feuille de style du launcher et les deux
arbres de mods — et elle trouve, en chemin, trois défauts dont deux sont de
ma main.

## Les noms disent le rôle, plus la matière

L'ancienne palette s'appelait `bark` / `needle` / `moss` / `lichen` /
`ember` : des noms de forêt, justes tant que le client s'appelait EverGreen.
Un jeton `lichen` portant du violet `#7C5CFF` aurait été, trait pour trait,
le défaut que ces cinquante passes retirent — un nom qui mente à son
contenu. Les jetons portent donc désormais leur **rôle** : `--bg`, `--surface`,
`--accent`, `--text`, `--muted`. 374 renommages dans la feuille, 712
références dans 46 fichiers Java.

Le renommage **croise les suffixes**, et c'est écrit dans `Draw.java` :
`LICHEN` était le vert *clair*, `LICHEN_D` le sourd, donc `LICHEN -> ACCENT_T`
et `LICHEN_D -> ACCENT`. Chaque site d'appel garde ainsi sa luminosité sans
qu'il ait fallu en relire cent quinze.

`--ember` portait **trois** rôles — l'action, l'avertissement et la monnaie —
ce qui passait inaperçu tant qu'ils étaient tous chauds. Avec un accent
violet il fallait trancher : ou tous les avertissements devenaient violets,
ou tous les boutons devenaient ambre. Trois jetons, donc : `--accent`,
`--warn`, `--gold`. Un prix ne se compte pas dans la couleur d'une alerte.

## Le quart de la feuille que le renommage ne voyait pas

`:root` ne porte que 26 couleurs ; **82 emplois** vivent en littéral plus bas
dans la feuille — voiles de survol, dégradés, fonds de panneau. Ils étaient
tous verts. Basculer les jetons et s'arrêter là aurait donné un launcher
violet posé sur des ombres vert forêt : la bascule aurait eu *l'air* faite.
65 littéraux migrés par rôle, et le contrôle qui reste ne trouve plus que
trois valeurs dont le canal vert dépasse le bleu — l'ambre et l'or, ce qui
est leur nature.

## Deux noms pour une teinte, et c'est une mesure

`--accent` vaut **4,50:1** sur panneau, `--accent-t` **7,94:1**. Le premier
*remplit*, le second se *lit*. Un seul jeton aurait forcé à choisir entre un
violet délavé sur les aplats et un violet illisible en texte.

Le bouton de lancement porte du texte **sombre**, pas blanc : sur `--accent`,
du blanc tient 4,35:1 — sous le plancher de 4,5 — et du quasi-noir 4,58:1. Le
site Oryven fait l'inverse et paie ce 4,35 ; on s'en inspire sans reprendre
ce manque-là. Le survol n'éclaircit donc plus le fond, il ajoute un anneau et
une lueur.

## La marque : un anneau, son orbite, un point

Le conifère s'en va des trois surfaces. En jeu, quinze rectangles sur une
grille de huit dessinent un anneau **creux** — deux segments par ligne, ce
qui le distingue d'une pastille. Au launcher, trois formes pleines : la
feuille pose `fill: currentColor` sur tout `svg` et n'affecte aucun `stroke`,
si bien qu'un contour ne se serait vu nulle part.

Le point de l'orbite est à **(19,85 ; 7,61)** — l'intersection *calculée* de
l'orbite et de l'anneau, à 8,99 du centre pour un anneau qui va de 6,8 à 9.
Posé à vue, il flottait à côté. La géométrie a été rastérisée et imprimée
avant d'être écrite : un anneau de 2,2 d'épaisseur dans une boîte de 24 peut
très bien se refermer sur lui-même, et aucun test ne l'aurait dit.

`CYAN` entre dans la palette des deux arbres pour ce point, et pour lui seul.
Il existait déjà au launcher (`--cyan`) ; la table de
`palette-commune.test.js` est le seul endroit qui puisse tenir les deux
valeurs ensemble.

## Le fond : la dernière chose franchement EverGreen

Le launcher posait son interface sur une **photographie de forêt** — 4K plus
son 1080p, huit mégaoctets, un décodage à chaque démarrage. Des jetons
violets sur des sapins auraient eu l'air à moitié basculés, et c'est la
moitié qui se voit.

Le champ est donc **calculé** : trois dégradés et un aplat. Ce n'est pas un
repli — zéro octet livré, zéro décodage, net à toutes les densités, et il
suit la fenêtre exactement là où une image s'adoucissait dès que l'échelle
n'était pas entière. On s'inspire du site sans le recopier : lui pose un
aplat et une carte en dégradé ; on garde l'aplat et on y met un **anneau**
immense, repris de la marque, à six et demi pour cent d'opacité. Il ne se
remarque pas ; il se remarquerait s'il n'y était pas.

`#bgPhoto` s'appelle désormais `#bgChamp` : un identifiant qui dit « photo »
sans photo est le genre de nom qui fait chercher un fichier absent.

`#bgVeil` disparaît avec elle. Son propre commentaire donnait sa seule
raison d'être — « la photo doit rester lisible en tant qu'image » sans
passer devant le texte. Un voile à .48–.62 sur un champ déjà presque noir
n'aurait plus rien à tamiser : il aurait seulement écrasé les deux lueurs qui
font tout le fond, et on aurait remonté leur opacité pour compenser un voile
devenu inutile. `#bgScrim` reste — il suit la **mise en page**, ce qu'aucun
fond ne sait faire — avec ses opacités divisées par deux.

### Et la teinte des cosmétiques serait morte en silence

`#bgTint` superpose la couleur du fond équipé en `mix-blend-mode: color`.
Ce mode garde la **luminance** du fond et ne lui prend que la teinte :
parfait sur une photographie, parfaitement nul sur `#08090D`, qui reste
`#08090D` quoi qu'on pose dessus. Les seize fonds de la boutique — qui sont
**payants** — auraient cessé de se voir sans qu'aucun test ne puisse le
dire : la classe est bien posée, le dégradé bien écrit, et l'écran ne change
pas. Le mode passe à `screen`, qui éclaircit vers la couleur et agit donc sur
du noir ; l'opacité descend de .55 à .22 en conséquence.

Le contrôle du fond dans `pont-config` change d'objet avec lui. Il exigeait
le 1080p *et* le 4K dans le bon ordre — la correction de la 50ᵉ passe. Il
pose maintenant la même question sur l'état d'aujourd'hui : le champ ne
charge aucune image, et toute image encore réclamée par la feuille existe sur
le disque. Les deux JPEG restent dans `assets/`, sans lecteur : revenir à une
photo est une décision du propriétaire, pas un oubli.

## Le nom, sur ce que le joueur voit — et sur rien d'autre

38 chaînes Java dans 26 fichiers, 6 dans `index.html`, 8 dans `main.js` :
titres d'écrans, lignes de journal, messages de licence, mention légale. Le
mot-symbole devient `ORYVEN` avec le **O** en accent — c'est un anneau, comme
la marque.

Ce qui n'est **pas** touché, et chaque fois pour une raison :

- les identifiants internes (`fr.evergreen.mods`, les noms de classes) :
  environ 2 400 occurrences, invisibles au joueur, un diff illisible ;
- `X-EverGreen-Local`, un nom d'en-tête HTTP — donc un contrat entre le
  launcher et le mod, et le changer d'un seul côté est le défaut que ce dépôt
  traque ;
- `EverGreenClient` dans `appData` : il contient la configuration, les profils
  et la session de **chaque joueur**. Le renommer les perdrait tous, en
  silence, au premier lancement ;
- le nom de l'exe et du paquet : ils tiennent à la chaîne de mise à jour (CI,
  zip de release, relais). C'est une passe à part, et elle doit répondre
  d'abord à la question du dossier de données.

## Trente et un octets abîmés, dont cinq déjà commités

Mes scripts de bascule lisaient et réécrivaient en **latin1**. Pour le texte
déjà présent c'est sans effet. Mais le texte *injecté* venait d'une chaîne
JS, et l'encodage latin1 de Node ne garde que l'octet **bas** :

    U+2014  « — »   ->  0x14, un caractère de CONTRÔLE
    U+00AB  « « »   ->  0xAB, octet isolé, invalide en UTF-8

Vingt-six octets dans `style.css` et les deux `Draw.java`, cinq de plus dans
`main.js` — et **ces cinq-là étaient commités depuis la 50ᵉ passe**. Rien ne
s'en est plaint : les trente et un sont tous dans des *commentaires*. Le CSS
se charge, le Java compile, les 4 520 assertions restaient vertes.

La forme habituelle de ce dépôt : un outil dont le silence passe pour un
résultat propre. Mes scripts vérifiaient les fins de ligne et les noms de
jetons ; l'encodage, personne. `tests/encodage-des-sources.test.js` le
vérifie maintenant sur 550 fichiers — décodage UTF-8 **strict**, aucun octet
de contrôle hors TAB/LF/CR, aucun CR solitaire. Il a trouvé, à sa première
exécution, un vrai saut de page dans une classe de caractères de
`ShaderManager.js` : `/[ <TAB><0x0C>]+$/`, fonctionnel et illisible.

Il lit l'**arbre de travail**, pas `git ls-files` : pour un contrôle
d'encodage, le pire moment pour ne rien voir est celui où le fichier vient
d'être écrit.

## L'explication du renommage s'est appliquée à elle-même

Le script écrivait d'abord le commentaire qui expliquait le renommage, puis
renommait les jetons dans **tout** le fichier — commentaires compris. On a
donc lu, pendant une heure, dans les deux `Draw.java` :

> L'ancienne palette s'appelait BG / BG2 / SURFACE / ACCENT_T / WARN : des
> noms de forêt. […] `LICHEN` était le vert clair, donc
> `ACCENT_T -> ACCENT_T` et `ACCENT -> ACCENT`.

Le texte compile, se relit, et ne nomme plus rien. Un commentaire qui ne
*ment* pas mais ne *dit* plus rien : la variante la plus discrète du défaut,
parce qu'il n'y a aucune contradiction à repérer.

## Deux gardes pour une vérité, et je n'ai corrigé qu'une

`tests/palette-commune.test.js` existe parce que « rien ne lisait les
trois » sources de couleur. Or `ingame-menu.test.js` tenait déjà la moitié de
cette promesse, en plus faible : huit jetons contre douze, **un seul** arbre
contre les deux, et la même formule WCAG recopiée. La bascule a mis à jour
l'une ; l'autre a continué de réclamer `bark`, `needle`, `lichen`. Neuf
assertions rouges qui ne disaient rien du produit, seulement qu'un second
endroit existait.

La copie faible est retirée, un renvoi la remplace. Son **seul** point plus
strict — un pas de 1,30 entre deux niveaux de texte, contre 1,25 — est
remonté dans la garde qui reste : un nettoyage qui ne compare pas les deux
textes relâche une contrainte sans que personne ne le voie.

Au passage, la garde qui reste ne savait pas lire un nom de constante
contenant un **chiffre** (`[A-Z_]+`). Aucun n'en portait quand la ligne a été
écrite ; la bascule en a amené deux, `BG2` et `TEXT2`. Elle les déclarait
**absentes** de `Draw.java` alors qu'elles y étaient : son échec accusait le
Java.

## Le maillon que le garde de livraison nommait sans le mesurer

`livraison-a-jour.test.js` existe parce qu'un build empaqueté a porté quatre
jours de retard en silence. Son en-tête dit, noir sur blanc : « la
vérification "le jar est construit et copié" s'arrêtait à `assets/`,
c'est-à-dire une étape AVANT celle que le joueur ouvre ». Il a ensuite gardé
l'étape *suivante* — `assets` → `dist` — et laissé la première,
`build/libs` → `assets`, aussi ouverte qu'avant.

Elle s'est refermée sur moi dans cette passe même : les deux arbres
recompilés avec la palette neuve et l'anneau, `npm test` vert, `npm run dist`
relancé — et les jars d'`assets/mods` dataient toujours de novembre. Le jeu
aurait affiché le conifère pendant que le dépôt entier affirmait le
contraire. Aucun garde ne regardait, parce que cette copie est **manuelle**
en local : seule la CI la fait, et la seule chose capable de l'oublier est
la personne.

Le maillon est fermé, à la taille, avec le même raisonnement que
`modsAJour()`. Un arbre non construit ne reproche rien — sur une machine
fraîche il n'y a pas de `build/`. Ce qui est refusé, c'est le cas exact qui
s'est produit : un jar construit qui n'est pas celui qui part. La preuve est
dans les chiffres de cette passe : 421 489 octets livrés contre 421 520
construits.

Au passage, `tests/encodage-des-sources.test.js` n'était dans aucun script
`npm` quand je l'ai écrit — un garde qui existe et que rien ne lance. La même
forme, à vingt minutes d'intervalle.

## Ce qui reste à l'œil du propriétaire

L'anneau en jeu ne se juge qu'en jeu : la pastille de compte le dessine à
huit pixels dans les écrans du menu EverGreen. La rastérisation dit la
géométrie, pas le rendu.

## Ce qui reste à faire de la demande

Le **paysage en blocs** du menu en jeu (`FondEverGreen.java`, sapins et
montagnes) a sa propre palette et demande une refonte à lui seul : il se juge
sur un PNG, par `tools/apercu-fond.js`, avant d'aller en jeu.

Le **nom de l'exe et du paquet** reste EverGreen. Il tient à la chaîne de
mise à jour — la CI zippe `EverGreen-Client-win32-x64.zip`, le relais sert
cette release — et surtout au dossier `appData/EverGreenClient`, qui porte la
configuration, les profils et la session de chaque joueur. Le renommer sans
migration les perdrait tous en silence. C'est une passe à part.

La **sécurité** et la bascule de **Base44 vers WebStrator** n'ont pas
commencé. La seconde attend des routes API sur le site, qui ne s'écrivent que
par le panneau WebFTP.

## État des tests

`npm test` : **4443 assertions, 0 échec**, sortie 0. Les deux arbres
recompilent (JDK 21 pour la 1.8.9, JDK 25 pour la 1.21), les jars sont
reposés dans `assets/mods/`, et `npm run dist` a été relancé — le joueur
lance `dist/`, pas les sources.

# Cinquante-deuxième passe — repeindre n'était pas redessiner

*6 décembre 2026.*

La passe précédente avait changé la palette, la marque, le fond et le nom.
Le propriétaire a regardé et répondu, en substance : *c'est exactement la
même chose*. Il avait raison. Même rail, mêmes cartes, même disposition — en
violet. Une refonte se juge sur une capture, pas sur un diff, et la capture
disait qu'on avait repeint.

Cette passe change la **disposition**, trouve en chemin un défaut qui rendait
le jeu injouable, et en referme un second par un garde.

## Ce qui a changé de forme (commit `6e9d948`)

**La carte de lancement a deux moitiés.** Tout son contenu tenait dans
640 px à gauche ; les six cents pixels de droite étaient un dégradé violet
et rien. C'est ce vide, plus que la couleur, qui faisait dire « la même
chose ». À droite viennent les trois chiffres du tableau d'état — mods
actifs, mémoire, version du client — qui vivaient dans une colonne de 268 px
à côté des actualités.

**Version et Compte n'y reviennent pas.** Ils sont le titre de la carte et
son surtitre, à trente pixels de là. Les redire sous une autre forme, c'était
tenir la même vérité à deux endroits — la façon exacte dont ce dépôt se
trompe depuis cinquante passes.

**Les actualités prennent toute la largeur**, en grille de cartes
(`auto-fit`, 330 px minimum) : trois colonnes à 1240 px, deux à 900, une en
dessous, sans règle de plus.

**Le rail écrit ses libellés.** Ils existaient depuis toujours en
`data-label`, mais seul un `::after` au survol les montrait — et le
`content:` d'un pseudo-élément n'est pas du texte. Les dix boutons du rail
n'avaient **aucun nom accessible** : un lecteur d'écran annonçait dix fois
« bouton ». Ils descendent sous l'icône en vrai texte, avec l'`aria-label`
qui manquait.

**Les contrôles de sécurité sont des cartes.** Le verdict d'un contrôle
était à huit cents pixels de son nom, six fois de suite ; il passe dessous.

## Une pastille rendait le jeu injouable

Pour la refonte, j'avais posé à côté du bouton une pastille « N mods
actifs ». Elle appelait `modCount()`, qui lit le catalogue et la table des
versions — deux valeurs qui viennent du pont. Elle était écrite **avant** la
ligne de `refreshLaunch` qui réactive le bouton, et sans garde.

Au premier aperçu, avec une table incomplète, `modCount()` a levé. La carte
annonçait « Minecraft 1.8.9 » en grand ; le bouton restait grisé sur
« Sélectionne une version ». Une décoration condamnait la seule commande de
l'écran, et rien ne le disait — aucun test ne lisait l'état du bouton
*après* un échec de la pastille.

Elle est retirée, pas protégée. La bande de la carte dit déjà le compte,
avec son dénominateur (« 9 / 42 » plutôt que « 9 mods actifs ») ; et
`renderBoard`, qui l'écrit, ne touche à aucune commande : s'il échoue, une
bande reste vide et le jeu part quand même. Ce qui décore n'a pas à passer
avant ce qui lance.

## Ce que le renommage avait laissé

La passe 51 avait renommé les chaînes visibles du Java, de `main.js` et
d'`index.html`. Pas celles d'`app.js` : **dix-neuf** disaient encore
EverGreen — le barrage de licence, la fenêtre de connexion, le badge, les
amis, l'écran Fabric, la première ligne du journal. Elles passent à Oryven.
Les deux commentaires qui *racontent* l'ancien nom restent : un historique
réécrit cesse d'être un historique.

« Session de Askyrd » devient « Session · Askyrd ». Le pseudo est
arbitraire ; élider demanderait de deviner sa première lettre pour un gain
nul, et le point médian est déjà la ponctuation de la maison.

La règle `@media (max-width: 760px)` posait le titre de la carte à 34 px
fixes, quand la formule normale en donne 27 : l'exception rendait le titre
**plus gros** dans la fenêtre la plus étroite. Elle le réduit désormais.

## Le CSS d'un écran disparu

L'audit de fin de passe a croisé, des deux côtés, ce que la feuille de style
range et ce que le document et les scripts portent. Il a trouvé deux règles :

    .mod.locked { cursor: default; border-color: var(--accent-d); }
    .mod-lock   { ... }

sous un commentaire au présent : *« Ils sont montrés actifs et non
cliquables. »* Or `renderMods` retire les mods permanents de la liste avant
de peindre — `group.items.filter((m) => !estPermanent(m.id))` — parce
qu'une carte inerte au milieu de cartes réglables suggère quand même un
réglage. Aucun élément ne pouvait porter ces classes. Qui lisait la feuille
pour savoir à quoi ressemble un mod permanent obtenait la description d'un
écran disparu depuis des passes. Le commentaire voisin opposait même son gris
au « vert du verrou » — un contraste avec un état qui n'existe plus.

Les deux règles sont retirées ; le commentaire dit maintenant où le
comportement réel se décide.

## Le garde, et ses deux faux départs

`tests/style-sans-regle-morte.test.js` pose deux questions : toute classe
nommée dans un **sélecteur** est-elle portée par le document ou un script ?
Tout `var(--x)` renvoie-t-il à un jeton défini ?

Sa première forme lisait la feuille entière et a accusé `.cols`, `.js`,
`.test` — des mots de **commentaires**, dont un que je venais d'écrire pour
expliquer la disparition de `.cols`. Le garde épelait au lieu de mesurer :
il ne lit plus que les sélecteurs, commentaires retirés.

Sa deuxième forme a accusé `--px`, `--py` et `--theme-a` d'être lus sans
être définis. Ils le sont — par le script, `setProperty("--px", …)` pour la
parallaxe, `--theme-a` sur le rail pour le thème équipé — avec une valeur de
repli côté CSS. Le garde relève désormais les `setProperty` avant de
conclure.

Puis la preuve qu'il sert : lancé contre la feuille **d'avant** cette passe,
il échoue exactement sur `locked, mod-lock`, et sur rien d'autre. Il est
dans `test:base` — les 124 fichiers de `tests/` sont tous nommés par un
script npm, vérifié à la même occasion.

Il signale sans échouer trois jetons définis et jamais lus : `--cyan-d`,
`--ok`, `--radius-xs`. Une réserve n'est pas une panne ; l'interdire ferait
tomber la suite sur un choix de style.

## Comment le rendu a été vu

L'application Electron n'est pas observable d'ici. Le rendu a été regardé
dans un navigateur, par un serveur statique qui sert le dépôt et **injecte**
un pont simulé avant `app.js` — sans lui, `window.eg` n'existe pas, app.js
lève à sa première ligne, et tous les écrans restent vides. Deux pièges :
la CSP de la page interdit `fetch`, donc le catalogue des mods doit être
inliné ; et une table de versions approximative fait lever le rendu — il
faut la vraie, tirée de `core/ModsParVersion.js`. C'est d'ailleurs ce
deuxième piège qui a révélé la pastille.

Ces fichiers vivent hors du dépôt, exprès : ce sont des outils d'aperçu, pas
du code livré.

## Ce qui reste à l'œil du propriétaire

La direction elle-même. L'accueil, le rail et la sécurité sont refaits ;
**versions, boutique, amis, skins, journal, serveurs et shaders** gardent
l'ancien langage. Les reprendre avant qu'il ait jugé la direction, ce serait
en faire sept de plus sur un pari.

## Ce qui reste à faire de la demande

Inchangé depuis la passe 51 : le paysage en blocs du menu en jeu
(`FondEverGreen.java`), le nom de l'exe et du paquet (qui doit d'abord
répondre à la migration d'`appData/EverGreenClient`), la sécurité, la bascule
de Base44 vers WebStrator. Les deux photographies du fond (8 Mo) ne sont
plus référencées ; les supprimer reste la décision du propriétaire.

## État des tests

`npm test` : vert, sortie 0. `npm run dist` relancé et la livraison
contrôlée — le joueur lance `dist/`, pas les sources. Aucun arbre Java n'a
changé dans cette passe : les jars livrés sont ceux de la passe 51, et le
garde de livraison le confirme octet pour octet.

# Cinquante-troisième passe — redessiner, cette fois

*6 décembre 2026.*

La passe 52 avait refait l'accueil et la sécurité. Le propriétaire a posté une
capture de l'accueil et écrit, en substance : *c'est exactement le même design,
tu as juste changé la page Jouer ?* Il avait raison une deuxième fois. Le rail,
la typographie, les boutons, les formulaires et sept écrans sur neuf n'avaient
pas bougé. Cette passe refait **le cadre et tous les écrans**.

## Ce qui a changé de forme

**Le cadre.** La barre latérale est large (236 px) et écrit ses libellés, en
trois groupes — *Jeu*, *Personnalisation*, *Communauté* — avec le compte du
joueur en bas, son menu s'ouvrant vers le haut. La barre du haut ne porte plus
que la recherche (Ctrl K), l'état en ligne, les pièces, les notifications et les
boutons de fenêtre. Le contenu est centré et borné à 1320 px : sur 1920 px, il
ne s'étale plus d'un bord à l'autre.

**La typographie.** Les capitales espacées recouvraient tout le launcher, titres
compris. Elles ne restent que sur les micro-libellés (surtitres, clés de
tableau). Les titres sont en casse normale, gras, serrés.

**La forme.** Quatre rayons (22, 16, 11, 7 px) et le rayon plein réservé aux
pastilles. Il n'y a plus de boîte à angle droit. Les tableaux clé/valeur sont
devenus des tuiles ; les options, des cartes ; les contrôles de sécurité, des
cartes ; les amis, une messagerie à deux volets ; les mods, des cartes à
interrupteur ; les versions, de grandes cartes illustrées ; les actualités, une
mosaïque avec une grande carte.

Aucun identifiant du document n'a changé de sens, aucune fonction du script non
plus : `app.js` n'a reçu qu'une seule ligne (voir plus bas).

## Ce que le premier vrai coup d'œil a trouvé

Le rendu a été regardé écran par écran, à 1920×1080, 1240×780 et 900×600, avec
les menus et fenêtres ouverts. Quatre défauts, tous invisibles à la lecture du
CSS :

- **Une règle visait un `<div>` que le script ne crée pas.** `.mod > div`,
  alors que `renderMods` bâtit le corps de la carte en `<span>`. L'interrupteur
  se collait au titre au lieu d'aller au bord de la carte. Le garde de la passe
  52 ne pouvait pas le voir : la classe existait, c'est le *type d'élément*
  qui mentait.
- **Le menu des notifications passait sous la carte d'accueil.** La barre du
  haut n'avait aucun empilement propre ; la scène, positionnée plus bas dans le
  document, la recouvrait.
- **Huit commandes de la boutique** (une recherche et sept filtres) se
  rangeaient en deux lignes de largeurs différentes, la dernière orpheline.
  Grille de quatre : deux rangées pleines.
- **Les actualités laissaient une carte seule en bas.** La mosaïque se range
  maintenant en 2×2 + 3, et se replie en dessous de 1100 et de 860 px.

Et un défaut d'accessibilité que j'allais introduire : en dessous de 1060 px le
rail se replie sur ses icônes, et `display: none` sur le nom du joueur aurait
laissé le bouton du compte sans nom accessible. Le texte est masqué
visuellement, pas retiré.

## Un couplage, désormais gardé

La pastille du compte est passée de 22 à 36 px. `peindreTete()` place des
régions de la planche de peau en multiples de `TETE_PX` : oublier l'un des deux
côtés aurait donné une tête coupée, sans aucune erreur. Le commentaire « voir
`.acct-face` » qui les reliait est ce qu'on écrit à la place d'un contrôle.
`tests/tete-et-pastille.test.js` mesure la constante et chaque dimension que la
feuille donne à `.acct-face`. Vérifié : il échoue (`la pastille mesure width 36…
alors que TETE_PX vaut 22`) quand on les désaccorde, et passe sinon.

## Comment le rendu a été vu

Le volet d'aperçu de l'application mesure 409 px de large : inutilisable pour
juger une disposition. Les captures viennent d'Edge sans fenêtre, en pleine
résolution, contre le serveur statique de la passe 52 (qui injecte le pont
simulé). Deux pièges :

- la CSP de la page interdit les scripts **en ligne** : la première injection
  de navigation ne faisait rien, et trois captures « différentes » étaient la
  même image. Un script externe l'a réglé ;
- un rendu asynchrone qui répond après un clic peut repeindre par-dessus : une
  capture de l'onglet *Amis* montrait la liste des demandes. Ce n'est pas un
  défaut du launcher (le clic réel arrive après le rendu), mais il a fallu le
  vérifier dans la page avant de l'écarter.

Le pont simulé a été enrichi — amis, boutique, serveurs, skin et capes — pour
voir les écrans **remplis** : une boutique vide ne dit rien de sa grille.

Ces outils vivent hors du dépôt, exprès.

## Ce qui reste à l'œil du propriétaire

**Le résultat dans l'application réelle.** Tout ce qui précède a été vu dans un
navigateur, jamais dans Electron : c'est à lui de juger si la direction est
enfin la bonne.

La police : Geist n'est pas installée sur cette machine, le launcher retombe sur
Segoe UI Variable. L'embarquer (licence OFL) demande un téléchargement, donc son
accord.

## Ce qui reste à faire de la demande

Inchangé : le paysage en blocs du menu en jeu (`FondEverGreen.java`), le nom de
l'exe et du paquet (qui doit d'abord répondre à la migration
d'`appData/EverGreenClient`), la sécurité, la bascule de Base44 vers WebStrator.

## État des tests

`npm test` : vert, sortie 0. `npm run dist` relancé et la livraison contrôlée.
Aucun arbre Java n'a changé : les jars livrés sont ceux de la passe 51.

# Cinquante-quatrième passe — Mesa : retirer ce qui faisait « IA »

*6 décembre 2026.*

Le propriétaire a jugé la passe 53 d'une phrase : *les couleurs, c'est IA ;
l'interface globale, c'est IA*. Deux directions lui ont été montrées en
maquette, « Mesa » et « Graphite ». Il a gardé la carte d'accueil de Mesa (*je
la trouve jolie*) et a donné un cahier des charges : interface très sombre,
panneaux gris très foncé, un accent chaud et discret, des filets fins, des
coins légèrement arrondis. Pas de lueur, pas de verre dépoli, pas de dégradés
appuyés, pas de décoration sans fonction.

Cette passe pose cette direction dans le dépôt, sur tous les écrans.

## La palette

Les douze jetons partagés avec `Draw.java` ont changé dans les trois fichiers.
L'accent violet devient un **ocre**, `#E8692A`, et le second accent un **bleu
ciel**, `#6FB6E8`. Les deux sont relevés sur la capture du jeu qui porte
l'accueil : c'est ce qui rattache l'interface à Minecraft plutôt qu'à un
nuancier. Les fonds passent d'un noir bleuté à un noir légèrement chaud.

Les teintes écrites en dur suivent :

- 53 triplets `rgba` violets ;
- 17 noirs bleutés et 8 `#08090D` ;
- l'ancien rouge (4 fois) et l'ancien vert ;
- le chevron des menus déroulants.

Mesures sur `--surface` : texte 15,35:1, texte courant 11,35:1, texte discret
6,50:1. Sur un bouton plein, le libellé quasi noir tient 5,95:1, là où le
blanc ne tiendrait que 3,2:1.

## Ce qui a été retiré

- **Le fond.** Trois dégradés, un anneau et une dérive de 140 secondes ; il
  reste un aplat et une seule nuance.
- **La carte d'accueil.** Le dégradé violet, les anneaux en filigrane et la
  lueur dessous.
- **Les boutons pleins et le bouton Jouer.** Leur dégradé et leur lueur ; ce
  sont désormais des aplats, plus clairs au survol, plus sombres à l'appui.
- **L'onglet actif.** Son dégradé et son cadre lumineux deviennent une teinte
  légère et un filet d'accent à gauche.
- **Six flous d'arrière-plan** (`backdrop-filter`) : barre latérale, barre du
  haut, panneau d'état, notifications transitoires, voiles des fenêtres.
- **Huit autres dégradés décoratifs** : barre de progression, actualité
  principale, cartes de mod, icônes de la boutique, deux aperçus 3D, icône de
  la liste d'amis vide. Plus l'ombre portée du texte de la mention légale.
- **La pastille autour des dates** des actualités.

Ce qui reste a une fonction : le voile de lecture de la carte d'accueil, celui
des tuiles de version, le balayage du champ de code pendant sa vérification,
le voile `#bgScrim` des fonds de boutique. Les couleurs propres à chaque
version de Minecraft restent aussi : ce sont des données, pas de l'habillage.

## La carte d'accueil

Elle porte une vraie capture du jeu : un paysage de mesa, un lac, des cactus.
Elle est réclamée par `image-set`, la 1080p en `1x` et la 4K en `2x`. La carte
fait jusqu'à 1320 px de large, soit 2640 pixels réels sur un écran à 200 % : la
1080p y serait agrandie. La 4K était livrée sans servir ; elle sert.
`tests/pont-config.test.js` vérifie les deux fichiers et leur ordre. Le voile
ne sert qu'à lire : dense à gauche, sous le titre et le bouton, presque nul à
droite.

## Trois chaînes réparées en passant

- **La couleur de la fenêtre.** `main.js` peignait `#050806` avant la page :
  le vert-noir de la palette forêt, deux palettes plus tôt. Chaque ouverture
  commençait par un éclair d'un autre produit.
  `tests/palette-commune.test.js` compare désormais cette couleur à `--bg`.
- **Le test de palette mesurait sur une surface disparue.** Le contraste du
  trio des seuils et des trois niveaux de texte était calculé sur `0B0C11`,
  écrit en dur — l'ancien `--bg2`. Après Mesa, plus rien ne peint cette
  couleur. Il lit maintenant `BG2` dans `Draw.java` et `--surface` dans
  `:root`. Ce sont les surfaces que citent les commentaires.
- **Les surtitres contredisaient la barre latérale.** *Mods*, *Shaders* et
  *Serveurs* étaient annoncés « Personnalisation » ou « Communauté », alors que
  la barre les range sous *Jeu*.

Et trois retouches :

- le groupe du bas porte l'intitulé *Autres* que demande le cahier des charges ;
- le compteur de la boutique reste caché tant qu'il n'a rien à compter (un
  tiret seul ne disait rien) ;
- le jeton `--cyan-d`, défini et jamais lu, est retiré ;
- le libellé des aplats d'accent était un littéral, `#14110E`, alors que
  trois commentaires annonçaient 5,95:1. Mesuré : 5,81:1. Le 5,95:1 est
  celui de `#100E0C`, c'est-à-dire `--bg`. Les huit libellés lisent
  désormais `var(--bg)`, et le chiffre devient vrai au lieu d'être corrigé.
  Même relecture dans `Draw.java` : « ACCENT vaut 4,50:1 » datait du violet.
  Mesuré sur `BG2`, c'est 5,81:1, et 9,07:1 pour `ACCENT_T`.

## Les jars

`Draw.java` a changé dans les deux arbres. Les deux jars ont été reconstruits
(JDK 21 pour la 1.8.9, JDK 25 pour la 1.21) et recopiés dans `assets/mods/`.
`mods-jar` et `mods-jar-1-21` confirment qu'ils correspondent aux sources.

## Ce qui n'a pas été vu

- **Les trois captures de référence** citées dans le cahier des charges n'ont
  jamais été jointes. La direction vient de sa description écrite et de la
  maquette qu'il a gardée.
- **Le rendu dans Electron.** Tout a été vu dans Edge sans fenêtre, à
  1920×1080, 1240×780 et 900×600. L'image passe par le même chemin que la
  photo de forêt d'avant la bascule (`assets/` hors de l'archive), mais pas
  sous les yeux.
- **Le jeu.** Les couleurs des menus en jeu ont changé avec `Draw.java` ;
  Minecraft n'a pas été lancé pour les voir.

## Ce qui reste à faire de la demande

Le cahier des charges va au-delà de l'habillage. Restent :

- le Journal en vrai historique d'événements (date, heure, type, description) ;
- les Amis avec le serveur où chacun joue ;
- la gestion des mods : supprimer, chercher, version, compatibilité ;
- plusieurs comptes ;
- les états nommés du bouton Jouer ;
- des actualités avec titre et description ;
- la revue de sécurité complète.

Plus anciens :

- le paysage du menu en jeu (`FondEverGreen.java`) et sa constante `VIOLET` ;
- le nom de l'exe ;
- la bascule vers WebStrator ;
- la police Geist.

## État des tests

`npm test` : vert, sortie 0. `npm run dist` relancé. La livraison contient les
deux JPEG dans `app.asar.unpacked/assets/` et les deux jars reconstruits.

# Cinquante-cinquième passe — Oryven Client, Ory Coins

*6 décembre 2026.*

Demande du propriétaire : le launcher s'appelle **Oryven Client**, et pas
seulement « Oryven » ; l'exe et l'entrée du menu Démarrer suivent ; les Ever
Coins deviennent des **Ory Coins**.

## Ce qui a changé de nom

- **Le produit.** `productName`, le nom de l'exe et du dossier produits par
  l'empaqueteur, les métadonnées de l'exe (éditeur « Oryven »), le titre de la
  fenêtre, le nom dans la barre latérale, la description des deux mods.
- **La CI.** Elle zippe désormais `Oryven Client-win32-x64` sous le nom
  `Oryven-Client-<version>-win32-x64.zip`. Le dépôt public des releases garde
  son nom, `EverGreen-Client-Releases` : le renommer casserait chaque lien
  déjà publié.
- **La monnaie.** 41 « Ever Coins » ou « EverCoins » et 40 « EC » deviennent
  « Ory Coins » et « OC » : launcher, cœur, menus en jeu des deux versions,
  messages et tests. Les deux jars ont été reconstruits.

## Ce qui n'a PAS changé, exprès

- `appData/EverGreenClient` : la configuration, les profils et la session de
  chaque joueur.
- **Le dossier d'Electron**, `appData/EverGreen Client`. C'est le piège de ce
  renommage. Electron nomme ce dossier d'après le produit, et il contient
  « Local State », où vit la clé avec laquelle safeStorage chiffre le jeton
  Microsoft. Changer le `productName` sans rien d'autre déplaçait le
  dossier : nouvelle clé, `session.bin` indéchiffrable, et chaque joueur
  déconnecté sans un message. `main.js` fixe donc ce dossier à son nom
  d'origine, avant tout usage.
- Le relais déployé, les paquets Java `fr.evergreen.*` et l'en-tête
  `X-EverGreen-*` : ce sont des contrats, pas des noms affichés.

`tests/renommage-oryven-client.test.js` tient les deux moitiés. Vérifié par
mutation : sans la ligne qui fixe le dossier, il échoue.

## La livraison locale

Elle sort maintenant dans `dist/Oryven Client-win32-x64/`. Le raccourci du
Bureau du propriétaire pointait vers l'ancien dossier : il aurait lancé, sans
rien dire, une version périmée. Il est redirigé et renommé « Oryven
Client ». L'ancien dossier est parti à la corbeille, pas supprimé.
`livraison-a-jour` contrôle chaque build présent dans `dist/` et l'aurait
signalé.

## Ce qui reste

- **L'icône.** L'image annoncée par le propriétaire n'est pas arrivée ; l'exe
  porte encore le sapin.
- **La session après renommage.** Elle n'a pas été vérifiée dans
  l'application : à la première ouverture d'« Oryven Client », le compte
  Microsoft doit être déjà connecté.
- La refonte validée sur maquette n'est pas encore appliquée.

## État des tests

`npm test` : vert, sortie 0. `npm run dist` relancé.

# Cinquante-sixième passe — Graphite : une autre disposition, pas une autre couleur

*6 décembre 2026.*

Le propriétaire avait rejeté la passe 54 dans l'application réelle : *« c'est
exactement pareil… l'interface la même, c'est pas la couleur que je veux »*.
La leçon, la même que pour les passes 51 et 52 : **repeindre une disposition
ne compte pas comme un nouveau design**. Cette fois, une maquette a été
montrée AVANT de toucher au dépôt (écrans Jouer et Mods), il l'a validée,
et c'est elle qui est appliquée ici.

## Ce qui change à l'écran

- **Jouer.** L'image du jeu va d'un bord à l'autre de la colonne, sans
  cadre ni marge ; la version s'y écrit en grand, en bas à gauche. Dessous,
  **une barre de lancement** porte tout ce qu'on regarde avant de partir :
  le bouton de version, l'état du client (mods actifs, mémoire, version du
  client) en colonnes séparées par des filets, l'état du lancement, et le
  bouton **Jouer, blanc**. La progression s'ouvre dans cette barre.
- **Actualités en liste.** La plus récente en article (catégorie, date,
  titre, phrase entière), les autres en lignes : date, titre, début de
  phrase. Chaque actualité a désormais un **titre** et une **catégorie**, et
  elles sont **triées par date** — l'ancien tableau mettait un article de
  juillet entre deux de novembre.
- **Amis sur l'accueil.** Une colonne à droite des actualités : qui est en
  jeu, les hors-ligne en retrait, et le lien vers l'onglet. Même source que
  l'onglet (`eg.friendsList`), en lecture seule.
- **Mods en table.** Une ligne par mod : interrupteur, nom et description,
  catégorie, **versions de Minecraft où il tourne** (calculées depuis la
  table par version du cœur, pas écrites à la main). Au-dessus, **une
  recherche** (insensible aux accents) et **quatre filtres** avec leurs
  comptes : Tous, Actifs, Inactifs, Indisponibles. Un mod indisponible dit
  pourquoi dans la colonne Minecraft.
- **Le cadre.** Barre latérale sur le fond de la page, onglet actif en gris
  un cran plus clair (plus de filet d'accent), compte séparé par un filet
  plutôt que posé dans une carte ; barre du haut sans cadres autour des
  pastilles ; rayons réduits à 10 / 8 / 6 / 4 px ; corps à 14 px.

## La palette

Un noir **neutre** (`#0D0D0E`), quatre gris proches, et un seul accent, le
bleu du ciel de la capture (`#7DB8EB`, texte `#A9D3F5`). Les boutons pleins
sont **blancs** : c'est la seule surface claire, donc la première vue. Les
mêmes douze couleurs sont dans les deux `Draw.java` (jars reconstruits),
et la fenêtre Electron s'ouvre sur le même `--bg`. Contrastes mesurés sur
`--surface` : texte 16,3:1, courant 11,5:1, discret 6,6:1 ; l'accent 8,5:1.

## L'icône

`tools/generer-icone.js` dessine la marque envoyée par le propriétaire —
anneau, orbite, point, dégradé du cyan à l'indigo relevé sur son image — en
vecteur, à chacune des sept tailles du `.ico`, sur une tuile sombre. Rien
n'est téléchargé : le rendu passe par l'Edge de la machine.

## Deux pièges évités

- La première actualité devait porter la classe `lead` : c'est déjà celle
  du paragraphe d'introduction de chaque écran (marge, largeur bornée). Elle
  s'appelle `une`.
- En réécrivant la phrase sur cape, badge, menu-titre et chat, la négation
  « ne sont plus grisés » était tombée : `actualites-exactes` l'a lue comme
  une annonce de fonctions indisponibles, ce qu'elle serait devenue pour un
  lecteur pressé. La phrase d'origine est revenue.

## Ce qui reste

- Le verdict du propriétaire **dans l'application réelle** : la refonte n'a
  été vue que dans Edge sans fenêtre.
- La session Microsoft après le renommage de la passe 55 n'a toujours pas
  été vérifiée à l'ouverture.
- Les autres écrans ont la palette et le cadre, pas encore une composition
  propre à chacun.
- Le cahier des charges fonctionnel : journal en historique d'événements,
  serveur de chaque ami, suppression et version des mods, multi-comptes,
  libellés d'état du bouton Jouer, revue de sécurité complète.

## État des tests

`npm test` : vert, sortie 0. `npm run dist` relancé, jars reconstruits.
Un garde (`ingame-menu`) relisait le texte de l’ancien rendu en sections ; il
vérifie maintenant que la catégorie est une colonne de chaque ligne.

# Cinquante-septième passe — gérer ses serveurs et ses mods depuis le jeu

*6 décembre 2026.*

Le propriétaire, devant l'écran Multijoueur de la 1.8.9 : « je peux rien
faire, c'est problématique ». Il avait raison, et la cause était précise.

## La cause

`drawPanneau` rendait la main dès que la liste était vide, **avant** de
dessiner le champ d'ajout. Sans serveur, il n'y avait donc ni liste ni champ,
seulement « Actualiser ». Et nulle part, dans aucune des deux versions, un
moyen de retirer un serveur.

## Ce qui change

- **Le launcher reste la source de vérité** : une route
  `POST /v1/settings/server/remove` (jeton `X-EverGreen-Local`, 401 sans
  lui, 413/400 sur un corps absurde, 501 sans gestionnaire) et une fonction
  `appliquerRetraitServeur` dans `main.js`, qui compare sans tenir compte
  de la casse, écrit `config.json` et avertit l'onglet Serveurs
  (`servers-changed`). Retirer un serveur absent est refusé, pas ignoré.
- Les deux `ModManager` parlent au launcher par la même fonction
  (`envoyerServeur`) : ajout et retrait. La 1.21 n'avait même pas l'ajout.
- Les deux écrans Multijoueur sont réécrits dans la même composition :
  rail de serveurs à gauche, ligne « + Ajouter un serveur », panneau du
  serveur choisi à droite, **Rejoindre** en blanc, retrait en **deux
  temps** (« Retirer » puis « Confirmer ? » pendant quatre secondes), et un
  état vide qui propose le champ d'ajout au lieu de le cacher.
- Le bloc **Collection** du menu titre disparaît (1.8.9) ; `CosmeticState.count()`
  avec lui.
- Les écrans **Mods** en jeu passent de la grille de cartes à la **table du
  launcher**, dans les deux arbres : interrupteur blanc, nom et description,
  catégorie, « Régler » / « Sans effet » / « Toujours actif ». La 1.8.9 gagne
  aussi la recherche et les filtres Tous / Actifs / Inactifs / Indisponibles.
  Côté 1.21, l'interrupteur est posé **avant** la ligne : le premier clic
  touché gagne.

## Les gardes

`multiplayer-screen` : état vide qui appelle `drawAjout`, retrait en deux
temps, route et jeton, câblage de `main.js`, plus aucune lueur.
`ecrans-en-jeu-1-21`, `panneau-mods-jeu` et `mods-screen` relisent la table
au lieu de la grille. `api` couvre la route de retrait.

## Ce qui reste

- **Les images des versions** (cartes à la Lunar) : ce sont les illustrations
  officielles de Mojang. Les télécharger demande l'accord du propriétaire et
  soulève la question des droits ; des captures prises dans le jeu règlent
  les deux. Non fait.
- Aucun de ces écrans ne se lance hors du jeu : la vérification est la
  compilation et la lecture du source. Le verdict reste à celui qui joue.
- Le cahier des charges fonctionnel : journal en historique, serveur de
  chaque ami, suppression et version des mods, multi-comptes, libellés du
  bouton Jouer, revue de sécurité complète.

## État des tests

`npm test` : vert. Jars reconstruits (JDK 21 / JDK 25), `npm run dist`
relancé, aucun processus Oryven ni EverGreen en cours.


# Cinquante-huitième passe — le relais déménage sur le site, et le panneau des joueurs

*6 décembre 2026.*

Le propriétaire : « j'aimerais gérer les joueurs, leur licence, bannir des
joueurs, gérer les Ory Coins, leur cosmétique ». Et, depuis le 13 septembre,
le relais Cloudflare ne pouvait plus vérifier un jeton : Mojang répond 403
en HTML aux Workers.

## La preuve qui décide

Une sonde PHP déposée quelques secondes sur l'hébergement du site
(WebStrator, puis supprimée) : `api.minecraftservices.com` répond **401 en
JSON** à un jeton absent, ce qui est la réponse normale, et `api.mojang.com`
répond 200. Le blocage vise Cloudflare, pas l'hébergeur. Le relais part donc
sur le site.

## Ce qui change

- **`site/plugins/oryven`**, un plugin Azuriom. `Noyau/Relais.php` réécrit
  le Worker route par route : mêmes chemins, mêmes corps, mêmes codes
  d'erreur. Il porte les jetons `ss1`/`pt1`/`d1`, la preuve par certificat
  Mojang, le verdict d'accès signé pour le plugin du serveur, le portefeuille
  et la boutique dans des transactions `FOR UPDATE`, et l'écrêtage par
  empreinte d'IP. Les données sont dans la base MySQL **Oryven**, fermée à
  l'extérieur (`localhost` seulement) ; son mot de passe n'est que dans le
  `.env` du site.
- **Le panneau** se trouve dans l'admin du site, menu « Oryven Client » :
  - les joueurs, avec leurs filtres et une recherche ;
  - la fiche d'un joueur : licence (accorder, refuser, réglage détaillé), **bannissement du compte
  Microsoft** avec motif obligatoire, Ory Coins (ajouter, retirer, jamais sous
  zéro, motif obligatoire), cosmétiques (donner depuis le catalogue,
  retirer), historique ;
  - les versions du launcher ;
  - le journal de chaque action d'administration ;
  - l'état du relais, avec la sonde Mojang et la clé du serveur Minecraft, affichée une seule fois.
- **`core/Relais.js`** : l'origine devient `https://oryven-client.com/api/oryven`.
- `tools/exporter-catalogue-relais.js` dérive `data/catalogue.json` et
  `data/promo-hashes.json` : le PHP ne peut pas importer le catalogue JS.

## Les gardes

- `site/plugins/oryven/tests/relais.test.php` : 106 vérifications. Il tourne sur SQLite en mémoire avec un faux
  Mojang. La preuve par certificat est vérifiée à la fois par le PHP et par
  `core/CertificatMojang.js`, sur les mêmes octets.
- `relais-php-catalogue` (nouveau, dans `npm test`) :
  - le catalogue et les promos dérivés égalent la source ;
  - aucun code n'y figure en clair ;
  - les routes et méthodes du PHP égalent celles du Worker.
- `chaines-relais` cherche désormais la nouvelle origine.

## Ce qui reste

- Le propriétaire ajoute `ORYVEN_DB_PASSWORD` au `.env` du site, puis
  active le plugin. Ensuite, on importe les données Base44 : 1 joueur,
  23 cosmétiques, 23 mouvements, 1 version.
- `npm run dist` et la release : seulement **après** l'activation. D'ici là,
  `livraison-a-jour` signale à juste titre `core/Relais.js` en retard.
- Ensuite seulement : retirer le Worker et Base44.

## État des tests

`npm run test:base` : vert, sauf `livraison-a-jour`, en retard de
`core/Relais.js` par choix. Relais PHP : 106/106.

---

# Cinquante-neuvième passe — revue des changements récents, corrigée au fil de la lecture

*22 décembre 2026.*

- **Publication 1.36.5 arrêtée par la CI** : `preload.js` écoutait le glisser-déposer sans
  vérifier que `document` existe. La suite s'arrêtait là ; la version n'est jamais sortie.
- **Relais** : l'effacement RGPD oubliait les modules et la bourse (les actions du joueur
  restaient en circulation) ; un compte gelé pouvait créer un actif ; un Gold renouvelé
  touchait ses intérêts au plafond Basic.
- **Profils de performance** : `cloudRenderMode` n'existe pas en 1.21, c'est `renderClouds`.
  `options.txt` est partagé par les deux versions : les réglages perdus sont reposés.
- **HUD** : changer une couleur ou l'échelle figeait la place du mod et le sortait de sa carte ;
  l'écart négatif du tableau des scores était refusé par l'API locale et par la 1.21.
- **Launcher** : profil appliqué en jeu effacé par la bascule suivante ; limite de parties
  simultanées alignée sur le relais (1, 3, 7).

Non relu ligne à ligne : le reste de `renderer/app.js`, les parties anciennes de `main.js`
et la plupart des écrans Java. Rien n'a été essayé en jeu.

---

# Soixantième passe — mise à jour automatique bloquée chez les joueurs

*24 décembre 2026.*

- **Panne** : « rm returned EISDIR … app.asar ». Le `fs` d'Electron prend une archive `.asar` pour
  un dossier. Une mise à jour préparée mais pas appliquée rendait tous les essais suivants
  impossibles. `core/Updater.js` passe par `original-fs`.
- **Même cause** : `app.asar` était retéléchargé en entier à chaque version, et la sauvegarde
  laissée par une mise à jour réussie n'était jamais effacée.
- **Aussi corrigé** : un double clic sur « Redémarrer » lançait deux échanges ; après une erreur,
  des téléchargements continuaient en fond ; le message montrait le chemin, donc le nom de
  session ; un fichier tenu par l'antivirus faisait échouer l'assemblage au premier essai.
- **Test** : `tests/mise-a-jour-electron.test.js` tourne sous le vrai Electron.

Les versions 1.28 à 1.36.7 gardent le défaut : un joueur déjà bloqué doit vider le dossier
`%APPDATA%\EverGreen Client\maj`, launcher fermé, ou réinstaller.

---

# Soixante-et-unième passe — souris de la 1.8.9 comparée à Lunar Client

*25 décembre 2026.*

- **Mesuré sur ce PC** : la sensibilité enregistrée n'est pas la même (0,36619717 ici, 0,26056337
  dans Lunar), soit 63 % de rotation en plus par compte de souris. Et Windows accélère le pointeur :
  LWJGL 2 lit le curseur, donc l'accélération arrivait dans la vue. Lunar a une option Raw Mouse Input,
  activée dans ses réglages.
- **Mod « Souris »** (1.8.9, allumé d'office) : lit le capteur par Raw Input (JInput, livré avec le
  jeu). Mode « Vanilla Minecraft » au choix. Si le capteur se tait, le curseur reprend la main.
- **Outil de calibration** dans ses réglages : lecture, polling, DPI déduit d'un geste, FOV, V-Sync,
  FPS, comptes et angle du dernier geste.
- **Launcher** : la page Options Minecraft montre la valeur exacte de Lunar et permet de la reprendre.
  Le pourcentage affiché est maintenant celui du jeu (il était deux fois trop petit).
- **ofFastMath** : nos profils l'allumaient, ce qui rend le rayon de visée moins fin. Éteint partout.
- **Rien à corriger** : formule de rotation, inversion Y, FOV, zoom, regard libre ; le launcher ne
  touche à aucun réglage de souris de Windows.

Pas vérifié : la comparaison côte à côte avec Lunar, souris en main. Le code de Lunar n'a pas été lu.

---

# Soixante-deuxième passe — repères, notifications, montants

*25 décembre 2026.*

- **Repères** : ils se tapaient à la main (« nom, x, y, z ») dans une liste qui ne défile pas et coupait
  les cases. Touche B pour poser, N pour gérer, marques à l’écran, fichier evergreen/waypoints.json.
- **Notifications en jeu** : carte sombre et neutre, sans vert ni rouge, en haut à droite (réglable).
- **Montants** : virgule ASCII partout ; l’éspace fine du format français s’écrivait « 10*000 » en jeu.
- **Construction GitHub 1.37.0 échouée** : les déclarations de tools/make-api-stubs.py ne connaissaient
  pas les appels de la souris. Python est absent de ce PC : test:java ne tourne que sur GitHub.
