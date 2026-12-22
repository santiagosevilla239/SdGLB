Unicode true
Name "Los Bambinos Pesaje"
OutFile "${PILOT_INSTALLER}"
InstallDir "$LOCALAPPDATA\Programs\Los Bambinos Pesaje"
RequestExecutionLevel user
SetCompressor /SOLID lzma
Page instfiles
UninstPage uninstConfirm
UninstPage instfiles

Section
  SetShellVarContext current
  SetOutPath "$INSTDIR"
  File /r "${PILOT_PACKAGE}/*"
  CreateDirectory "$SMPROGRAMS\Los Bambinos Pesaje"
  CreateShortCut "$SMPROGRAMS\Los Bambinos Pesaje\Pesaje de fábrica.lnk" "$INSTDIR\Los Bambinos Pesaje.exe"
  WriteUninstaller "$INSTDIR\Desinstalar.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\LosBambinosPesajePilot" "DisplayName" "Los Bambinos Pesaje (piloto)"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\LosBambinosPesajePilot" "DisplayVersion" "1.1.0"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\LosBambinosPesajePilot" "UninstallString" '"$INSTDIR\Desinstalar.exe"'
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  RMDir /r "$SMPROGRAMS\Los Bambinos Pesaje"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\LosBambinosPesajePilot"
SectionEnd
