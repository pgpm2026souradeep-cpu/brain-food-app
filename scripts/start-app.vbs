' Brain Food launcher: starts the local server if it isn't already running,
' then opens it in a chrome-less "app" window so it feels like a real app
' instead of a browser tab.

Set objShell = CreateObject("WScript.Shell")
Set objFSO = CreateObject("Scripting.FileSystemObject")

appDir = objFSO.GetParentFolderName(objFSO.GetParentFolderName(WScript.ScriptFullName))
appUrl = "http://localhost:3077"

Function IsServerUp()
  On Error Resume Next
  Set objHTTP = CreateObject("MSXML2.XMLHTTP")
  objHTTP.Open "GET", appUrl & "/api/today", False
  objHTTP.Send
  IsServerUp = (Err.Number = 0) And (objHTTP.Status = 200)
  Err.Clear
  On Error Goto 0
End Function

If Not IsServerUp() Then
  objShell.CurrentDirectory = appDir
  objShell.Run "cmd /c node server.js", 0, False
  WScript.Sleep 4000
End If

chromePath = "C:\Program Files\Google\Chrome\Application\chrome.exe"
edgePath   = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"

If objFSO.FileExists(chromePath) Then
  objShell.Run Chr(34) & chromePath & Chr(34) & " --app=" & appUrl, 1, False
ElseIf objFSO.FileExists(edgePath) Then
  objShell.Run Chr(34) & edgePath & Chr(34) & " --app=" & appUrl, 1, False
Else
  objShell.Run appUrl, 1, False
End If
