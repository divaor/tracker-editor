; The uninstaller removes what the app registered in Explorer (electron/shellIntegration.cjs):
; Open with, Edit with Tinta and Open in Tinta, for the current user; and the tinta command
; (electron/cliCommand.cjs): its folder leaves the user's Path (the script it wrote there does it,
; so %VARIABLE% entries stay as they are), then the folder goes.
; Not when an update runs this uninstaller first (--updated, electron-builder's ${isUpdated}): the
; new version keeps them, and would not register them again (they were applied for the same program).
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegKey HKCU "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}"
    DeleteRegKey HKCU "Software\Classes\Applications\Tracker Editor.exe"
    DeleteRegKey HKCU "Software\Classes\TrackerEditor.File"
    DeleteRegKey HKCU "Software\Classes\*\shell\TrackerEditor"
    DeleteRegKey HKCU "Software\Classes\Directory\shell\TrackerEditor"
    DeleteRegKey HKCU "Software\Classes\Directory\Background\shell\TrackerEditor"
    System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
    ${If} ${FileExists} "$APPDATA\Tracker Editor\bin\remove-from-path.ps1"
      nsExec::Exec 'powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$APPDATA\Tracker Editor\bin\remove-from-path.ps1"'
    ${EndIf}
    RMDir /r "$APPDATA\Tracker Editor\bin"
  ${endIf}
!macroend
