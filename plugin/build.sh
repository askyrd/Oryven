#!/bin/sh
# Compile le plugin et execute ses tests.
#
# Deux modes :
#   - avec l'API Paper reelle si PAPER_JAR est defini ;
#   - sinon contre les declarations reconstituees de tools/make-paper-stubs.py.
#
# Le second mode verifie la syntaxe, les types et la coherence interne. Il ne
# peut pas garantir que nos signatures correspondent a celles de Paper : pour
# cela, fournir le vrai jar.
set -e
cd "$(dirname "$0")"

echo "== Declarations d'API =="
if [ -n "$PAPER_JAR" ] && [ -f "$PAPER_JAR" ]; then
  echo "   API Paper reelle : $PAPER_JAR"
  CP="$PAPER_JAR"
  STUBS=""
else
  echo "   declarations reconstituees (definir PAPER_JAR pour la vraie API)"
  python3 tools/make-paper-stubs.py
  CP=""
  STUBS=$(find build/apistubs -name '*.java')
fi

echo "== Compilation =="
rm -rf build/classes
mkdir -p build/classes
if [ -n "$CP" ]; then
  javac -d build/classes -cp "$CP" -nowarn $(find src/main/java -name '*.java')
else
  javac -d build/classes -nowarn $STUBS $(find src/main/java -name '*.java')
fi
echo "   $(find build/classes/fr -name '*.class' | wc -l) classes"

echo "== Tests de contrat =="
sh tests/capture.sh >/dev/null 2>&1 || {
  echo "   capture impossible — l'API Node doit etre lancable"; exit 1; }
# Vecteurs de signature produits par le VRAI code du relais : c'est ainsi
# qu'on verifie que le HMAC du plugin (Java) reproduit exactement celui du
# Worker (JavaScript). Un desaccord entre les deux ne se verrait pas
# autrement — les signatures cesseraient de concorder, et le serveur se
# fermerait a tout le monde sans message utile.
node tools/vecteurs-signature.mjs /tmp/eg-secret.txt /tmp/eg-vect.tsv

javac -d build/classes -cp build/classes tests/ContractTest.java
java -cp build/classes ContractTest /tmp/api-users.json /tmp/api-empty.json \
     /tmp/eg-secret.txt /tmp/eg-vect.tsv

echo "== Jar =="
mkdir -p build/libs
cd build/classes
jar cf ../libs/evergreen-plugin-1.0.0.jar fr/
cd ../..
cp src/main/resources/plugin.yml src/main/resources/config.yml build/classes/ 2>/dev/null || true
cd build/classes && jar uf ../libs/evergreen-plugin-1.0.0.jar plugin.yml config.yml && cd ../..
echo "   build/libs/evergreen-plugin-1.0.0.jar"
