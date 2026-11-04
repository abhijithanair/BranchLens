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

Write-Host "Found GitHub token. Fetching release info..." -ForegroundColor Cyan
$releaseJson = curl.exe -s -H "Authorization: Bearer $token" https://api.github.com/repos/abhijithanair/BranchLens/releases/tags/v1.0.0 | ConvertFrom-Json

$releaseId = $releaseJson.id
Write-Host "Release ID: $releaseId" -ForegroundColor Green

# Check existing assets and delete old BranchLens-Setup-x64.exe if present
foreach ($asset in $releaseJson.assets) {
    if ($asset.name -eq "BranchLens-Setup-x64.exe") {
        Write-Host "Deleting existing asset id $($asset.id)..." -ForegroundColor Yellow
        curl.exe -s -X DELETE -H "Authorization: Bearer $token" "https://api.github.com/repos/abhijithanair/BranchLens/releases/assets/$($asset.id)"
    }
}

$installerPath = "dist\installer\BranchLens-Setup-x64.exe"
if (-not (Test-Path $installerPath)) {
    throw "Installer binary not found at $installerPath"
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
    Write-Host "`nSuccessfully uploaded installer to GitHub Release!" -ForegroundColor Green
    Write-Host "Download URL: $($respObj.browser_download_url)" -ForegroundColor White
} else {
    Write-Host "Upload response: $response" -ForegroundColor Red
}
