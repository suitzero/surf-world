#!/bin/bash
# Copies the GFL language core from a checkout of github.com/suitzero/gfl.
# usage: scripts/sync-gfl.sh /path/to/gfl
set -e
SRC="$1/src"
DST="$(dirname "$0")/../src/gfl"
for f in types expr reader schema palette surreal bounds camera budget parser interpreter; do
  sed -E "s#from '(\./[a-z]+)(\.ts)?'#from '\1.ts'#" "$SRC/gfl/$f.ts" > "$DST/$f.ts"
done
cp "$SRC/playground/share.ts" "$DST/share.ts"
cat > "$DST/README.md" <<END
Copied from https://github.com/suitzero/gfl at $(git -C "$1" rev-parse --short HEAD) by \`scripts/sync-gfl.sh\`.
Do not edit here: change it there and sync again.
END
