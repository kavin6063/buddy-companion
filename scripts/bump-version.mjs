// Sets the app version everywhere it's declared, so the installed app, the Rust shell and the Python sidecar agree.
//   npm run version:set 1.2.0
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const version = process.argv[2] ?? "";
if (!/^\d+\.\d+\.\d+$/.test(version)) {
  console.error("usage: npm run version:set <major.minor.patch>");
  process.exit(1);
}

/** [file, pattern whose first group is kept before the new version] */
const FILES = [
  ["package.json", /^(\s*"version": ")[^"]+/m],
  ["src-tauri/tauri.conf.json", /^(\s*"version": ")[^"]+/m],
  ["src-tauri/Cargo.toml", /^(version = ")[^"]+/m],
  ["python/pyproject.toml", /^(version = ")[^"]+/m],
];

for (const [file, re] of FILES) {
  const path = join(root, file);
  const text = readFileSync(path, "utf8");
  if (!re.test(text)) throw new Error(`no version found in ${file}`);
  writeFileSync(path, text.replace(re, `$1${version}`));
  console.log(`${file} → ${version}`);
}
