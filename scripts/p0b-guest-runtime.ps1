# Single controlled guest attempt; all execution gated by successful hosted validation/package.
$ErrorActionPreference='Stop'
$cases=[Collections.Generic.List[object]]::new();$owned=[Collections.Generic.List[object]]::new();$clock=[Diagnostics.Stopwatch]::StartNew()
$ownerProcess=$null;$guardian=$null;$fixture=$null;$controller=$null;$checkpoint=$false
$env:BLOOM_P0B_DIAGNOSTICS='1'
function Record($case,$status,$detail){$cases.Add([ordered]@{case=$case;status=$status;detail=$detail});Write-Host "$case : $status : $detail"}
function Track($p){$c=[P0Guest]::Identity($p.Id);if(!$c){throw 'Owned process identity missing'};$owned.Add([pscustomobject]@{pid=$p.Id;created=$c});return $c}
function Wait-Until([scriptblock]$test,[int]$seconds=15){$end=[datetime]::UtcNow.AddSeconds($seconds);do{if(& $test){return $true};Start-Sleep -Milliseconds 100}while([datetime]::UtcNow -lt $end);return $false}
function Message($h,$m){[UIntPtr]$v=[UIntPtr]::Zero;if([P0Guest]::SendMessageTimeoutW($h,$m,[IntPtr]::Zero,[IntPtr]::Zero,3,200,[ref]$v) -eq [IntPtr]::Zero){throw 'Fixture message timeout'};return $v.ToUInt64()}
function Chord {if(![P0Guest]::Chord()){throw 'Input incomplete; no retry'}}
function Shell-Restored {return (([P0Guest]::ShellState()|ConvertTo-Json -Depth 4 -Compress) -eq $shellKey)}
function Signal($kind){$e=[Threading.EventWaitHandle]::OpenExisting("Local\BloomNextP0B-$kind-$($ownerProcess.Id)-$ownerCreated");try{[void]$e.Set()}finally{$e.Dispose()}}
function Confirm-PriorSessionEnded {
 if(!$ownerProcess){return}
 if(![P0Guest]::WaitEnded($ownerProcess.Id,$ownerCreated,10000)){throw 'Prior owner process did not end within 10s'}
 if($guardian -and ![P0Guest]::WaitEnded($guardian.Id,$guardianCreated,10000)){throw 'Prior guardian process did not end within 10s'}
 Record 'prior-session-ended' 'PASS' "owner=$($ownerProcess.Id) guardian=$(if($guardian){$guardian.Id}else{'none'}); process objects signalled or gone"
}
function Start-Bloom([bool]$dock,[ValidateSet('fixed','smart')][string]$notch='fixed'){
 if($ownerProcess -and !$ownerProcess.HasExited){throw 'Prior owner is still alive'}
 Confirm-PriorSessionEnded
 if(Test-Path -LiteralPath $marker){throw 'Prior recovery marker remains; no reset/retry'}
 $env:BLOOM_P0B_CLEANUP_CHECKPOINT=if($script:checkpoint){'1'}else{'0'}
 $settings=@{'bloom-auto-update'='false';'bloom-weather-enabled'='false';'bloom-dock-enabled'=($dock.ToString().ToLowerInvariant());'bloom-dock-mode'='fixed';'bloom-notch-mode'=$notch;'bloom-notch-displays'='primary';'bloom-dock-displays'='primary';'bloom-overlay-displays'='primary';'bloom-clipboard-monitoring-enabled'='false';'bloom-clipboard-remember-monitoring'='false';'bloom-clipboard-image-capture'='false';'bloom-launcher-usage-recording'='false'}
 $settings | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $data 'settings.json') -Encoding utf8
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
 if(!$guardian -or $guardian.HasExited -or [P0Guest]::Identity($guardian.Id) -ne $guardianCreated -or [P0Guest]::Identity($ownerProcess.Id) -ne $ownerCreated){throw 'Exact owner/guardian prerequisite failed; no input'}
 if(![P0Guest]::SetForegroundWindow($fixtureWindow)){throw 'Owned fixture foreground prerequisite failed'}
 Chord;Start-Sleep -Milliseconds 400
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

