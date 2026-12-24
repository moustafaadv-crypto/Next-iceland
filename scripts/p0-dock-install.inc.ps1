 # The workflow token reads this repository artifact only; never emitted or saved.
 $package=Join-Path $env:RUNNER_TEMP 'p0-verified-package';New-Item -ItemType Directory $package | Out-Null
 $zip=Join-Path $package 'artifact.zip'
 $headers=@{Authorization=('Bearer '+$env:GH_TOKEN);Accept='application/vnd.github+json'}
 $items=Invoke-RestMethod -Headers $headers -Uri ("https://api.github.com/repos/moustafaadv-crypto/Next-iceland/actions/runs/"+$env:GITHUB_RUN_ID+"/artifacts")
 $artifact=@($items.artifacts|Where-Object {$_.name -like "Bloom-Next-Windows-x64-NSIS-$($env:GITHUB_SHA)-*"})
 if($artifact.Count -ne 1){throw 'Unique current-build artifact missing'}
 Invoke-WebRequest -Headers $headers -Uri ("https://api.github.com/repos/moustafaadv-crypto/Next-iceland/actions/artifacts/"+$artifact[0].id+"/zip") -OutFile $zip
 if((Get-FileHash $zip).Hash.ToLowerInvariant() -ne $artifact[0].digest.Replace('sha256:','')){throw 'ZIP digest mismatch'}
 [IO.Compression.ZipFile]::ExtractToDirectory($zip,(Join-Path $package 'files'))
 $manifest=Get-Content (Join-Path $package 'files/manifest.json') -Raw | ConvertFrom-Json
 $version=(Get-Content (Join-Path $PSScriptRoot '../src-tauri/tauri.conf.json') -Raw|ConvertFrom-Json).version
 $file="Bloom Next_${version}_x64-setup.exe"; $setup=Join-Path $package "files/$file"
 $expected=@($manifest.files|Where-Object name -eq $file)
 if($expected.Count -ne 1 -or (Get-FileHash $setup).Hash -ne $expected[0].sha256 -or $manifest.sourceCommit -ne $env:GITHUB_SHA -or $manifest.version -ne $version -or $manifest.identifier -ne 'com.bloomcustom.next' -or !$manifest.sourceClean){throw 'Current diagnostic build provenance mismatch'}
 Record 'artifact-provenance' 'PASS' 'Exact artifact, ZIP digest, installer digest and manifest commit/version verified'
 $install=Start-Process -FilePath $setup -ArgumentList '/S' -PassThru -WindowStyle Hidden;[void](Track $install)
 if(!$install.WaitForExit(45000) -or $install.ExitCode -ne 0){throw 'Guest installer failed or timed out'}
 $binary=Join-Path $env:LOCALAPPDATA 'Bloom Next/bloom-next.exe'
 if((Get-FileHash $binary).Hash -ne $manifest.executableSHA256){throw 'Installed payload differs from audited payload'}
 $data=Join-Path $env:APPDATA 'com.bloomcustom.next';New-Item -ItemType Directory $data -Force | Out-Null
 $marker=Join-Path $data 'taskbar_hidden.flag';$diag=Join-Path $env:LOCALAPPDATA 'com.bloomcustom.next/diagnostics.log'
