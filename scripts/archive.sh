#!/usr/bin/env bash
# Bundle Frame and its productions' sources (videos/ and examples/) into a tar.gz for
# safekeeping. Rendered build output, dependencies, logs and anything that may hold
# secrets stay out.
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
umask 077

STAMP="$(date +%Y%m%d-%H%M%S)-$$"
NAME="frame-source-$STAMP"
DEST="${FRAME_ARCHIVE_DIR:-$HOME/tmp/backup/frame}"
mkdir -p "$DEST"
ARCHIVE="$DEST/$NAME.tar.gz"
TMP="$DEST/.$NAME.tmp.tar.gz"

trap 'rm -f "$TMP"' EXIT

find . \
    \( -type d \( \
    -name .git -o \
    -name node_modules -o \
    -name build -o \
    -name dist -o \
    -name out -o \
    -name target -o \
    -name coverage -o \
    -name logs -o \
    -name .cache -o \
    -name '.frame-tmp-*' \
    \) -prune \) -o \
    \( \( -type f -o -type l \) \
    ! -name .DS_Store \
    ! -name Thumbs.db \
    ! -name '*.swp' \
    ! -name '*.swo' \
    ! -name '*~' \
    ! -name .env \
    ! -name .npmrc \
    ! -name .netrc \
    ! -name credentials.json \
    ! \( -name '.env.*' ! -name '*.example' \) \
    ! -name '*.pem' \
    ! -name '*.key' \
    ! -name '*.p8' \
    ! -name '*.p12' \
    ! -name '*.pfx' \
    ! -name '*.log' \
    ! -name '*.pid' \
    ! -name '.lock-*' \
    ! -name '*.tsbuildinfo' \
    ! -name .eslintcache \
    ! -name '*.tar' \
    ! -name '*.tar.gz' \
    ! -name '*.tgz' \
    ! -name '*.zip' \
    ! -name '*.7z' \
    -print0 \) |
    sort -z |
    tar -czf "$TMP" --null --no-recursion --files-from=-

mv -f "$TMP" "$ARCHIVE"
trap - EXIT

read -r sha256 _ < <(sha256sum "$ARCHIVE")
printf 'Created %s (%s files, %s)\n' \
    "$ARCHIVE" \
    "$(tar -tzf "$ARCHIVE" | wc -l)" \
    "$(du -h "$ARCHIVE" | cut -f1)"
printf 'SHA256 %s\n' "$sha256"
