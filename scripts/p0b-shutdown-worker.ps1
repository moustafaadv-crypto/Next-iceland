param([ValidateSet('fixture','release')][string]$Mode,[string]$Class,[string]$Ready,[int]$Owner,[long]$Created)
$ErrorActionPreference='Stop'
Add-Type -Path (Join-Path $PSScriptRoot 'p0b-guest-native.cs')
if($Mode -eq 'fixture'){[P0Guest]::Fixture($Class,$Ready);exit}
if([P0Guest]::Identity($Owner) -ne $Created){throw 'Release identity mismatch'}
$prefix="Local\BloomNextP0B-"
$reached=[Threading.EventWaitHandle]::OpenExisting("${prefix}reached-$Owner-$Created")
$release=[Threading.EventWaitHandle]::OpenExisting("${prefix}release-$Owner-$Created")
try {
 @{pid=$PID;created=[P0Guest]::Identity($PID);owner=$Owner;ownerCreated=$Created}|ConvertTo-Json|Set-Content -LiteralPath ($Ready+'.tmp')
 [IO.File]::Move(($Ready+'.tmp'),$Ready)
 if(!$reached.WaitOne(10000)){throw 'Checkpoint never reached'}
 # Independent wall deadline from reached: no collector or UI dependency.
 if([P0Guest]::Identity($Owner) -eq $Created){Start-Sleep -Milliseconds 11000;if([P0Guest]::Identity($Owner) -eq $Created){[void]$release.Set()}}
} finally {$reached.Dispose();$release.Dispose()}
