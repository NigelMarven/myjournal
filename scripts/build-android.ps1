# Build signed release Android APK (Tauri v2, universal aarch64 + armv7)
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
$env:CARGO_TARGET_X86_64_PC_WINDOWS_MSVC_LINKER = "$llvmBin\lld-link.exe"
$env:CC_x86_64_pc_windows_msvc = "$llvmBin\clang-cl.exe"
$env:CXX_x86_64_pc_windows_msvc = "$llvmBin\clang-cl.exe"
$env:AR_x86_64_pc_windows_msvc = "$llvmBin\llvm-lib.exe"
$env:RC = "$llvmBin\llvm-rc.exe"

$env:JAVA_HOME = "$toolsDir\jdk-17"
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
$env:NDK_HOME = "$env:ANDROID_HOME\ndk\27.3.13750724"
$env:CARGO_TARGET_DIR = "$env:LOCALAPPDATA\MyJournalCargoTarget"
$env:GRADLE_USER_HOME = "$env:LOCALAPPDATA\MyJournalGradleHome"
$env:PATH = "$toolsDir\bin;$llvmBin;$env:USERPROFILE\.cargo\bin;$env:JAVA_HOME\bin;$env:ANDROID_HOME\platform-tools;$env:PATH"

Set-Location $linkPath
npm.cmd run sync-web
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

npx.cmd tauri android build --apk --target aarch64 --target armv7
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$releaseDir = Join-Path $root "releases"
New-Item -ItemType Directory -Force -Path $releaseDir | Out-Null
$apk = "$linkPath\src-tauri\gen\android\app\build\outputs\apk\universal\release\app-universal-release.apk"
$dstApk = Join-Path $releaseDir "MyJournal.apk"
Copy-Item $apk $dstApk -Force
Write-Host "OK: $dstApk"
