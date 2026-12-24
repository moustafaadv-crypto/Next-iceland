 # The workflow token reads this repository artifact only; never emitted or saved.
 $package=Join-Path $env:RUNNER_TEMP 'p0-verified-package';New-Item -ItemType Directory $package | Out-Null
 $zip=Join-Path $package 'artifact.zip'
 $headers=@{Authorization=('Bearer '+$env:GH_TOKEN);Accept='application/vnd.github+json'}
 Invoke-WebRequest -Headers $headers -Uri 'https://api.github.com/repos/moustafaadv-crypto/Next-iceland/actions/artifacts/17716133819/zip' -OutFile $zip
 if((Get-FileHash $zip).Hash -ne '438BD318822FC5F53563AE5DA73FFCA177A710D631D9CA1F5921CD86404471D4'){throw 'ZIP digest mismatch'}
 [IO.Compression.ZipFile]::ExtractToDirectory($zip,(Join-Path $package 'files'))
 $manifest=Get-Content (Join-Path $package 'files/manifest.json') -Raw | ConvertFrom-Json
 $setup=Join-Path $package 'files/Bloom Next_3.10.1-next.9-p0a.1_x64-setup.exe'
 if((Get-FileHash $setup).Hash -ne 'DA20C4D52A68C87FEC1D1D1BB70DD5400AAB9B5BF743B93B0DA06F8BBA87DAF0' -or $manifest.sourceCommit -ne '5b24825ad2df5b9ddb57e24fd2ce0e64b0fc5cd2' -or $manifest.version -ne '3.10.1-next.9-p0a.1' -or $manifest.identifier -ne 'com.bloomcustom.next' -or !$manifest.sourceClean){throw 'Installer provenance mismatch'}
 Record 'artifact-provenance' 'PASS' 'Exact artifact, ZIP digest, installer digest and manifest commit/version verified'
 $install=Start-Process -FilePath $setup -ArgumentList '/S' -PassThru -WindowStyle Hidden;[void](Track $install)
 if(!$install.WaitForExit(45000) -or $install.ExitCode -ne 0){throw 'Guest installer failed or timed out'}
 $binary=Join-Path $env:LOCALAPPDATA 'Bloom Next/bloom-next.exe'
 if((Get-FileHash $binary).Hash -ne $manifest.executableSHA256){throw 'Installed payload differs from audited payload'}
 $data=Join-Path $env:APPDATA 'com.bloomcustom.next';New-Item -ItemType Directory $data -Force | Out-Null
 $marker=Join-Path $data 'taskbar_hidden.flag';$diag=Join-Path $env:LOCALAPPDATA 'com.bloomcustom.next/diagnostics.log'
