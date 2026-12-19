; Additions of Kryptris to the NSIS installer of electron-builder 26.18.1 for the browser bridge
; (docs/architecture/adr-0012-browser-bridge.md, "Registrierung, Update und Deinstallation").
;
; electron-builder includes this file as nsis.include (default build/installer.nsh, see
; app-builder-lib/out/targets/nsis/NsisTarget.js) and inserts the macros defined here:
;   customInit       in .onInit of the installer (templates/nsis/installer.nsi)
;   customUnInit     in un.onInit of the uninstaller (templates/nsis/uninstaller.nsh)
;   customUnInstall  in the uninstall section, before the files are removed (uninstaller.nsh)
; An update runs the uninstaller of the installed version with --updated
; (uninstallOldVersion in templates/nsis/include/installUtil.nsh); ${isUpdated} is then true,
; as the templates themselves use it in the uninstall section.
;
; tests/unit/installer-nsh.test.ts keeps the identities below in step with
; scripts/write-features.mjs.

!if "${APP_ID}" == "de.kryptris.desktop"
  !define KRYPTRIS_BROWSER_HOST "org.kryptris.browser"
  !define KRYPTRIS_DATA_DIR "Kryptris"
!else if "${APP_ID}" == "de.kryptris.desktop.e2e"
  ; The installer test of windows-release.yml only, never published.
  !define KRYPTRIS_BROWSER_HOST "org.kryptris.browser.e2e"
  !define KRYPTRIS_DATA_DIR "Kryptris-E2E"
!else
  !error "build/installer.nsh kennt die App-ID ${APP_ID} nicht (scripts/write-features.mjs)."
!endif

; Running relays hold their exe open, which would block an update or the uninstallation. They
; are stateless and short-lived; ending one, also one of another installation, costs at most a
; repeated click in the extension. Only the current user's relays can hold files of a per-user
; installation, so those of other signed-in users stay (as electron-builder's KILL_PROCESS does
; it). taskkill exits with 128 when none runs; that is ignored.
!macro kryptrisStopBrowserRelays
  Push $0
  Push $1
  ReadEnvStr $1 USERNAME
  nsExec::Exec '"$SYSDIR\taskkill.exe" /F /IM kryptris-browser-host.exe /FI "USERNAME eq $1"'
  Pop $0
  Pop $1
  Pop $0
!macroend

!macro customInit
  !insertmacro kryptrisStopBrowserRelays
!macroend

!macro customUnInit
  !insertmacro kryptrisStopBrowserRelays
!macroend

; An update keeps the keys: the next unlock of the new version writes them again. Only a real
; uninstallation removes both keys and the host manifest. Main registers only from the per-user
; installation, so the uninstallation for all users has nothing to remove; it runs elevated,
; possibly as another account, whose own keys and manifest it must not touch.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    ${if} $installMode != "all"
      DeleteRegKey HKCU "Software\Google\Chrome\NativeMessagingHosts\${KRYPTRIS_BROWSER_HOST}"
      DeleteRegKey HKCU "Software\Microsoft\Edge\NativeMessagingHosts\${KRYPTRIS_BROWSER_HOST}"
      Delete "$APPDATA\${KRYPTRIS_DATA_DIR}\browser\${KRYPTRIS_BROWSER_HOST}.json"
      ; Removed only when empty; the data folder itself stays (deleteAppDataOnUninstall: false).
      RMDir "$APPDATA\${KRYPTRIS_DATA_DIR}\browser"
    ${endIf}
  ${endIf}
!macroend
