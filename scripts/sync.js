#!/usr/bin/env node
// Keeps the copies of shared files in step with their originals.
//
//   shared/*.js        ->  extension/shared/  and  worker/public/shared/
//   extension/panel.css -> worker/public/panel.css
//
// Usage (from the repo root):
//   node scripts/sync.js          copy the originals over the copies
//   node scripts/sync.js --check  change nothing, list copies that differ, exit 1 if any do
//
// Only Node.js is needed. Edit the originals, never the copies.

const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const checkOnly = process.argv.includes("--check");

const pairs = [];
const sharedDir = path.join(root, "shared");
for (const name of fs.readdirSync(sharedDir).filter((f) => f.endsWith(".js")).sort()) {
  pairs.push([`shared/${name}`, `extension/shared/${name}`]);
  pairs.push([`shared/${name}`, `worker/public/shared/${name}`]);
}
pairs.push(["extension/panel.css", "worker/public/panel.css"]);

let differing = 0;
let copied = 0;

for (const [from, to] of pairs) {
  const source = fs.readFileSync(path.join(root, from));
  const target = path.join(root, to);
  const same = fs.existsSync(target) && fs.readFileSync(target).equals(source);
  if (same) continue;

  differing++;
  if (checkOnly) {
    console.log(`differs: ${to} (original: ${from})`);
  } else {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, source);
    copied++;
    console.log(`copied:  ${from} -> ${to}`);
  }
}

if (checkOnly) {
  if (differing) {
    console.log(`${differing} copy(ies) out of date. Run: node scripts/sync.js`);
    process.exit(1);
  }
  console.log(`All ${pairs.length} copies match their originals.`);
} else {
  console.log(copied ? `Done. ${copied} file(s) updated.` : `Nothing to do. All ${pairs.length} copies already match.`);
}
