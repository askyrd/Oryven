# EverGreen Client - Etat du projet (v1.1.0)

## FAIT ET FONCTIONNEL

### Lancement du jeu
- Telechargement depuis les serveurs officiels Mojang (client, librairies, ressources)
- Verification SHA-1 de chaque fichier telecharge
- Extraction des bibliotheques natives (lecteur ZIP interne, sans dependance)
- Detection automatique de Java (PATH, JAVA_HOME, Program Files, Adoptium)
- Choix de la version de Java selon les exigences de la version de Minecraft
- Support du format moderne (arguments) et ancien (minecraftArguments, 1.12 et avant)
- Support de inheritsFrom (base pour Fabric/Forge plus tard)
- Ressources "virtuelles" pour les anciennes versions
- Reglage RAM min/max, chemin Java personnalise
- Journal de la partie en direct, bouton de fermeture forcee

### Comptes
- Flux Microsoft device code complet (7 etapes : code, polling, XBL, XSTS, Minecraft, entitlements, profil)
- Reconnexion automatique au demarrage via refresh token
- Mode hors-ligne avec UUID deterministe (solo uniquement)
- Messages d'erreur explicites (403 API, pas de profil Xbox, compte enfant, Game Pass sans pseudo)

### Interface
- Rail de versions 1.8 -> derniere version, construit en direct depuis Mojang
- Changelog par version (1.8 a 1.21) et actualites du launcher
- Ecran Mods : 36 modules en 6 categories, reglages recommandes en un clic
- Multijoueur : ping reel avec MOTD, nombre de joueurs, latence
- Fenetre redimensionnable, plein ecran F11, 5 prereglages de taille
- Taille/position/etat memorises entre les sessions
- Fond : image personnalisee ou paysage anime
- Ecran Securite avec audit en direct

### Securite
- Isolation du contexte activee, integration Node desactivee cote interface
- Politique de securite du contenu strict (script-src 'self', aucun script distant)
- Zero innerHTML : tout contenu distant passe par textContent
- Jeton de session chiffre par le systeme (DPAPI sur Windows, Keychain sur macOS)
- Refus d'ecrire le jeton en clair si le chiffrement OS est indisponible
- Liste blanche de domaines pour les telechargements (Mojang uniquement)
- Liste blanche de domaines pour l'ouverture de liens externes
- Navigation externe et nouvelles fenetres bloquees
- Balise webview interdite, permissions navigateur toutes refusees
- Filtrage des arguments JVM d'injection (-javaagent, -agentlib, -agentpath, -Xbootclasspath...)
- Protection Log4Shell (formatMsgNoLookups)
- Protection contre la traversee de repertoire a l'extraction des natives
- Validation de toutes les entrees venant de l'interface (liste blanche de cles de config)
- Fichiers de configuration en permissions 0600
- Instance unique de l'application

## A FAIRE

### Priorite haute
1. **Obtenir l'autorisation Microsoft** - formulaire aka.ms/AppRegInfo.
   Tant que l'app n'est pas approuvee, l'API Minecraft renvoie 403.
   Dans Azure, verifier : comptes personnels autorises, plateforme
   "Mobile and desktop applications", "Allow public client flows" sur Yes.

2. **Les mods ne font encore rien en jeu.** L'ecran Mods enregistre tes
   preferences, mais afficher un HUD dans Minecraft demande un mod Java
   (Fabric ou Forge) avec des Mixins. C'est un projet Java separe, a ecrire
   apres. Le launcher est deja pret a lui transmettre la configuration.

### Priorite moyenne
3. Support Fabric et Forge (installation automatique du loader)
4. Empaquetage en .exe avec electron-builder
5. Signature de code (evite l'alerte SmartScreen de Windows)
6. Skins et capes : affichage 3D du modele du joueur
7. Import de la liste de serveurs depuis servers.dat du launcher officiel

### Priorite basse
8. Boutique cosmetique
9. Systeme de profils (plusieurs configurations de jeu)
10. Traduction multilingue

## MODIFIABLE FACILEMENT

| Quoi | Ou |
|---|---|
| Couleurs, polices, dimensions | renderer/style.css, variables :root en haut |
| Liste des mods proposes | renderer/app.js, MOD_CATALOG |
| Mods actifs par defaut | renderer/app.js, RECOMMENDED |
| Actualites du launcher | renderer/app.js, NEWS |
| Changelog des versions | renderer/app.js, ERA |
| Image de fond | assets/background.jpg |
| Nom, version du launcher | package.json |
| Domaines de telechargement | launcher.js, ALLOWED_HOSTS |
| Domaines de liens externes | main.js, EXTERNAL_ALLOW |
| Arguments JVM interdits | launcher.js, FORBIDDEN_JVM_PATTERNS |
| Cles de config acceptees | main.js, ALLOWED_KEYS |
| Prereglages de taille | main.js, handler "win-size" |

## SUR L'ANTI-TRICHE - A LIRE

Tu m'as demande un systeme qui fait planter le launcher si un joueur injecte
un cheat. J'ai mis en place ce qui est reellement efficace :

- Verification SHA-1 du jar client contre l'empreinte officielle Mojang :
  un client modifie est detecte et retelecharge automatiquement
- Refus des arguments JVM d'injection de code (-javaagent et compagnie)
- Analyse du dossier mods : blocage du lancement si un .jar inconnu est present
  (activable/desactivable dans l'ecran Securite)
- Desactivation de l'auto-attachement JVM

**Ce que cela ne peut pas faire, et pourquoi.** Un anti-triche cote client
est contournable par nature. Le launcher est en JavaScript, lisible et
modifiable : n'importe qui peut ouvrir main.js et supprimer les controles.
Meme un anti-triche compile en C++ avec pilote noyau (comme Vanguard) se fait
contourner. Faire planter le launcher n'empeche pas de tricher, cela empeche
seulement de tricher *avec ton launcher* - le joueur utilisera un autre client.

Un anti-triche efficace est **cote serveur** : le serveur analyse les paquets
et le comportement, et il ne peut pas etre modifie par le joueur. C'est ce que
font Hypixel et les autres gros serveurs. Si ton objectif est un serveur sans
tricheurs, c'est la qu'il faut investir - et c'est exactement le sujet du
prompt d'architecture que tu m'avais donne au depart.

Les controles cote launcher restent utiles : ils arretent les tricheurs les
moins determines et garantissent l'integrite des fichiers. Ne compte juste pas
sur eux comme protection principale.
