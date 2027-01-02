; Windows File Explorer context menu hooks for SuperMark-Edit ("Open Folder in SuperMark-Edit").
; Installed under HKCU so per-user installs require no Administrator elevation.

!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr HKCU "Software\Classes\Directory\shell\SuperMark-Edit" "" "Open Folder in SuperMark-Edit"
  WriteRegStr HKCU "Software\Classes\Directory\shell\SuperMark-Edit" "Icon" "$INSTDIR\SuperMark-Edit.exe,0"
  WriteRegStr HKCU "Software\Classes\Directory\shell\SuperMark-Edit\command" "" '"$INSTDIR\SuperMark-Edit.exe" "%1"'

  WriteRegStr HKCU "Software\Classes\Directory\Background\shell\SuperMark-Edit" "" "Open Folder in SuperMark-Edit"
  WriteRegStr HKCU "Software\Classes\Directory\Background\shell\SuperMark-Edit" "Icon" "$INSTDIR\SuperMark-Edit.exe,0"
  WriteRegStr HKCU "Software\Classes\Directory\Background\shell\SuperMark-Edit\command" "" '"$INSTDIR\SuperMark-Edit.exe" "%V"'
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  DeleteRegKey HKCU "Software\Classes\Directory\shell\SuperMark-Edit"
  DeleteRegKey HKCU "Software\Classes\Directory\Background\shell\SuperMark-Edit"
!macroend
