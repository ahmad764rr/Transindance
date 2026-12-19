#!/bin/sh
# A separate Compose project keeps rehearsal data out of the normal database.
set -eu
cd "$(dirname "$0")/.."
project="labtrace-check-$(date +%s)-$$"
secret() { od -An -N24 -tx1 /dev/urandom | tr -d ' \n'; }
export LABTRACE_DEMO=1 LABTRACE_PUBLIC_URL=https://localhost:8443
LABTRACE_SECRET_KEY=$(secret)
LABTRACE_DEMO_PASSWORD=$(secret)
LABTRACE_ADMIN_PASSWORD=$(secret)
export LABTRACE_SECRET_KEY LABTRACE_DEMO_PASSWORD LABTRACE_ADMIN_PASSWORD
export LABTRACE_ADMIN_EMAIL=admin@labtrace.test
compose() { docker compose -p "$project" "$@"; }
echo "Use a private terminal. Port 8443 must be available."
echo "Stop this rehearsal with docker compose -p $project down"
compose up --build -d --wait
compose exec -T app python -m unittest discover -s tests
printf 'Open https://localhost:8443\nDemo users demo@labtrace.test and omar@labtrace.test share %s\nAdmin admin@labtrace.test uses %s\n' "$LABTRACE_DEMO_PASSWORD" "$LABTRACE_ADMIN_PASSWORD"
