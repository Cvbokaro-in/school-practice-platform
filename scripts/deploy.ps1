<#
  BoardPrep deploy script for the school PC (Windows PowerShell 5.1 or newer, Docker Desktop).

  What it does, in order:
    1. Checks Docker is running and finds the .env file with the secret settings.
    2. Remembers the image that is live now, so it can go back to it.
    3. Builds a NEW image (the "candidate") from the code in this folder.
    4. Starts the candidate on a spare port (3100) and checks that it really answers.
       If it does not, the script stops here. The live site is never touched. 
    5. Swaps: the candidate becomes the live image and the live container is recreated.
    6. Checks the live site answers. If not, it puts the previous image back automatically.
    7. Cleans up old unused images.

  Usage:
    .\scripts\deploy.ps1              deploy the code in this folder
    .\scripts\deploy.ps1 -Rollback    put the previous image back (undo the last deploy)
    .\scripts\deploy.ps1 -DryRun      print what it would do, change nothing

  Secrets: keep the real .env on the school PC only (default C:\boardprep\.env, or set the
  BOARDPREP_ENV_FILE environment variable). It is copied into this folder for the build and
  is never uploaded to GitHub or baked into the image (.dockerignore skips it).
#>
[CmdletBinding()]
param(
  [string]$EnvFile = $(if ($env:BOARDPREP_ENV_FILE) { $env:BOARDPREP_ENV_FILE } else { 'C:\boardprep\.env' }),
  [int]$LivePort = 3000,
  [int]$TestPort = 3100,
  [int]$WaitSeconds = 120,
  [switch]$Rollback,
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)

$LiveProject = 'boardprep'
$TestProject = 'boardprep-test'
$Image = 'boardprep'

function Say([string]$Message) { Write-Host "`n=== $Message" -ForegroundColor Cyan }

# Runs a command, shows it, and stops the script if it fails (unless -AllowFail).
function Run {
  param([string]$Exe, [string[]]$Arguments, [switch]$AllowFail)
  Write-Host "> $Exe $($Arguments -join ' ')"
  if ($DryRun) { return 0 }
  & $Exe @Arguments | Out-Host
  $code = $LASTEXITCODE
  if ($code -ne 0 -and -not $AllowFail) {
    throw "Command failed (exit code $code): $Exe $($Arguments -join ' ')"
  }
  return $code
}

# True if the site on this port answers /api/health and /login within the time limit.
function Test-SiteUp([int]$Port, [int]$Seconds) {
  if ($DryRun) { Write-Host "(dry run) would check http://localhost:$Port/api/health and /login"; return $true }
  $deadline = (Get-Date).AddSeconds($Seconds)
  while ((Get-Date) -lt $deadline) {
    try {
      $health = Invoke-WebRequest -Uri "http://localhost:$Port/api/health" -UseBasicParsing -TimeoutSec 5
      if ($health.StatusCode -eq 200 -and $health.Content -match '"ok"\s*:\s*true') {
        $login = Invoke-WebRequest -Uri "http://localhost:$Port/login" -UseBasicParsing -TimeoutSec 15
        if ($login.StatusCode -eq 200) { return $true }
      }
    } catch { }
    Start-Sleep -Seconds 3
  }
  return $false
}

function Test-ImageExists([string]$Tag) {
  if ($DryRun) { return $true }
  & docker image inspect $Tag *> $null
  return ($LASTEXITCODE -eq 0)
}

function Start-Live([string]$Tag) {
  $env:BOARDPREP_IMAGE = $Tag
  $env:BOARDPREP_PORT = "$LivePort"
  Run docker @('compose', '-p', $LiveProject, 'up', '-d', '--no-build', '--force-recreate', 'server') | Out-Null
}

