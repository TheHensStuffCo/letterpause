!macro customInstall
  Delete "$LOCALAPPDATA\letterpause-updater\installer.exe"
  RMDir "$LOCALAPPDATA\letterpause-updater"
!macroend

!macro customUnInstall
  Delete "$LOCALAPPDATA\letterpause-updater\installer.exe"
  RMDir "$LOCALAPPDATA\letterpause-updater"
  ; An update runs this uninstaller with /KEEP_APP_DATA. Keep the AI model then.
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/KEEP_APP_DATA" $R1
  ${If} ${Errors}
    Delete "$LOCALAPPDATA\Letterpause\models\Qwen3-4B-Thinking-2507-Q4_K_M.gguf"
    Delete "$LOCALAPPDATA\Letterpause\models\Qwen3-4B-Thinking-2507-Q4_K_M.gguf.part"
    RMDir "$LOCALAPPDATA\Letterpause\models"
    RMDir "$LOCALAPPDATA\Letterpause"
  ${EndIf}
!macroend
