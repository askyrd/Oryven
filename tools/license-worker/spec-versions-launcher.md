# Page « Versions du launcher » — spécification pour le panneau Base44

Ce texte est fait pour être **collé dans le chat Base44** de l'application qui
porte les entités d'EverGreen. Il décrit une page à ajouter au panneau
d'administration.

Il est écrit à partir du comportement réel du relais
(`tools/license-worker/worker.js`, route `GET /v1/version`) et du launcher
(`main.js`, `ipcMain.handle("version-check")`). Chaque règle marquée « ⚠ »
correspond à un comportement de ces deux-là que la page ne doit pas
contredire : la contredire ne produirait aucune erreur visible, seulement un
joueur qui n'apprend jamais qu'une mise à jour existe.

---

## Le problème, en une phrase

L'entité `LauncherVersion` **est vide**. Interrogé aujourd'hui, le relais répond :

```
GET /v1/version  →  {"ok": true, "version": null}
```

Le launcher a sa route, son comparateur de versions et ses messages — et rien à
comparer. Chaque exemplaire installé reste donc figé pour toujours : aucun
correctif ne peut atteindre personne, et il n'existe aucun moyen de retirer
d'urgence une version dont on découvrirait qu'elle est dangereuse.

Il ne manque pas de code. Il manque **une ligne publiée**, et un écran pour la
publier sans se tromper de nom de champ.

---

## Ce que le relais lit, exactement

À chaque appel, il prend **toutes** les lignes de `LauncherVersion`, garde la
plus récente, et renvoie quatre valeurs. Voici la correspondance exacte :

| Ce que le relais renvoie | Champ lu dans l'entité | Si absent |
|---|---|---|
| `version` | `version` | la route répond `version: null` — rien ne se passe |
| `url` | `url_telechargement`, sinon `file_url` | le launcher annonce la mise à jour **sans lien** |
| `minimum` | `version_minimale`, sinon `min_version` | le coupe-circuit ne peut jamais se lever |
| `notes` | `notes` | pas de détail affiché, sans gravité |

Le tri prend `date_publication`, et retombe sur `created_date` si elle est
absente.

⚠ **Les deux orthographes sont acceptées pour l'adresse et la version
minimale.** Ce n'est pas une élégance : les deux vocabulaires existaient des
deux côtés sans jamais se rencontrer, parce que la table est vide. Si l'entité
porte déjà `file_url`, **garde-le** — ne renomme rien. S'il manque
`version_minimale` **et** `min_version`, ajoute l'un des deux.

⚠ **Ne crée pas une nouvelle entité.** `LauncherVersion` existe déjà, avec ses
règles de sécurité : lecture publique, écriture réservée aux administrateurs.
C'est exactement ce qu'il faut — le launcher d'un joueur non connecté doit
pouvoir lire la dernière version.

---

## La page à créer

Une page d'administration, **« Versions du launcher »**, avec :

### La liste

Toutes les lignes de `LauncherVersion`, la plus récente en haut, avec pour
chacune : le numéro de version, la date de publication, l'adresse de
téléchargement (cliquable), la version minimale si elle est posée, et les
notes tronquées.

La ligne la plus récente est **mise en évidence** : c'est elle, et elle seule,
que tous les launchers du monde voient. Une ligne plus ancienne ne sert qu'à
l'historique.

### Le bouton « Publier une version »

Un formulaire avec quatre champs :

1. **Version** — obligatoire, au format `x.y.z`. Refuse tout le reste : le
   launcher compare nombre par nombre, et « 1.24 » ou « v1.24.0 » se
   compareraient mal.
2. **Adresse de téléchargement** — obligatoire, **https uniquement**.
   ⚠ Le launcher refuse toute adresse qui ne commence pas par `https://` et
   affiche alors la mise à jour sans lien. Une adresse en `http://` ne
   produirait donc aucune erreur, juste un bouton manquant.
3. **Version minimale** — facultatif, même format. Laisse-le **vide** par
   défaut, et explique-le sous le champ : voir la section « coupe-circuit ».
4. **Notes** — facultatif, texte libre, 2000 caractères au plus. C'est ce que
   le joueur lit dans son journal de démarrage.

`date_publication` est posée automatiquement à l'instant de la création.

### Le bouton « Modifier »

Les mêmes champs, sur une ligne existante. Utile pour corriger une adresse
fautive sans publier une fausse nouvelle version.

---

## Le coupe-circuit : `version_minimale`

C'est le seul levier capable de **retirer d'un coup** une version dont on
découvre qu'elle est dangereuse. Un launcher dont la version est **strictement
inférieure** à celle-ci s'affiche comme *obsolète* — pas seulement « en
retard ».

⚠ **Ne le remplis jamais par réflexe.** Le poser à la version courante rend
obsolète tout le monde, y compris ceux qui viennent d'installer. Il se pose le
jour où une version précise doit cesser d'être utilisée, et pas avant.

L'écran doit donc :

- laisser ce champ vide par défaut ;
- demander une confirmation explicite quand il est rempli, en affichant la
  phrase : *« Tous les launchers en version inférieure à X seront déclarés
  obsolètes. »*

---

## Ce que la page ne doit surtout pas faire

⚠ **Ne promets aucune mise à jour automatique.** Le launcher **n'installe
rien** : il affiche l'adresse, le joueur décide. C'est délibéré et ça doit le
rester tant que l'exécutable n'est pas signé — suivre une adresse dictée par
une réponse réseau donnerait la machine de tous les joueurs à quiconque
prendrait le contrôle de cette réponse. Une empreinte ne prouve que
l'intégrité du transfert, jamais l'origine du fichier.

Donc : pas de bouton « forcer la mise à jour », pas de champ `checksum`
présenté comme une garantie de sécurité, pas de texte disant « les joueurs
seront mis à jour automatiquement ».

⚠ **Ne touche pas aux règles de sécurité (RLS) de l'entité.** La lecture
publique est voulue ; l'écriture doit rester réservée aux administrateurs.

⚠ **Ne crée aucune clé, aucun jeton, aucune variable secrète.** Le relais
possède déjà ses accès.

---

## La première ligne à créer

Une fois la page en place, publie celle-ci — c'est la version actuellement
distribuée :

| Champ | Valeur |
|---|---|
| `version` | `1.24.0` |
| `url_telechargement` (ou `file_url`) | l'adresse de téléchargement réelle |
| `version_minimale` | **vide** |
| `notes` | ce que la version apporte, en une ou deux phrases |

---

## Comment vérifier que ça marche

Ouvre cette adresse dans un navigateur :

```
https://evergreen-license-relay.asevergreenstudio.workers.dev/v1/version
```

Avant : `{"ok":true,"version":null}`
Après : `{"ok":true,"version":"1.24.0","minimum":"","url":"https://…","notes":"…"}`

⚠ La réponse est **mise en cache cinq minutes** côté relais. Si elle n'a pas
changé tout de suite, ce n'est pas un échec : attends, puis recharge.
