#!/usr/bin/env sh
set -eu

cd "$(dirname "$0")/.."
target="${1:-x86_64-pc-windows-gnu}"
rustup target add "$target"
cargo build --release --target "$target"
mkdir -p dist
cp "target/$target/release/network-pulse.exe" dist/network-pulse.exe
(
    cd dist
    sha256sum network-pulse.exe > SHA256SUMS.txt
)
printf 'Created %s/dist/network-pulse.exe\n' "$PWD"
