#!/bin/sh
set -eu
cd "$(dirname "$0")/.."

if [ -z "${CC_wasm32_unknown_unknown:-}" ] && [ -x /opt/homebrew/opt/llvm/bin/clang ]; then
  export CC_wasm32_unknown_unknown=/opt/homebrew/opt/llvm/bin/clang
  export AR_wasm32_unknown_unknown=/opt/homebrew/opt/llvm/bin/llvm-ar
fi

cargo build --manifest-path wasm/Cargo.toml --target wasm32-unknown-unknown --release --locked

tmp=wasm/target/pkg
rm -rf "$tmp"
wasm-bindgen wasm/target/wasm32-unknown-unknown/release/zipreader_iroh.wasm \
  --out-dir "$tmp" --target web --weak-refs

node -e 'const ts = require("typescript"), fs = require("fs"), f = process.argv[1]; fs.writeFileSync(f, ts.transpileModule(fs.readFileSync(f, "utf8"), { compilerOptions: { removeComments: true, target: "esnext", module: "esnext" } }).outputText);' "$tmp/zipreader_iroh.js"
perl -0pi -e 's{/\*.*?\*/\n?}{}gs; s{\n{3,}}{\n\n}g; s{^\n+}{}' "$tmp/zipreader_iroh.d.ts"

hash=$(cat "$tmp/zipreader_iroh.js" "$tmp/zipreader_iroh_bg.wasm" | shasum -a 256 | cut -c1-12)
rm -rf public/iroh
mkdir -p "public/iroh/$hash" src/lib/iroh
cp "$tmp/zipreader_iroh.js" "$tmp/zipreader_iroh_bg.wasm" "public/iroh/$hash/"
cp "$tmp/zipreader_iroh.d.ts" src/lib/iroh/zipreader_iroh.d.ts
printf 'export const IROH_MODULE = "/iroh/%s/zipreader_iroh.js";\n' "$hash" > src/lib/iroh/module.ts
ls -l "public/iroh/$hash"
