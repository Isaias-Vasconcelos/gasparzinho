; Encerra o app antes da instalação/atualização.
; Com customCheckAppRunning, o electron-builder não inclui getProcessInfo.nsh sozinho — precisamos destes dois:
!include "getProcessInfo.nsh"
Var pid

!macro customInit
  ; Primeira tentativa logo ao abrir o instalador (modo one-click incluído)
  nsExec::ExecToLog 'cmd.exe /c taskkill /F /IM "Gasparzinho Bot.exe" /T'
  Sleep 400
!macroend

!macro customCheckAppRunning
  ; Encerra o processo principal e filhos da instalação atual.
  nsExec::ExecToLog 'cmd.exe /c taskkill /F /IM "Gasparzinho Bot.exe" /T'
  Sleep 400
  !insertmacro IS_POWERSHELL_AVAILABLE
  !insertmacro _CHECK_APP_RUNNING
!macroend
