












import { readdir, readFile, stat, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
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
  const code = await readFile(file, "utf8");
  const size = (await stat(file)).size;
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
