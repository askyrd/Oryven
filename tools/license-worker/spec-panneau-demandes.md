# Page « Demandes en attente » — spécification pour le panneau Base44

Ce texte est fait pour être **collé dans le chat Base44** de l'application
`CloudNode Manager`. Il décrit une page à ajouter au panneau d'administration.

Il est écrit à partir du comportement réel du relais (`tools/license-worker/worker.js`)
et des schémas réels des entités. Chaque règle marquée « ⚠ » correspond à un
comportement du relais que la page ne doit pas contredire : la contredire ne
produirait pas une erreur visible, mais un joueur bloqué sans raison affichée.

---

## Ce qui existe déjà — ne pas le refaire

- `DemandeAcces` **est** la file d'attente. Le relais y écrit ou y incrémente une
  ligne à **chaque** lancement du launcher, pour tout joueur, licencié ou non.
  L'UUID et le pseudo viennent du jeton validé par Mojang : on ne peut donc s'y
  inscrire que sous sa propre identité.
- `LicenceJoueur.statut` a déjà l'énumération `acceptee` / `en_attente` /
  `refusee`, avec `en_attente` par défaut.
- Le bannissement existe déjà : `DemandeAcces.banni`, vérifié **avant** la
  licence, donc un banni est refusé même avec une licence active.

Il ne manque que l'écran. Aujourd'hui, accorder une licence oblige à créer une
ligne `LicenceJoueur` à la main.

---

## La page à créer

Une page `Demandes`, réservée au rôle `admin` (comme les autres : la RLS des deux
entités exige déjà ce rôle en lecture comme en écriture).

### La liste

Une ligne par joueur **en attente d'une décision**. Un joueur est en attente
quand il a une ligne `DemandeAcces` et que, pour le même `minecraft_uuid` :

- soit il n'existe **aucune** ligne `LicenceJoueur` ;
- soit il en existe une dont `statut` vaut `en_attente`.

⚠ **La jointure se fait sur `minecraft_uuid`, jamais sur `pseudo`.** Les deux
schémas le disent : le pseudo change, l'UUID non. Joindre sur le pseudo
attribuerait la licence d'un joueur à un autre le jour où l'un des deux se
renomme.

⚠ **Ne pas lister simplement toutes les lignes `DemandeAcces`.** Le registre
contient aussi tous les joueurs déjà licenciés — ils y sont pour pouvoir être
bannis. Sans la jointure, la file afficherait en permanence des gens qui n'ont
rien demandé.

Les lignes où `DemandeAcces.banni === true` sortent de cette liste : un compte
banni n'attend pas de décision. Les montrer dans un onglet séparé « Bannis »,
avec le motif et un bouton pour lever le bannissement.

Colonnes à afficher, dans cet ordre :

| Colonne | Source | Pourquoi |
|---|---|---|
| Pseudo | `DemandeAcces.pseudo` | lisible |
| UUID | `DemandeAcces.minecraft_uuid` | la vraie clé ; copiable d'un clic |
| Première tentative | `DemandeAcces.premiere_tentative` | depuis quand il attend |
| Dernière tentative | `DemandeAcces.derniere_tentative` | s'il essaie encore |
| Tentatives | `DemandeAcces.tentatives` | un compteur élevé distingue un joueur qui insiste d'un curieux de passage |
| Statut | déduit de `LicenceJoueur` | « jamais vu » ou « en attente » |

Tri par défaut : `derniere_tentative` décroissante. Afficher le nombre de
demandes en attente dans la navigation, pour que la file se voie sans ouvrir la
page.

---

## Bouton « Accepter » — formulaire complet

Ouvre un formulaire pré-rempli, tous les champs modifiables :

| Champ | Valeur par défaut | Notes |
|---|---|---|
| `minecraft_uuid` | celui de la demande | **lecture seule** — ne jamais laisser saisir un UUID à la main |
| `pseudo` | celui de la demande | pré-rempli, modifiable |
| `licence` | `MembreEverGreen` | obligatoire |
| `statut` | `acceptee` | à poser **explicitement**, voir ⚠ ci-dessous |
| `actif` | `true` | obligatoire |
| `date_octroi` | date du jour | obligatoire |
| `date_expiration` | vide | vide = sans limite |
| `admin` | `false` | ⚠ voir ci-dessous |
| `notes` | vide | texte libre |
| `motif_refus` | vide | ne sert qu'au refus |

À la validation : **créer une ligne `LicenceJoueur`**.

