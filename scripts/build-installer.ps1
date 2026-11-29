# BranchLens One-Click Release & Non-Admin Installer Builder
param(
    [string]$Configuration = "Release",
    [string]$Runtime = "win-x64"
)

$ErrorActionPreference = "Stop"
$rootDir = Split-Path -Parent $PSScriptRoot

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host " Building BranchLens Installer ($Configuration - $Runtime) " -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan

# 1. Build Angular Frontend
Write-Host "`n[1/4] Building Angular frontend for production..." -ForegroundColor Yellow
Push-Location "$rootDir\frontend\branchlens-ui"
try {
    npm.cmd run build
} finally {
    Pop-Location
}

# 2. Publish .NET Desktop App
Write-Host "`n[2/4] Publishing BranchLens Desktop ($Runtime, Self-Contained)..." -ForegroundColor Yellow
$publishDir = "$rootDir\dist\publish-$Runtime"
dotnet publish "$rootDir\src\BranchLens.Desktop\BranchLens.Desktop.csproj" `
    -c $Configuration `
    -r $Runtime `
    --self-contained true `
    -o $publishDir

# 3. Locate Inno Setup Compiler
Write-Host "`n[3/4] Locating Inno Setup 6 compiler (ISCC.exe)..." -ForegroundColor Yellow
$isccCandidates = @(
    "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe",
    "$env:ProgramFiles (x86)\Inno Setup 6\ISCC.exe",
    "$env:ProgramFiles\Inno Setup 6\ISCC.exe"
)
$isccPath = $isccCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1

if (-not $isccPath) {
    throw "ISCC.exe not found. Please install Inno Setup 6 (winget install JRSoftware.InnoSetup)."
}
Write-Host "Found ISCC at: $isccPath" -ForegroundColor Green

# 4. Compile Installer
Write-Host "`n[4/4] Compiling non-admin installer..." -ForegroundColor Yellow
& $isccPath "$rootDir\installer\BranchLens.iss"

$outputInstaller = "$rootDir\dist\installer\BranchLens-Setup-x64.exe"
if (Test-Path $outputInstaller) {
    $sizeMb = [math]::Round((Get-Item $outputInstaller).Length / 1MB, 2)
    Write-Host "`n==========================================================" -ForegroundColor Green
    Write-Host " Installer created successfully!" -ForegroundColor Green
    Write-Host " Path: $outputInstaller" -ForegroundColor White
    Write-Host " Size: $sizeMb MB" -ForegroundColor White
    Write-Host " Privileges: Per-user (No admin access required)" -ForegroundColor White
    Write-Host "==========================================================" -ForegroundColor Green
} else {
    throw "Installer generation failed."
}
