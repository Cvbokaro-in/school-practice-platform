<#
  One-time setup of the school PC for auto-deploy. Run it once, in PowerShell, on the school PC:

      powershell -ExecutionPolicy Bypass -File .\setup-school-pc.ps1

  It does NOT stop or change the website that is running now. The first deploy replaces it
  only after the new version has passed its test (see docs/auto-deploy.md).

  What it does:
    1. Checks Windows PowerShell, Docker Desktop and Git.
    2. Finds the running site's folder and copies its .env to C:\boardprep\.env (never overwrites
       an existing one).
    3. Downloads the GitHub Actions runner, verifies its checksum, and registers it for this repo with
       the label "boardprep".
    4. Makes the runner start by itself when you sign in to Windows (scheduled task), and starts it now.
    5. Turns off sleep while plugged in.

  You need a runner registration token. On GitHub: repo, Settings, Actions, Runners,
  New self-hosted runner. Copy the token from the "Configure" step. It works for about an hour.
  The script asks for it (typing is hidden). It is never saved.

  Safe to run again: it skips what is already done.
#>
[CmdletBinding()]
param(
  [string]$Repo = 'bhargow-x9/school-practice-platform',
  [string]$RunnerDir = 'C:\actions-runner',
  [string]$EnvDir = 'C:\boardprep',
  [string]$Label = 'boardprep'
)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$ProgressPreference = 'SilentlyContinue'   # makes Invoke-WebRequest downloads much faster in PS 5.1

function Say([string]$m) { Write-Host "`n=== $m" -ForegroundColor Cyan }
function Ok([string]$m) { Write-Host "OK  $m" -ForegroundColor Green }
function Warn([string]$m) { Write-Host "!!  $m" -ForegroundColor Yellow }

