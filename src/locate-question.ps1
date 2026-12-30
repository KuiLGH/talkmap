# The Codex desktop navigation API currently takes a thread id only.
# Use the visible document's accessibility tree, never type into the composer.
$ErrorActionPreference='Stop'
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class ReaderWindow {
 [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
 [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h,int cmd);
 [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
}'
$uia=[Windows.Automation.AutomationElement]
$query=[Console]::In.ReadToEnd().Trim()
$docType=[Windows.Automation.PropertyCondition]::new($uia::ControlTypeProperty,[Windows.Automation.ControlType]::Document)
$scope=[Windows.Automation.TreeScope]::Descendants
$targets=@(Get-Process -Name ChatGPT,Codex -ErrorAction SilentlyContinue | Where-Object {
  $_.MainWindowHandle -ne [IntPtr]::Zero -and $_.Path -match '\\OpenAI\.Codex_[^\\]+\\app\\(Codex|ChatGPT)\.exe$'
})
$proc=$targets | Sort-Object { $_.MainWindowHandle -eq [ReaderWindow]::GetForegroundWindow() } -Descending | Select-Object -First 1
if(!$proc){return}
$h=$proc.MainWindowHandle
if([ReaderWindow]::IsIconic($h)){[void][ReaderWindow]::ShowWindowAsync($h,9)}
[void][ReaderWindow]::SetForegroundWindow($h)
if(!$query){return}
$win=$uia::FromHandle($h)
for($i=0;$i -lt 6;$i++){
  Start-Sleep -Milliseconds 320
  if([ReaderWindow]::GetForegroundWindow() -ne $h){return}
  foreach($doc in $win.FindAll($scope,$docType)){
    $pattern=$null
    if(!$doc.TryGetCurrentPattern([Windows.Automation.TextPattern]::Pattern,[ref]$pattern)){continue}
    $range=$pattern.DocumentRange
    $match=$range.FindText($query,$true,$false)
    if(!$match){continue}
    $match.ScrollIntoView($true)
    if($match.GetBoundingRectangles().Length -gt 0){Write-Output 'located';return}
  }
  $filter=[Windows.Automation.PropertyCondition]::new($uia::NameProperty,$query)
  foreach($el in $win.FindAll($scope,$filter)){
    if($el.Current.ControlType -ne [Windows.Automation.ControlType]::Text){continue}
    $scroll=$null
    if($el.TryGetCurrentPattern([Windows.Automation.ScrollItemPattern]::Pattern,[ref]$scroll)){
      $scroll.ScrollIntoView()
      if(!$el.Current.IsOffscreen){Write-Output 'located';return}
    }
  }
}
