#!/bin/sh
set -eu
cd "$(dirname "$0")"
if [ -x ./bin/node ]; then exec ./bin/node dist/cli.js serve "$@"; fi
exec node dist/cli.js serve "$@"
