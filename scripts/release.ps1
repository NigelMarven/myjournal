# One-command release helper for GitHub Actions CI:
# Usage: .\scripts\release.ps1 1.1.3
# Updates versions, verifies sync-web, commits, tags vX.Y.Z, and pushes to origin.
param(
  [Parameter(Mandatory = $true)]
  [string]$Version,
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root

$cleanVer = $Version.Trim() -replace '^v', ''
if ($cleanVer -notmatch '^\d+\.\d+\.\d+$') {
  throw "Неверный формат версии '$Version'. Используй X.Y.Z (например 1.1.3)"
}
$tag = "v$cleanVer"

# Ensure tag does not already exist locally
$existingTag = git tag -l $tag
if ($existingTag) {
  throw "Тег $tag уже существует локально"
}

# Update versions in package.json, package-lock.json, tauri.conf.json, Cargo.toml
@'
const fs = require('fs');
const ver = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(ver || '')) {
  throw new Error('Invalid version passed to node: ' + ver);
}

for (const file of ['package.json', 'src-tauri/tauri.conf.json']) {
  const j = JSON.parse(fs.readFileSync(file, 'utf8'));
  j.version = ver;
  fs.writeFileSync(file, JSON.stringify(j, null, 2) + '\n', 'utf8');
}

const lock = JSON.parse(fs.readFileSync('package-lock.json', 'utf8'));
lock.version = ver;
if (lock.packages && lock.packages['']) lock.packages[''].version = ver;
fs.writeFileSync('package-lock.json', JSON.stringify(lock, null, 2) + '\n', 'utf8');

let cargo = fs.readFileSync('src-tauri/Cargo.toml', 'utf8');
cargo = cargo.replace(/^(\s*version\s*=\s*")[^"]+(")/m, `$1${ver}$2`);
fs.writeFileSync('src-tauri/Cargo.toml', cargo, 'utf8');
'@ | node - $cleanVer
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# Verify sync-web & JS syntax
node scripts/sync-web.mjs
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

if ($DryRun) {
  Write-Host "[DryRun] Версия обновлена до $cleanVer, коммит и push пропущены."
  git status --short
  exit 0
}

git add package.json package-lock.json src-tauri/tauri.conf.json src-tauri/Cargo.toml
git commit -m "release: $tag"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

git tag -a $tag -m "Release $tag"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

git push origin main
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

git push origin $tag
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "OK: $tag отправлен на GitHub. Сборка и публикация запущены в GitHub Actions:"
Write-Host "https://github.com/NigelMarven/myjournal/actions"
