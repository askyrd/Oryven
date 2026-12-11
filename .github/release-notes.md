## Installer

1. Télécharge **Oryven-Client-Setup-….exe** ci-dessous
2. Double-clique dessus : il installe le launcher, pose un raccourci sur le
   Bureau et dans le menu Démarrer, puis le lance

Aucun droit administrateur, aucun prérequis : Electron et Java sont gérés par
le launcher lui-même. Tes comptes et réglages sont conservés d'une version à
l'autre. Le `.zip` reste disponible pour qui préfère une version portable.

> **Windows affichera « éditeur inconnu »** au premier lancement — le binaire
> n'est pas signé, faute de certificat. Clique *Informations complémentaires*
> → *Exécuter quand même*.

## Ce que contient cette version

Le jar des mods est reconstruit par la CI en même temps que le launcher : les
mods embarqués correspondent donc exactement à la source de cette étiquette,
et non à un jar figé dans le dépôt.

## Connexion

Les deux modes fonctionnent sans rien configurer :

- **Hors-ligne** — un pseudo suffit, aucun compte requis.
- **Microsoft** — le launcher embarque son propre identifiant d'application,
  approuvé par Microsoft. Tu te connectes avec ton compte Minecraft, rien
  d'autre à renseigner.

Le champ *Client ID* des options n'existe que pour qui veut brancher sa
propre application Azure. Laissé vide, c'est celui du launcher qui sert.
