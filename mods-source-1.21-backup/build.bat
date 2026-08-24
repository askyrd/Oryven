@echo off
REM build.bat - Compile les 36 mods Fabric et copie le JAR

setlocal enabledelayedexpansion

echo.
echo 🔨 EverGreen Mods - Compilation
echo ================================
echo.

REM Vérifier Java
echo Verification de Java...
java -version >nul 2>&1
if %errorlevel% neq 0 (
    echo ❌ Java non trouve. Installe Java 21+ depuis https://adoptium.net/
    pause
    exit /b 1
)

for /f "tokens=3" %%i in ('java -version 2^>^&1 ^| find "version"') do set JAVA_VERSION=%%i
echo ✅ Java trouvé : %JAVA_VERSION%
echo.

REM Build
echo Compilation...
if exist "gradlew.bat" (
    call gradlew.bat build -x test
) else (
    gradle build -x test
)

if %errorlevel% neq 0 (
    echo ❌ Erreur de compilation !
    pause
    exit /b 1
)

echo.
echo Build termine — verifier la sortie ci-dessus.
echo.

REM Afficher le chemin du JAR
set JAR_PATH=%CD%\build\libs\evergreen-mods-1.21.1.jar
if exist "%JAR_PATH%" (
    echo 📦 JAR genere : %JAR_PATH%
    echo.
    
    REM Demander copie
    set /p COPY="Copier dans ../assets/mods/ ? (y/n) "
    if /i "%COPY%"=="y" (
        set MODS_DIR=..\assets\mods
        if not exist "%MODS_DIR%" mkdir "%MODS_DIR%"
        copy "%JAR_PATH%" "%MODS_DIR%\" >nul
        echo ✅ Copie dans %MODS_DIR%
    )
) else (
    echo ❌ JAR non trouve !
    pause
    exit /b 1
)

echo.
echo 🎮 Pret a jouer ! Lance EverGreen Client et active les mods.
echo.
pause
