# EverGreen — note de design (v1.2.0)

Structure inspiree des launchers de jeu modernes : rail de navigation permanent,
zone de lancement dominante, actualites, panneau lateral d'information.
L'identite visuelle, elle, est propre au projet.

## Direction : poste d'observation forestier

Le nom du client et l'image de fond parlent de la meme chose : une foret
d'epiceas sous la neige. Toute la palette en decoule.

| Jeton | Valeur | Role |
|---|---|---|
| `--bark` | `#101614` | Fond. Noir vert froid, jamais gris neutre. |
| `--needle` | `#18211E` | Panneaux et champs. |
| `--moss` / `--raise` | `#202B27` / `#27342F` | Surfaces relevees. |
| `--rule` | `#2C3A35` | Filets. Toute separation est un trait de 1 px. |
| `--frost` | `#DEE7E2` | Texte principal, blanc froid de neige a l'ombre. |
| `--lichen` | `#A6C79A` | **Identite** : logo, onglet actif, valeurs conformes. |
| `--ember` | `#E08A4C` | **Action** : le bouton de lancement, et rien d'autre. |

### Le pari assume

Le vert desature du lichen identifie, la braise chaude agit. Consequence :
le bouton de lancement est le seul element chaud de toute l'interface, ce qui
le rend impossible a manquer sans avoir a le grossir. C'est aussi ce qui
distingue le plus nettement EverGreen des launchers a bouton vert.

Pour repasser en vert, une seule ligne dans `renderer/style.css` :

```css
--ember: #A6C79A;   /* le bouton de lancement suit ce jeton */
```

## Typographie

Aucune police distante : la politique de securite du contenu interdit les
ressources externes, et un launcher doit s'afficher hors connexion.

- **Titrage** — `Bahnschrift SemiCondensed`, la DIN condensee livree avec
  Windows 10 et 11. Repli : Oswald, puis Segoe UI Semibold. Capitales,
  interlettrage large : la signaletique des sentiers de randonnee.
- **Texte** — Segoe UI Variable Text.
- **Valeurs** — `Cascadia Mono`, puis Consolas. Toute donnee mesuree passe en
  chasse fixe : versions, latences, codes, journal. Les chiffres s'alignent et
  l'interface se lit comme un instrument.

## Element signature : le tableau d'etat

A droite de l'accueil, la ou un launcher social afficherait une liste d'amis.
Huit lignes reglees d'un filet, cle en capitales condensees a gauche, valeur en
chasse fixe a droite, coloree selon l'etat.

Il n'affiche **que des donnees locales verifiables** : version retenue, compte,
mode, mods actifs, memoire, Java, chiffrement du jeton, version du client.
Rien n'est invente, rien ne vient du reseau.

Ce choix resout un probleme concret : une liste d'amis fonctionnelle demande un
serveur (comptes, presence, websockets). Le tableau d'etat occupe la meme place
a l'ecran, est utile immediatement, et ne depend de rien.

## Ce qui a ete retire

- **Boutique** — vendre des cosmetiques Minecraft releve des regles
  commerciales de Mojang. Hors sujet pour une diffusion publique.
- **Liste d'amis** — remplacee par le tableau d'etat, voir ci-dessus.
- **Toute reference visuelle a un launcher existant** — logo, palette,
  illustrations. La disposition generale est une convention d'interface ;
  l'habillage est original.

## Details d'execution

- Onglet actif marque par un trait de 2 px sur le bord du rail, pas une
  pastille : coherent avec le vocabulaire de filets de toute l'interface.
- Libelles du rail en infobulle au survol, en capitales condensees.
- `[hidden] { display: none !important; }` — indispensable, car `.prog` fixe
  `display: flex` et annulerait sinon l'attribut `hidden`.
- L'ecran Journal est en `flex` colonne pour que la console remplisse la
  hauteur restante, plutot qu'un `calc()` qui suppose la hauteur de l'en-tete.
- Fond : derive lente de 90 s, desactivee sous `prefers-reduced-motion`.
- Adaptatif : les colonnes fusionnent sous 1080 px, le rail se resserre sous
  760 px.
- Tout contenu distant (MOTD des serveurs, journal du jeu) est insere par
  `textContent`. Aucun `innerHTML` dans le renderer.

## Verification

`renderer/` a ete teste hors Electron avec un pont `eg` simule : chargement,
navigation sur les huit ecrans, 36 cartes de mods, selection conseillee,
version absente des notes, echec de lancement, flux de progression et de
journal, modale de connexion, ajout de serveur, enregistrement des options.
Aucune erreur d'execution.

L'ancienne interface est conservee dans `renderer-v1-backup/`.
