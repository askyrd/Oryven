# Java automatique (v1.3.0)

Le joueur n'installe plus rien. Le launcher recupere lui-meme le Java qu'il
faut, comme le launcher officiel de Mojang.

## Pourquoi ce n'est pas « Java embarque dans l'installateur »

C'etait la premiere idee, et elle a un defaut : il n'existe pas *un* Java pour
Minecraft, il en existe cinq.

| Composant Mojang | Java | Versions du jeu |
|---|---|---|
| `jre-legacy` | 8 | 1.8 a 1.16 |
| `java-runtime-alpha` | 16 | 1.17 |
| `java-runtime-beta` | 17 | 1.17.1 a 1.18-pre1 |
| `java-runtime-gamma` | 17 | 1.18 a 1.20.4 |
| `java-runtime-delta` | 21 | 1.20.5 et suivantes |
| `java-runtime-epsilon` | 25 | versions les plus recentes |

Comme le launcher couvre 1.8 jusqu'a la derniere version, embarquer tout
donnerait un installateur de plus de 700 Mo, dont l'immense majorite ne
servirait jamais. Et il faudrait le republier a chaque nouveau composant.

## Ce qui a ete fait a la place

Chaque fichier de version Minecraft declare son propre besoin :

```json
"javaVersion": { "component": "java-runtime-delta", "majorVersion": 21 }
```

Le launcher lit ce champ, va chercher le composant correspondant sur les
serveurs Mojang, l'installe, et s'en sert. Rien n'est code en dur : un
composant qui n'existe pas encore sera pris en charge sans mise a jour du
launcher.

Consequence : l'installateur reste leger, et le premier lancement d'une version
telecharge le bon Java une fois pour toutes. Passer de 1.21 a 1.8 declenche un
second telechargement, puis plus jamais.

## Ordre de decision

1. **Chemin renseigne dans les options** — la consigne du joueur passe avant
   tout, meme si la version ne correspond pas.
2. **Runtime deja installe par le launcher** pour ce composant.
3. **Java du systeme dont la version majeure correspond exactement** — inutile
   de telecharger 180 Mo si le bon Java est deja la.
4. **Telechargement depuis Mojang.**

Le point 3 exige une correspondance *exacte*, et c'est voulu. Accepter « au
moins la version demandee » parait plus souple, mais lancer une 1.16 sous
Java 21 echoue. Le composant declare par la version, lui, est toujours le bon.

## Securite

Le launcher telecharge et execute un binaire : cela doit etre verifiable.

- Chaque fichier du runtime est verifie par **empreinte SHA-1** issue du
  manifeste Mojang, comme les fichiers du jeu.
- Les telechargements ne partent que vers `piston-data.mojang.com`, deja
  present dans la liste blanche de domaines. Un manifeste detourne vers un
  autre hote est refuse par `assertHost`.
- L'ecran Securite affiche une ligne **Runtime Java** indiquant ce qui est
  installe et comment il a ete verifie.

## Details d'implementation

- **Arborescence identique au launcher officiel** :
  `runtime/<composant>/<cle-systeme>/<composant>/...` — une installation
  existante peut donc etre reutilisee.
- **Marqueur d'installation** (`<composant>.evergreen.json`) contenant
  l'empreinte du manifeste. Au lancement suivant, si l'empreinte est inchangee
  et que le binaire est la, on ne revalide pas un millier de fichiers. Si
  Mojang publie une mise a jour, l'empreinte change et les fichiers sont
  revalides automatiquement.
- **8 telechargements simultanes** : un JRE compte plus de mille fichiers. En
  serie l'installation serait interminable, une connexion par fichier ferait
  tomber les limites du serveur.
- **Variante `raw` plutot que `lzma`** : Mojang propose les deux. La version
  compressee economiserait de la bande passante mais imposerait une dependance
  de decompression pour un gain qui ne se voit pas.
- **Replis de cle systeme** : sur Apple Silicon, Java 8 n'existe pas en natif —
  on prend la variante Intel, ce que fait aussi le launcher officiel. Meme
  logique sur Windows ARM.
- **Bit d'execution** repositionne sous macOS et Linux, sans quoi le binaire ne
  demarre pas.
- **Liens symboliques** poses apres les fichiers, avec recopie en repli :
  creer un lien symbolique sous Windows demande des droits eleves.
- **Progression bornee a 5–90 %**, signalee au pourcentage entier. Sans cela,
  un millier de messages traverseraient le pont IPC.

## Un bug corrige au passage

`javaw.exe` est la variante Windows sans console — celle qu'il faut pour
lancer le jeu, sinon un terminal reste ouvert derriere Minecraft. Mais
justement parce qu'elle n'a pas de console, `javaw -version` n'ecrit rien : la
detection de version renvoyait `0` en silence, et aucun Java du systeme ne
pouvait jamais correspondre a la version demandee.

Le sondage interroge desormais `java.exe`, son voisin de dossier, tout en
renvoyant le chemin de `javaw.exe` pour le lancement.

## Reglages

**Options → Installation de Java**

- *Automatique* (par defaut) — comportement decrit ci-dessus.
- *Utiliser seulement le Java du systeme* — aucun telechargement ; message
  explicite si aucun Java ne convient.

**Options → Runtimes installes** liste ce qui est present, la version exacte,
l'espace occupe, et les Java du systeme detectes.

## Verification

`runtime.js` teste avec des manifestes simules : selection du composant,
arborescence produite, exclusion des repertoires et des liens du comptage,
empreinte transmise a chaque telechargement, hote unique, choix du binaire le
moins profond, bornes et volume de la progression, idempotence du second
appel, reinstallation quand l'empreinte du manifeste change, replis Windows ARM
et Apple Silicon, erreur explicite pour un composant indisponible.

`resolveJava` teste avec de faux binaires Java : les quatre niveaux de
priorite, le refus de melanger Java 21 et une version 1.16, le mode
automatique desactive, l'absence totale de Java, et un fichier de version sans
champ `javaVersion`.

Aucun echec.
