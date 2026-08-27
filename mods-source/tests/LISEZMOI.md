# Tests exécutés par `check-mods.py`

Tout fichier `*Test.java` de ce dossier qui possède un `main()` est compilé
contre `build/verify-classes` puis **exécuté**. Un échec de compilation ou
une sortie non nulle fait échouer `npm test`.

## Ce que ces tests peuvent couvrir, et ce qu'ils ne peuvent pas

`check-mods.py` compile les mods contre des **déclarations d'API
reconstituées**, pas contre les vraies classes de Minecraft. Tout ce qui
touche à `MinecraftClient`, à un `Screen` ou à un `Entity` ne peut donc pas
être exécuté ici : la classe se chargerait contre un bouchon vide et ne
prouverait rien.

Ces tests visent la **logique pure** — le code qui ne dépend d'aucune classe
du jeu. C'est peu de chose dans un mod, mais c'est précisément là que se
logent les erreurs qui ne se voient pas : un découpage de chaîne qui rend un
résultat plausible mais faux ne lève aucune exception et ne laisse aucune
trace dans le journal.

## `AdresseServeurTest`

Le découpage d'une adresse de serveur en hôte et port, pour la liste de
serveurs en jeu.

Il existe parce que le launcher s'est déjà fait avoir exactement là : un
`split(":")` coupe à *chaque* deux-points, pas seulement à celui du port, et
`[::1]:25565` donnait un hôte égal à `[`. Le seul symptôme était une
connexion « injoignable » — rien qui pointe vers l'analyse de l'adresse. Les
cas rejoués ici sont ceux de `tests/server-address.test.js` côté launcher :
les deux implantations doivent tomber d'accord.

## Un test supprimé, et pourquoi

`WireTest.java` confrontait l'encodeur du plugin (`PresenceCodec`) au
décodeur du mod (`EverGreenNetworking`). Ce dernier appartenait au mod 1.21
et n'a jamais été porté en 1.8.9 : la réception des diffusions du plugin
reposait sur `PayloadTypeRegistry`/`CustomPayload`, une API introduite en
1.20.5. Le mod interroge désormais l'API lui-même (voir `EverGreenPresence`).

Le fichier ne compilait donc plus depuis le portage, et rien ne l'exécutait —
il ressemblait à de la couverture sans en être. Un test qui ne peut pas
tourner est pire qu'un test absent : il rassure à tort. Il est supprimé.

Le constat qu'il documentait subsiste et reste noté dans `AUDIT.md` : le
plugin diffuse toujours sur `evergreen:presence`, et plus personne n'écoute.
