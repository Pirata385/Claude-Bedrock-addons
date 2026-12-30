#!/bin/sh
# Type-checks the scripts. Usage: tests/typecheck.sh <folder with node_modules/@minecraft/{server,server-ui,common,vanilla-data}>
here=$(cd "$(dirname "$0")" && pwd); tmp=$(mktemp -d)
cat > "$tmp/tsconfig.json" <<JSON
{ "compilerOptions": { "allowJs": true, "checkJs": true, "noEmit": true, "strict": false, "target": "es2023", "module": "es2022", "moduleResolution": "bundler", "skipLibCheck": true,
  "lib": ["es2023"], "types": [], "paths": { "@minecraft/*": ["$1/node_modules/@minecraft/*"] } }, "include": ["$here/../BP/scripts/**/*.js", "$here/globals.d.ts"] }
JSON
tsc -p "$tmp/tsconfig.json"; code=$?; rm -r "$tmp"; exit $code
