#!/bin/bash
# Deploiement complet d'EverGreen, dans l'ordre qui ne casse rien.
#
# ------------------------------------------------------------------------
# Pourquoi ce script existe
# ------------------------------------------------------------------------
#
# Le client se deploie en QUATRE morceaux independants, et l'un des ordres
# possibles ferme le serveur a tout le monde :
#
#   1. le jar de mods      -> assets/mods/, puis embarque dans le launcher
#   2. le Worker Cloudflare-> le relais de licence, de monnaie et de presence
#   3. le plugin serveur   -> le controle d'acces cote Minecraft
#   4. le launcher .exe    -> ce que le joueur installe
#
# Le piege est entre 2 et 3. Depuis le durcissement du controle de licence,
# le plugin n'accepte un verdict que s'il porte une signature HMAC que seul
# un Worker a jour sait produire :
#
#   Worker a jour + plugin ancien  ->  l'ancien plugin ignore la signature,
#                                      tout fonctionne.
#   Worker ancien + plugin A JOUR  ->  le plugin ne peut authentifier aucun
#                                      verdict, les traite comme une panne
#                                      du relais, et avec `strict: true`
#                                      PLUS AUCUN JOUEUR N'ENTRE.
#
# Ce script impose donc l'ordre, et refuse de livrer le plugin si le Worker
# n'a pas ete deploye pendant la meme execution. C'est tout son objet : la
# consigne « deployer le Worker d'abord » est facile a lire et facile a
# oublier, et l'oublier coute une panne totale du serveur.
#
# ------------------------------------------------------------------------
# Ce qu'il ne fait pas, et ne peut pas faire
# ------------------------------------------------------------------------
#
# Il ne copie pas le plugin sur ton serveur Minecraft : il n'a aucun moyen
# de savoir ou il tourne. Il te donne le jar et te dit ou le poser.
#
# Usage :
#   ./deploy.sh              tout, avec confirmation avant le Worker
#   ./deploy.sh --sans-mods  saute la reconstruction du jar de mods
#   ./deploy.sh --oui        sans confirmation (pour un enchainement)

set -e

RACINE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$RACINE"

SANS_MODS=0
AUTO=0
for a in "$@"; do
    case "$a" in
        --sans-mods) SANS_MODS=1 ;;
        --oui)       AUTO=1 ;;
        *) echo "Option inconnue : $a"; exit 1 ;;
    esac
done

etape() { echo; echo "=============================================="; echo "  $1"; echo "=============================================="; }
demander() {
    [ "$AUTO" = "1" ] && return 0
    read -r -p "$1 [o/N] " r
    [ "$r" = "o" ] || [ "$r" = "O" ]
}

WORKER_DEPLOYE=0

# ---------------------------------------------------------------- 1. mods
if [ "$SANS_MODS" = "0" ]; then
    etape "1/4  Jar de mods"
    if ! ( cd mods-source && ./build.sh ); then
        echo
        echo "La reconstruction du jar a echoue."
        echo "Si c'est un blocage reseau (maven.fabricmc.net, maven.legacyfabric.net"
        echo "ou *.mojang.com injoignables), relance depuis une machine au reseau"
        echo "ordinaire, ou passe --sans-mods pour deployer le reste sans y toucher."
        exit 1
    fi
else
    etape "1/4  Jar de mods — SAUTE (--sans-mods)"
    echo "Le launcher embarquera le jar deja present dans assets/mods/."
fi

# --------------------------------------------------------------- 2. tests
etape "2/4  Suite de tests"
#
# Deux signaux SEPARES, et c'est important.
#
# `test:base` couvre le launcher, le relais et le plugin. Un echec la
# signifie qu'on ne doit rien livrer du tout.
#
# `test:jar` ne verifie qu'une chose : que le jar de mods livre correspond
# bien a mods-source/. Un echec la ne concerne QUE le launcher — le Worker
# et le plugin n'embarquent aucun mod. Refuser de deployer un correctif de
# securite du relais parce qu'un jar de mods est en retard serait une
# mauvaise hierarchie des urgences : c'est exactement la situation ou le
# blocage reseau empeche de reconstruire le jar, et ou les correctifs du
# relais sont les plus attendus.
if ! npm run test:base; then
    echo
    echo "Des tests echouent — rien n'est deploye."
    exit 1
