$ErrorActionPreference = 'Stop'
$evidenceDir=Join-Path $env:GITHUB_WORKSPACE 'logs/p0b-guest'
New-Item -ItemType Directory -Path $evidenceDir -Force | Out-Null
@{status='BLOCKED';stage='preflight';sourceCommit=$env:GITHUB_SHA}|ConvertTo-Json|Set-Content (Join-Path $evidenceDir 'result.json')
if ($env:GITHUB_REPOSITORY -cne 'moustafaadv-crypto/Next-iceland' -or $env:GITHUB_REF -cne 'refs/heads/investigation/p0b-bounded-diagnostics') { throw 'Unexpected probe repository/ref.' }
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class DesktopProbe {
  [DllImport("kernel32.dll")] public static extern uint WTSGetActiveConsoleSessionId();
  [DllImport("kernel32.dll")] public static extern bool ProcessIdToSessionId(uint pid,out uint session);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll",SetLastError=true)] public static extern IntPtr OpenInputDesktop(uint flags,bool inherit,uint access);
  [DllImport("user32.dll")] public static extern bool CloseDesktop(IntPtr desktop);
  [DllImport("user32.dll")] public static extern IntPtr GetProcessWindowStation();
  [DllImport("user32.dll")] public static extern IntPtr GetThreadDesktop(uint tid);
  [DllImport("user32.dll",CharSet=CharSet.Unicode,SetLastError=true)] public static extern bool GetUserObjectInformationW(IntPtr h,int index,StringBuilder name,uint bytes,out uint needed);
  [DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern IntPtr FindWindowW(string cls,string title);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int index);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll",SetLastError=true)] public static extern bool RegisterHotKey(IntPtr hwnd,int id,uint modifiers,uint key);
  [DllImport("user32.dll")] public static extern bool UnregisterHotKey(IntPtr hwnd,int id);
  public static string ObjectName(IntPtr h) {
    if(h==IntPtr.Zero) return null;
    uint needed; var name=new StringBuilder(256);
    return GetUserObjectInformationW(h,2,name,512,out needed) ? name.ToString() : null;
  }
}
'@
$os = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion'
$session = [Diagnostics.Process]::GetCurrentProcess().SessionId
$console = [DesktopProbe]::WTSGetActiveConsoleSessionId()
$station = [DesktopProbe]::ObjectName([DesktopProbe]::GetProcessWindowStation())
$threadDesktop = [DesktopProbe]::ObjectName([DesktopProbe]::GetThreadDesktop([DesktopProbe]::GetCurrentThreadId()))
$input = [DesktopProbe]::OpenInputDesktop(0,$false,1)
$inputError = if ($input -eq [IntPtr]::Zero) {[Runtime.InteropServices.Marshal]::GetLastWin32Error()} else {0}
$inputName = $null
try { $inputName = [DesktopProbe]::ObjectName($input) }
finally { if ($input -ne [IntPtr]::Zero) { [void][DesktopProbe]::CloseDesktop($input) } }
$explorerCount = @(Get-Process -Name explorer -ErrorAction SilentlyContinue | Where-Object SessionId -eq $session).Count
$tray = [DesktopProbe]::FindWindowW('Shell_TrayWnd',$null)
[uint32]$trayPid=0; [uint32]$traySession=0
$trayTid=[DesktopProbe]::GetWindowThreadProcessId($tray,[ref]$trayPid)
$traySessionKnown=($tray -ne [IntPtr]::Zero) -and [DesktopProbe]::ProcessIdToSessionId($trayPid,[ref]$traySession)
$sameSessionTray=$traySessionKnown -and $traySession -eq $session
$runtime=@()
foreach($hive in @('LocalMachine','CurrentUser')) {
  foreach($view in @('Registry64','Registry32')) {
    $base=[Microsoft.Win32.RegistryKey]::OpenBaseKey([Microsoft.Win32.RegistryHive]::$hive,[Microsoft.Win32.RegistryView]::$view)
    try {
      $clients=$base.OpenSubKey('SOFTWARE\Microsoft\EdgeUpdate\Clients',$false)
      if(!$clients){continue}
      try {
        foreach($id in $clients.GetSubKeyNames()) {
          $key=$clients.OpenSubKey($id,$false)
          try {
            if([string]$key.GetValue('name') -ne 'Microsoft Edge WebView2 Runtime'){continue}
            $version=[string]$key.GetValue('pv')
            $files=@()
            foreach($root in @(${env:ProgramFiles(x86)},$env:ProgramFiles,$env:LOCALAPPDATA)) {
              if(!$root -or $version -notmatch '^\d+\.\d+\.\d+\.\d+$'){continue}
              $file=Join-Path $root "Microsoft/EdgeWebView/Application/$version/msedgewebview2.exe"
              if(Test-Path -LiteralPath $file -PathType Leaf) {
                $files += (Get-Item -LiteralPath $file).VersionInfo.FileVersion
              }
            }
            $runtime += [ordered]@{hive=$hive;view=$view;registeredVersion=$version;existingFileVersions=$files;fileFound=($files.Count -gt 0)}
          } finally {if($key){$key.Dispose()}}
        }
      } finally {$clients.Dispose()}
    } finally {$base.Dispose()}
  }
}
$desktopCandidate=($session -ne 0 -and $console -eq $session -and $station -ceq 'WinSta0' -and $inputName -ceq 'Default' -and $threadDesktop -ceq 'Default' -and $sameSessionTray -and $explorerCount -gt 0)
$hotkey=$false; $hotkeyError=$null
if($desktopCandidate) {
  # Register/unregister only: no keystroke synthesis or input interception.
  $hotkey=[DesktopProbe]::RegisterHotKey([IntPtr]::Zero,16974,0x4007,0x7A)
  if($hotkey){[void][DesktopProbe]::UnregisterHotKey([IntPtr]::Zero,16974)}
  else {$hotkeyError=[Runtime.InteropServices.Marshal]::GetLastWin32Error()}
}
$result=[ordered]@{
  sourceCommit=$env:GITHUB_SHA;runnerImage=$env:ImageOS;runnerImageVersion=$env:ImageVersion
  productName=$os.ProductName;edition=$os.EditionID;installationType=$os.InstallationType;build="$($os.CurrentBuildNumber).$($os.UBR)"
  processSession=$session;activeConsoleSession=$console;windowStation=$station;threadDesktop=$threadDesktop
  inputDesktop=$inputName;inputDesktopError=$inputError;explorerInSession=$explorerCount
  taskbarPresent=($tray -ne [IntPtr]::Zero);taskbarVisible=[DesktopProbe]::IsWindowVisible($tray);taskbarSameSession=$sameSessionTray
  monitorCount=[DesktopProbe]::GetSystemMetrics(80);primaryWidth=[DesktopProbe]::GetSystemMetrics(0);primaryHeight=[DesktopProbe]::GetSystemMetrics(1)
  virtualWidth=[DesktopProbe]::GetSystemMetrics(78);virtualHeight=[DesktopProbe]::GetSystemMetrics(79)
  webview2=$runtime;desktopCandidate=$desktopCandidate;emergencyChordRegistration=$hotkey;hotkeyError=$hotkeyError
  physicalInputDeliveryVerified=$false;hangContainmentVerified=$false;bloomExecuted=$false;configurationChanged=$false
}
$json=$result | ConvertTo-Json -Depth 7
$json|Set-Content (Join-Path $evidenceDir 'preflight.json')
Write-Output $json
@('## P0 environment preflight','```json',$json,'```','Desktop presence is not evidence of delivered physical keyboard input or safe hang containment. No Bloom application was built, installed or started.') | Add-Content $env:GITHUB_STEP_SUMMARY

. (Join-Path $PSScriptRoot "p0b-guest-runtime.ps1")