try {
 if(!$desktopCandidate -or !$hotkey -or !@($runtime|Where-Object fileFound).Count -or $result.monitorCount -ne 1 -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or $env:GITHUB_REF -cne 'refs/heads/investigation/p0b-bounded-diagnostics'){throw 'Guest prerequisite blocked'}
 Add-Type -Path (Join-Path $PSScriptRoot 'p0b-guest-native.cs')
 $shellBefore=[P0Guest]::ShellState();$shellKey=$shellBefore|ConvertTo-Json -Depth 4 -Compress
 $baseProcesses=@(Get-Process -Name explorer,Runner.Worker,Runner.Listener,pwsh -ErrorAction SilentlyContinue | Select-Object Id,ProcessName,StartTime)
 $package=Join-Path $env:GITHUB_WORKSPACE 'logs/windows-ci/installer/package'
 $manifest=Get-Content (Join-Path $package 'manifest.json') -Raw|ConvertFrom-Json
 $setup=Join-Path $package 'Bloom Next_3.10.1-next.9-p0b.1_x64-setup.exe'
 if($manifest.sourceCommit -cne $env:GITHUB_SHA -or $manifest.version -cne '3.10.1-next.9-p0b.1' -or $manifest.identifier -cne 'com.bloomcustom.next' -or !$manifest.sourceClean){throw 'Exact provenance refused'}
 # Manifest's setup digest is validated by existing package gate; verify again against its actual named field below.
 $setupHash=(Get-FileHash -LiteralPath $setup).Hash
 $manifestHash=@($manifest.files|Where-Object name -ceq 'Bloom Next_3.10.1-next.9-p0b.1_x64-setup.exe')[0].sha256
 if(!$manifestHash -or $setupHash -ine $manifestHash){throw 'Setup digest mismatch'}
 Record 'provenance' 'PASS' "commit=$env:GITHUB_SHA version=$($manifest.version) setupSHA256=$setupHash payloadSHA256=$($manifest.executableSHA256)"
 $install=Start-Process -FilePath $setup -ArgumentList '/S' -PassThru -WindowStyle Hidden;[void](Track $install)
 if(!$install.WaitForExit(45000) -or $install.ExitCode -ne 0){throw 'Guest install failed'}
 $binary=Join-Path $env:LOCALAPPDATA 'Bloom Next/bloom-next.exe'
 if((Get-FileHash $binary).Hash -ine $manifest.executableSHA256){throw 'Installed payload mismatch'}
 $data=Join-Path $env:APPDATA 'com.bloomcustom.next';New-Item -ItemType Directory -Path $data -Force|Out-Null
 $marker=Join-Path $data 'taskbar_hidden.flag';$diag=Join-Path $env:LOCALAPPDATA 'com.bloomcustom.next/diagnostics.log'
 # Reuse proven fixture only for input delivery/foreground prerequisite; no hang injection.
 $class='P0BOwnedFixture-'+$env:GITHUB_RUN_ID;$ready=Join-Path $env:RUNNER_TEMP 'p0b-fixture-ready.json'
 $args=@('-NoProfile','-File',"$PSScriptRoot/p0b-guest-worker.ps1",'-Mode','fixture','-Class',$class,'-Ready',$ready)
 $quoted=($args|ForEach-Object {'"'+[string]$_+'"'}) -join ' '
 $fixture=Start-Process -FilePath (Get-Command pwsh).Source -ArgumentList $quoted -PassThru -WindowStyle Hidden;$fixtureCreated=Track $fixture
 if(!(Wait-Until {if($fixture.HasExited){throw 'Fixture exited'};Test-Path -LiteralPath $ready} 12)){throw 'Fixture handshake absent'}
 $proof=Get-Content $ready -Raw|ConvertFrom-Json
 if($proof.pid -ne $fixture.Id -or $proof.created -ne $fixtureCreated -or $proof.session -ne $session -or $proof.station -cne 'WinSta0' -or $proof.desktop -cne 'Default' -or ![P0Guest]::FixtureMatches($proof.hwnd,$fixture.Id,$proof.tid,$class)){throw 'Fixture identity failed'}
 $fixtureWindow=[IntPtr]::new([long]$proof.hwnd)
 if(![P0Guest]::SetForegroundWindow($fixtureWindow)){throw 'Fixture foreground unavailable'}
 Chord;Start-Sleep -Milliseconds 200
 if((Message $fixtureWindow 0x8001) -ne 1){throw 'Fixture chord not delivered'}
 [void](Message $fixtureWindow 0x8002)
 Record 'fixture-input-delivery' 'PASS' 'Exact fixture received one chord and released registration'
 # Natural observation once. No suspension, stall injection or settings changes during observation.
 $window=Start-Bloom $true
 Signal 'observe';if(!(Wait-Until {[P0Guest]::DiagnosticField($ownerProcess.Id,$ownerCreated,24) -ne 0} 1)){throw 'Observation channel not armed'};$observation=[Diagnostics.Stopwatch]::StartNew();$hung=$null;$hovered=$false
 while($observation.ElapsedMilliseconds -lt 30000){
  if($ownerProcess.HasExited){throw 'Owner exited during natural observation'}
  $windows=@([P0Guest]::OwnedWindows([uint32]$ownerProcess.Id))
  $hung=@($windows|Where-Object {$_.hung -and ![P0Guest]::Ping($_.hwnd,[uint32]$ownerProcess.Id)})|Select-Object -First 1
  if($hung){Record 'natural-observation' 'HANG' "verified owner=$($ownerProcess.Id) tid=$($hung.tid) elapsedMs=$($observation.ElapsedMilliseconds)";break}
  if(!$hovered -and $observation.ElapsedMilliseconds -ge 15000){
   if(@($windows|Where-Object {![P0Guest]::Ping($_.hwnd,[uint32]$ownerProcess.Id)}).Count){throw 'Not responsive before hover; no input'}
   $dockHwnd=[P0Guest]::DockWindow([uint32]$ownerProcess.Id,$ownerCreated)
   if(!$dockHwnd -or ![P0Guest]::HoverPass($dockHwnd,[uint32]$ownerProcess.Id)){throw 'One Dock hover pass unavailable/incomplete'}
   $hovered=$true;Record 'one-dock-hover-pass' 'OBSERVED' 'One bounded pass across owned Dock host; no screenshot or card content inspected'
  }
  Start-Sleep -Milliseconds 150
 }
 if($hung){Confirm-Emergency 'natural-hang-containment'}
 else {Record 'natural-observation' 'INCONCLUSIVE' 'No verified hang during <=30s single-screen workload; no stability claim';Start-Sleep -Milliseconds 800;Quit-Event;if(!(Wait-Until {$ownerProcess.HasExited} 8)){throw 'Natural owner failed graceful exit'}}
 if(!(Wait-Until {Shell-Restored} 12)){throw 'Natural shell restoration failed'}
 Confirm-PriorSessionEnded
 # Checkpoint case uses a separate owner/session and independent release controller.
 $script:checkpoint=$true;$window=Start-Bloom $true
 $releaseReady=Join-Path $env:RUNNER_TEMP 'p0b-release-ready.json'
 $args=@('-NoProfile','-File',"$PSScriptRoot/p0b-guest-worker.ps1",'-Mode','release','-Owner',$ownerProcess.Id,'-Created',$ownerCreated,'-Ready',$releaseReady)
 $quoted=($args|ForEach-Object {'"'+[string]$_+'"'}) -join ' '
 $controller=Start-Process -FilePath (Get-Command pwsh).Source -ArgumentList $quoted -PassThru -WindowStyle Hidden;$controllerCreated=Track $controller
 if(!(Wait-Until {if($controller.HasExited){throw 'Independent release controller failed'};Test-Path -LiteralPath $releaseReady} 5)){throw 'Release controller not armed'}
 $releaseProof=Get-Content $releaseReady -Raw|ConvertFrom-Json
 if($releaseProof.pid -ne $controller.Id -or $releaseProof.created -ne $controllerCreated -or $releaseProof.owner -ne $ownerProcess.Id -or $releaseProof.ownerCreated -ne $ownerCreated){throw 'Release handshake identity failed'}
 Signal 'request'
 $reached=[Threading.EventWaitHandle]::OpenExisting("Local\BloomNextP0B-reached-$($ownerProcess.Id)-$ownerCreated")
 try{if(!$reached.WaitOne(3000)){throw 'Cleanup checkpoint not reached'}}finally{$reached.Dispose()}
 if($ownerProcess.HasExited -or $guardian.HasExited -or $controller.HasExited -or [P0Guest]::Identity($ownerProcess.Id) -ne $ownerCreated -or [P0Guest]::Identity($guardian.Id) -ne $guardianCreated -or !(Shell-Restored) -or (Test-Path -LiteralPath $marker)){throw 'Cleanup owner/guardian/restored-shell/journal prerequisites missing; no input'}
 Record 'cleanup-checkpoint-prerequisites' 'PASS' 'Exact live owner+guardian and independent release controller; restored shell; absent journal'
 Confirm-Emergency 'cleanup-stall-authority'
 Confirm-PriorSessionEnded
} catch {Record 'harness-stop' 'BLOCKED' ('exceptionType='+$_.Exception.GetType().Name+'; fixed gate message retained in workflow console only')}
finally {
 if($ownerProcess -and !$ownerProcess.HasExited -and $ownerCreated){try{Signal 'release';Quit-Event}catch{};[void]$ownerProcess.WaitForExit(18000)}
 # Guardian recovery gets its existing bounded opportunity before exact tracked cleanup.
 if($guardian -and !$guardian.HasExited){[void]$guardian.WaitForExit(12000)}
 foreach($entry in $owned){if([P0Guest]::Identity($entry.pid) -eq $entry.created){[void][P0Guest]::Cleanup($entry.pid,$entry.created)}}
 if($shellKey){$final=[P0Guest]::ShellState();$restored=(($final|ConvertTo-Json -Depth 4 -Compress) -eq $shellKey)}else{$restored=$false;$final=$null}
 $infra=@($baseProcesses|ForEach-Object {$p=Get-Process -Id $_.Id -ErrorAction SilentlyContinue;[pscustomobject]@{pid=$_.Id;name=$_.ProcessName;sameIdentity=($p -and $p.StartTime -eq $_.StartTime)}})
 foreach($name in @('natural-observation','cleanup-stall-authority')){if(!@($cases|Where-Object case -eq $name).Count){Record $name 'BLOCKED' 'Prerequisite stopped; no retry'}}
 # Only numeric allowlisted diagnostic events; never publish general diagnostics.log.
 $diagDir=Join-Path $env:LOCALAPPDATA 'com.bloomcustom.next'
 foreach($log in @('p0b-operations.log','hang-wct.log')){
  $path=Join-Path $diagDir $log
  if(Test-Path $path){$safe=@(Get-Content -LiteralPath $path -Tail 320|Where-Object {$_ -match '^\d+\.\d+ pid=\d+ (p0b|hang_wct|hang_capture|emergency_exit) [A-Za-z0-9_= .,:;\[\]-]+$'});$safe|Set-Content (Join-Path $evidenceDir $log)}
 }
 $report=[ordered]@{sourceCommit=$env:GITHUB_SHA;version='3.10.1-next.9-p0b.1';cases=$cases;elapsedSeconds=$clock.Elapsed.TotalSeconds;shellRestored=$restored;originalShell=$shellBefore;finalShell=$final;infrastructure=$infra;stack='NOT COLLECTED';operationClassification='Inspect p0b-operations.log; require snapshot_complete with zero persistence_failures; losses, window cutoff and unmatched boundaries do not prove causation';limitations='Windows Server hosted single virtual display; synthetic input; Dock host sweep does not prove a specific card activated; no client stability acceptance; WCT cleanup has no hard OS deadline'}
 $report|ConvertTo-Json -Depth 8|Set-Content (Join-Path $evidenceDir 'result.json')
}

if(!$restored -or @($infra|Where-Object {!$_.sameIdentity}).Count -or @($cases|Where-Object {$_.status -in @('FAIL','BLOCKED')}).Count){throw 'Bounded guest stopped; inspect sanitized case evidence; no retry'}
