#!/usr/bin/env bash
set -euo pipefail
# Test the actual npm tarball, not the source entry point. No dependencies or
# registry access are needed for installing this local package.
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
# Convert the directory for native Node/npm when running in Git Bash.
if command -v cygpath >/dev/null 2>&1; then
  tmp="$(cygpath -m "$tmp")"
fi
tarball="$(npm pack --silent --pack-destination "$tmp")"
cd "$tmp"
npm init --yes >/dev/null
npm install --offline --ignore-scripts --no-audit --no-fund "./$tarball"
npm exec --offline -- killswitch --help
npm exec --offline -- killswitch init --version 2 \
  --project Smoke --question 'Does the installed CLI work?' --proof 'A saved contract' \
  --test 'Run installed bin' --metric points --direction higher --min-gain 15 --too-small 5 \
  --max-overhead 1.5 --aggregation 'One pair' --require-cost no --max-score 100 \
  --max-hours 1 --max-usd 0 --max-extend-hours 0 --max-extend-usd 0 --max-extend-days 0 \
  --drop-if 'Unacceptable harm' --scope Smoke --baseline-method 'Normal workflow' \
  --validity-checks 'Installed command runs' --opportunity 'One run' --min-exposure 1 \
  --require-evidence no --follow-up none --reopen-when 'New evidence' --next-investment 'One hour'
# TESTING is an intentional nonzero CLI code, so do not skip receipt.
status=0
npm exec --offline -- killswitch check || status=$?
test "$status" -eq 2
npm exec --offline -- killswitch receipt > receipt.json
node -e "const r = require('./receipt.json'); if (r.action !== 'TESTING' || r.actionIsPreview !== true) process.exit(1)"
