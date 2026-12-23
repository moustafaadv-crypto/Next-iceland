param([string]$Mode,[string]$Class,[int]$Owner,[long]$Created,[uint32]$Thread,[long]$Window,[int]$Milliseconds=2000)
$ErrorActionPreference='Stop'
Add-Type -Path (Join-Path $PSScriptRoot 'p0-guest-native.cs')
if($Mode -eq 'fixture'){[P0Guest]::Fixture($Class)}
elseif($Mode -eq 'suspend'){[P0Guest]::SuspendOwned($Owner,$Created,$Thread,$Window,$Milliseconds)}
else {throw 'Unknown isolated worker mode'}