$started = Get-Date
$legacy = @()   # containers from the old way of running the site, replaced after the new image passes
try {
  Say 'Checking Docker'
  if (-not $DryRun) {
    & docker info *> $null
    if ($LASTEXITCODE -ne 0) { throw 'Docker is not running. Start Docker Desktop and try again.' }
  }

  # ---------------------------------------------------------------- rollback only
  if ($Rollback) {
    Say 'Rolling back to the previous image'
    if (-not (Test-ImageExists "${Image}:previous")) { throw "There is no previous image (${Image}:previous) to go back to." }
    Run docker @('tag', "${Image}:previous", "${Image}:latest") | Out-Null
    Start-Live "${Image}:latest"
    if (-not (Test-SiteUp $LivePort $WaitSeconds)) { throw 'Rolled back, but the site is not answering. Check: docker compose -p boardprep logs server' }
    Write-Host 'Rollback finished. The previous version is live.' -ForegroundColor Green
    return
  }

  # ---------------------------------------------------------------- 1. env file
  Say 'Finding the settings file'
  if (Test-Path $EnvFile) {
    $target = Join-Path (Get-Location) '.env'
    if ((Resolve-Path $EnvFile).Path -ne $target) {
      Write-Host "Using $EnvFile"
      if (-not $DryRun) { Copy-Item $EnvFile $target -Force }
    }
  } elseif (-not (Test-Path '.env')) {
    throw "No .env file found. Put your settings in $EnvFile (or set BOARDPREP_ENV_FILE)."
  }

  # Another stack already using the live port would clash with the new one.
  if (-not $DryRun) {
    $others = & docker ps --filter "publish=$LivePort" --format '{{.Names}}' | Where-Object { $_ -and $_ -notlike "$LiveProject-*" }
    $legacy = @($others)
    if ($legacy.Count) {
      Write-Host "Port $LivePort is used by the old container ($($legacy -join ', ')). It keeps running until the new image passes its test, then it is replaced."
    }
  }

  # ---------------------------------------------------------------- 2. remember live image
  Say 'Remembering the image that is live now'
  if (Test-ImageExists "${Image}:latest") {
    Run docker @('tag', "${Image}:latest", "${Image}:previous") | Out-Null
  } else {
    Write-Host 'No live image yet. This looks like the first deploy.'
  }

  # ---------------------------------------------------------------- 3. build candidate
  Say 'Building the new image (unchanged steps are reused, so this is fast)'
  $env:BOARDPREP_IMAGE = "${Image}:candidate"
  Run docker @('compose', 'build', 'server') | Out-Null

  # ---------------------------------------------------------------- 4. test candidate
  Say "Testing the new image on port $TestPort (the live site is not touched)"
  $env:BOARDPREP_PORT = "$TestPort"
  $ok = $false
  try {
    Run docker @('compose', '-p', $TestProject, 'up', '-d', '--no-build', 'server') | Out-Null
    $ok = Test-SiteUp $TestPort $WaitSeconds
    if (-not $ok -and -not $DryRun) {
      Write-Host 'The new image did not start properly. Last log lines:' -ForegroundColor Yellow
      & docker compose -p $TestProject logs --tail 60 server | Out-Host
    }
  } finally {
    Run docker @('compose', '-p', $TestProject, 'down', '--remove-orphans') -AllowFail | Out-Null
  }
  if (-not $ok) { throw 'TEST FAILED. Nothing was changed: the old version is still live.' }
  Write-Host 'The new image passed the test.' -ForegroundColor Green

  # ---------------------------------------------------------------- 5. swap
  Say 'Swapping in the new version'
  Run docker @('tag', "${Image}:candidate", "${Image}:latest") | Out-Null
  if ($legacy.Count) { Run docker (@('stop') + $legacy) | Out-Null }
  Start-Live "${Image}:latest"

  # ---------------------------------------------------------------- 6. check live, roll back if bad
  Say 'Checking the live site'
  if (-not (Test-SiteUp $LivePort $WaitSeconds)) {
    Write-Host 'The live site is not answering. Going back to the previous version.' -ForegroundColor Yellow
    if ($legacy.Count) {
      Run docker @('compose', '-p', $LiveProject, 'down') -AllowFail | Out-Null
      Run docker (@('start') + $legacy) -AllowFail | Out-Null
      throw 'SWAP FAILED. The old container was started again.'
    }
    if (Test-ImageExists "${Image}:previous") {
      Run docker @('tag', "${Image}:previous", "${Image}:latest") | Out-Null
      Start-Live "${Image}:latest"
      if (-not (Test-SiteUp $LivePort $WaitSeconds)) { throw 'Rolled back, but the site still is not answering. Check Docker Desktop.' }
      throw 'SWAP FAILED. The previous version is live again.'
    }
    throw 'SWAP FAILED and there is no previous image. Check: docker compose -p boardprep logs server'
  }

  # ---------------------------------------------------------------- 7. clean up
  Say 'Cleaning up'
  if ($legacy.Count) { Run docker (@('rm') + $legacy) -AllowFail | Out-Null }   # so it cannot restart later and grab the port
  Run docker @('image', 'prune', '-f') -AllowFail | Out-Null

  $secs = [int]((Get-Date) - $started).TotalSeconds
  Write-Host "`nDeploy finished in $secs seconds. The new version is live on port $LivePort." -ForegroundColor Green
}
finally {
  Remove-Item Env:BOARDPREP_IMAGE -ErrorAction SilentlyContinue
  Remove-Item Env:BOARDPREP_PORT -ErrorAction SilentlyContinue
}