try {
  # ---------------------------------------------------------------- 1. checks
  Say 'Checking this PC'
  if ($PSVersionTable.PSVersion.Major -lt 5) { throw 'Windows PowerShell 5 or newer is needed.' }
  if (-not [Environment]::Is64BitOperatingSystem) { throw 'A 64-bit Windows is needed.' }

  if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    throw 'Git is not installed. Install it from https://git-scm.com/download/win, then run this again.'
  }
  Ok (git --version)

  if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    throw 'Docker is not installed. Install Docker Desktop, open it once, then run this again.'
  }
  & docker info *> $null
  if ($LASTEXITCODE -ne 0) { throw 'Docker is installed but not running. Open Docker Desktop, wait until it says it is running, then run this again.' }
  Ok 'Docker is running'

  & docker compose version *> $null
  if ($LASTEXITCODE -ne 0) { throw '"docker compose" is missing. Update Docker Desktop to a recent version.' }
  Ok 'docker compose is available'

  # ---------------------------------------------------------------- 2. env file
  Say 'Secret settings file'
  $envFile = Join-Path $EnvDir '.env'
  if (Test-Path $envFile) {
    Ok "$envFile already exists, leaving it as it is"
  } else {
    New-Item -ItemType Directory -Force -Path $EnvDir | Out-Null
    $source = $null
    # Find the folder of the site that is running now (Docker records it on the container).
    $names = @(& docker ps --filter 'publish=3000' --format '{{.Names}}')
    foreach ($n in $names) {
      if (-not $n) { continue }
      $dir = (& docker inspect $n --format '{{ index .Config.Labels "com.docker.compose.project.working_dir" }}' 2>$null)
      if ($dir -and (Test-Path (Join-Path $dir '.env'))) { $source = Join-Path $dir '.env'; break }
    }
    if ($source) {
      Copy-Item $source $envFile
      Ok "Copied the running site's .env from $source to $envFile"
    } else {
      Warn 'Could not find the running site''s .env automatically.'
      $typed = Read-Host 'Type the full path of your current .env file (or press Enter to skip)'
      if ($typed -and (Test-Path $typed)) {
        Copy-Item $typed $envFile
        Ok "Copied to $envFile"
      } else {
        Warn "Skipped. Before the first deploy, put your real .env at $envFile"
      }
    }
  }
  # Keep the secrets file readable only by the signed-in user, SYSTEM and administrators.
  if (Test-Path $envFile) {
    & icacls $envFile /inheritance:r /grant:r "$($env:USERNAME):(R,W)" 'SYSTEM:(F)' 'Administrators:(F)' *> $null
  }

  # ---------------------------------------------------------------- 3. runner
  Say 'GitHub Actions runner'
  $configured = Test-Path (Join-Path $RunnerDir '.runner')
  if ($configured) {
    Ok "Runner already registered in $RunnerDir"
  } else {
    if (-not (Test-Path (Join-Path $RunnerDir 'config.cmd'))) {
      Write-Host 'Looking up the latest runner version...'
      $rel = Invoke-RestMethod -Uri 'https://api.github.com/repos/actions/runner/releases/latest' -Headers @{ 'User-Agent' = 'boardprep-setup' }
      $asset = $rel.assets | Where-Object { $_.name -match '^actions-runner-win-x64-[\d\.]+\.zip$' } | Select-Object -First 1
      if (-not $asset) { throw 'Could not find the Windows runner download on GitHub.' }
      $zip = Join-Path $env:TEMP $asset.name
      Write-Host "Downloading $($asset.name)..."
      Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $zip -UseBasicParsing

      $m = [regex]::Match($rel.body, '<!--\s*BEGIN SHA win-x64\s*-->\s*([0-9a-fA-F]{64})\s*<!--\s*END SHA win-x64\s*-->')
      if ($m.Success) {
        $actual = (Get-FileHash $zip -Algorithm SHA256).Hash
        if ($actual -ne $m.Groups[1].Value.ToUpper()) { Remove-Item $zip -Force; throw 'The runner download is corrupted (checksum mismatch). Run this again.' }
        Ok 'Download verified (checksum matches)'
      } else {
        Warn 'No checksum published for this release, skipping the check'
      }
      New-Item -ItemType Directory -Force -Path $RunnerDir | Out-Null
      Expand-Archive -Path $zip -DestinationPath $RunnerDir -Force
      Remove-Item $zip -Force
      Ok "Runner unpacked to $RunnerDir"
    }

    $secure = Read-Host 'Paste the runner registration token from GitHub (hidden)' -AsSecureString
    $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    $token = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
    if (-not $token) { throw 'No token entered.' }

    Push-Location $RunnerDir
    try {
      & .\config.cmd --unattended --replace --url "https://github.com/$Repo" --token $token `
        --name "$($env:COMPUTERNAME)-boardprep" --labels $Label --work '_work'
      if ($LASTEXITCODE -ne 0) { throw 'Runner registration failed. The token may have expired or been used already: get a new one from GitHub and run this again.' }
    } finally { Pop-Location; $token = $null }
    Ok 'Runner registered'
  }

  # ---------------------------------------------------------------- 4. start at sign-in
  Say 'Starting the runner automatically'
  $taskName = 'BoardPrep GitHub Runner'
  $runCmd = Join-Path $RunnerDir 'run.cmd'
  $action = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument "/c `"$runCmd`"" -WorkingDirectory $RunnerDir
  $trigger = New-ScheduledTaskTrigger -AtLogOn -User "$($env:USERDOMAIN)\$($env:USERNAME)"
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) `
    -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew
  $principal = New-ScheduledTaskPrincipal -UserId "$($env:USERDOMAIN)\$($env:USERNAME)" -LogonType Interactive -RunLevel Limited
  Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force | Out-Null
  Ok "Scheduled task '$taskName' created (runs when $($env:USERNAME) signs in)"

  $already = Get-Process -Name 'Runner.Listener' -ErrorAction SilentlyContinue
  if ($already) {
    Ok 'Runner is already running'
  } else {
    Start-ScheduledTask -TaskName $taskName
    Start-Sleep -Seconds 8
    if (Get-Process -Name 'Runner.Listener' -ErrorAction SilentlyContinue) { Ok 'Runner started' }
    else { Warn "The runner did not start yet. Try: Start-ScheduledTask -TaskName '$taskName'  (or run $runCmd by hand)" }
  }

  # ---------------------------------------------------------------- 5. power
  Say 'Power settings'
  & powercfg /change standby-timeout-ac 0
  & powercfg /change hibernate-timeout-ac 0
  Ok 'The PC will not go to sleep while plugged in'

  # ---------------------------------------------------------------- done
  Say 'Setup finished'
  Write-Host @"

Next:
  1. On GitHub: repo, Settings, Actions, Runners. '$($env:COMPUTERNAME)-boardprep' should show as Idle.
  2. Merge the auto-deploy pull request (or: Actions, Deploy to school PC, Run workflow).
  3. Watch the run on the Actions tab. The first one is slow (5 to 15 minutes). The current site keeps
     running the whole time and is only replaced after the new version passes its test.
  4. Keep Docker Desktop set to start when you sign in (Docker Desktop, Settings, General).
  5. Set Windows Update 'Active hours' so the PC does not restart in school time.
"@ -ForegroundColor White
}
catch {
  Write-Host "`nSTOPPED: $($_.Exception.Message)" -ForegroundColor Red
  exit 1
}