fi

JAR_A_JOUR=1
if ! npm run test:jar; then
    JAR_A_JOUR=0
    echo
    echo "----------------------------------------------------------------"
    echo "  Le jar de mods livre est EN RETARD sur mods-source/."
    echo
    echo "  Le Worker et le plugin peuvent etre deployes : ils n'embarquent"
    echo "  aucun mod. Le LAUNCHER, lui, ne sera pas empaquete — le livrer"
    echo "  reviendrait a distribuer des menus qui ne sont pas ceux du code."
    echo "----------------------------------------------------------------"
fi

# -------------------------------------------------------------- 3. worker
etape "3/4  Worker Cloudflare"
echo "Le relais porte la licence, la monnaie, la boutique, les amis et la"
echo "presence. Le deployer met a jour un service EN PRODUCTION."
echo
if demander "Deployer le Worker maintenant ?"; then
    ( cd tools/license-worker && npx --yes wrangler deploy )
    WORKER_DEPLOYE=1
    echo
    echo "Worker deploye."
else
    echo
    echo "Worker NON deploye."
fi

# -------------------------------------------------------------- 4. plugin
etape "4/4  Plugin serveur"
if [ "$WORKER_DEPLOYE" = "0" ]; then
    echo "REFUS de preparer le plugin : le Worker n'a pas ete deploye."
    echo
    echo "Le plugin a jour exige des verdicts signes. Contre un Worker qui ne"
    echo "les signe pas encore, il traite chaque reponse comme une panne du"
    echo "relais — et avec licence.strict: true, plus aucun joueur n'entre."
    echo
    echo "Deploie le Worker, puis relance ce script."
else
    ( cd plugin && sh build.sh >/dev/null 2>&1 )
    JAR="plugin/build/libs/evergreen-plugin-1.0.0.jar"
    if [ -f "$JAR" ]; then
        echo "Jar pret : $RACINE/$JAR"
        echo
        echo "A faire a la main, ce script ne connait pas ton serveur :"
        echo "  1. copier ce jar dans le dossier plugins/ du serveur"
        echo "  2. verifier dans plugins/EverGreen/config.yml :"
        echo "       api.endpoint       en https:// (obligatoire desormais)"
        echo "       licence.server_key identique au secret SERVER_KEY du Worker"
        echo "       licence.grace_seconds  (900 par defaut)"
        echo "  3. redemarrer le serveur"
        echo
        echo "Au demarrage, le journal doit afficher :"
        echo "  « Controle de licence actif (strict, ..., verdicts signes). »"
    else
        echo "Le jar du plugin n'a pas ete produit — voir plugin/build.sh."
        exit 1
    fi
fi

# ------------------------------------------------------------- launcher
etape "Launcher"
if [ "$JAR_A_JOUR" = "0" ]; then
    echo "SAUTE : le jar de mods est perime (voir l'etape 2)."
    echo
    echo "Reconstruis-le depuis une machine au reseau ordinaire :"
    echo "  cd mods-source && ./build.sh"
    echo "puis relance ce script."
else
    npm run dist
fi

echo
echo "=============================================="
echo "  Recapitulatif"
echo "=============================================="
[ "$SANS_MODS" = "0" ] && echo "  jar de mods   reconstruit" || echo "  jar de mods   inchange (--sans-mods)"
[ "$JAR_A_JOUR" = "1" ] && echo "  jar vs source coherent" || echo "  jar vs source EN RETARD"
echo "  tests         au vert"
[ "$WORKER_DEPLOYE" = "1" ] && echo "  Worker        deploye" || echo "  Worker        NON deploye"
[ "$WORKER_DEPLOYE" = "1" ] && echo "  plugin        jar pret, a copier a la main" || echo "  plugin        non prepare (Worker manquant)"
[ "$JAR_A_JOUR" = "1" ] && echo "  launcher      dist/EverGreen Client-win32-x64/" \
                       || echo "  launcher      NON empaquete (jar perime)"
echo
echo "Le binaire n'est pas signe tant que EVERGREEN_SIGN_PFX n'est pas pose :"
echo "Windows affichera « editeur inconnu » a l'installation."
