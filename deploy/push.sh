#!/usr/bin/env bash
# Rebuilds the app and redeploys it to LuxVPS (~/gimbal, containers gimbal-web on onyx-1 and gimbal-mainnet on gnoland-1). Leaves data/ and keystore/ alone.
set -euo pipefail
cd "$(dirname "$0")/.."
(cd web && npx vite build --logLevel warn)
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
cp ~/.local/bin/gnokey deploy/Dockerfile deploy/compose.yaml "$tmp/"
tar -czf "$tmp/bundle.tgz" web/dist web/server web/package.json web/package-lock.json scripts/gimbal-keeper.mjs -C "$tmp" Dockerfile compose.yaml gnokey
ssh -o BatchMode=yes luxvps 'cd ~/gimbal && tar -xzf - && docker compose build -q && docker compose up -d' < "$tmp/bundle.tgz"
