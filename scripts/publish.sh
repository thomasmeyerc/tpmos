#!/bin/sh
# Builds TPMos and publishes it to GitHub Pages (the gh-pages branch of thomasmeyerc/tpmos).
#
#   sh scripts/publish.sh
set -e
cd "$(dirname "$0")/.."
# The sync database. Both values are public by design: the database only gives rows to the
# signed-in owner, and new sign-ups are switched off.
export VITE_SUPABASE_URL="${VITE_SUPABASE_URL:-https://lapmrjwpqcavyfflsvgy.supabase.co}"
export VITE_SUPABASE_ANON_KEY="${VITE_SUPABASE_ANON_KEY:-sb_publishable_Mi8We4C527V3zSBvRWJDVQ_MwFFCwWH}"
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
