# One guest diagnostic; no key input, suspension, readiness-event observation or product changes.
$ErrorActionPreference='Stop'
$out=Join-Path $env:GITHUB_WORKSPACE 'p0-diagnostic-result'
New-Item -ItemType Directory -Path $out -Force | Out-Null
$clock=[Diagnostics.Stopwatch]::StartNew();$rows=[Collections.Generic.List[object]]::new();$cases=[Collections.Generic.List[object]]::new();$owned=[Collections.Generic.List[object]]::new()
$knownGuardians=@{};$traces=[Collections.Generic.List[object]]::new()
$shellBefore=$null;$binary=$null;$owner=$null
function Record($name,$status,$detail){$cases.Add([ordered]@{case=$name;status=$status;ms=$clock.ElapsedMilliseconds;detail=$detail});Write-Host "$name : $status : $detail"}
function Track($p){$id=[P0Guest]::Identity($p.Id);if(!$id){throw 'Launched identity unavailable'};$owned.Add([pscustomobject]@{pid=$p.Id;created=$id});return $id}
function Shell-Equal {return (([P0Guest]::ShellState()|ConvertTo-Json -Depth 4 -Compress) -eq $shellKey)}
function Wait-For([scriptblock]$test,[int]$seconds){$until=[datetime]::UtcNow.AddSeconds($seconds);do{if(& $test){return $true};Start-Sleep -Milliseconds 200}while([datetime]::UtcNow -lt $until);return $false}
function Observe($phase,$p,$created){
 $children=@();$events=@();$windows=@();$exited=$p.HasExited
 if(!$exited){
   $children=@(Get-CimInstance Win32_Process -Filter "ParentProcessId=$($p.Id) AND Name='bloom-next.exe'"|ForEach-Object {$child=Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue;if($child){[pscustomobject]@{pid=$child.Id;created=[P0Guest]::Identity($child.Id);session=$child.SessionId;exited=$child.HasExited}}})
   $windows=@([P0Guest]::OwnedWindows([uint32]$p.Id)|ForEach-Object {[pscustomobject]@{hwnd=$_.hwnd;tid=$_.tid;role=$_.role;visible=$_.visible;hung=$_.hung;responsive=[P0Guest]::Ping($_.hwnd,[uint32]$p.Id)}})
 }
 foreach($child in $children){$key="$($p.Id)-$($child.pid)";if(!$knownGuardians.ContainsKey($key)){$knownGuardians[$key]=[pscustomobject]@{owner=$p.Id;pid=$child.pid;created=$child.created;session=$child.session;process=(Get-Process -Id $child.pid -ErrorAction SilentlyContinue);firstSeenMs=$clock.ElapsedMilliseconds}}}
 $children=@($knownGuardians.Values|ForEach-Object {[pscustomobject]@{owner=$_.owner;pid=$_.pid;created=$_.created;session=$_.session;firstSeenMs=$_.firstSeenMs;exited=$_.process.HasExited;exitCode=$(if($_.process.HasExited){$_.process.ExitCode}else{$null});identityMatches=([P0Guest]::Identity($_.pid) -eq $_.created)}})
 $ids=@($p.Id)+@($children|ForEach-Object pid)
 if(Test-Path -LiteralPath $diag){
   foreach($line in (Get-Content -LiteralPath $diag -Tail 160)){
     if($line -match '^(\d+\.\d+) pid=(\d+) (watchdog_ready|watchdog_started|watchdog_spawned|watchdog_readiness|watchdog_initialization_failed|watchdog_readiness_failed|startup_complete|startup_rollback|takeover_rollback|recovery_complete|recovery_begin|watchdog_recovery_deferred) (.*)$' -and [int]$Matches[2] -in $ids){
       $detail=$Matches[4]
       $events += [pscustomobject]@{wall=$Matches[1];pid=[int]$Matches[2];event=$Matches[3];readyTrue=($detail -match '^ready=true');readyFalse=($detail -match '^ready=false');reason=$(if($detail -match 'journal'){ 'journal-related' }elseif($detail -match 'timed out|exited|cancelled'){'timeout-exit-or-cancel'}elseif($detail -match 'already exists'){'event-collision'}elseif($detail -match 'chord'){'chord-unavailable'}else{'allowlisted-stage'})}
     }
   }
 }
 $exists=Test-Path -LiteralPath $marker;$readable=$false;$matches=$false
 if($exists){try{$f=Get-Item -LiteralPath $marker;if($f.Length -le 65536){$text=[IO.File]::ReadAllText($marker);$a=[regex]::Match($text,'(?m)^pid=(\d+)\r?$');$b=[regex]::Match($text,'(?m)^owner_start=(\d+)\r?$');$readable=$a.Success -and $b.Success;$matches=$readable -and [int]$a.Groups[1].Value -eq $p.Id -and [long]$b.Groups[1].Value -eq $created}}catch{}}
 $trace=@()
 foreach($item in $traces){
   $v=$item.view;$count=[math]::Min(16,$v.ReadUInt32(0))
   for($i=0;$i -lt $count;$i++){$offset=4+$i*20;if($v.ReadUInt32($offset) -eq 1){[Threading.Thread]::MemoryBarrier();$trace += [pscustomobject]@{launchOwner=$item.pid;slot=$i;outcome=$v.ReadUInt32($offset+4);osCode=$v.ReadUInt32($offset+8);pid=$v.ReadUInt32($offset+12);tid=$v.ReadUInt32($offset+16)}}}
 }
 $row=[pscustomobject]@{ms=$clock.ElapsedMilliseconds;phase=$phase;startupTrace=$trace;ownerPid=$p.Id;ownerCreated=$created;ownerIdentityMatches=([P0Guest]::Identity($p.Id) -eq $created);ownerExited=$exited;exitCode=$(if($exited){$p.ExitCode}else{$null});session=$(if(!$exited){$p.SessionId}else{$null});guardians=$children;events=$events;markerExists=$exists;markerReadable=$readable;markerOwnerMatches=$matches;windows=$windows}
 $rows.Add($row);return $row
}
function Start-Owner($dock){
 if(Test-Path -LiteralPath $marker){throw 'Prior marker remains; no reset or retry'}
 $settings=@{'bloom-auto-update'='false';'bloom-weather-enabled'='false';'bloom-dock-enabled'=$dock;'bloom-dock-mode'='smart';'bloom-notch-mode'='fixed';'bloom-notch-displays'='primary';'bloom-dock-displays'='primary';'bloom-overlay-displays'='primary';'bloom-clipboard-monitoring-enabled'='false';'bloom-clipboard-remember-monitoring'='false'}
 $settings|ConvertTo-Json|Set-Content -LiteralPath (Join-Path $data 'settings.json') -Encoding utf8
 Record 'synthetic-settings' 'APPLIED' "dock=$dock notch=fixed selections=primary monitoring=false; no raw settings exported"
 $name='BloomNextP0Trace-'+[guid]::NewGuid().ToString('N')
 $map=[IO.MemoryMappedFiles.MemoryMappedFile]::CreateNew($name,4096)
 $view=$map.CreateViewAccessor(0,4096)
 $err=Join-Path $env:RUNNER_TEMP ("startup-"+[guid]::NewGuid().ToString('N')+'.stderr')
 $prior=$env:BLOOM_P0_STARTUP_TRACE
 try{$env:BLOOM_P0_STARTUP_TRACE=$name;$script:owner=Start-Process -FilePath $binary -PassThru -WindowStyle Hidden -RedirectStandardError $err}
 finally{if($null -eq $prior){Remove-Item Env:BLOOM_P0_STARTUP_TRACE -ErrorAction SilentlyContinue}else{$env:BLOOM_P0_STARTUP_TRACE=$prior}}
 $script:created=Track $owner
 $traces.Add([pscustomobject]@{pid=$owner.Id;map=$map;view=$view;stderr=$err})
}
function Graceful($p,$created){
 if([P0Guest]::Identity($p.Id) -ne $created){throw 'Graceful owner changed'}
 $event=[Threading.EventWaitHandle]::OpenExisting("BloomNextEmergencyQuit-$($p.Id)-$created")
 try{[void]$event.Set()}finally{$event.Dispose()}
 if(!(Wait-For {$p.HasExited} 8)){throw 'Named graceful quit did not exit owner'}
 if(!(Wait-For {Shell-Equal} 12)){throw 'Shell restoration not verified'}
}
try{
 if($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:GITHUB_REF -ne 'refs/heads/investigation/p0-startup-exit' -or !$desktopCandidate -or !$hotkey -or !@($runtime|Where-Object fileFound).Count){throw 'Guest prerequisite blocked'}
 Add-Type -Path (Join-Path $PSScriptRoot 'p0-guest-native.cs')
 $shellBefore=[P0Guest]::ShellState();$shellKey=$shellBefore|ConvertTo-Json -Depth 4 -Compress
 . (Join-Path $PSScriptRoot 'p0-dock-install.inc.ps1')
 Record 'installed-payload' 'PASS' 'Exact audited installed executable hash verified'
 # Reproduce the prior failed sequence: one minimal Dock-enabled startup and
 # named-event graceful exit. No fixture/hotkey/suspension tests are repeated.
 Start-Owner 'true'
 $warm=$null;$until=[datetime]::UtcNow.AddSeconds(25)
 do{$warm=Observe 'preceding-enabled' $owner $created;if(@($warm.events|Where-Object {$_.event -eq 'watchdog_readiness' -and $_.pid -eq $owner.Id -and $_.readyTrue}).Count -and @($warm.windows|Where-Object {$_.role -eq 'notch' -and $_.visible -and $_.responsive}).Count){break};Start-Sleep -Milliseconds 200}while([datetime]::UtcNow -lt $until)
 if(!@($warm.events|Where-Object {$_.event -eq 'watchdog_readiness' -and $_.readyTrue}).Count -or !@($warm.windows|Where-Object {$_.role -eq 'notch' -and $_.visible -and $_.responsive}).Count){throw 'Preceding-session readiness/fixed Notch prerequisite blocked'}
 Graceful $owner $created;Record 'preceding-named-graceful-quit' 'PASS' 'Exact owner exit and original shell restored; no tray UI claim'
 # Deliberately do not wait for old guardian exit: observe that possible race,
 # matching the previously blocked immediately-following startup.
 Start-Owner 'false'
 $until=[datetime]::UtcNow.AddSeconds(25)
 do{$last=Observe 'dock-disabled' $owner $created;Start-Sleep -Milliseconds 200}while([datetime]::UtcNow -lt $until)
 $seen=@($rows|Where-Object phase -eq 'dock-disabled')
 Record 'main-readiness-log' $(if(@($seen.events|Where-Object {$_.event -eq 'watchdog_readiness' -and $_.readyTrue}).Count){'OBSERVED'}else{'NOT OBSERVED'}) 'Main process readiness-stage evidence; log timestamps are not atomic reveal ordering'
 Record 'fixed-primary-notch' $(if(@($last.windows|Where-Object {$_.role -eq 'notch' -and $_.visible -and $_.responsive}).Count){'PASS'}else{'BLOCKED'}) 'Expected fixed Notch; Dock/idle Overlay visibility is not a substitute'
 Record 'intentionally-hidden-dock' $(if(@($last.windows|Where-Object {$_.role -eq 'dock' -and $_.visible}).Count){'FAIL'}else{'PASS'}) 'No requirement for a visible disabled Dock'
 Record 'ordering' 'AMBIGUOUS' 'No readiness-event observer; post-signal guardian log cannot establish atomic ordering'
 $launchTrace=@($last.startupTrace|Where-Object pid -eq $owner.Id)
 $reason=if(@($launchTrace|Where-Object outcome -eq 7).Count){'instance_exists_return_duplicate'}elseif(@($launchTrace|Where-Object outcome -eq 2).Count){'desktop_exists'}elseif(@($launchTrace|Where-Object {$_.outcome -in @(3,4,5)}).Count){'named_object_error'}elseif(@($launchTrace|Where-Object outcome -eq 6).Count){'acquired'}else{'BLOCKED_no_classification'}
 Record 'explicit-startup-classification' 'OBSERVED' $reason
 if(!$owner.HasExited){Graceful $owner $created}
 [void](Observe 'post-graceful' $owner $created)
}catch{Record 'diagnostic-stop' 'BLOCKED' $_.Exception.Message}
finally{
 if($binary){foreach($entry in $owned){if([P0Guest]::Identity($entry.pid) -eq $entry.created){[void][P0Guest]::Cleanup($entry.pid,$entry.created)}};Start-Sleep -Seconds 3}
 $stderrMetadata=@()
 foreach($item in $traces){if(Test-Path $item.stderr){$reader=[IO.StreamReader]::new($item.stderr);try{$buf=[char[]]::new(4096);$n=$reader.Read($buf,0,4096);$text=[string]::new($buf,0,$n);$stderrMetadata += [pscustomobject]@{pid=$item.pid;present=($n -gt 0);ownershipConflictMessage=($text -match '^Another Bloom version is already running');startupFailedMessage=($text -match '(?m)^Bloom Next startup failed:');otherTextOmitted=($n -gt 0 -and $text -notmatch '(?m)^(Another Bloom version is already running|Bloom Next startup failed:)')}}finally{$reader.Dispose()}};$item.view.Dispose();$item.map.Dispose()}
 $final=if($shellBefore){[P0Guest]::ShellState()}else{$null}
 $report=[ordered]@{artifactId=$artifact[0].id;productCommit=$env:GITHUB_SHA;harnessCommit=$env:GITHUB_SHA;elapsedSeconds=$clock.Elapsed.TotalSeconds;cases=$cases;stderrMetadata=$stderrMetadata;traceCodes=@{instance_exists=1;desktop_exists=2;mutex_create_failed=3;event_create_failed=4;event_open_failed=5;acquired=6;return_duplicate=7;return_acquire_error=8;acquire_begin=9};originalShell=$shellBefore;finalShell=$final;shellRestored=($shellBefore -and (($final|ConvertTo-Json -Depth 4 -Compress) -eq $shellKey));samples=$rows;limits='Windows Server, single virtual display; 25s per startup; sampled metadata only; no emergency input or suspension; no atomic ordering or stability claim'}
 $report|ConvertTo-Json -Depth 12|Set-Content (Join-Path $out 'result.json') -Encoding utf8
 $summary=[ordered]@{};foreach($key in $report.Keys){if($key -ne 'samples'){$summary[$key]=$report[$key]}};$json=$summary|ConvertTo-Json -Depth 8;Write-Output $json
 @('## Dock-disabled diagnostic','```json',$json,'```')|Add-Content $env:GITHUB_STEP_SUMMARY
}