⚠ **Vérifier d'abord qu'il n'existe pas déjà une ligne pour cet UUID.** Si elle
existe, la **modifier** au lieu d'en créer une seconde. Le relais sait gérer les
doublons — il retient d'abord une ligne réellement valable, sinon une ligne
explicitement refusée — mais deux lignes contradictoires pour un même joueur
rendent tout diagnostic impossible.

⚠ **Poser `statut` explicitement, ne pas le laisser vide.** Quand `statut` est
absent, le relais le déduit de `actif` : une ligne `actif: true` sans statut est
traitée comme acceptée. Cela fonctionne, c'est voulu pour les lignes anciennes,
mais s'appuyer dessus rend la ligne ambiguë à la lecture.

⚠ **`admin` doit rester `false` par défaut.** Le schéma le dit : ce champ
autorise le mode hors-ligne du launcher — le seul mode qui ne vérifie aucune
licence — et l'accès à la route `/v1/diagnostic`. Il est à réserver aux comptes
de test. Un formulaire qui le coche par défaut distribue une clé passe-partout.

⚠ **Ne pas toucher à la ligne `DemandeAcces`.** Le registre est une liste de gens
qui ont essayé, pas une liste de gens qui ont le droit. C'est cette séparation
qui fait que « visible dans la console » n'est pas « autorisé à jouer ». La
demande disparaît de la file d'elle-même, puisque la file se calcule par
jointure.

### Ce que le joueur voit ensuite

Une licence n'est valable que si **les trois** conditions tiennent :
`statut === "acceptee"` **et** `actif === true` **et** non expirée. Le relais
applique cette règle en un seul endroit, volontairement. Un formulaire qui pose
`statut: "acceptee"` en laissant `actif: false` produit un joueur toujours
bloqué, sans rien d'anormal à l'écran.

---

## Bouton « Refuser »

Même logique, avec :

- `statut` = `refusee`
- `motif_refus` = **obligatoire**, champ libre
- `actif` = `false`
- `licence` = `MembreEverGreen` (le champ est obligatoire au schéma, sa valeur
  n'est pas lue pour une ligne refusée)

⚠ **Le motif n'est pas décoratif : le relais le renvoie au launcher**, qui
l'affiche au joueur. Un refus sans motif renvoie le joueur vers un
administrateur sans rien lui apprendre — et il relancera, ce qui fera monter son
compteur de tentatives sans que personne n'apprenne rien non plus.

Un refus est réversible : la page doit permettre de repasser une ligne `refusee`
en `acceptee`.

---

## Bouton « Bannir »

Écrit sur `DemandeAcces`, pas sur `LicenceJoueur` :

- `banni` = `true`
- `motif_ban` = obligatoire

⚠ Le bannissement est vérifié **avant** la licence. C'est ce qui permet de
bannir un compte déjà licencié sans avoir à penser aussi à lui retirer sa
licence. Ne pas « simplifier » en refusant la licence à la place : les deux
mécanismes ont des portées différentes.

---

## Trace obligatoire : `AdminAction`

Chaque action de cette page écrit une ligne `AdminAction`, comme le fait déjà le
reste du panneau. Champs, tels qu'ils sont utilisés aujourd'hui :

```
horodatage      ISO 8601
domaine         "licence" | "bannissement"
champ           "statut" | "banni"
ancienne_valeur ex. "en_attente"   (vide si la ligne n'existait pas)
nouvelle_valeur ex. "acceptee"
origine         "panneau_admin"
resultat        "succes" | "echec"
erreur          message si echec, vide sinon
motif           ce que l'administrateur a saisi
admin_email     l'administrateur connecté
admin_id        son id
cible_pseudo    le joueur visé
cible_uuid      son UUID
```

Écrire la trace **après** l'écriture réelle, et avec `resultat: "echec"` plus le
message dans `erreur` si l'écriture a échoué. Une trace posée d'avance dit que
l'action a eu lieu alors qu'elle a pu échouer — et c'est précisément le registre
qu'on consultera le jour où on se demandera ce qui s'est passé.

---

## Ce que la page ne doit surtout pas faire

**Créer automatiquement une `LicenceJoueur` quand un joueur se connecte.** Le
relais s'y refuse explicitement : `LicenceJoueur` ne contient que ce qu'un
administrateur a accordé lui-même. Automatiser l'octroi supprimerait le contrôle
que cette page existe justement pour donner.
