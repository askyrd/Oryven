#!/bin/bash
# Compile les mods Fabric, installe le jar, et verifie qu'il est complet.
#
# ------------------------------------------------------------------------
# Ce script ne peut pas tourner dans l'environnement de developpement distant
# ------------------------------------------------------------------------
#
# Fabric Loom telecharge trois choses depuis des hotes qui y sont bloques par
# la politique reseau :
#
#   maven.fabricmc.net       le greffon Loom et le chargeur Fabric   (403)
#   maven.legacyfabric.net   les mappings yarn de la 1.8.9           (403)
#   *.mojang.com             le jar client 1.8.9 lui-meme            (bloque)
#
# Chacun de ces trois est fatal a lui seul. Loom n'existe ni sur Maven
# Central ni sur le Gradle Plugin Portal (verifie : 404 apres redirection),
# il n'y a donc pas de chemin de repli par les hotes autorises.
#
# Ce script est donc fait pour une machine ordinaire, avec un acces reseau
# ordinaire.
#
# ------------------------------------------------------------------------
# Pourquoi il ne faut PAS contourner
# ------------------------------------------------------------------------
#
# Deux raccourcis se presentent, et tous deux produisent quelque chose de
# pire que le jar perime qu'ils remplacent :
#
#  1. Compiler contre les declarations reconstituees de tools/make-api-stubs.py
#     et empaqueter le resultat. Ces declarations servent a verifier la
#     syntaxe et la coherence interne, PAS a produire un binaire : leurs
#     signatures peuvent differer de celles de Minecraft, et surtout le
#     refmap des mixins — qui traduit nos cibles vers les noms intermediary —
#     n'est produit que par le processeur d'annotations de Mixin, contre les
#     vraies mappings. Un jar ainsi fabrique se charge puis echoue en jeu.
#
#  2. Recuperer Loom depuis un miroir non officiel. C'est exactement le
#     risque de chaine d'approvisionnement releve par l'audit : on ferait
#     entrer un outil de compilation non verifie dans le binaire distribue
#     aux joueurs.
#
# Un jar perime est un probleme visible et borne. Un jar faux ne l'est pas.

set -e

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$DIR"

# La version vient de gradle.properties, jamais d'une copie dans ce script.
# L'ancienne version cherchait « evergreen-mods-1.21.1.jar » — un nom laisse
# par le portage depuis la 1.21 — et annoncait donc « JAR non trouve » apres
# une compilation parfaitement reussie.
VERSION=$(grep -E '^mod_version=' gradle.properties | cut -d= -f2 | tr -d ' \r')
BASE=$(grep -E '^archives_base_name=' gradle.properties | cut -d= -f2 | tr -d ' \r')
JAR="build/libs/${BASE}-${VERSION}.jar"
CIBLE="../assets/mods"

echo "== EverGreen Mods =="
echo "   version ${VERSION}, jar attendu : ${JAR}"
echo

# --- Java ---------------------------------------------------------------
if ! command -v java >/dev/null 2>&1; then
    echo "Java introuvable. Installe un JDK 17 ou plus recent :"
    echo "  https://adoptium.net/"
    exit 1
fi

# Gradle et Loom tournent sur un JDK moderne ; les mods, eux, sont compiles
# en --release 8 (voir build.gradle). Les deux exigences ne sont pas la meme.
MAJEUR=$(java -version 2>&1 | sed -n 's/.*version "\([0-9]*\).*/\1/p' | head -1)
if [ -z "$MAJEUR" ] || [ "$MAJEUR" -lt 17 ]; then
    echo "Java ${MAJEUR:-inconnu} detecte, JDK 17+ requis pour Gradle et Loom."
    exit 1
fi
echo "Java ${MAJEUR} : OK"

# --- Compilation --------------------------------------------------------
echo
echo "Compilation (le premier passage telecharge Loom, les mappings et le"
echo "jar 1.8.9 — comptez plusieurs minutes)..."
echo

if [ -f gradlew ]; then
    chmod +x gradlew
    ./gradlew build
else
    gradle build
fi

if [ ! -f "$JAR" ]; then
    echo
    echo "Compilation terminee mais ${JAR} est absent."
    echo "Contenu de build/libs :"
    ls -1 build/libs 2>/dev/null || echo "  (dossier absent)"
    exit 1
fi

# --- Installation -------------------------------------------------------
mkdir -p "$CIBLE"
cp "$JAR" "$CIBLE/"
echo
echo "Installe : $CIBLE/$(basename "$JAR")  ($(du -h "$JAR" | cut -f1))"

# --- Verification -------------------------------------------------------
#
# Le garde-fou, et la raison d'etre de ce script.
#
# C'est precisement ce controle qui a revele que le jar livre etait en retard
# de 18 classes sur la source — dont l'ecran multijoueur. Le lancer ICI, et
# pas seulement dans npm test, evite de decouvrir le decalage une fois le
# launcher deja empaquete.
echo
echo "Verification du jar livre..."
cd ..
if node tests/mods-jar.test.js; then
    echo
    echo "Jar complet et coherent avec la source."
    echo "Tu peux lancer : npm test  puis  npm run dist"
else
    echo
    echo "Le jar installe ne correspond pas a la source — voir le detail"
    echo "ci-dessus. NE PAS empaqueter le launcher en l'etat."
    exit 1
fi
