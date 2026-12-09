# Encodeur du fond de menu (assets/fond/menu.pack)

Fabrique le paquet video lu par `FluxVideo.java` (les deux arbres de mods),
avec l'Electron deja installe par le launcher : aucun ffmpeg a telecharger.

```
ENCODER_CFG=cfg.json node_modules/electron/dist/electron.exe tools/fond-menu
```

`cfg.json` : voir `cfg.exemple.json`. Le dossier `out` doit exister ; il recoit
`menu.pack`, `journal.txt` (progression, statistiques) et les images de
controle nommees par `apercu` (`ref-<n>.png`, l'image telle que le jeu la
reconstruira).

## Format OFND v2

En-tete (gros-boutiste) : `'OFND'`, version 2, nombre d'images, fps x 1000,
largeur, hauteur, cote de tuile, ecart entre images cles. Puis l'index :
pour chaque image, un decalage (u32) et une taille (i32).

Chaque enregistrement commence par son type :

- 0 : image entiere, en JPEG ;
- 1 : u16 nombre de tuiles changees, leurs indices (u16), puis un atlas JPEG
  de ces tuiles (16 par rangee) ;
- 2 : rien n'a change.

L'encodeur est en boucle fermee : il compare chaque image a SA PROPRE
reconstruction (JPEG decode), pas a la source, si bien que les erreurs ne
s'accumulent pas d'une image a l'autre. Une image cle toutes les `cle`
secondes borne le travail d'un retour en arriere (la boucle de la video).

Source actuelle : la video du feu de cheminee, 2560 x 1440, 103,5 s.
Resultat : 1600 x 896 a 12 images/s, environ 54 Mo (sous la limite de
100 Mo par fichier de GitHub).
