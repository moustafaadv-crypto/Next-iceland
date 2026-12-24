param([string]$Mode,[string]$Class,[string]$Ready,[int]$Owner,[long]$Created,[uint32]$Thread,[long]$Window,[int]$Milliseconds=2000)
$ErrorActionPreference='Stop'
try {
Write-Output ('stage=worker-entry pid='+$PID+' mode='+$Mode+' session='+[Diagnostics.Process]::GetCurrentProcess().SessionId)
Add-Type -Path (Join-Path $PSScriptRoot 'p0-guest-native.cs')
if($Mode -eq 'fixture'){[P0Guest]::Fixture($Class,$Ready)}
elseif($Mode -eq 'suspend'){[P0Guest]::SuspendOwned($Owner,$Created,$Thread,$Window,$Milliseconds)}
else {throw 'Unknown isolated worker mode'}

} catch {
 $message=$_.Exception.Message
 Write-Output ('stage=worker-failed type='+$_.Exception.GetType().Name+' detail='+$message.Substring(0,[Math]::Min(2048,$message.Length)))
 exit 2
}
