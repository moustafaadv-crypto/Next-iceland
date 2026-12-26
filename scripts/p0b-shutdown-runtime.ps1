# Single controlled guest attempt; all execution gated by successful hosted validation/package.
$ErrorActionPreference='Stop'
$cases=[Collections.Generic.List[object]]::new();$owned=[Collections.Generic.List[object]]::new();$clock=[Diagnostics.Stopwatch]::StartNew()
$ownerProcess=$null;$guardian=$null;$fixture=$null;$controller=$null;$checkpoint=$false;$script:gate='initialization'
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
 $script:gate='session-completion'
 Confirm-PriorSessionEnded
 if(Test-Path -LiteralPath $marker){throw 'Prior recovery marker remains; no reset/retry'}
 $env:BLOOM_P0B_CLEANUP_CHECKPOINT=if($script:checkpoint){'1'}else{'0'}
 $settings=@{'bloom-auto-update'='false';'bloom-weather-enabled'='false';'bloom-dock-enabled'=($dock.ToString().ToLowerInvariant());'bloom-dock-mode'='fixed';'bloom-notch-mode'=$notch;'bloom-notch-displays'='primary';'bloom-dock-displays'='primary';'bloom-overlay-displays'='primary';'bloom-clipboard-monitoring-enabled'='false';'bloom-clipboard-remember-monitoring'='false';'bloom-clipboard-image-capture'='false';'bloom-launcher-usage-recording'='false'}
 $settings | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $data 'settings.json') -Encoding utf8
 # Product's diagnostic opt-in is pinned to its original build ref. Only the child inherits that value.
 $actualRef=$env:GITHUB_REF
 try{$env:GITHUB_REF='refs/heads/investigation/p0b-bounded-diagnostics';$script:ownerProcess=Start-Process -FilePath $binary -PassThru -WindowStyle Hidden}finally{$env:GITHUB_REF=$actualRef}
 $script:ownerCreated=Track $ownerProcess
 $script:guardian=$null;$script:guardianCreated=0;$script:visible=@();$script:orderViolation=$false
 $script:gate='owner-startup-readiness'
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
 $script:gate='emergency-foreground'
 if(![P0Guest]::SetForegroundWindow($fixtureWindow)){throw 'Owned fixture foreground prerequisite failed'}
 $script:gate='emergency-first-chord'
 Chord;Start-Sleep -Milliseconds 400
 if($ownerProcess.HasExited){Record "$name-first-press" 'FAIL' 'Owner exited after only one press';throw 'Single press terminated owner'}
 Record "$name-first-press" 'PASS' 'Owner remains alive'
 $script:gate='emergency-second-chord'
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
 $script:gate='environment'
 if(!$desktopCandidate -or !$hotkey -or !@($runtime|Where-Object fileFound).Count -or $result.monitorCount -ne 1 -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or $env:GITHUB_REF -cne 'refs/heads/investigation/p0b-shutdown-harness'){throw 'Guest prerequisite blocked'}
 $script:gate='native-helper'
 Add-Type -Path (Join-Path $PSScriptRoot 'p0b-guest-native.cs')
 $shellBefore=[P0Guest]::ShellState();$shellKey=$shellBefore|ConvertTo-Json -Depth 4 -Compress
 $baseProcesses=@(Get-Process -Name explorer,Runner.Worker,Runner.Listener,pwsh -ErrorAction SilentlyContinue | Select-Object Id,ProcessName,StartTime)
 $script:gate='artifact-download'
 $package=Join-Path $env:RUNNER_TEMP 'p0b-pinned-package'
 New-Item -ItemType Directory -Path $package | Out-Null
 $zip=Join-Path $package 'package.zip'
 $headers=@{Authorization=('Bearer '+$env:GH_TOKEN);Accept='application/vnd.github+json'}
 Invoke-WebRequest -Headers $headers -Uri 'https://api.github.com/repos/moustafaadv-crypto/Next-iceland/actions/artifacts/17917624090/zip' -OutFile $zip
 $script:gate='artifact-zip-digest'
 if((Get-FileHash $zip).Hash -ine '0212a88fc758e3ef7b1f8a164d0e27ec354889754a9945d3614327b67dd29670'){throw 'Pinned ZIP mismatch'}
 [IO.Compression.ZipFile]::ExtractToDirectory($zip,(Join-Path $package 'files'))
 $package=Join-Path $package 'files'
 $script:gate='manifest-read'
 $manifest=Get-Content (Join-Path $package 'manifest.json') -Raw|ConvertFrom-Json
 $setup=Join-Path $package 'Bloom Next_3.10.1-next.9-p0b.1_x64-setup.exe'
 $script:gate='manifest-identity'
 if($manifest.sourceCommit -cne 'b2ffe49ab89cec43809898332c860af8c9da8269' -or $manifest.version -cne '3.10.1-next.9-p0b.1' -or $manifest.identifier -cne 'com.bloomcustom.next' -or !$manifest.sourceClean){throw 'Exact provenance refused'}
 # Manifest's setup digest is validated by existing package gate; verify again against its actual named field below.
 $setupHash=(Get-FileHash -LiteralPath $setup).Hash
 $manifestHash=@($manifest.files|Where-Object name -ceq 'Bloom Next_3.10.1-next.9-p0b.1_x64-setup.exe')[0].sha256
 $script:gate='setup-payload-digests'
 if(!$manifestHash -or $setupHash -ine $manifestHash -or $setupHash -ine '1fac72e19cc08e49b4b97c395f754425f4a4cd73873725a3b7b87ba58ebb38be' -or $manifest.executableSHA256 -ine '6f3c99e83049bb4ca4aa8810705a90f19d893744eb415366db08bcf9e6ed3650'){throw 'Setup digest mismatch'}
 Record 'provenance' 'PASS' "commit=$env:GITHUB_SHA version=$($manifest.version) setupSHA256=$setupHash payloadSHA256=$($manifest.executableSHA256)"
 $script:gate='guest-install'
 $install=Start-Process -FilePath $setup -ArgumentList '/S' -PassThru -WindowStyle Hidden;[void](Track $install)
 if(!$install.WaitForExit(45000) -or $install.ExitCode -ne 0){throw 'Guest install failed'}
 $binary=Join-Path $env:LOCALAPPDATA 'Bloom Next/bloom-next.exe'
 $script:gate='installed-payload'
 if((Get-FileHash $binary).Hash -ine $manifest.executableSHA256){throw 'Installed payload mismatch'}
 $data=Join-Path $env:APPDATA 'com.bloomcustom.next';New-Item -ItemType Directory -Path $data -Force|Out-Null
 $marker=Join-Path $data 'taskbar_hidden.flag';$diag=Join-Path $env:LOCALAPPDATA 'com.bloomcustom.next/diagnostics.log'
 # Reuse proven fixture only for input delivery/foreground prerequisite; no hang injection.
 $class='P0BOwnedFixture-'+$env:GITHUB_RUN_ID;$ready=Join-Path $env:RUNNER_TEMP 'p0b-fixture-ready.json'
 $args=@('-NoProfile','-File',"$PSScriptRoot/p0b-shutdown-worker.ps1",'-Mode','fixture','-Class',$class,'-Ready',$ready)
 $quoted=($args|ForEach-Object {'"'+[string]$_+'"'}) -join ' '
 $script:gate='fixture-launch'
 $fixture=Start-Process -FilePath (Get-Command pwsh).Source -ArgumentList $quoted -PassThru -WindowStyle Hidden;$fixtureCreated=Track $fixture
 $script:gate='fixture-ready'
 if(!(Wait-Until {if($fixture.HasExited){throw 'Fixture exited'};Test-Path -LiteralPath $ready} 12)){throw 'Fixture handshake absent'}
 $script:gate='fixture-proof-read'
 $proof=Get-Content $ready -Raw|ConvertFrom-Json
 $script:gate='fixture-proof-identity'
 if($proof.pid -ne $fixture.Id -or $proof.created -ne $fixtureCreated -or $proof.session -ne $session -or $proof.station -cne 'WinSta0' -or $proof.desktop -cne 'Default' -or ![P0Guest]::FixtureMatches($proof.hwnd,$fixture.Id,$proof.tid,$class)){throw 'Fixture identity failed'}
 $fixtureWindow=[IntPtr]::new([long]$proof.hwnd)
 $script:gate='fixture-foreground'
 if(![P0Guest]::SetForegroundWindow($fixtureWindow)){throw 'Fixture foreground unavailable'}
 $script:gate='fixture-chord'
 Chord;Start-Sleep -Milliseconds 200
 $script:gate='fixture-chord-delivery'
 if((Message $fixtureWindow 0x8001) -ne 1){throw 'Fixture chord not delivered'}
 [void](Message $fixtureWindow 0x8002)
 Record 'fixture-input-delivery' 'PASS' 'Exact fixture received one chord and released registration'
 $script:gate='owner-start'
 $script:checkpoint=$true;$window=Start-Bloom $true
 $releaseReady=Join-Path $env:RUNNER_TEMP 'p0b-release-ready.json'
 $args=@('-NoProfile','-File',"$PSScriptRoot/p0b-shutdown-worker.ps1",'-Mode','release','-Owner',$ownerProcess.Id,'-Created',$ownerCreated,'-Ready',$releaseReady)
 $quoted=($args|ForEach-Object {'"'+[string]$_+'"'}) -join ' '
 $script:gate='release-controller-start'
 $controller=Start-Process -FilePath (Get-Command pwsh).Source -ArgumentList $quoted -PassThru -WindowStyle Hidden;$controllerCreated=Track $controller
 $script:gate='release-controller-ready'
 if(!(Wait-Until {if($controller.HasExited){throw 'Independent release controller failed'};Test-Path -LiteralPath $releaseReady} 5)){throw 'Release controller not armed'}
 $script:gate='release-proof-read'
 $releaseProof=Get-Content $releaseReady -Raw|ConvertFrom-Json
 $script:gate='release-proof-identity'
 if($releaseProof.pid -ne $controller.Id -or $releaseProof.created -ne $controllerCreated -or $releaseProof.owner -ne $ownerProcess.Id -or $releaseProof.ownerCreated -ne $ownerCreated){throw 'Release handshake identity failed'}
 $script:gate='checkpoint-request'
 Signal 'request'
 $script:gate='checkpoint-open-reached'
 $reached=[Threading.EventWaitHandle]::OpenExisting("Local\BloomNextP0B-reached-$($ownerProcess.Id)-$ownerCreated")
 $script:gate='checkpoint-reached'
 try{if(!$reached.WaitOne(3000)){throw 'Cleanup checkpoint not reached'}}finally{$reached.Dispose()}
 $script:gate='checkpoint-owner-alive'
 if($ownerProcess.HasExited){throw 'Checkpoint prerequisite failed; no input'}
 $script:gate='checkpoint-guardian-alive'
 if($guardian.HasExited){throw 'Checkpoint prerequisite failed; no input'}
 $script:gate='checkpoint-controller-alive'
 if($controller.HasExited){throw 'Checkpoint prerequisite failed; no input'}
 $script:gate='checkpoint-owner-identity'
 if([P0Guest]::Identity($ownerProcess.Id) -ne $ownerCreated){throw 'Checkpoint prerequisite failed; no input'}
 $script:gate='checkpoint-guardian-identity'
 if([P0Guest]::Identity($guardian.Id) -ne $guardianCreated){throw 'Checkpoint prerequisite failed; no input'}
 $script:gate='checkpoint-shell'
 if(!(Shell-Restored)){throw 'Checkpoint prerequisite failed; no input'}
 $script:gate='checkpoint-journal'
 if(Test-Path -LiteralPath $marker){throw 'Checkpoint prerequisite failed; no input'}
 Record 'cleanup-checkpoint-prerequisites' 'PASS' 'Exact live owner+guardian and independent release controller; restored shell; absent journal'
 $script:gate='emergency-chord-case'
 Confirm-Emergency 'cleanup-stall-authority'
 $script:gate='session-completion'
 Confirm-PriorSessionEnded
} catch {Record 'harness-stop' 'BLOCKED' ('gate='+$script:gate+' exceptionType='+$_.Exception.GetType().Name)}
finally {
 # Completion is checked after any fallback termination; guardian is never killed.
 $ownerEnded=$false;$guardianEnded=$false;$journalAbsent=$false;$windowsGone=$false
 if($ownerProcess -and $ownerCreated){
  try{Signal 'release'}catch{Record 'abort-release' 'OBSERVED' 'Release event unavailable'}
  try{Quit-Event}catch{Record 'abort-quit' 'OBSERVED' 'Quit event unavailable'}
  try{$ownerEnded=[P0Guest]::WaitEnded($ownerProcess.Id,$ownerCreated,18000)}catch{Record 'owner-wait' 'BLOCKED' 'Exact owner wait unavailable'}
  if(!$ownerEnded){
   $terminated=[P0Guest]::Cleanup($ownerProcess.Id,$ownerCreated)
   Record 'fallback-owner-termination' $(if($terminated){'OBSERVED'}else{'BLOCKED'}) 'Exact owner termination result checked; this is abort cleanup, not chord acceptance'
   try{$ownerEnded=[P0Guest]::WaitEnded($ownerProcess.Id,$ownerCreated,10000)}catch{}
  }
 }
 if($ownerEnded -and $guardian -and $guardianCreated){try{$guardianEnded=[P0Guest]::WaitEnded($guardian.Id,$guardianCreated,30000)}catch{}}
 Record 'final-owner-completion' $(if($ownerEnded){'PASS'}else{'BLOCKED'}) 'Exact process-object completion checked'
 Record 'final-guardian-completion' $(if($guardianEnded){'PASS'}else{'BLOCKED'}) 'Checked after owner completion; guardian never terminated'
 if($shellKey){
  if($ownerEnded -and $guardianEnded){[void](Wait-Until {(Shell-Restored) -and !(Test-Path -LiteralPath $marker) -and @([P0Guest]::OwnedWindows([uint32]$ownerProcess.Id)).Count -eq 0} 5)}
  $final=[P0Guest]::ShellState();$restored=(($final|ConvertTo-Json -Depth 4 -Compress) -eq $shellKey)
  $journalAbsent=!(Test-Path -LiteralPath $marker);$windowsGone=@([P0Guest]::OwnedWindows([uint32]$ownerProcess.Id)).Count -eq 0
 }else{$restored=$false;$final=$null}
 Record 'final-shell-journal-windows' $(if($ownerEnded -and $guardianEnded -and $restored -and $journalAbsent -and $windowsGone){'PASS'}else{'FAIL'}) "shell=$restored journalAbsent=$journalAbsent windowsGone=$windowsGone"
 # Only the fixture/controller/installer and confirmed-ended owner are tracked; never kill guardian.
 foreach($entry in $owned){if($ownerProcess -and $entry.pid -eq $ownerProcess.Id){continue};if([P0Guest]::Identity($entry.pid) -eq $entry.created){$ok=[P0Guest]::Cleanup($entry.pid,$entry.created);$ended=[P0Guest]::WaitEnded($entry.pid,$entry.created,5000);if(!$ended){Record 'fixture-cleanup' 'FAIL' "terminationAccepted=$ok completion=$ended"}}}
 $infra=@($baseProcesses|ForEach-Object {$p=Get-Process -Id $_.Id -ErrorAction SilentlyContinue;[pscustomobject]@{pid=$_.Id;name=$_.ProcessName;sameIdentity=($p -and $p.StartTime -eq $_.StartTime)}})
 foreach($name in @('cleanup-stall-authority')){if(!@($cases|Where-Object case -eq $name).Count){Record $name 'BLOCKED' 'Prerequisite stopped; no retry'}}
 # Only numeric allowlisted diagnostic events; never publish general diagnostics.log.
 $diagDir=Join-Path $env:LOCALAPPDATA 'com.bloomcustom.next'
 foreach($log in @('p0b-operations.log','hang-wct.log')){
  $path=Join-Path $diagDir $log
  if(Test-Path $path){$safe=@(Get-Content -LiteralPath $path -Tail 320|Where-Object {$_ -match '^\d+\.\d+ pid=\d+ (p0b|hang_wct|hang_capture|emergency_exit) [A-Za-z0-9_= .,:;\[\]-]+$'});$safe|Set-Content (Join-Path $evidenceDir $log)}
 }
 $report=[ordered]@{harnessCommit=$env:GITHUB_SHA;sourceCommit='b2ffe49ab89cec43809898332c860af8c9da8269';ownerEnded=$ownerEnded;guardianEnded=$guardianEnded;journalAbsent=$journalAbsent;ownedWindowsGone=$windowsGone;version='3.10.1-next.9-p0b.1';cases=$cases;elapsedSeconds=$clock.Elapsed.TotalSeconds;shellRestored=$restored;originalShell=$shellBefore;finalShell=$final;infrastructure=$infra;stack='NOT COLLECTED';operationClassification='NOT REQUESTED - shutdown-only scenario';limitations='One targeted cleanup checkpoint only; Windows Server single virtual screen and synthetic input; no natural workload repeated; no client stability or freeze-fix acceptance'}
 $report|ConvertTo-Json -Depth 8|Set-Content (Join-Path $evidenceDir 'result.json')
}

if(!$restored -or @($infra|Where-Object {!$_.sameIdentity}).Count -or @($cases|Where-Object {$_.status -in @('FAIL','BLOCKED')}).Count){throw 'Bounded guest stopped; inspect sanitized case evidence; no retry'}
