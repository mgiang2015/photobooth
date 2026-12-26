#!/bin/sh
# Tests the app against the local Supabase stack. Needs: npx supabase start
set -e
npx supabase status -o env 2>/dev/null > /tmp/photobooth-supabase.env
set -a; . /tmp/photobooth-supabase.env; set +a
rm /tmp/photobooth-supabase.env
exec npx playwright test -c playwright.cloud.config.ts "$@"
