# Saves the last 24h of BoardPrep container logs to logs\YYYY-MM-DD.log and deletes files older than 30 days.
$root = $PSScriptRoot
$dir  = Join-Path $root 'logs'
New-Item -ItemType Directory -Force $dir | Out-Null
Set-Location $root
$file = Join-Path $dir ((Get-Date).ToString('yyyy-MM-dd') + '.log')
docker compose logs --no-color --timestamps --since 24h *> $file
Get-ChildItem $dir -Filter *.log | Where-Object LastWriteTime -lt (Get-Date).AddDays(-30) | Remove-Item
