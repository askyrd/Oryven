#!/bin/bash
# build.sh - Compile les 36 mods Fabric et copie le JAR

set -e

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$PROJECT_DIR"

echo "🔨 EverGreen Mods - Compilation"
echo "================================"
echo ""

# Vérifier Java
echo "Vérification de Java..."
if ! command -v java &> /dev/null; then
    echo "❌ Java non trouvé. Installe Java 21+ depuis https://adoptium.net/"
    exit 1
fi

JAVA_VERSION=$(java -version 2>&1 | grep -oP 'version "\K[0-9]+' | head -1)
if [ "$JAVA_VERSION" -lt 21 ]; then
    echo "⚠️  Java $JAVA_VERSION trouvé, Java 21+ requis"
    exit 1
fi
echo "✅ Java $JAVA_VERSION OK"
echo ""

# Build
echo "Compilation..."
if [ -f "gradlew" ]; then
    chmod +x gradlew
    ./gradlew build -x test
else
    gradle build -x test
fi

echo ""
echo "Build termine — verifier la sortie ci-dessus."
echo ""

# Afficher le chemin du JAR
JAR_PATH="$PROJECT_DIR/build/libs/evergreen-mods-1.21.1.jar"
if [ -f "$JAR_PATH" ]; then
    JAR_SIZE=$(du -h "$JAR_PATH" | cut -f1)
    echo "📦 JAR généré : $JAR_PATH ($JAR_SIZE)"
    echo ""
    
    # Demander copie
    read -p "Copier dans ./assets/mods/ ? (y/n) " -n 1 -r
    echo
    if [[ $REPLY =~ ^[Yy]$ ]]; then
        MODS_DIR="../assets/mods"
        mkdir -p "$MODS_DIR"
        cp "$JAR_PATH" "$MODS_DIR/"
        echo "✅ Copié dans $MODS_DIR"
    fi
else
    echo "❌ JAR non trouvé !"
    exit 1
fi

echo ""
echo "🎮 Prêt à jouer ! Lance EverGreen Client et active les mods."
