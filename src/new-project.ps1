# Called with -EncodedCommand so localized menu names work in Windows PowerShell.
$ErrorActionPreference='Stop'
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class ProjectWindow {
 [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
 [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h,int cmd);
 [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
}'
$uia=[Windows.Automation.AutomationElement]
$tree=[Windows.Automation.TreeScope]
$menu=[Windows.Automation.PropertyCondition]::new($uia::ControlTypeProperty,[Windows.Automation.ControlType]::MenuItem)
function Find-MenuCommand($parent,$pattern){
  foreach($element in $parent.FindAll($tree::Descendants,$menu)){
    if($element.Current.Name -match $pattern){return $element}
  }
}
foreach($proc in (Get-Process -Name ChatGPT,Codex -ErrorAction SilentlyContinue)){
  $h=$proc.MainWindowHandle
  if($h -eq [IntPtr]::Zero -or $proc.Path -notmatch '\\OpenAI\.Codex_[^\\]+\\app\\(Codex|ChatGPT)\.exe$'){continue}
  if([ProjectWindow]::IsIconic($h)){[void][ProjectWindow]::ShowWindowAsync($h,9)}
  [void][ProjectWindow]::SetForegroundWindow($h)
  $win=$uia::FromHandle($h)
  $file=Find-MenuCommand $win '^(文件|File)$'
  if(!$file){continue}
  $expand=$file.GetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern)
  $expand.Expand()
  for($n=0;$n -lt 12;$n++){
    Start-Sleep -Milliseconds 100
    $cmd=Find-MenuCommand $win '^(新建项目|创建项目|New Project|Create Project)(…|\.{3})?(\s.*)?$'
    if($cmd){break}
  }
  if(!$cmd){$expand.Collapse();continue}
  $cmd.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
  $dialogType=[Windows.Automation.PropertyCondition]::new($uia::ControlTypeProperty,[Windows.Automation.ControlType]::Window)
  for($n=0;$n -lt 25;$n++){
    Start-Sleep -Milliseconds 160
    $dialog=$win.FindAll($tree::Descendants,$dialogType) | Where-Object {$_.Current.Name -match '^(创建项目|新建项目|Create Project|New Project)$'} | Select-Object -First 1
    if($dialog){break}
  }
  if(!$dialog){Write-Output 'unknown';exit 0}
  # Wait for the native modal to disappear, without reading or submitting any user input.
  while(!$proc.HasExited){
    Start-Sleep -Milliseconds 450
    try{if(!$dialog.Current.Name){break}}catch{break}
  }
  Write-Output 'closed'
  exit 0
}
exit 2
