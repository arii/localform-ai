#!/usr/bin/env node
// ============================================================================
// LocalForm AI Extension Build & Preview Packaging Script
// Validates manifest, checks referenced assets, builds to dist/ (dev) or
// dist/preview/ (config-free distributable preview with --preview).
// ============================================================================

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { emitLegacyMatcher } from './legacy-matcher.mjs';
import { emitFirebaseBundle } from './firebase-bundle.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const EXT_SRC = path.join(ROOT_DIR, 'extension');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const PREVIEW_MODE = process.argv.includes('--preview');

// Developer-only files that must never enter a distributable preview package.
const PREVIEW_EXCLUDED_FILES = new Set([
  'lib/firebase-config.js',
]);
const PREVIEW_EXCLUDED_BASENAME_PATTERNS = [
  /^\./,          // dotfiles (.DS_Store, .env*, etc.)
  /\.local\./i,   // *.local.*
  /\.(bak|swp|tmp)$/i,
];

function isExcludedFromPreview(relPosix) {
  if (PREVIEW_EXCLUDED_FILES.has(relPosix)) return true;
  const parts = relPosix.split('/');
  return parts.some((part) => PREVIEW_EXCLUDED_BASENAME_PATTERNS.some((re) => re.test(part)));
}

function copyRecursive(src, dest, { rootSrc = src, preview = false } = {}) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const child of fs.readdirSync(src).sort()) {
      const childSrc = path.join(src, child);
      const relPosix = path.relative(rootSrc, childSrc).split(path.sep).join('/');
      if (preview && isExcludedFromPreview(relPosix)) continue;
      copyRecursive(childSrc, path.join(dest, child), { rootSrc, preview });
    }
  } else {
    fs.copyFileSync(src, dest);
  }
}

function collectFiles(dir, rootDir = dir) {
  const out = [];
  for (const name of fs.readdirSync(dir).sort()) {
    const full = path.join(dir, name);
    const stat = fs.statSync(full);
    if (stat.isDirectory()) {
      out.push(...collectFiles(full, rootDir));
    } else if (stat.isFile()) {
      out.push({
        full,
        rel: path.relative(rootDir, full).split(path.sep).join('/'),
      });
    }
  }
  return out;
}

// Pure-Node deterministic ZIP writer (DEFLATE, fixed DOS timestamp 1980-01-01,
// sorted UTF-8 entry paths). Fails loudly on any I/O error; no Python needed.
function writeDeterministicZip(sourceDir, archivePath, excludeAbsPath = null) {
  const entries = collectFiles(sourceDir).filter((f) => f.full !== excludeAbsPath);
  if (entries.length === 0) {
    throw new Error(`No files found in ${sourceDir} to archive.`);
  }

  const localParts = [];
  const centralParts = [];
  let offset = 0;

  // Fixed DOS time (00:00:00) & date (1980-01-01) for reproducible archives.
  const dosTime = 0;
  const dosDate = (1 << 5) | 1;

  for (const { full, rel } of entries) {
    const nameBuf = Buffer.from(rel, 'utf8');
    const raw = fs.readFileSync(full);
    const compressed = zlib.deflateRawSync(raw, { level: 9 });
    const crc = zlib.crc32(raw) >>> 0;

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);        // version needed: 2.0
    localHeader.writeUInt16LE(0x0800, 6);    // UTF-8 filename flag
    localHeader.writeUInt16LE(8, 8);         // method: DEFLATE
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);      // version made by
    centralHeader.writeUInt16LE(20, 6);      // version needed
    centralHeader.writeUInt16LE(0x0800, 8);  // UTF-8 filename flag
    centralHeader.writeUInt16LE(8, 10);      // method: DEFLATE
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(raw.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  fs.writeFileSync(archivePath, Buffer.concat([...localParts, centralBuf, eocd]));
  return entries.map((e) => e.rel);
}

function listZipEntryNames(archivePath) {
  const buf = fs.readFileSync(archivePath);
  if (buf.length < 22 || buf.readUInt32LE(buf.length - 22) !== 0x06054b50) {
    throw new Error(`Invalid ZIP archive (missing EOCD): ${archivePath}`);
  }
  const entryCount = buf.readUInt16LE(buf.length - 12);
  let pos = buf.readUInt32LE(buf.length - 6);
  const names = [];
  for (let i = 0; i < entryCount; i++) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) {
      throw new Error(`Corrupt ZIP central directory at entry ${i}: ${archivePath}`);
    }
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    names.push(buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8'));
    pos += 46 + nameLen + extraLen + commentLen;
  }
  return names;
}

console.log(
  PREVIEW_MODE
    ? '⚡ Building LocalForm AI Config-Free Preview Package...\n'
    : '⚡ Building LocalForm AI Chrome Extension...\n'
);

// 1. Check extension directory
if (!fs.existsSync(EXT_SRC)) {
  console.error(`❌ Source directory not found: ${EXT_SRC}`);
  process.exit(1);
}

// 2. Emit the classic-script matcher twin for the content script.
emitLegacyMatcher();
console.log('✅ Emitted classic-script matcher twin: lib/matcher.legacy.js (from lib/matcher.js)');

// 2b. Bundle the Firebase AI Logic SDK into extension/vendor/. Gitignored; rebuilt every build.
try {
  const { kb } = emitFirebaseBundle();
  console.log(`✅ Emitted Firebase AI Logic bundle: vendor/firebase-ai.bundle.js (${kb} KB)`);
} catch (err) {
  console.error(`❌ Firebase bundle step failed: ${err.message}`);
  process.exit(1);
}

