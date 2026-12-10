# Build portable Windows MyJournal.exe (Tauri v2 + LLVM + local Windows 11 SDK)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$toolsDir = "$env:LOCALAPPDATA\MyJournalDevTools"
$linkPath = "$env:LOCALAPPDATA\MyJournalLink"
$x = "$toolsDir\xwin-cache\xwin"
$llvmBin = "$toolsDir\llvm\bin"

if (-not (Test-Path $linkPath)) {
  cmd /c mklink /J "$linkPath" "$root"
}

$crtLib = "$x\crt\lib\x86_64"
$ucrtLib = "$x\sdk\lib\ucrt\x86_64"
$umLib = "$x\sdk\lib\um\x86_64"
$incDirs = @(
  "$x\crt\include",
  "$x\sdk\include\ucrt",
  "$x\sdk\include\shared",
  "$x\sdk\include\um",
  "$x\sdk\include\winrt",
  "$x\unpack\Win11SDK_10.0.26100_headers.msi\include\shared",
  "$x\unpack\Win11SDK_10.0.26100_headers.msi\include\um",
  "$x\unpack\Win11SDK_10.0.26100_headers.msi\include\winrt"
) | Where-Object { Test-Path $_ }

$env:LIB = "$crtLib;$ucrtLib;$umLib"
$env:INCLUDE = ($incDirs -join ';')
$env:CLANG_NO_DEFAULT_CONFIG = "1"
$env:CARGO_TARGET_DIR = "$env:LOCALAPPDATA\MyJournalCargoTarget"
$env:CARGO_TARGET_X86_64_PC_WINDOWS_MSVC_LINKER = "$llvmBin\lld-link.exe"
$env:CC_x86_64_pc_windows_msvc = "$llvmBin\clang-cl.exe"
$env:CXX_x86_64_pc_windows_msvc = "$llvmBin\clang-cl.exe"
$env:AR_x86_64_pc_windows_msvc = "$llvmBin\llvm-lib.exe"
$env:RC = "$llvmBin\llvm-rc.exe"
$env:PATH = "$toolsDir\bin;$llvmBin;$env:USERPROFILE\.cargo\bin;$env:PATH"

Set-Location $linkPath
npm.cmd run sync-web
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

npx.cmd tauri build --no-bundle --target x86_64-pc-windows-msvc
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$releaseDir = Join-Path $root "releases"
New-Item -ItemType Directory -Force -Path $releaseDir | Out-Null
$srcExe = "$env:CARGO_TARGET_DIR\x86_64-pc-windows-msvc\release\myjournal.exe"
$dstExe = Join-Path $releaseDir "MyJournal.exe"
Copy-Item $srcExe $dstExe -Force
Write-Host "OK: $dstExe"
