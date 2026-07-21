[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$Version,

    [string]$DnfToolAllRoot
)

$ErrorActionPreference = "Stop"

$projectRoot = [System.IO.Path]::GetFullPath((Split-Path $PSScriptRoot -Parent)).TrimEnd("\")
if ([string]::IsNullOrWhiteSpace($DnfToolAllRoot)) {
    $sourcesRoot = Split-Path $projectRoot -Parent
    $DnfToolAllRoot = Split-Path $sourcesRoot -Parent
}
$toolAllRoot = [System.IO.Path]::GetFullPath($DnfToolAllRoot).TrimEnd("\")
$expectedProjectRoot = [System.IO.Path]::GetFullPath(
    (Join-Path $toolAllRoot "sources\dnf_avatar_workbench")
).TrimEnd("\")
if ($projectRoot -ne $expectedProjectRoot) {
    throw "Project root does not match the requested DNFtoolall root: $projectRoot"
}

$packageJson = Get-Content -LiteralPath (Join-Path $projectRoot "package.json") -Raw -Encoding UTF8 | ConvertFrom-Json
$tauriConfig = Get-Content -LiteralPath (Join-Path $projectRoot "src-tauri\tauri.conf.json") -Raw -Encoding UTF8 | ConvertFrom-Json
$toolJson = Get-Content -LiteralPath (Join-Path $projectRoot "packaging\tool.json") -Raw -Encoding UTF8 | ConvertFrom-Json
$cargoVersionLine = Get-Content -LiteralPath (Join-Path $projectRoot "Cargo.toml") -Encoding UTF8 |
    Where-Object { $_ -match '^version\s*=\s*"([^"]+)"$' } |
    Select-Object -First 1
$cargoVersion = [regex]::Match($cargoVersionLine, '"([^"]+)"').Groups[1].Value
$declaredVersions = @($packageJson.version, $tauriConfig.version, $toolJson.version, $cargoVersion)
$versionMismatches = @($declaredVersions | Where-Object { $_ -ne $Version })
if ($versionMismatches.Count -gt 0) {
    throw "Project version files do not all match $Version"
}

$releaseRoot = Join-Path $projectRoot "target\release"
$sourceFiles = [ordered]@{
    "tool.json" = Join-Path $projectRoot "packaging\tool.json"
    "bin/run.cmd" = Join-Path $projectRoot "packaging\run.cmd"
    "bin/app/DnfAvatarWorkbench.exe" = Join-Path $releaseRoot "DnfAvatarWorkbench.exe"
    "bin/app/WebView2Loader.dll" = Join-Path $releaseRoot "WebView2Loader.dll"
}
foreach ($sourcePath in $sourceFiles.Values) {
    if (-not (Test-Path -LiteralPath $sourcePath -PathType Leaf)) {
        throw "Required build output does not exist: $sourcePath"
    }
}

$stageRoot = [System.IO.Path]::GetFullPath(
    (Join-Path $toolAllRoot "staged\dnf_avatar_workbench")
).TrimEnd("\")
$expectedStageRoot = [System.IO.Path]::GetFullPath(
    (Join-Path $toolAllRoot "staged\dnf_avatar_workbench")
).TrimEnd("\")
if ($stageRoot -ne $expectedStageRoot) {
    throw "Refusing to replace unexpected staged path: $stageRoot"
}
if (Test-Path -LiteralPath $stageRoot) {
    Remove-Item -LiteralPath $stageRoot -Recurse -Force
}
New-Item -ItemType Directory -Path (Join-Path $stageRoot "bin\app") -Force | Out-Null

foreach ($relativePath in $sourceFiles.Keys) {
    $destinationPath = Join-Path $stageRoot $relativePath.Replace("/", "\")
    $destinationDirectory = Split-Path $destinationPath -Parent
    New-Item -ItemType Directory -Path $destinationDirectory -Force | Out-Null
    Copy-Item -LiteralPath $sourceFiles[$relativePath] -Destination $destinationPath -Force
}

$packagesRoot = Join-Path $toolAllRoot "packages"
New-Item -ItemType Directory -Path $packagesRoot -Force | Out-Null
$zipPath = Join-Path $packagesRoot "dnf_avatar_workbench-$Version-win-x64.zip"
if (Test-Path -LiteralPath $zipPath) {
    Remove-Item -LiteralPath $zipPath -Force
}
Compress-Archive -Path (Join-Path $stageRoot "*") -DestinationPath $zipPath -CompressionLevel Optimal

& (Join-Path $PSScriptRoot "verify-release-package.ps1") `
    -StageRoot $stageRoot `
    -ZipPath $zipPath `
    -ExpectedVersion $Version

$zipHash = (Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash
$zipSize = (Get-Item -LiteralPath $zipPath).Length
Write-Output "PACKAGE_PATH=$zipPath"
Write-Output "PACKAGE_SHA256=$zipHash"
Write-Output "PACKAGE_SIZE=$zipSize"
