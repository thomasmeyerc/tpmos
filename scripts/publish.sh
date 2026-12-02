#!/bin/sh
# Builds TPMos and publishes it to GitHub Pages (the gh-pages branch of thomasmeyerc/tpmos).
# Sync is built in when VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are set, either in
# .env.local or in the environment. Both values are public by design.
#
#   sh scripts/publish.sh
set -e
cd "$(dirname "$0")/.."
npm test
npm run build
out=$(mktemp -d "${TMPDIR:-/tmp}/tpmos.XXXXXX")
cp -R dist/. "$out/"
touch "$out/.nojekyll"   # serve files as they are, without GitHub's Jekyll step
cd "$out"
git init -q -b gh-pages
git add -A
git -c commit.gpgsign=false commit -q -m "Publish $(date '+%Y-%m-%d %H:%M')"
git push -q -f https://github.com/thomasmeyerc/tpmos.git gh-pages
echo "Published. Live in a minute at https://thomasmeyerc.github.io/tpmos/"
