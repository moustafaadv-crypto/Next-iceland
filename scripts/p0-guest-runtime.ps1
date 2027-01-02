# Disposable guest only. Called after same-process desktop/runtime preflight.
$ErrorActionPreference='Stop'
if(!$desktopCandidate -or !$hotkey -or !@($runtime | Where-Object fileFound).Count){throw 'Guest desktop/runtime prerequisite blocked'}
if($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:GITHUB_REF -ne 'refs/heads/investigation/p0-runtime-smoke'){throw 'Wrong runtime environment'}
if($env:P0_SCENARIO -ceq 'notch'){
 $references=@(Get-ChildItem (Join-Path $PSHOME 'ref/*.dll') | ForEach-Object FullName)+@('System.Windows.Forms.dll','System.Windows.Forms.Primitives.dll','System.Drawing.Common.dll','System.Private.Windows.Core.dll','Microsoft.Win32.SystemEvents.dll' | ForEach-Object {Join-Path $PSHOME $_} | Where-Object {Test-Path -LiteralPath $_})
 Add-Type -Path (Join-Path $PSScriptRoot 'p0-guest-native.cs'),(Join-Path $PSScriptRoot 'p0-guest-notch.cs') -ReferencedAssemblies $references
}else{Add-Type -Path (Join-Path $PSScriptRoot 'p0-guest-native.cs')}
if($env:P0_TRANSPARENCY -ceq 'off'){$personalize='HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize';if(!(Test-Path $personalize)){[void](New-Item $personalize -Force)};Set-ItemProperty $personalize -Name EnableTransparency -Value 0 -Type DWord}
$clock=[Diagnostics.Stopwatch]::StartNew();$cases=[Collections.Generic.List[object]]::new();$owned=[Collections.Generic.List[object]]::new()
$shellBefore=[P0Guest]::ShellState();$shellKey=$shellBefore | ConvertTo-Json -Depth 4 -Compress
$baseProcesses=@(Get-Process -Name explorer,Runner.Worker,Runner.Listener,pwsh -ErrorAction SilentlyContinue | Select-Object Id,ProcessName,StartTime)
$ownerProcess=$null;$controller=$null;$fixture=$null;$fixtureWindow=[IntPtr]::Zero
function Record($name,$status,$detail){$cases.Add([ordered]@{case=$name;status=$status;seconds=[math]::Round($clock.Elapsed.TotalSeconds,2);detail=$detail});Write-Host "$name : $status : $detail";Write-Host "::notice title=$name::$status $detail"}
function Track($p){$created=[P0Guest]::Identity($p.Id);if(!$created){throw 'Owned process identity unavailable'};$owned.Add([pscustomobject]@{pid=$p.Id;created=$created});return $created}
function Wait-Until([scriptblock]$test,[int]$seconds=15){$end=[datetime]::UtcNow.AddSeconds($seconds);do{if(& $test){return $true};Start-Sleep -Milliseconds 150}while([datetime]::UtcNow -lt $end);return $false}
function Message($h,$message){[UIntPtr]$answer=[UIntPtr]::Zero;$ok=[P0Guest]::SendMessageTimeoutW($h,$message,[IntPtr]::Zero,[IntPtr]::Zero,3,200,[ref]$answer);if($ok -eq [IntPtr]::Zero){throw 'Owned fixture message timed out'};return $answer.ToUInt64()}
function Shell-Restored {return (([P0Guest]::ShellState() | ConvertTo-Json -Depth 4 -Compress) -eq $shellKey)}
function Chord {if(![P0Guest]::Chord()){throw 'Chord delivery incomplete; no automatic retry'}}
function Controller($p,$created,$tid,$hwnd,$ms){
 $args=@('-NoProfile','-File',"$PSScriptRoot/p0-guest-worker.ps1",'-Mode','suspend','-Owner',$p.Id,'-Created',$created,'-Thread',$tid,'-Window',$hwnd,'-Milliseconds',$ms)
 $child=Start-Process pwsh -ArgumentList $args -PassThru -WindowStyle Hidden;[void](Track $child);return $child
}
# Bounded wait on kernel process signals, never a delay or relaunch retry.
function Confirm-PriorSessionEnded {
 if(!$ownerProcess){return}
 if(![P0Guest]::WaitEnded($ownerProcess.Id,$ownerCreated,10000)){throw 'Prior owner process did not end within 10s'}
 if($guardian -and ![P0Guest]::WaitEnded($guardian.Id,$guardianCreated,10000)){throw 'Prior guardian process did not end within 10s'}
 Record 'prior-session-ended' 'PASS' "owner=$($ownerProcess.Id) guardian=$(if($guardian){$guardian.Id}else{'none'}); process objects signalled or gone"
}
function Start-Bloom([bool]$dock,[ValidateSet('fixed','smart')][string]$notch='fixed',[ValidateSet('fixed','smart')][string]$dockMode='smart',[hashtable]$extra=@{},[bool]$keepSettings=$false){
 if($ownerProcess -and !$ownerProcess.HasExited){throw 'Prior owner is still alive'}
 Confirm-PriorSessionEnded
 if(Test-Path -LiteralPath $marker){throw 'Prior recovery marker remains; no reset/retry'}
 $settings=@{'bloom-auto-update'='false';'bloom-weather-enabled'='false';'bloom-dock-enabled'=($dock.ToString().ToLowerInvariant());'bloom-dock-mode'=$dockMode;'bloom-notch-mode'=$notch;'bloom-notch-displays'='primary';'bloom-dock-displays'='primary';'bloom-overlay-displays'='primary';'bloom-clipboard-monitoring-enabled'='false';'bloom-clipboard-remember-monitoring'='false';'bloom-clipboard-image-capture'='false';'bloom-launcher-usage-recording'='false'}
 foreach($key in $extra.Keys){$settings[$key]=$extra[$key]}
 if(!$keepSettings){$settings | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $data 'settings.json') -Encoding utf8}
 $script:ownerProcess=Start-Process -FilePath $binary -PassThru -WindowStyle Hidden
 $script:ownerCreated=Track $ownerProcess
 $script:guardian=$null;$script:guardianCreated=0;$script:visible=@();$script:orderViolation=$false
 $ready=Wait-Until {
   if($ownerProcess.HasExited){return $false}
   $children=@(Get-CimInstance Win32_Process -Filter "ParentProcessId=$($ownerProcess.Id) AND Name='bloom-next.exe'")
   if($children.Count -eq 1){$script:guardian=Get-Process -Id $children[0].ProcessId -ErrorAction SilentlyContinue;if($guardian){$script:guardianCreated=[P0Guest]::Identity($guardian.Id)}}
   $readyLog=$false
   if($guardian -and (Test-Path -LiteralPath $diag)){$readyLog=@(Get-Content -LiteralPath $diag -Tail 120 | Where-Object {$_ -match "pid=$($guardian.Id) watchdog_ready journal and parent identity validated"}).Count -gt 0}
   $script:visible=@([P0Guest]::OwnedWindows([uint32]$ownerProcess.Id) | Where-Object visible)
   if($visible.Count -gt 0 -and !$readyLog){$script:orderViolation=$true}
   return $readyLog -and $visible.Count -gt 0
 } 25
 if(!$ready -or $orderViolation){throw 'Startup guardian/reveal ordering prerequisite failed'}
 Record 'watchdog-before-owned-reveal' 'PASS' "owner=$($ownerProcess.Id) creation=$ownerCreated guardian=$($guardian.Id); observed ordering, not an atomic trace"
 Record 'owned-visible-windows' 'PASS' (($visible | Select-Object hwnd,tid,cls,hung | ConvertTo-Json -Compress))
 return $visible[0]
}
function Quit-Event {
 $name="BloomNextEmergencyQuit-$($ownerProcess.Id)-$ownerCreated"
 $event=[Threading.EventWaitHandle]::OpenExisting($name)
 try{[void]$event.Set()}finally{$event.Dispose()}
}
function Confirm-Emergency($name){
 if(!$guardian -or $guardian.HasExited){throw 'Guardian not alive; input not attempted'}
 if(![P0Guest]::SetForegroundWindow($fixtureWindow)){throw 'Owned fixture foreground prerequisite failed'}
 # A healthy chord takes about 250ms; a hook on a hung thread delays every key event.
 $press=[Diagnostics.Stopwatch]::StartNew();Chord
 Record "$name-key-latency" 'OBSERVED' "firstChordMs=$($press.ElapsedMilliseconds)"
 Start-Sleep -Milliseconds 400
 if($ownerProcess.HasExited){Record "$name-first-press" 'FAIL' 'Owner exited after only one press';throw 'Single press terminated owner'}
 Record "$name-first-press" 'PASS' 'Owner remains alive'
 Chord
 $exited=Wait-Until {$ownerProcess.HasExited} 8
 if(!$exited){Record $name 'FAIL' 'Confirmed chord did not exit owner';throw 'Emergency containment failed'}
 # The shell can already match while the guardian is still clearing the journal.
 [void](Wait-Until {(Shell-Restored) -and !(Test-Path -LiteralPath $marker) -and @([P0Guest]::OwnedWindows([uint32]$ownerProcess.Id)).Count -eq 0} 12)
 $restored=Shell-Restored
 $gone=@([P0Guest]::OwnedWindows([uint32]$ownerProcess.Id)).Count -eq 0
 $cleared=!(Test-Path -LiteralPath $marker)
 if(!$restored -or !$gone -or !$cleared){Record $name 'FAIL' "exit=$exited shell=$restored windowsGone=$gone journalCleared=$cleared";throw 'Post-exit recovery failed'}
 Record $name 'PASS' 'Confirmed exact owner exit; owned Tauri windows gone; original shell state restored; journal absent'
}
# Natural Dock hover only: no suspension, no injected stall, one attempt.
function Observe-Dock($name,[bool]$hover,[int]$ms){
 $dockWindow=[P0Guest]::DockWindow([uint32]$ownerProcess.Id)
 if(!$dockWindow){throw 'Dock window unavailable'}
 $run=[P0Guest]::Observe($dockWindow.hwnd,[uint32]$ownerProcess.Id,$ownerCreated,$hover,$ms,7000)
 $flag=[P0Guest]::IsHungAppWindow([IntPtr]::new($dockWindow.hwnd))
 $detail=[ordered]@{tid=$dockWindow.tid;windowsHangFlag=$flag;elapsedMs=$run.elapsedMs;moves=$run.moves;interactiveSamples=$run.interactiveSamples;interactiveFlips=$run.interactiveFlips;recoveredStalls=$run.recoveredStalls;maxStallMs=$run.maxStallMs;blockedAtMs=$run.blockedAtMs}|ConvertTo-Json -Compress
 $status=if($run.ownerExited){'OWNER EXITED'}elseif($run.blocked){'HANG'}elseif($hover -and $run.interactiveSamples -lt 100){'NOT EXERCISED'}else{'NO HANG'}
 Record $name $status $detail
 return $status
}
# The hang starts only after the Win+number hook has had time to install, and
# outlasts both presses, so a resumed UI thread cannot make containment pass.
function Run-LongHangScenario {
 $window=Start-Bloom $true 'fixed' 'fixed'
 if(!(Wait-Until {$null -ne [P0Guest]::DockWindow([uint32]$ownerProcess.Id)} 15)){throw 'Dock window did not become visible'}
 Start-Sleep -Seconds 10
 $dockWindow=[P0Guest]::DockWindow([uint32]$ownerProcess.Id)
 if(![P0Guest]::Ping($dockWindow.hwnd,[uint32]$ownerProcess.Id)){throw 'UI already blocked before suspension'}
 $script:controller=Controller $ownerProcess $ownerCreated $dockWindow.tid $dockWindow.hwnd 90000
 if(!(Wait-Until {![P0Guest]::Ping($dockWindow.hwnd,[uint32]$ownerProcess.Id)} 10)){throw 'Owned UI suspension was not observed'}
 # Unanswered WM_NULL for 7s is the proof. Windows raises its own hang flag only
 # once the blocked window has unhandled input, so that flag is recorded, not required.
 $blocked=[Diagnostics.Stopwatch]::StartNew()
 while($blocked.ElapsedMilliseconds -lt 7000){
  if([P0Guest]::Ping($dockWindow.hwnd,[uint32]$ownerProcess.Id)){throw "UI answered after $($blocked.ElapsedMilliseconds)ms; long hang not established"}
  Start-Sleep -Milliseconds 250
 }
 Record 'long-ui-hang' 'PASS' "owner=$($ownerProcess.Id) tid=$($dockWindow.tid) unansweredMs=$($blocked.ElapsedMilliseconds) windowsHangFlag=$([P0Guest]::IsHungAppWindow([IntPtr]::new($dockWindow.hwnd)))"
 Confirm-Emergency 'long-hang-containment'
 Record 'suspension-outlasted-input' $(if($controller.HasExited){'BLOCKED'}else{'PASS'}) "controllerStillHolding=$(!$controller.HasExited)"
}
function Run-HoverScenario {
 $window=Start-Bloom $true 'fixed' 'fixed'
 if(!(Wait-Until {$null -ne [P0Guest]::DockWindow([uint32]$ownerProcess.Id)} 15)){throw 'Dock window did not become visible'}
 Start-Sleep -Seconds 5
 $status=Observe-Dock 'dock-idle-control' $false 45000
 if($status -eq 'NO HANG'){$status=Observe-Dock 'dock-hover-workload' $true 240000}
 if($status -eq 'HANG'){Confirm-Emergency 'natural-hang-containment';return}
 if($status -eq 'OWNER EXITED'){throw 'Owner exited during workload'}
 Quit-Event
 if(!(Wait-Until {$ownerProcess.HasExited} 8) -or !(Wait-Until {Shell-Restored} 12)){throw 'Hover scenario failed graceful exit/restoration'}
}
# Full-size window peek from a Dock card. Without enough real peeks it is NOT EXERCISED.
function Timed-Message($message){[UIntPtr]$answer=[UIntPtr]::Zero;$t=[Diagnostics.Stopwatch]::StartNew();$ok=[P0Guest]::SendMessageTimeoutW($fixtureWindow,$message,[IntPtr]::Zero,[IntPtr]::Zero,0,10000,[ref]$answer);if($ok -eq [IntPtr]::Zero){return -1};return [math]::Round($t.Elapsed.TotalMilliseconds,1)}
function Cpu-Seconds {$sum=@{};foreach($name in 'dwm','bloom-next','msedgewebview2'){$sum[$name]=(Get-Process -Name $name -ErrorAction SilentlyContinue|Measure-Object CPU -Sum).Sum};return $sum}
function Cpu-Since($start){$now=Cpu-Seconds;$out=[ordered]@{};foreach($name in 'dwm','bloom-next','msedgewebview2'){$out[$name]=[math]::Round($now[$name]-$start[$name],2)};return $out}
# Whether this Windows accepts what glass.rs asks for, on a hidden window of this process.
function Host-Backdrop {
 Add-Type -Namespace P0 -Name Dwm -MemberDefinition '[DllImport("dwmapi.dll")] public static extern int DwmSetWindowAttribute(IntPtr h,int a,ref int v,int s);'
 Add-Type -AssemblyName System.Windows.Forms;$form=[Windows.Forms.Form]::new();$on=1
 try{return '0x{0:X8}' -f [P0.Dwm]::DwmSetWindowAttribute($form.Handle,17,[ref]$on,4)}finally{$form.Dispose()}
}
function Run-PeekScenario {
 $window=Start-Bloom $true 'fixed' 'fixed'
 if(!(Wait-Until {$null -ne [P0Guest]::DockWindow([uint32]$ownerProcess.Id)} 15)){throw 'Dock window did not become visible'}
 # Measured, not cut at 200 ms as elsewhere: how long the show and idle messages really take.
 $cpu=Cpu-Seconds;$clockStart=$clock.Elapsed.TotalSeconds
 $show=Timed-Message 0x8003;$idle=@(1..40|ForEach-Object {(Timed-Message 0);Start-Sleep -Milliseconds 100})
 if($show -lt 0 -or ![P0Guest]::IsWindowVisible($fixtureWindow)){throw 'Visible fixture prerequisite failed'}
 $early=Cpu-Since $cpu;$earlySeconds=$clock.Elapsed.TotalSeconds-$clockStart
 Start-Sleep -Seconds 10
 $cpu=Cpu-Seconds;Start-Sleep -Seconds 5;$rest=Cpu-Since $cpu
 $measure=[ordered]@{showMs=$show;idleMaxMs=($idle|Measure-Object -Maximum).Maximum;idleOver50=@($idle|Where-Object {$_ -gt 50}).Count;cores=[Environment]::ProcessorCount;earlySeconds=[math]::Round($earlySeconds,1);earlyCpu=$early;restCpu5s=$rest;transparency=[string]$env:P0_TRANSPARENCY;hostBackdrop=(Host-Backdrop)}
 Record 'fixture-latency' 'OBSERVED' ($measure|ConvertTo-Json -Depth 4 -Compress)
 Write-Host "::warning title=fixture-latency::$($measure|ConvertTo-Json -Depth 4 -Compress)"
 $dockWindow=[P0Guest]::DockWindow([uint32]$ownerProcess.Id)
 $before=Owner-Resources
 $run=[P0Guest]::Peek($dockWindow.hwnd,[uint32]$ownerProcess.Id,$ownerCreated,240000,7000)
 $after=if($run.ownerExited){$null}else{Owner-Resources}
 $status=if($run.ownerExited){'OWNER EXITED'}elseif($run.blocked){'HANG'}elseif($run.stuck){'PEEK STUCK'}elseif($run.shown -lt 20){'NOT EXERCISED'}elseif($run.peekPingMisses){'NO HANG WITH MISSES'}else{'NO HANG'}
 Record 'peek-workload' $status ([ordered]@{run=$run;resourcesBefore=$before;resourcesAfter=$after}|ConvertTo-Json -Depth 4 -Compress)
 if($status -eq 'HANG'){Confirm-Emergency 'natural-hang-containment';return}
 if($status -eq 'OWNER EXITED'){throw 'Owner exited during workload'}
 Quit-Event
 if(!(Wait-Until {$ownerProcess.HasExited} 8) -or !(Wait-Until {Shell-Restored} 12)){throw 'Peek scenario failed graceful exit/restoration'}
 Record 'peek-graceful-exit' 'PASS' 'Exact owner exited; original shell state restored'
}
# Files really dragged onto the Notch and out of its capsule, and its pages opened.
function Run-NotchScenario {
 $window=Start-Bloom $true 'fixed' 'fixed'
 Start-Sleep -Seconds 10
 $work=Join-Path $env:RUNNER_TEMP 'p0-notch-files'
 $sets=[string[][]]::new(12)
 for($i=0;$i -lt 12;$i++){
  $folder=Join-Path $work "set$i";New-Item -ItemType Directory $folder -Force | Out-Null
  $sets[$i]=[string[]]@(1..(1+$i%3) | ForEach-Object {$file=Join-Path $folder "file$i-$_.txt";[IO.File]::WriteAllText($file,"P0 file$i-$_.txt");$file})
 }
 $before=Owner-Resources
 $run=[P0Notch]::Workload([uint32]$ownerProcess.Id,$ownerCreated,$sets,240000,7000)
 $after=if($run.ownerExited){$null}else{Owner-Resources}
 $status=if($run.ownerExited){'OWNER EXITED'}elseif($run.blocked){'HANG'}elseif(!$run.originalsKept -or $run.wrongEffect){'FILES NOT SAFE'}elseif($run.drops -lt 12 -or $run.taken -lt 12){'NOT EXERCISED'}else{'NO HANG'}
 Record 'notch-workload' $status ([ordered]@{run=$run;resourcesBefore=$before;resourcesAfter=$after}|ConvertTo-Json -Depth 4 -Compress)
 if($status -eq 'HANG'){Confirm-Emergency 'natural-hang-containment';return}
 if($status -eq 'OWNER EXITED'){throw 'Owner exited during workload'}
 Quit-Event
 if(!(Wait-Until {$ownerProcess.HasExited} 8) -or !(Wait-Until {Shell-Restored} 12)){throw 'Notch scenario failed graceful exit/restoration'}
 Record 'notch-graceful-exit' 'PASS' 'Exact owner exited; original shell state restored'
}
# A slow Restart: the chord stays taken for 5s after the new guardian starts, then is freed.
# Bloom must stay hidden meanwhile, and a Smart Dock and Notch must appear afterwards.
function Run-LateChordScenario {
 # A first normal session, so the second one starts without the first-run splash.
 $window=Start-Bloom $true 'smart' 'smart'
 if(!(Wait-Until {$null -ne [P0Guest]::DockWindow([uint32]$ownerProcess.Id)} 15)){throw 'Dock window did not become visible'}
 Start-Sleep -Seconds 10
 Quit-Event
 if(!(Wait-Until {$ownerProcess.HasExited} 8) -or !(Wait-Until {(Shell-Restored) -and !(Test-Path -LiteralPath $marker)} 12)){throw 'First session failed graceful exit/restoration'}
 Confirm-PriorSessionEnded
 if((Message $fixtureWindow 0x8004) -ne 1){throw 'Fixture could not take the chord'}
 $script:ownerProcess=Start-Process -FilePath $binary -PassThru -WindowStyle Hidden;$script:ownerCreated=Track $ownerProcess
 $script:guardian=$null;$script:guardianCreated=0
 $log={param($pattern) @(Get-Content -LiteralPath $diag -Tail 200 -ErrorAction SilentlyContinue | Where-Object {$_ -match $pattern}).Count -gt 0}
 if(!(Wait-Until {& $log "watchdog_started target_pid=$($ownerProcess.Id)$"} 20)){throw 'New guardian did not start'}
 $held=[Diagnostics.Stopwatch]::StartNew();$early=$false
 while($held.ElapsedMilliseconds -lt 5000){
  if(@([P0Guest]::OwnedWindows([uint32]$ownerProcess.Id)|Where-Object visible).Count -or !(Shell-Restored)){$early=$true}
  Start-Sleep -Milliseconds 100
 }
 Record 'hidden-while-chord-held' $(if($early){'FAIL'}else{'PASS'}) "heldMs=$($held.ElapsedMilliseconds); no visible owned window and unchanged shell expected"
 [void](Message $fixtureWindow 0x8002)
 $after=[Diagnostics.Stopwatch]::StartNew()
 $dock=Wait-Until {$null -ne [P0Guest]::DockWindow([uint32]$ownerProcess.Id)} 20;$dockMs=$after.ElapsedMilliseconds
 $notch=Wait-Until {$null -ne [P0Guest]::NamedWindow([uint32]$ownerProcess.Id,'Bloom Next')} 5
 $taskbarHidden=Wait-Until {![P0Guest]::ShellState().visible} 8
 $ready=& $log "pid=$($ownerProcess.Id) watchdog_readiness ready=true"
 $lines=@(Get-Content -LiteralPath $diag -Tail 200 | Where-Object {$_ -match 'watchdog_(chord_wait|initialization_failed|readiness)|takeover_rollback|taskbar_handoff'} | Select-Object -Last 5)
 Record 'late-guardian-restart' $(if($ready -and $dock -and $notch -and $taskbarHidden){'PASS'}else{'FAIL'}) ([ordered]@{ready=$ready;dockVisible=$dock;dockMs=$dockMs;notchVisible=$notch;nativeTaskbarHidden=$taskbarHidden;log=$lines}|ConvertTo-Json -Compress)
 Quit-Event
 if(!(Wait-Until {$ownerProcess.HasExited} 8) -or !(Wait-Until {Shell-Restored} 12)){throw 'Late guardian scenario failed graceful exit/restoration'}
 Record 'late-guardian-graceful-exit' 'PASS' 'Exact owner exited; original shell state restored'
}
function Owner-Resources {
 $ownerProcess.Refresh()
 return [ordered]@{handles=$ownerProcess.HandleCount;threads=$ownerProcess.Threads.Count;privateMB=[math]::Round($ownerProcess.PrivateMemorySize64/1MB,1)}
}
# Mixed use: Dock and Notch hover with Launcher, Clipboard capture and Clipboard panel
# overlapping. No suspension or injected stall. A run that did not really use every
# surface is NOT EXERCISED, never a pass.
function Observe-Mixed($name,[int]$ms){
 $before=Owner-Resources
 $run=[P0Guest]::Mixed([uint32]$ownerProcess.Id,$ownerCreated,$ms,7000)
 $after=if($run.ownerExited){$null}else{Owner-Resources}
 $status=if($run.ownerExited){'OWNER EXITED'}elseif($run.blocked){'HANG'}elseif($run.panelStuck){'PANEL STUCK'}
  elseif($run.dockInteractive -lt 100 -or $run.notchInteractive -lt 100 -or $run.launcherCloses -lt 10 -or $run.clipboardCloses -lt 10 -or $run.clipboardWrites -lt 10){'NOT EXERCISED'}
  elseif($run.openMisses -or $run.focusRefusals -or $run.clipboardWriteMisses){'NO HANG WITH MISSES'}else{'NO HANG'}
 Record $name $status ([ordered]@{run=$run;resourcesBefore=$before;resourcesAfter=$after}|ConvertTo-Json -Depth 4 -Compress)
 return $status
}
function Run-MixedScenario {
 $window=Start-Bloom $true 'fixed' 'fixed' @{'bloom-launcher-enabled'='true';'bloom-launcher-shortcut'='Ctrl+Shift+Space';'bloom-clipboard-hotkey-enabled'='true';'bloom-clipboard-hotkey'='Ctrl+Shift+V';'bloom-clipboard-monitoring-enabled'='true';'bloom-clipboard-remember-monitoring'='true'}
 if(!(Wait-Until {$null -ne [P0Guest]::DockWindow([uint32]$ownerProcess.Id)} 15)){throw 'Dock window did not become visible'}
 Start-Sleep -Seconds 10
 [void](Message $fixtureWindow 0x8003)
 if(![P0Guest]::SetForegroundWindow($fixtureWindow) -or !(Wait-Until {[P0Guest]::IsWindowVisible($fixtureWindow) -and [P0Guest]::ForegroundOwner() -eq [uint32]$fixture.Id} 5)){throw 'Visible foreground fixture prerequisite failed'}
 $status=Observe-Mixed 'mixed-workload' 240000
 # Product's own event names and fixed error text only; no clipboard or window content.
 $events=@(Get-Content -LiteralPath $diag -Tail 2000 -ErrorAction SilentlyContinue | Where-Object {$_ -match "pid=$($ownerProcess.Id) (launcher_|hotkey_)"})
 $failures=@($events | Where-Object {$_ -match 'fail'} | Select-Object -Last 4 | ForEach-Object {$_.Substring(0,[math]::Min(240,$_.Length))})
 Record 'panel-diagnostics' 'OBSERVED' ([ordered]@{shown=@($events -match 'launcher_shown').Count;destroyed=@($events -match 'launcher_destroyed').Count;failed=@($events -match 'fail').Count;lastFailures=$failures}|ConvertTo-Json -Compress)
 if($status -eq 'HANG'){Confirm-Emergency 'natural-hang-containment';return}
 if($status -eq 'OWNER EXITED'){throw 'Owner exited during workload'}
 Quit-Event
 if(!(Wait-Until {$ownerProcess.HasExited} 8) -or !(Wait-Until {Shell-Restored} 12)){throw 'Mixed scenario failed graceful exit/restoration'}
 Record 'mixed-graceful-exit' 'PASS' 'Exact owner exited; original shell state restored'
}
# One pinned package, downloaded and verified before anything from it runs.
function Get-VerifiedPackage([string]$name){
 $pin=$pins[$name];if(!$pin){throw 'Unknown package'}
 $folder=Join-Path $env:RUNNER_TEMP "p0-verified-package/$name";New-Item -ItemType Directory $folder | Out-Null
 $zip=Join-Path $folder 'artifact.zip'
 # The workflow token reads this repository artifact only; never emitted or saved.
 $headers=@{Authorization=('Bearer '+$env:GH_TOKEN);Accept='application/vnd.github+json'}
 Invoke-WebRequest -Headers $headers -Uri "https://api.github.com/repos/moustafaadv-crypto/Next-iceland/actions/artifacts/$($pin.artifact)/zip" -OutFile $zip
 if((Get-FileHash $zip).Hash -ne $pin.zip){throw 'ZIP digest mismatch'}
 [IO.Compression.ZipFile]::ExtractToDirectory($zip,(Join-Path $folder 'files'))
 $manifest=Get-Content (Join-Path $folder 'files/manifest.json') -Raw | ConvertFrom-Json
 $setup=Join-Path $folder "files/Bloom Next_3.10.1-next.9-$($name)_x64-setup.exe"
 $setupEntry=@($manifest.files|Where-Object name -ceq (Split-Path $setup -Leaf))
 if($setupEntry.Count -ne 1 -or !$setupEntry[0].sha256 -or (Get-FileHash $setup).Hash -ne $setupEntry[0].sha256 -or $manifest.sourceCommit -ne $pin.commit -or $manifest.version -ne "3.10.1-next.9-$name" -or $manifest.identifier -ne 'com.bloomcustom.next' -or !$manifest.sourceClean){throw 'Installer provenance mismatch'}
 Record 'artifact-provenance' 'PASS' "$name exact artifact, ZIP digest, installer digest and manifest commit/version verified"
 return @{name=$name;setup=$setup;payload=$manifest.executableSHA256}
}
function Install-Package($package){
 $install=Start-Process -FilePath $package.setup -ArgumentList '/S' -PassThru -WindowStyle Hidden;[void](Track $install)
 if(!$install.WaitForExit(45000) -or $install.ExitCode -ne 0){throw "Guest installer $($package.name) failed or timed out"}
 if((Get-FileHash $binary).Hash -ne $package.payload){throw "Installed payload differs from audited payload $($package.name)"}
}
# Start with Windows across updates. Registry and settings of this disposable guest only.
# Startup itself (a real sign-in) is not exercised: only the entry Windows would read.
$runKey='HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$approvedKey='HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run'
function Entry($key){if(!(Test-Path $key)){return $null};return (Get-Item $key).GetValue('Bloom Next',$null)}
function Set-Entry($key,$value,$type){if(!(Test-Path $key)){New-Item $key -Force | Out-Null};New-ItemProperty $key -Name 'Bloom Next' -Value $value -PropertyType $type -Force | Out-Null}
function Saved-Settings {return (Get-Content -LiteralPath (Join-Path $data 'settings.json') -Raw -Encoding utf8 | ConvertFrom-Json)}
function Startup-State {
 $approved=Entry $approvedKey
 return [ordered]@{run=(Entry $runKey);choice=(Saved-Settings).'bloom-autostart';approved=$(if($approved){[BitConverter]::ToString($approved)}else{$null})}
}
function Check($name,[bool]$ok,$detail){Record $name $(if($ok){'PASS'}else{'FAIL'}) ($detail|ConvertTo-Json -Depth 5 -Compress)}
# Returns what Bloom itself logged about the entry. Nothing is logged when it leaves the
# entry alone, so a quiet start counts only after the services that run the check are up.
function Start-Session([bool]$keep=$true){
 $window=Start-Bloom $true 'fixed' 'fixed' @{} $keep
 if(!(Wait-Until {$null -ne [P0Guest]::DockWindow([uint32]$ownerProcess.Id)} 20)){throw 'Dock window did not become visible'}
 if(!(Wait-Until {![P0Guest]::ShellState().visible} 10)){Record 'taskbar-hidden-while-running' 'FAIL' 'Native taskbar still visible beside the Dock'}else{$script:taskbarHides++}
 if(!(Wait-Until {@(Get-Content -LiteralPath $diag -Tail 400 | Where-Object {$_ -match "pid=$($ownerProcess.Id) services_ready"}).Count -gt 0} 15)){throw 'Services did not report ready'}
 Start-Sleep -Seconds 10
 return @(Get-Content -LiteralPath $diag -Tail 400 | Where-Object {$_ -match "pid=$($ownerProcess.Id) autostart "} | ForEach-Object {$_ -replace '^.* autostart ',''})
}
function Stop-Session {
 Quit-Event
 if(!(Wait-Until {$ownerProcess.HasExited} 8) -or !(Wait-Until {(Shell-Restored) -and !(Test-Path -LiteralPath $marker)} 12)){throw 'Session failed graceful exit/restoration'}
 Confirm-PriorSessionEnded
}
# What the upgrade page runs before it copies the new version.
function Uninstall-AsUpgrade {
 $folder=Split-Path $binary
 $p=Start-Process -FilePath (Join-Path $folder 'uninstall.exe') -ArgumentList "/S _?=$folder" -PassThru -WindowStyle Hidden;[void](Track $p)
 if(!$p.WaitForExit(45000) -or $p.ExitCode -ne 0){throw 'Old uninstaller failed or timed out'}
 if(Test-Path -LiteralPath $binary){throw 'Old uninstaller left the program in place'}
}
function Settings-Hash {return (Get-FileHash -LiteralPath (Join-Path $data 'settings.json')).Hash}
function Run-UpgradeScenario {
 $script:taskbarHides=0;$value='"'+$binary+'"'
 # 1. The old uninstaller removes the entry and nothing was chosen. On is the default since
 #    p0a.17 (owner, 2027-01-02), so the new version turns it on and saves no choice.
 [void](Start-Session $false)
 Set-Entry $runKey $value String;$before=Startup-State
 Stop-Session;Uninstall-AsUpgrade;$removed=Entry $runKey
 Check 'old-uninstaller-removes-entry' ($before.run -and $null -eq $removed) @{before=$before;after=$removed}
 Install-Package $newPackage
 $log=Start-Session;$state=Startup-State
 Check 'on-by-default-without-choice' ($state.run -and $state.run.Trim().Trim('"') -eq $binary -and $null -eq $state.choice) @{state=$state;log=$log}
 Stop-Session
 # 2. An entry that is there when the new version starts becomes the saved choice.
 Set-Entry $runKey $value String
 $log=Start-Session;$state=Startup-State
 Check 'existing-entry-remembered' ($state.run -ceq $value -and $state.choice -ceq 'true') @{state=$state;log=$log}
 Stop-Session
 # 3. The next update removes the entry again; the settings stay and the entry comes back.
 $kept=Settings-Hash;Uninstall-AsUpgrade;$removed=Entry $runKey;Install-Package $newPackage
 Check 'settings-kept-by-update' ($null -eq $removed -and (Settings-Hash) -eq $kept) @{entryAfterUninstall=$removed;choice=(Saved-Settings).'bloom-autostart'}
 $log=Start-Session;$state=Startup-State
 Check 'entry-restored-after-update' ($state.run -and $state.run.Trim().Trim('"') -eq $binary) @{state=$state;log=$log}
 Stop-Session
 # 4. Disabled in Task Manager, then updated: stays disabled.
 $disabled=[byte[]](3,0,0,0)+[BitConverter]::GetBytes([datetime]::UtcNow.ToFileTimeUtc())
 Set-Entry $approvedKey ([byte[]]$disabled) Binary
 Uninstall-AsUpgrade;$removed=Startup-State;Install-Package $newPackage
 $log=Start-Session;$state=Startup-State
 Check 'task-manager-disable-respected' ($null -eq $removed.run -and $null -eq $state.run -and $state.approved -eq [BitConverter]::ToString($disabled) -and !$log.Count) @{afterUninstall=$removed;state=$state;log=$log}
 Stop-Session
 # 5. A saved off stays off; the same start with a saved on is the control for 4 and 5.
 Remove-ItemProperty $approvedKey -Name 'Bloom Next'
 foreach($choice in 'false','true'){
  $settings=Saved-Settings;$settings | Add-Member -NotePropertyName 'bloom-autostart' -NotePropertyValue $choice -Force
  [IO.File]::WriteAllText((Join-Path $data 'settings.json'),($settings|ConvertTo-Json -Depth 20))
  $log=Start-Session;$state=Startup-State
  if($choice -ceq 'false'){Check 'saved-off-stays-off' ($null -eq $state.run -and $state.choice -ceq 'false' -and !$log.Count) @{state=$state;log=$log}}
  else{Check 'saved-on-control' ($state.run -and $state.choice -ceq 'true') @{state=$state;log=$log}}
  Stop-Session
 }
 Check 'taskbar-restored-at-end' ($taskbarHides -eq 7 -and (Shell-Restored) -and [P0Guest]::ShellState().visible) @{sessions=7;hiddenWhileRunning=$taskbarHides;shell=[P0Guest]::ShellState()}
}
# Reviewed packages only; every value is pinned from its successful hosted build.
$pins=@{
 'p0a.2'=@{artifact=17943526204;zip='5B4FCD3F647CF617EF0637EAE9EA004C429F64D8EC459F04DC8A6BE84053B5F0';commit='ee8312dddef5027d11a821c26756088c059d441f'}
 'p0a.3'=@{artifact=17945697396;zip='C6E092551B20C2A06587F5B5B0362474A6A58641955D2BA997DFE46C6C26DF17';commit='f9301fb5efd69a27d5cf6ae3ce886337ec6dac93'}
 'p0a.4'=@{artifact=18084435510;zip='824FCE06FC95176F850AB8BF23040ACD6D8B72A0909306BA2DAFCD2C4B9D4E18';commit='4caf89f3bfa019456a7df2dacd85aa5935a7e50a'}
 'p0a.5'=@{artifact=18104559057;zip='F64257A87C3B3ACF0950130E3831AE9CD198341DF3892648B7F7069C17FE1C1C';commit='058005e790d710f1a1c036122b8899a78efe200c'}
 'p0a.7'=@{artifact=18108269023;zip='E540C3783763E6CDB22793BFD5480785C404F8A1CDB3821ADB3870D840C95A85';commit='2d43d8c4a148a931f23f270d74df5a5623f80b81'}
 'p0a.8'=@{artifact=18110084851;zip='AAF26D3822F0776AD3544E426FBE98C3A02911530F1BCFF04921732790BA212B';commit='fb5b09f60d830e70d7217d263a00b84b11c985e4'}
 'p0a.9'=@{artifact=18117980751;zip='392EDC0455E4E776366E87BB1C4A72CD2E0636A1A1257FF04761F3DCAA42D95A';commit='50cca68857fa93748424fa490aea9cafe3413ff6'}
 'p0a.10'=@{artifact=18148325599;zip='2DEA642F54578925DF3B0B0294226871BC7E8788B219FC1642A44AACAF31C532';commit='2fb5b84d7694cb92a198e92a252836c5f6ebd5c5'}
 'p0a.11'=@{artifact=18149764978;zip='464F255C31A3A98A0AD09AE945EC31814D1A9592D014CB92406C0F70C3A883A2';commit='34312c668fcdd9ef654b47f856d9b6bff2623b41'}
 'p0a.12'=@{artifact=18161267496;zip='F249FF32CC0E4A24395397589F1969C4BBB5FBEF156757856DF57C49D88FEFD2';commit='e847d273b114bc36c9d969c5e2d9c8b18be25b12'}
 'p0a.13'=@{artifact=18414878974;zip='F8EF23D7E9FE86447AFE27876709014C6D450C5A41E40725FE5BDE7EFC6B9BDA';commit='6f1d505177eb9cd10a9900e5e4a86e1a81e35da8'}
 'p0a.14'=@{artifact=18416975918;zip='9CBED8E15729B11D147EA59DA64F5A591B39C22E7457A90BEF6272B7C773A4E2';commit='ac2383917f70b3f3fcf2b1bd90fc8b63ba282890'}
 'p0a.15'=@{artifact=18420430616;zip='47936EF496EB519A8BFF911A69EEAB71F334EB243C05F429E0C93C8AD552E32B';commit='92dc4f40ee548ad54a4bac895c3e5cdb457e6343'}
 'p0a.16'=@{artifact=18438790407;zip='08756EB0D0402B77666F4C85F958B0357295645087E48E1364866FBCF79CD701';commit='4f6d61404a2fecebb97aeeecb796548af472d600'}
 'p0a.17'=@{artifact=18486644129;zip='FC0D3F8511A7415AD97849056D88FBD34D9119B180AEB5A5B62A8AA6F3151E95';commit='5354168e3aa2ec76f3bbfe6c9166dad669b7fae1'}
}
$target=$pins[[string]$env:P0_PACKAGE]
$upgradeFrom='p0a.16'
try {
 if(!$target){throw 'Unknown package'}
 if($env:P0_SCENARIO -cnotin @('hover','emergency','long-hang','mixed','peek','notch','late-chord','upgrade')){throw 'Unknown scenario'}
 $newPackage=Get-VerifiedPackage $env:P0_PACKAGE
 $firstPackage=if($env:P0_SCENARIO -ceq 'upgrade'){Get-VerifiedPackage $upgradeFrom}else{$newPackage}
 $binary=[IO.Path]::GetFullPath((Join-Path $env:LOCALAPPDATA 'Bloom Next/bloom-next.exe'))
 Install-Package $firstPackage
 $data=Join-Path $env:APPDATA 'com.bloomcustom.next';New-Item -ItemType Directory $data -Force | Out-Null
 $marker=Join-Path $data 'taskbar_hidden.flag';$diag=Join-Path $env:LOCALAPPDATA 'com.bloomcustom.next/diagnostics.log'
 # First prove chord routing and bounded suspension/resumption on a test-owned fixture.
 $class='P0OwnedFixture-'+$env:GITHUB_RUN_ID
 $ready=Join-Path $env:RUNNER_TEMP 'p0-fixture-ready.json'
 $fixtureOut=Join-Path $env:RUNNER_TEMP 'p0-fixture.stdout'
 $fixtureErr=Join-Path $env:RUNNER_TEMP 'p0-fixture.stderr'
 $workerArgs=@('-NoProfile','-File',"$PSScriptRoot/p0-guest-worker.ps1",'-Mode','fixture','-Class',$class,'-Ready',$ready)
 $quoted=($workerArgs | ForEach-Object {'"'+([string]$_).Replace('"','\"')+'"'}) -join ' '

 $fixture=Start-Process -FilePath (Get-Command pwsh).Source -ArgumentList $quoted -RedirectStandardOutput $fixtureOut -RedirectStandardError $fixtureErr -PassThru -WindowStyle Hidden
 $fixtureCreated=Track $fixture
 if(!(Wait-Until {if($fixture.HasExited){throw ('Fixture exited: '+$fixture.ExitCode)};return Test-Path -LiteralPath $ready} 12)){throw 'Fixture ready handshake absent within original 12s deadline'}
 $proof=Get-Content -LiteralPath $ready -Raw | ConvertFrom-Json
 if($proof.pid -ne $fixture.Id -or $proof.created -ne $fixtureCreated -or [P0Guest]::Identity($fixture.Id) -ne $fixtureCreated -or $proof.session -ne $session -or $proof.station -cne 'WinSta0' -or $proof.desktop -cne 'Default' -or $proof.class -cne $class -or $proof.stage -cne 'hotkey-registered' -or ![P0Guest]::FixtureMatches($proof.hwnd,[uint32]$fixture.Id,$proof.tid,$class)){throw 'Fixture ready identity/session/window validation failed'}
 $fixtureWindow=[IntPtr]::new([long]$proof.hwnd)
 Record 'fixture-ready-handshake' 'PASS' ($proof|ConvertTo-Json -Compress)
 if(![P0Guest]::SetForegroundWindow($fixtureWindow)){throw 'Fixture cannot own input'}
 Chord;Start-Sleep -Milliseconds 200
 if((Message $fixtureWindow 0x8001) -ne 1){throw 'Real WM_HOTKEY delivery prerequisite failed'}
 Record 'fixture-system-hotkey-delivery' 'PASS' 'One system chord delivered one WM_HOTKEY to test-owned registration'
 [uint32]$fp=0;$ft=[P0Guest]::GetWindowThreadProcessId($fixtureWindow,[ref]$fp)
 $controller=Controller $fixture $fixtureCreated $ft $fixtureWindow.ToInt64() 3000
 $blocked=Wait-Until {![P0Guest]::Ping($fixtureWindow.ToInt64(),[uint32]$fixture.Id)} 6
 if(!$controller.WaitForExit(6000) -or $controller.ExitCode -ne 0 -or !$blocked -or ![P0Guest]::Ping($fixtureWindow.ToInt64(),[uint32]$fixture.Id)){throw 'Fixture suspend/resume prerequisite failed'}
 Record 'fixture-independent-suspend-resume' 'PASS' 'Blocked heartbeat observed; independent controller resumed its exact suspension'
 if($env:P0_SCENARIO -ceq 'hover'){[void](Message $fixtureWindow 0x8002);Run-HoverScenario}
 elseif($env:P0_SCENARIO -ceq 'long-hang'){[void](Message $fixtureWindow 0x8002);Run-LongHangScenario}
 elseif($env:P0_SCENARIO -ceq 'notch'){[void](Message $fixtureWindow 0x8002);Run-NotchScenario}
 elseif($env:P0_SCENARIO -ceq 'peek'){[void](Message $fixtureWindow 0x8002);Run-PeekScenario}
 elseif($env:P0_SCENARIO -ceq 'late-chord'){[void](Message $fixtureWindow 0x8002);Run-LateChordScenario}
 elseif($env:P0_SCENARIO -ceq 'upgrade'){[void](Message $fixtureWindow 0x8002);Run-UpgradeScenario}
 elseif($env:P0_SCENARIO -ceq 'mixed'){[void](Message $fixtureWindow 0x8002);Run-MixedScenario}
 else {
 # Collision: fixture still owns the emergency chord. Bloom must remain hidden.
 $settings=@{'bloom-auto-update'='false';'bloom-weather-enabled'='false';'bloom-clipboard-monitoring-enabled'='false';'bloom-clipboard-remember-monitoring'='false';'bloom-dock-enabled'='true'}
 $settings | ConvertTo-Json | Set-Content (Join-Path $data 'settings.json')
 $ownerProcess=Start-Process $binary -PassThru -WindowStyle Hidden;$ownerCreated=Track $ownerProcess
 $collisionVisible=$false;$collisionReady=$false
 for($i=0;$i -lt 35;$i++){
   if(@([P0Guest]::OwnedWindows([uint32]$ownerProcess.Id)|Where-Object visible).Count){$collisionVisible=$true}
   if(Test-Path $diag){if(@(Get-Content $diag -Tail 80|Where-Object {$_ -match "pid=$($ownerProcess.Id) watchdog_readiness ready=true"}).Count){$collisionReady=$true}}
   Start-Sleep -Milliseconds 150
 }
 if($collisionVisible -or $collisionReady -or !(Shell-Restored)){throw 'Shortcut collision failed closed visibility/shell check'}
 Record 'startup-shortcut-collision' 'PASS' 'No observed owned reveal/readiness or shell change while chord held'
 [void][P0Guest]::Cleanup($ownerProcess.Id,$ownerCreated);[void]$ownerProcess.WaitForExit(5000)
 # No takeover occurred. Keep any valid original marker; explicit recovery must verify it.
 if(Test-Path $marker){$recovery=Start-Process $binary -ArgumentList '--recover-desktop' -PassThru -WindowStyle Hidden;[void](Track $recovery);if(!$recovery.WaitForExit(10000) -or $recovery.ExitCode -ne 0){throw 'Collision cleanup recovery refused'}}
 [void](Message $fixtureWindow 0x8002)
 $window=Start-Bloom $true
 if(![P0Guest]::Ping($window.hwnd,[uint32]$ownerProcess.Id)){throw 'Normal-quit UI heartbeat already blocked; path stopped'}
 Quit-Event
 if(!(Wait-Until {$ownerProcess.HasExited} 8) -or !(Wait-Until {Shell-Restored} 12)){throw 'Normal quit failed exit/restoration'}
 Record 'normal-quit' 'PASS' 'Named graceful-quit event (not tray UI) exited exact owner and restored original shell'
 # Fixed Notch reserves work area, so production re-arms the journal with Dock off.
 $window=Start-Bloom $false 'fixed'
 $clearedEarly=Wait-Until {!(Test-Path -LiteralPath $marker)} 10
 Record 'dock-disabled-fixed-notch-journal' 'OBSERVED' "absenceSampled=$clearedEarly presentBeforeInput=$(Test-Path -LiteralPath $marker)"
 Confirm-Emergency 'dock-disabled-fixed-notch-authority'
 # Smart Notch reserves nothing: authority must outlive the cleared journal.
 $window=Start-Bloom $false 'smart'
 if(Wait-Until {!(Test-Path -LiteralPath $marker)} 10){Confirm-Emergency 'dock-disabled-authority'}
 else {
  Record 'dock-disabled-authority' 'BLOCKED' 'Routine restoration did not clear marker; no emergency input attempted'
  Quit-Event
  if(!(Wait-Until {$ownerProcess.HasExited} 8) -or !(Wait-Until {Shell-Restored} 12)){throw 'Blocked authority case failed graceful exit/restoration'}
 }
 $window=Start-Bloom $true
 if(![P0Guest]::Ping($window.hwnd,[uint32]$ownerProcess.Id)){throw 'Intentional hang prerequisite: UI already blocked; no suspension attempted'}
 $controller=Controller $ownerProcess $ownerCreated $window.tid $window.hwnd 10000
 if(!(Wait-Until {![P0Guest]::Ping($window.hwnd,[uint32]$ownerProcess.Id)} 6)){throw "Owned UI suspension was not observed"}
 Start-Sleep -Milliseconds 6000
 if([P0Guest]::Ping($window.hwnd,[uint32]$ownerProcess.Id) -or ![P0Guest]::IsHungAppWindow([IntPtr]::new($window.hwnd))){throw 'Actual owned UI hang not established'}
 Record 'actual-owned-ui-hang' 'PASS' "Blocked WM_NULL and Windows hang flag on owner=$($ownerProcess.Id) tid=$($window.tid)"
 Confirm-Emergency 'hung-owner-containment'
 [void]$controller.WaitForExit(5000)
 Record 'graceful-cleanup-stall-authority' 'NOT RUN' 'No separate cleanup-stall injection; no production source changes'
 }
} catch {
 Record 'harness-stop' 'BLOCKED' $_.Exception.Message
} finally {
 # Independent suspension controllers get time to execute their finally before cleanup.
 if($controller -and !$controller.HasExited){[void]$controller.WaitForExit(12000)}
 foreach($entry in $owned){if([P0Guest]::Identity($entry.pid) -eq $entry.created){[void][P0Guest]::Cleanup($entry.pid,$entry.created)}}
 Start-Sleep -Seconds 3
 if($fixture){
   $childLog=[ordered]@{pid=$fixture.Id;exited=$fixture.HasExited;exitCode=$(if($fixture.HasExited){$fixture.ExitCode}else{$null})}
   foreach($item in @(@('stdout',$fixtureOut),@('stderr',$fixtureErr))){
     if($item[1] -and (Test-Path -LiteralPath $item[1])){$reader=[IO.StreamReader]::new($item[1]);try{$buffer=[char[]]::new(4096);$n=$reader.Read($buffer,0,4096);$childLog[$item[0]]=[string]::new($buffer,0,$n)}finally{$reader.Dispose()}}
   }
   Record 'fixture-child-diagnostics' 'OBSERVED' ($childLog|ConvertTo-Json -Compress)
 }
 $final=[P0Guest]::ShellState()
 $survivors=@($baseProcesses|Where-Object {$_.ProcessName -in @('explorer','Runner.Worker','Runner.Listener','pwsh')}|ForEach-Object {$p=Get-Process -Id $_.Id -ErrorAction SilentlyContinue;[pscustomobject]@{pid=$_.Id;name=$_.ProcessName;sameIdentity=($p -and $p.StartTime -eq $_.StartTime)}})
 $expected=if($env:P0_SCENARIO -ceq 'hover'){@('dock-idle-control','dock-hover-workload','natural-hang-containment')}elseif($env:P0_SCENARIO -ceq 'long-hang'){@('long-ui-hang','long-hang-containment','suspension-outlasted-input')}elseif($env:P0_SCENARIO -ceq 'notch'){@('notch-workload','notch-graceful-exit','natural-hang-containment')}elseif($env:P0_SCENARIO -ceq 'peek'){@('peek-workload','peek-graceful-exit','natural-hang-containment')}elseif($env:P0_SCENARIO -ceq 'late-chord'){@('hidden-while-chord-held','late-guardian-restart','late-guardian-graceful-exit')}elseif($env:P0_SCENARIO -ceq 'upgrade'){@('old-uninstaller-removes-entry','on-by-default-without-choice','existing-entry-remembered','settings-kept-by-update','entry-restored-after-update','task-manager-disable-respected','saved-off-stays-off','saved-on-control','taskbar-restored-at-end')}elseif($env:P0_SCENARIO -ceq 'mixed'){@('mixed-workload','mixed-graceful-exit','natural-hang-containment')}else{@('fixture-system-hotkey-delivery','fixture-independent-suspend-resume','startup-shortcut-collision','normal-quit','dock-disabled-fixed-notch-authority','dock-disabled-authority','actual-owned-ui-hang','hung-owner-containment','graceful-cleanup-stall-authority')}
 foreach($name in $expected) {
   if(!@($cases | Where-Object {$_.case -eq $name}).Count){Record $name 'NOT RUN' 'Not reached on this path; no retry'}
 }
 $report=[ordered]@{scenario=$env:P0_SCENARIO;package=$env:P0_PACKAGE;upgradeFrom=$(if($env:P0_SCENARIO -ceq 'upgrade'){$upgradeFrom}else{$null});artifactId=$target.artifact;sourceCommit=$target.commit;elapsedSeconds=[math]::Round($clock.Elapsed.TotalSeconds,2);cases=$cases;originalShell=$shellBefore;finalShell=$final;shellRestored=(($final|ConvertTo-Json -Depth 4 -Compress) -eq $shellKey);infrastructureProcesses=$survivors;limitations='Windows Server 2022; one 1024x768 virtual display; synthetic chord input; no client/multi-monitor parity; no stability/root-cause acceptance; no real sign-in, so Windows starting Bloom from its entry is unverified; immediate relaunch during prior process teardown exits as a duplicate instance (run 51611692458) and is not exercised here'}
 $json=$report|ConvertTo-Json -Depth 8;Write-Output $json
 # Only ten notices per step are shown, so every case also goes into one warning.
 Write-Host "::warning title=all-cases::$(($cases|ForEach-Object {"$($_.case)=$($_.status)"}) -join '; '); shellRestored=$($report.shellRestored); stopped: $(($cases|Where-Object {$_.case -eq 'harness-stop'}|ForEach-Object {$_.detail}) -join ' | ')"
 $resultDir=Join-Path $env:GITHUB_WORKSPACE 'p0-runtime-result';New-Item -ItemType Directory $resultDir -Force | Out-Null
 $json|Set-Content -LiteralPath (Join-Path $resultDir 'result.json') -Encoding utf8
 @('## P0 isolated runtime smoke','```json',$json,'```')|Add-Content $env:GITHUB_STEP_SUMMARY
}
