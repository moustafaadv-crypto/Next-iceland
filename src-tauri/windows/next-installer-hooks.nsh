; Supported NSIS MUI settings. Included before Tauri creates its finish page.
; Launch requires a deliberate checkbox click; never launch by default.
!define MUI_FINISHPAGE_RUN_NOTCHECKED
!define MUI_FINISHPAGE_SHOWREADME_NOTCHECKED
!define MUI_FINISHPAGE_TEXT "Bloom Next is installed.$\r$\n$\r$\nClose your running Bloom application from its tray before starting Bloom Next manually."

!macro BLOOM_NEXT_CHECK_DIRECTORY
  ; Do not allow /D or the directory picker to target an existing Bloom folder.
  GetFullPathName $0 "$INSTDIR"
  GetFullPathName $1 "$LOCALAPPDATA\Bloom Next"
  ${If} $0 != $1
    MessageBox MB_OK|MB_ICONSTOP "Bloom Next can only be installed in $LOCALAPPDATA\Bloom Next. Existing Bloom installations must remain separate." /SD IDOK
    Abort
  ${EndIf}

  ; A directory junction/symlink must not redirect uninstall.exe into Custom.
  System::Call 'kernel32::GetFileAttributesW(w "$INSTDIR") i .r0'
  ${If} $0 != -1
    IntOp $0 $0 & 0x400 ; FILE_ATTRIBUTE_REPARSE_POINT
    ${If} $0 != 0
      MessageBox MB_OK|MB_ICONSTOP "Bloom Next refuses a linked installation directory." /SD IDOK
      Abort
    ${EndIf}
  ${EndIf}
  ${If} ${FileExists} "$INSTDIR\bloom.exe"
    MessageBox MB_OK|MB_ICONSTOP "This directory contains another Bloom application. Setup cannot continue." /SD IDOK
    Abort
  ${EndIf}
  ClearErrors
!macroend

!macro NSIS_HOOK_PREINSTALL
  !insertmacro BLOOM_NEXT_CHECK_DIRECTORY

  ; A scripted installer must not start a desktop replacement after setup.
  ClearErrors
  ${GetOptions} $CMDLINE "/R" $0
  ${IfNot} ${Errors}
    MessageBox MB_OK|MB_ICONSTOP "Automatic launch (/R) is disabled for Bloom Next. Close the running Bloom application yourself before manually starting Next." /SD IDOK
    Abort
  ${EndIf}
  ClearErrors
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro BLOOM_NEXT_CHECK_DIRECTORY
!macroend
