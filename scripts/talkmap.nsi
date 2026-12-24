Unicode true
RequestExecutionLevel user
SetCompressor zlib
Name "TalkMap"
OutFile "${OUTPUT}"
InstallDir "$LOCALAPPDATA\Programs\TalkMap"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\TalkMap"
InstallDirRegKey HKCU "${KEY}" "InstallLocation"
VIProductVersion "0.3.2.4"
VIAddVersionKey "ProductName" "TalkMap"
VIAddVersionKey "FileDescription" "TalkMap Setup"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "TalkMap contributors"
!include "MUI2.nsh"
!define MUI_ICON "${APP}\resources\app\assets\talkmap.ico"
!define MUI_UNICON "${MUI_ICON}"
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"

Section
  SetShellVarContext current
  IfFileExists "$INSTDIR\Uninstall-TalkMap.exe" install
  IfFileExists "$INSTDIR\*.*" 0 install
  MessageBox MB_ICONSTOP "请选择一个新的空文件夹，避免覆盖原有文件。" /SD IDOK
  Abort
install:
  SetOutPath "$INSTDIR"
  File /r "${APP}\*.*"
  SetOutPath "$INSTDIR"
  WriteUninstaller "$INSTDIR\Uninstall-TalkMap.exe"
  ClearErrors
  CreateShortcut "$DESKTOP\TalkMap.lnk" "$INSTDIR\TalkMapBeta.exe" "" "$INSTDIR\resources\app\assets\talkmap.ico" 0
  CreateShortcut "$SMPROGRAMS\TalkMap.lnk" "$INSTDIR\TalkMapBeta.exe" "" "$INSTDIR\resources\app\assets\talkmap.ico" 0
  IfErrors 0 +2
  MessageBox MB_ICONEXCLAMATION "快捷方式创建失败，请从安装目录打开 TalkMapBeta.exe。" /SD IDOK
  WriteRegStr HKCU "${KEY}" "DisplayName" "TalkMap"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\TalkMapBeta.exe,0"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall-TalkMap.exe"'
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  ReadRegStr $0 HKCU "${KEY}" "InstallLocation"
  StrCmp $0 "$INSTDIR" 0 files
  Delete "$DESKTOP\TalkMap.lnk"
  Delete "$SMPROGRAMS\TalkMap.lnk"
  DeleteRegKey HKCU "${KEY}"
files:
  !include "${REMOVE_LIST}"
  Delete "$INSTDIR\Uninstall-TalkMap.exe"
  RMDir "$INSTDIR"
SectionEnd
