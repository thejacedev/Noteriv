; Noteriv in Explorer: in "Open with" for Markdown files (issue 130), and
; "Open with Noteriv" in the menu of a folder (issue 131). The MSI does the
; same in open-with.wxs.
;
; Noteriv is only offered. The program that opens .md files stays the one it
; was until the user picks another, which is why this is not left to the
; bundler's "fileAssociations": those write the default for the extension.
;
; Keys other programs share (.md, .markdown) are never deleted, only the one
; value that is Noteriv's. `DeleteRegKey /ifempty` would take other programs'
; values with it.

!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr SHCTX "Software\Classes\Noteriv.Markdown" "" "Markdown file"
  WriteRegStr SHCTX "Software\Classes\Noteriv.Markdown\DefaultIcon" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\",0"
  WriteRegStr SHCTX "Software\Classes\Noteriv.Markdown\shell\open\command" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""
  WriteRegStr SHCTX "Software\Classes\.md\OpenWithProgids" "Noteriv.Markdown" ""
  WriteRegStr SHCTX "Software\Classes\.markdown\OpenWithProgids" "Noteriv.Markdown" ""

  WriteRegStr SHCTX "Software\Classes\Directory\shell\Noteriv" "" "Open with Noteriv"
  WriteRegStr SHCTX "Software\Classes\Directory\shell\Noteriv" "Icon" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\",0"
  WriteRegStr SHCTX "Software\Classes\Directory\shell\Noteriv\command" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""

  ; Explorer reads the menus again (SHCNE_ASSOCCHANGED).
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  DeleteRegKey SHCTX "Software\Classes\Noteriv.Markdown"
  DeleteRegValue SHCTX "Software\Classes\.md\OpenWithProgids" "Noteriv.Markdown"
  DeleteRegValue SHCTX "Software\Classes\.markdown\OpenWithProgids" "Noteriv.Markdown"
  DeleteRegKey SHCTX "Software\Classes\Directory\shell\Noteriv"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
!macroend
