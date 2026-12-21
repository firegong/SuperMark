; Windows File Explorer context menu hooks for SuperMark ("Open Folder in SuperMark").
; Installed under HKCU so per-user installs require no Administrator elevation.

!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr HKCU "Software\Classes\Directory\shell\SuperMark" "" "Open Folder in SuperMark"
  WriteRegStr HKCU "Software\Classes\Directory\shell\SuperMark" "Icon" "$INSTDIR\SuperMark.exe,0"
  WriteRegStr HKCU "Software\Classes\Directory\shell\SuperMark\command" "" '"$INSTDIR\SuperMark.exe" "%1"'

  WriteRegStr HKCU "Software\Classes\Directory\Background\shell\SuperMark" "" "Open Folder in SuperMark"
  WriteRegStr HKCU "Software\Classes\Directory\Background\shell\SuperMark" "Icon" "$INSTDIR\SuperMark.exe,0"
  WriteRegStr HKCU "Software\Classes\Directory\Background\shell\SuperMark\command" "" '"$INSTDIR\SuperMark.exe" "%V"'
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  DeleteRegKey HKCU "Software\Classes\Directory\shell\SuperMark"
  DeleteRegKey HKCU "Software\Classes\Directory\Background\shell\SuperMark"
!macroend
