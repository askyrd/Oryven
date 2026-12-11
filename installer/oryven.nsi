; Installeur Windows d'Oryven Client.
;
; Un zip demandait au joueur de decompresser, de trouver le bon .exe dans
; une cinquantaine de fichiers, puis de le relancer a la main a chaque fois.
; Cet installeur fait tout d'un double-clic : copie, raccourcis, lancement.
;
; Installation PAR UTILISATEUR (%LOCALAPPDATA%\Programs) : aucune demande
; d'administrateur, et le dossier reste inscriptible par le launcher. Les
; donnees du joueur (%APPDATA%\EverGreenClient) ne sont jamais touchees,
; ni a l'installation, ni a la desinstallation.
;
; Construit par la CI : makensis -DVERSION=x.y.z -DSOURCE=<dossier> -DSORTIE=<exe>

Unicode true
!include "MUI2.nsh"

!ifndef VERSION
  !error "VERSION manquante (-DVERSION=x.y.z)"
!endif
!ifndef SOURCE
  !error "SOURCE manquant (-DSOURCE=dossier du launcher empaquete)"
!endif
!ifndef SORTIE
  !define SORTIE "Oryven-Client-Setup-${VERSION}.exe"
!endif
!ifndef ICONE
  !define ICONE "../build/icon.ico"
!endif

!define NOM "Oryven Client"
!define EXE "Oryven Client.exe"
!define CLE_DESINSTALL "Software\Microsoft\Windows\CurrentVersion\Uninstall\OryvenClient"

Name "${NOM} ${VERSION}"
OutFile "${SORTIE}"
; Emplacement FIXE, sans page de choix : l'installation vide ce dossier
; avant de copier (voir plus bas). Un dossier choisi par le joueur -- son
; Bureau, ses Documents -- serait vide avec.
InstallDir "$LOCALAPPDATA\Programs\${NOM}"
RequestExecutionLevel user
SetCompressor /SOLID lzma
BrandingText "${NOM} ${VERSION}"

!define MUI_ICON "${ICONE}"
!define MUI_UNICON "${ICONE}"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "Lancer ${NOM}"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "French"

Section "Installer"
  ; Une mise a jour par-dessus l'ancienne version : on vide d'abord le
  ; dossier du programme pour qu'aucun fichier perime ne reste a cote des
  ; nouveaux. C'est le dossier du PROGRAMME, pas celui des donnees.
  IfFileExists "$INSTDIR\${EXE}" 0 +2
    RMDir /r "$INSTDIR"

  SetOutPath "$INSTDIR"
  File /r "${SOURCE}/*"

  WriteUninstaller "$INSTDIR\Desinstaller.exe"

  CreateDirectory "$SMPROGRAMS\${NOM}"
  CreateShortCut "$SMPROGRAMS\${NOM}\${NOM}.lnk" "$INSTDIR\${EXE}"
  CreateShortCut "$SMPROGRAMS\${NOM}\Desinstaller ${NOM}.lnk" "$INSTDIR\Desinstaller.exe"
  CreateShortCut "$DESKTOP\${NOM}.lnk" "$INSTDIR\${EXE}"

  WriteRegStr HKCU "${CLE_DESINSTALL}" "DisplayName" "${NOM}"
  WriteRegStr HKCU "${CLE_DESINSTALL}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${CLE_DESINSTALL}" "Publisher" "Oryven"
  WriteRegStr HKCU "${CLE_DESINSTALL}" "DisplayIcon" "$INSTDIR\${EXE}"
  WriteRegStr HKCU "${CLE_DESINSTALL}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${CLE_DESINSTALL}" "UninstallString" '"$INSTDIR\Desinstaller.exe"'
  WriteRegDWORD HKCU "${CLE_DESINSTALL}" "NoModify" 1
  WriteRegDWORD HKCU "${CLE_DESINSTALL}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  Delete "$DESKTOP\${NOM}.lnk"
  RMDir /r "$SMPROGRAMS\${NOM}"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "${CLE_DESINSTALL}"
SectionEnd