// 3. Validate manifest.json
const manifestPath = path.join(EXT_SRC, 'manifest.json');
if (!fs.existsSync(manifestPath)) {
  console.error(`❌ manifest.json not found in ${EXT_SRC}`);
  process.exit(1);
}

let manifest;
try {
  manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (manifest.manifest_version !== 3 || !manifest.version) {
    throw new Error('manifest.json must declare manifest_version 3 and a non-empty version.');
  }
  console.log(`✅ manifest.json loaded (Name: "${manifest.name}", v${manifest.version})`);
} catch (err) {
  console.error(`❌ Failed to parse manifest.json: ${err.message}`);
  process.exit(1);
}

// 3b. Verify referenced files
const requiredFiles = [
  manifest.background?.service_worker,
  manifest.side_panel?.default_path,
  ...(manifest.content_scripts?.flatMap((cs) => cs.js) || []),
  ...Object.values(manifest.icons || {}),
].filter(Boolean);

let missingCount = 0;
for (const relFile of requiredFiles) {
  const fullPath = path.join(EXT_SRC, relFile);
  if (fs.existsSync(fullPath)) {
    const stat = fs.statSync(fullPath);
    console.log(`  ✓ Asset verified: ${relFile} (${(stat.size / 1024).toFixed(1)} KB)`);
  } else {
    console.error(`  ✗ Missing asset: ${relFile}`);
    missingCount++;
  }
}

if (missingCount > 0) {
  console.error(`\n❌ Build failed: ${missingCount} required asset(s) missing.`);
  process.exit(1);
}

// 4. Copy files to target output directory
const exampleConfigPath = path.join(EXT_SRC, 'lib', 'firebase-config.example.js');
if (!fs.existsSync(exampleConfigPath)) {
  console.error(`❌ Missing template config: ${exampleConfigPath}`);
  process.exit(1);
}

let unpackedDir;
let zipPath;

if (PREVIEW_MODE) {
  const previewRoot = path.join(DIST_DIR, 'preview');
  unpackedDir = path.join(previewRoot, 'unpacked');
  zipPath = path.join(previewRoot, `localform-ai-v${manifest.version}-preview.zip`);
  if (fs.existsSync(previewRoot)) {
    fs.rmSync(previewRoot, { recursive: true, force: true });
  }
  fs.mkdirSync(unpackedDir, { recursive: true });
  copyRecursive(EXT_SRC, unpackedDir, { rootSrc: EXT_SRC, preview: true });
  // Always substitute the clean example template — never inherit local firebase-config.js.
  const previewConfigPath = path.join(unpackedDir, 'lib', 'firebase-config.js');
  fs.copyFileSync(exampleConfigPath, previewConfigPath);

  // Hard config-free verification before zipping.
  const actualConfig = fs.readFileSync(previewConfigPath, 'utf8');
  const templateConfig = fs.readFileSync(exampleConfigPath, 'utf8');
  if (actualConfig !== templateConfig) {
    console.error('❌ Preview verification failed: lib/firebase-config.js does not match firebase-config.example.js.');
    process.exit(1);
  }
  console.log(`\n✅ Prepared config-free preview unpacked directory: ${unpackedDir}`);
} else {
  unpackedDir = DIST_DIR;
  zipPath = path.join(DIST_DIR, 'localform-ai-extension.zip');
  if (fs.existsSync(DIST_DIR)) {
    fs.rmSync(DIST_DIR, { recursive: true, force: true });
  }
  fs.mkdirSync(DIST_DIR, { recursive: true });
  copyRecursive(EXT_SRC, DIST_DIR, { rootSrc: EXT_SRC, preview: false });
  const firebaseConfig = path.join(DIST_DIR, 'lib', 'firebase-config.js');
  if (!fs.existsSync(firebaseConfig)) {
    fs.copyFileSync(exampleConfigPath, firebaseConfig);
  }
  console.log(`\n✅ Copied all extension files to: ${DIST_DIR}`);
}

// 5. Create and verify .zip package (hard failure on error; no external zip/Python required)
try {
  writeDeterministicZip(unpackedDir, zipPath, zipPath);
  const archivedEntries = listZipEntryNames(zipPath);
  if (!archivedEntries.includes('manifest.json')) {
    throw new Error('Archive root is missing manifest.json.');
  }
  for (const relFile of requiredFiles) {
    const posixRel = relFile.split(path.sep).join('/');
    if (!archivedEntries.includes(posixRel)) {
      throw new Error(`Archive is missing manifest-referenced asset: ${posixRel}`);
    }
  }
  const zipStat = fs.statSync(zipPath);
  console.log(
    `✅ Packaged and verified ZIP archive: ${zipPath} (${(zipStat.size / 1024).toFixed(1)} KB, ${archivedEntries.length} files, manifest.json at root)`
  );
} catch (err) {
  console.error(`❌ ZIP packaging failed: ${err.message}`);
  process.exit(1);
}

console.log(PREVIEW_MODE ? '\n📦 Preview Package Complete!' : '\n📦 Extension Build Complete!');
console.log('----------------------------------------------------');
console.log(`Unpacked Extension Path: ${unpackedDir}`);
console.log(`ZIP Archive Path:        ${zipPath}`);
if (!PREVIEW_MODE) {
  console.log(`Development Source Path: ${EXT_SRC}`);
}
console.log('\nTo load into Google Chrome:');
console.log('1. Open chrome://extensions in Chrome');
console.log('2. Toggle "Developer mode" on (top right)');
console.log('3. Click "Load unpacked" and select:');
console.log(`   ${unpackedDir}`);
console.log('----------------------------------------------------\n');
