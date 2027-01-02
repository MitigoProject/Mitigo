import { open, readdir, readFile, unlink, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join, relative, resolve } from "node:path";
import * as JO from "javascript-obfuscator";

const obfuscate = JO.obfuscate || JO.default?.obfuscate;
if (typeof obfuscate !== "function") {
  console.error("obfuscate.mjs: javascript-obfuscator export not found");
  process.exit(1);
}

const PUBLIC_DIR = join(process.cwd(), ".output", "public");

const CFF_MAX_BYTES = 1_500_000;

const baseOptions = {
  compact: true,
  controlFlowFlattening: false,
  controlFlowFlatteningThreshold: 0,
  deadCodeInjection: false,
  deadCodeInjectionThreshold: 0,
  debugProtection: false,
  disableConsoleOutput: false,
  identifierNamesGenerator: "hexadecimal",
  numbersToExpressions: true,
  renameGlobals: false,
  renameProperties: false,
  rotateStringArray: true,
  shuffleStringArray: true,
  simplify: true,
  splitStrings: true,
  splitStringsChunkLength: 10,
  selfDefending: false,
  stringArray: true,
  stringArrayCallsTransform: true,
  stringArrayCallsTransformThreshold: 0.75,
  stringArrayEncoding: ["base64", "rc4"],
  stringArrayIndexShift: true,
  stringArrayRotate: true,
  stringArrayShuffle: true,
  stringArrayThreshold: 1,
  stringArrayWrappersChainedCalls: true,
  stringArrayWrappersCount: 2,
  stringArrayWrappersParametersMaxCount: 4,
  stringArrayWrappersType: "function",
  transformObjectKeys: false,

  unicodeEscapeSequence: false,
  ignoreImports: true,
  sourceMap: false,
  target: "browser",
};

const largeOptions = {
  ...baseOptions,
  splitStrings: false,
  numbersToExpressions: false,
  deadCodeInjection: false,
  transformObjectKeys: false,
  stringArrayEncoding: ["base64"],
  stringArrayWrappersCount: 0,
  stringArrayWrappersChainedCalls: false,
  stringArrayThreshold: 0.8,
  controlFlowFlattening: false,
};

async function walk(dir, out = []) {
  for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) await walk(full, out);
    else out.push(full);
  }
  return out;
}

const files = await walk(PUBLIC_DIR);
const jsFiles = files.filter((f) => f.endsWith(".js"));
const mapFiles = files.filter((f) => f.endsWith(".map"));

for (const map of mapFiles) {
  await unlink(map).catch(() => {});
  console.log(`obfuscate: removed sourcemap ${map}`);
}

if (!jsFiles.length) {
  console.log("obfuscate: no client JS found under .output/public/assets (skipping)");
  process.exit(0);
}

let totalBefore = 0;
let totalAfter = 0;
for (const file of jsFiles) {
  // One read, one write, one number. The size and the code come out of the
  // same buffer, so there is no separate check-then-use: nothing between
  // reading the file and rewriting it can disagree with what was read, and a
  // file that changed mid-build can only ever be replaced by the obfuscated
  // form of the bytes we actually transformed.
  const code = await readFile(file, "utf8");
  const size = Buffer.byteLength(code);
  const large = size > 500_000;
  const result = obfuscate(code, large ? largeOptions : baseOptions);
  const out = result.getObfuscatedCode();
  await writeFile(file, out);
  totalBefore += size;
  totalAfter += Buffer.byteLength(out);
  console.log(
    `obfuscate: ${file.replace(process.cwd() + "/", "")} ${(size / 1024).toFixed(0)} KB -> ${(Buffer.byteLength(out) / 1024).toFixed(0)} KB`,
  );
}
console.log(
  `obfuscate: ${jsFiles.length} files, ${(totalBefore / 1024).toFixed(0)} KB -> ${(totalAfter / 1024).toFixed(0)} KB`,
);

// ---------------------------------------------------------------------------
// Keep Nitro's public asset manifest in sync with the files we just rewrote.
//
// Nitro bakes a manifest into the server bundle (#nitro/virtual/public-assets-data)
// holding each public file's byte size, etag and mtime. Its static handler then
// sets `Content-Length` and `ETag` straight from that manifest. Obfuscation runs
// AFTER `vite build`, so without this the manifest still advertises the pre-obfuscation
// size: every client JS chunk is served truncated (e.g. 70 bytes of a 7.6 KB file),
// the browser dies with "SyntaxError: Unexpected end of input", nothing hydrates
// and every button/link/redirect on the site silently stops working.
// ---------------------------------------------------------------------------
const SERVER_DIR = join(process.cwd(), ".output", "server");

// Same shape as the `etag` npm package Nitro uses: "<size-hex>-<sha1-base64, 27 chars>".
// The static handler only compares the header against the manifest value, so any
// stable per-content value works; matching the format keeps 304 revalidation honest.
function assetEtag(buf) {
  const hash = createHash("sha1").update(buf).digest("base64").substring(0, 27);
  return `"${buf.length.toString(16)}-${hash}"`;
}

// Find the end of the JSON object literal starting at `start` (a `{`). Tracks
// string/escape state so braces inside values (paths, etags) cannot fool it.
function findObjectEnd(code, start) {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < code.length; i++) {
    const ch = code[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

async function syncPublicAssetManifest() {
  const entries = await readdir(SERVER_DIR, { withFileTypes: true }).catch(() => []);
  const candidates = entries
    .filter((e) => e.isFile() && (e.name.endsWith(".mjs") || e.name.endsWith(".js")))
    .map((e) => join(SERVER_DIR, e.name));

  let patched = 0;
  for (const file of candidates) {
    let code = await readFile(file, "utf8");
    const marker = "var public_assets_data_default = ";
    const start = code.indexOf(marker);
    if (start < 0) continue;
    const jsonStart = code.indexOf("{", start + marker.length);
    if (jsonStart < 0) continue;
    const jsonEnd = findObjectEnd(code, jsonStart);
    if (jsonEnd < 0) continue;

    let data;
    try {
      data = JSON.parse(code.slice(jsonStart, jsonEnd + 1));
    } catch {
      console.warn(
        `obfuscate: could not parse public asset manifest in ${relative(process.cwd(), file)}, skipping sync`,
      );
      continue;
    }

    let changed = false;
    for (const [id, asset] of Object.entries(data)) {
      if (!asset || typeof asset !== "object" || typeof asset.path !== "string") continue;
      const fullPath = resolve(SERVER_DIR, asset.path);
      let buf;
      let realMtime;
      try {
        // Size, etag and mtime all come from one open handle, so the three
        // values describe the same bytes even if the file is rewritten while
        // the manifest is being synced.
        const handle = await open(fullPath, "r");
        try {
          buf = await handle.readFile();
          realMtime = (await handle.stat()).mtime.toJSON();
        } finally {
          await handle.close();
        }
      } catch {
        continue;
      }
      const realSize = buf.length;
      const realEtag = assetEtag(buf);
      if (asset.size !== realSize || asset.etag !== realEtag || asset.mtime !== realMtime) {
        asset.size = realSize;
        asset.etag = realEtag;
        asset.mtime = realMtime;
        changed = true;
        patched++;
      }
    }

    if (changed) {
      code = code.slice(0, jsonStart) + JSON.stringify(data, null, 2) + code.slice(jsonEnd + 1);
      await writeFile(file, code);
      console.log(
        `obfuscate: synced public asset manifest in ${relative(process.cwd(), file)} (${patched} entries)`,
      );
    }
  }
  if (!patched) console.log("obfuscate: public asset manifest already in sync");
}

await syncPublicAssetManifest();
