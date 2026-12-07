# Registre de la revue complète du 07/12/2026

## Outils (R16) — CORRIGÉS
- T1 site/ et docs/ dans app.asar → IGNORE + verify() interdits ✔
- T2 étiquette ≠ package.json → étape « Verifier la version » ✔
- T3 apercu-launcher écoute toutes interfaces + startsWith → 127.0.0.1 + path.relative ✔
- T4 ${{ }} dans script release → env ARCHIVE/SOMME + format strict ✔
- T5 .gitignore .env/*.pfx + IGNORE pfx/p12/pem/key ✔

## app.js 1-2450 (R3)
- A1 crayon versions : profil-set/open-folder visent la version choisie, pas celle du panneau (haute)
- A2 tableau « Mémoire » lit cfg.ramMax global au lieu du profil
- A3 Échap ferme plusieurs couches à la fois
- A4 pushLog repeint 500 lignes par ligne reçue (saccades au lancement)
- A5 launchBtn sans try/catch → running bloqué à true
- A6 amis de l'accueil non repeints après connexion/déconnexion

## auth / API locale (R6)
- B1 auth.js request() : promesse jamais réglée si coupure pendant le corps
- B2 Notifications.observer écrase le repère disque par null/[]
- B3 ping serveur sans SRV
- B4 api/server.js : corps JSON null / rappels qui lèvent → pas de réponse

## core (R7)
- C1 ShaderManager : iris.properties non échappé ISO-8859-1 (accents)
- C2 OptionsJeu lu/écrit en utf8 → corrompt options.txt Cp1252 → latin1
- C3 FabricInstaller.listInstalled : dossier sans .json compté installé
- C4 FabricInstaller.modsAJour compare la taille seule
- C5 CosmeticInstaller copies comparées à la taille seule
- C6 ShaderManager._lignesLogiques : continuation dans un commentaire

## launcher.js / runtime (R5)
- L1 minecraftArguments rempli puis découpé : espaces dans les chemins (HAUTE)
- L2 natifs de même taille jamais réécrits
- L3 vj.id non confiné (clientJar, nativeDir) + inheritsFrom
- L4 dédup mergeVersion supprime les doublons LWJGL natives du parent (1.13-1.18)
- L5 téléchargement suspendu si coupure propre (res aborted/close)
- L6 sha1Publiee : destroy sans reject
- L7 bibliothèques Maven : sha1/size du profil ignorés
- L8 arch arm64 → natives 32 bits ; linux arm64 → i386

## viewer 3D / locker (R8)
- V1 faces latérales droite/gauche inversées (applyBoxUV) + test qui fige l'erreur
- V2 bras 1 px trop bas
- V3 skins slim rendues en bras 4 px
- V4 skins 64x32 non gérées
- V5 course lockerShowCosmetic (maillage orphelin)
- V6 boucles rAF Locker/Skins tournent en permanence
- V7 lockerDispose annule le mauvais raf
- V8 lockerInit sans repli si skin injoignable

## plugin + site (R15)
- S1 Gestion.accorder remet une date expirée
- S2 lots tronqués : plugin 500/illimité vs relais 100/200
- S3 LicenceGuard.blocDe compte les accolades dans les chaînes
- S4 amiRetirer permet au bloqué de lever le blocage
- S5 filtre « actifs » ignore l'expiration

## mod 1.21 écrans (R12)
- M1 EverGreenHudScreen : double renderBackground → crash « blur once per frame » (HAUTE)
- M2 éditeur HUD sans scale
- M3 aperçu entité Cosmétiques ignore l'échelle
- M4 Amis/Shaders : Échap ne revient pas au parent

## app.js 2450-fin (R4)
- A7 renderShaders empile la note de détection
- A8 renderShaders ignore st.error (affiche « Fabric et Iris détectés »)
- A9 lockerSelected périmé après equip/unequip d'une autre pièce
- A10 skinViewerInit : pas de repli skin par défaut + double init concurrente
- A11 installation Fabric lançable deux fois (UI + handler main)
- A12 renderShop sans garde d'ordre (nouvelleDemande)
- A13 skin-upload : peindreCapes sans capes → « aucune cape »
- A14 amis : double soumission Accepter/Refuser/Retirer/+

## mod 1.21 noyau (R13)
- N1 EverGreenPresence:285 plugin actif → cosmétiques des autres jamais lus ; lastBroadcast jamais remis à 0
- N2 WingsFeature : yaw/pitch partagés lus au vidage → ailes plates, même battement pour tous
- N3 getPlayerList parcourue hors fil client (CME)
- N4 CosmeticState equipped clear/fill concurrent
- N5 ModManager HTTP synchrone par mod (Ranger/Remettre gèle)
- N6 EverGreenHudScreen.remettre : newInstance écrase les `instance` statiques (CPS, zoom… cassés)

## mod 1.8.9 noyau (R10)
- P1 CosmeticState.equippedIds → load() concurrent (clignotements, CME)
- P2 getPlayerList hors fil client
- P3 AmisEverGreen.presents sans estRelaisAcceptable (fuite liste d'amis)
- P4 CompagnonRenderer.invalidate fuit les textures GL
- P5 equipped.json renommé avant active.png (désync) — launcher : écrire equipped.json en dernier
- P6 ModManager HTTP synchrone sur fil de rendu (Remettre)
- P7 /evergreen-capture supprimer déclenchable par ClickEvent d'un serveur

## EN ATTENTE au moment de la limite d'usage
Rapports non reçus : R1 main.js 1-2250, R2 main.js fin, R9 mod 1.8.9 écrans, R11 mod 1.8.9 mods/mixins, R14 mod 1.21 mods/mixins.
Corrigé : seulement T1-T5 (outils, non commité, dist non reconstruit).

## Reçus après la limite (à corriger)
### mod 1.8.9 écrans (R9)
- E1 HTTP synchrone sur fil de rendu (Mods, HUD, Multijoueur, Shaders) — glissières, Tout éteindre, Ranger/Remettre
- E2 remettre() newInstance écrase instance (Scoreboard figé)
- E3 Scoreboard : Y négatif ramené à 0 au relâchement
- E4 Boutique defiler : colonnes calculées en repère réel
- E5 Amis : saisie vidée si action en cours
### main.js 1-2250 (R1)
- G1 appliquerReglageMod/Option/Position refusent les ids absents de cfg.mods → valider contre MOD_CATALOG
- G2 filtre ' et & refuse des chemins français (gameDir, javaPath, Profils) + UI affiche le chemin refusé
### main.js fin (R2)
- H1 cfg.apiEndpoint figé sur l'ancien Worker workers.dev (migration au chargement)
- H2 session relais 12 h et jeton MC 24 h jamais renouvelés ; 401 n'efface pas relayToken
- H3 reprise en cours annule une déconnexion (compteur de génération)
### mod 1.21 mods/mixins (R14)
- K1 boussole inversée 180° ; K2 DamageTint reste allumé ; K3 ToggleSprint/Sneak ne font rien
- K4 molette non annulée en zoom ; K5 zoom : sortie brutale, crans, main grossie
- K6 horodatage chat absent sur messages signés ; K7 émotes des autres toujours END_ROD
- K8 combo compte les clics ; K9 reach surestimée ; K10 viseur doublé ; K11 CPS fuite + « 5.0 »
- K12 compte à rebours item faux ; K13 lang : clés autotext + catégorie ; K14 Freelook éteint en vue libre
### Toujours en attente : R11 mod 1.8.9 mods/mixins

### mod 1.8.9 mods/mixins (R11)
- Q1 PlayerListHudMixin : getPlayerName renvoie String en 1.8.9 → ClassCastException avalée, losange TAB jamais affiché
- Q2 Crosshair/CosmeticCrosshair/DamageTint/MotionBlur centrés sur la taille non mise à l'échelle (viseur à 35 %) (HAUTE)
- Q3 ToggleSprint/ToggleSneak ne basculent jamais
- Q4 tickHud appelé par image au lieu de 20 Hz (particules ×12, émotes trop courtes, F1 fige le zoom)
- Q5 ChatMod horodatage perd ClickEvent/HoverEvent
- Q6 ZoomMod : molette change aussi l'emplacement, zoom actif dans le chat
- Q7 ReachDisplay mesure jusqu'aux pieds, au survol
- Q8 ComboCounter compte les clics dans le vide
- Q9 Particules des autres jamais visibles (velocity non synchronisée)
- Q10 = P7 /evergreen-capture supprimer via ClickEvent serveur

## Test d'intrusion du 07/12/2026 (5 attaquants)
Réussies et corrigées :
- X1 relais : plafond du temps de jeu vidé en rafale (Relais.php, reliquat > 1 jour perdu)
- X2 relais : demandes d'ami sans limite (50 en attente, 300 amis)
- X3 relais : profil Mojang signé périmé → pseudo usurpé (Certificat.php, 24 h max)
- X4 API locale : écriture depuis une page web (Origin/Sec-Fetch-Site refusés, JSON exigé)
- X5 workflow : actions GitHub épinglées par empreinte
- X6 renderer : pseudo d'ami non textuel cassait la liste ; X7 ping : texte libre à la place du nombre de joueurs
- X8 cfg-set : objets sans borne dans config.json
- X9 mod 1.21 : suppression de capture par lien de chat (jeton de session)
- X10 mod 1.21 : adresse piégée dans config.json → jeton envoyé ailleurs (AdresseLocale)
- X11 mods : réponse sans fin du relais → OutOfMemoryError (plafond 1 Mio)
- X12 plugin : mémoire des émotes jamais purgée ; X13 mod 1.8.9 : StackOverflowError annulait la présence
Site en production : aucune faille ; à régler chez l'hébergeur : X-Powered-By, APP_DEBUG=false confirmé, Ignition.
