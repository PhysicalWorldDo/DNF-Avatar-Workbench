[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$StageRoot,

    [Parameter(Mandatory = $true)]
    [string]$ZipPath,

    [Parameter(Mandatory = $true)]
    [string]$ExpectedVersion
)

$ErrorActionPreference = "Stop"

$requiredFiles = @(
    "tool.json",
    "bin/run.cmd",
    "bin/app/DnfAvatarWorkbench.exe",
    "bin/app/WebView2Loader.dll"
)

function Get-StreamSha256 {
    param([Parameter(Mandatory = $true)][System.IO.Stream]$Stream)

    $sha256 = [System.Security.Cryptography.SHA256]::Create()
    try {
        $bytes = $sha256.ComputeHash($Stream)
        return ([System.BitConverter]::ToString($bytes)).Replace("-", "")
    }
    finally {
        $sha256.Dispose()
    }
}

$stageFullPath = [System.IO.Path]::GetFullPath($StageRoot).TrimEnd("\")
if (-not (Test-Path -LiteralPath $stageFullPath -PathType Container)) {
    throw "Staged package directory does not exist: $stageFullPath"
}
if (-not (Test-Path -LiteralPath $ZipPath -PathType Leaf)) {
    throw "Release ZIP does not exist: $ZipPath"
}

$stagePrefix = "$stageFullPath\"
$stageFiles = @(
    Get-ChildItem -LiteralPath $stageFullPath -Recurse -File | ForEach-Object {
        $_.FullName.Substring($stagePrefix.Length).Replace("\", "/")
    }
)
$missingStageFiles = @($requiredFiles | Where-Object { $_ -notin $stageFiles })
$extraStageFiles = @($stageFiles | Where-Object { $_ -notin $requiredFiles })
if ($missingStageFiles.Count -gt 0) {
    throw "Staged package is missing required files: $($missingStageFiles -join ', ')"
}
if ($extraStageFiles.Count -gt 0) {
    throw "Staged package contains unexpected files: $($extraStageFiles -join ', ')"
}

Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::OpenRead($ZipPath)
try {
    $zipEntryByPath = @{}
    $zipFileEntries = @($zip.Entries | Where-Object { -not [string]::IsNullOrEmpty($_.Name) })
    if ($zipFileEntries.Count -ne $requiredFiles.Count) {
        throw "Release ZIP must contain exactly $($requiredFiles.Count) files; found $($zipFileEntries.Count)"
    }
    foreach ($entry in $zipFileEntries) {
        $normalizedPath = $entry.FullName.Replace("\", "/")
        if ($zipEntryByPath.ContainsKey($normalizedPath)) {
            throw "Release ZIP contains a duplicate file entry: $normalizedPath"
        }
        $zipEntryByPath[$normalizedPath] = $entry
    }
    $zipFiles = @($zipEntryByPath.Keys)
    $missingZipFiles = @($requiredFiles | Where-Object { $_ -notin $zipFiles })
    $extraZipFiles = @($zipFiles | Where-Object { $_ -notin $requiredFiles })
    if ($missingZipFiles.Count -gt 0) {
        throw "Release ZIP is missing required files: $($missingZipFiles -join ', ')"
    }
    if ($extraZipFiles.Count -gt 0) {
        throw "Release ZIP contains unexpected files: $($extraZipFiles -join ', ')"
    }

    foreach ($relativePath in $requiredFiles) {
        $stagePath = Join-Path $stageFullPath $relativePath.Replace("/", "\")
        $stageHash = (Get-FileHash -LiteralPath $stagePath -Algorithm SHA256).Hash
        $entry = $zipEntryByPath[$relativePath]
        $stream = $entry.Open()
        try {
            $zipHash = Get-StreamSha256 -Stream $stream
        }
        finally {
            $stream.Dispose()
        }
        if ($stageHash -ne $zipHash) {
            throw "ZIP entry differs from staged file: $relativePath"
        }
    }

    $toolEntry = $zipEntryByPath["tool.json"]
    $reader = [System.IO.StreamReader]::new($toolEntry.Open(), [System.Text.Encoding]::UTF8)
    try {
        $tool = $reader.ReadToEnd() | ConvertFrom-Json
    }
    finally {
        $reader.Dispose()
    }
    if ($tool.id -ne "dnf_avatar_workbench") {
        throw "Unexpected tool id in tool.json: $($tool.id)"
    }
    if ($tool.version -ne $ExpectedVersion) {
        throw "Unexpected version in tool.json: $($tool.version)"
    }
    if ($tool.entry -ne "bin/run.cmd") {
        throw "Unexpected entry in tool.json: $($tool.entry)"
    }
}
finally {
    $zip.Dispose()
}

Write-Output "Release package verification passed: $ZipPath"
