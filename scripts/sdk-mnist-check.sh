#!/bin/sh
# Check the packaged compiler and offline cache before emitting the SDK inventory.
# Release-bound template checks and just vv still run against the published image.
set -eu
root=$(CDPATH='' cd -- "$(dirname "$0")/.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
trap 'exit 1' HUP INT TERM
cp -R "$root/examples/mnist" "$work/project"
cd "$work/project"
# Never accept local build output as evidence for the shipped inputs.
rm -rf .lexlean target
lexlean lock --check
lexlean check --all
lexlean production verify-artifact dist
cargo metadata --frozen --format-version 1 >/dev/null
