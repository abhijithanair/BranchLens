param(
    [string]$Tag = "v1.1.0",
    [string]$Title = "BranchLens v1.1.0",
    [string]$TargetBranch = "main"
)

$ErrorActionPreference = "Stop"

$credInput = "protocol=https`nhost=github.com`n`n"
$gcmPath = "C:\Program Files\Git\mingw64\bin\git-credential-manager.exe"
if (Test-Path $gcmPath) {
    $credOutput = $credInput | & $gcmPath get
} else {
    $credOutput = $credInput | git credential fill
}
$token = ($credOutput | Select-String 'password=(.+)').Matches.Groups[1].Value.Trim()

if (-not $token) {
    throw "GitHub token not found via git credential fill"
}

$headers = @{
    "Authorization" = "Bearer $token"
    "Accept"        = "application/vnd.github+json"
    "User-Agent"    = "BranchLens-Release-Script"
}

Write-Host "Checking GitHub Release for tag '$Tag'..." -ForegroundColor Cyan
$releaseUrl = "https://api.github.com/repos/abhijithanair/BranchLens/releases/tags/$Tag"
$releaseObj = $null
try {
    $releaseObj = Invoke-RestMethod -Uri $releaseUrl -Headers $headers -Method Get
} catch {
    # Release does not exist yet
}

if (-not $releaseObj -or -not $releaseObj.id) {
    Write-Host "Release '$Tag' not found. Creating new release on '$TargetBranch'..." -ForegroundColor Yellow
    $createBody = @{
        tag_name         = $Tag
        target_commitish = $TargetBranch
        name             = $Title
        body             = "BranchLens $Tag release: React application support, auto-unmark reviewed files on edit, Monaco diff syntax highlighting & collapsible context, searchable base/target branch pickers, VS Code jump-to-line on double-click, and Dependency Graph light mode & block zoom."
        draft            = $false
        prerelease       = $false
    } | ConvertTo-Json

    $releaseObj = Invoke-RestMethod `
        -Uri "https://api.github.com/repos/abhijithanair/BranchLens/releases" `
        -Headers $headers `
        -Method Post `
        -ContentType "application/json" `
        -Body $createBody
}

$releaseId = $releaseObj.id
Write-Host "Release ID: $releaseId ($($releaseObj.html_url))" -ForegroundColor Green

# Remove existing BranchLens-Setup-x64.exe asset if re-uploading
foreach ($asset in $releaseObj.assets) {
    if ($asset.name -eq "BranchLens-Setup-x64.exe") {
        Write-Host "Deleting existing asset id $($asset.id)..." -ForegroundColor Yellow
        Invoke-RestMethod `
            -Uri "https://api.github.com/repos/abhijithanair/BranchLens/releases/assets/$($asset.id)" `
            -Headers $headers `
            -Method Delete | Out-Null
    }
}

$installerPath = "dist\installer\BranchLens-Setup-x64.exe"
if (-not (Test-Path $installerPath)) {
    throw "Installer binary not found at $installerPath. Run .\scripts\build-installer.ps1 first."
}

$fileSize = (Get-Item $installerPath).Length
Write-Host "Uploading new installer ($([math]::Round($fileSize/1MB, 2)) MB)..." -ForegroundColor Cyan

$uploadUrl = "https://uploads.github.com/repos/abhijithanair/BranchLens/releases/$releaseId/assets?name=BranchLens-Setup-x64.exe"
$response = curl.exe -s -X POST `
    -H "Authorization: Bearer $token" `
    -H "Content-Type: application/octet-stream" `
    --data-binary "@$installerPath" `
    $uploadUrl

$respObj = $response | ConvertFrom-Json
if ($respObj.browser_download_url) {
    Write-Host "`nSuccessfully published installer to GitHub Release $Tag!" -ForegroundColor Green
    Write-Host "Download URL: $($respObj.browser_download_url)" -ForegroundColor White
} else {
    Write-Host "Upload response: $response" -ForegroundColor Red
    exit 1
}
