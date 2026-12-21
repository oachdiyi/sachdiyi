param(
    [string]$Target = "x86_64-pc-windows-msvc"
)

$ErrorActionPreference = "Stop"
Set-Location (Split-Path -Parent $PSScriptRoot)
rustup target add $Target
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
cargo build --release --target $Target
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
New-Item -ItemType Directory -Force -Path dist | Out-Null
Copy-Item -Force "target/$Target/release/network-pulse.exe" "dist/network-pulse.exe"
$hash = (Get-FileHash -Algorithm SHA256 "dist/network-pulse.exe").Hash.ToLowerInvariant()
Set-Content -Path "dist/SHA256SUMS.txt" -Value "$hash  network-pulse.exe" -Encoding ascii
Write-Output "Created $PWD/dist/network-pulse.exe"
