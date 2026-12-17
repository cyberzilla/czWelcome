import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkgPath = path.join(rootDir, 'package.json');
const lockPath = path.join(rootDir, 'package-lock.json');
const manifestPath = path.join(rootDir, 'public', 'manifest.json');

const args = process.argv.slice(2);
const checkOnly = args.includes('--check');
const rawVersionArg = args.find((arg) => !arg.startsWith('-'));

function normalizeSemver(input) {
  const cleaned = input.trim().replace(/^v/i, '');
  const match = /^(\d+)\.(\d+)\.(\d+)(-[0-9A-Za-z.-]+)?$/.exec(cleaned);
  if (!match) {
    throw new Error(`Invalid semantic version: "${input}" (expected X.Y.Z or vX.Y.Z)`);
  }
  return {
    full: cleaned,
    manifest: `${match[1]}.${match[2]}.${match[3]}`,
  };
}

const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const hasLock = fs.existsSync(lockPath);
const lock = hasLock ? JSON.parse(fs.readFileSync(lockPath, 'utf8')) : null;

if (checkOnly) {
  const expected = normalizeSemver(rawVersionArg ?? pkg.version);
  const lockRootMismatch = hasLock && lock.version !== expected.full;
  const lockPkgMismatch = hasLock && lock.packages?.['']?.version !== expected.full;
  if (
    pkg.version !== expected.full ||
    manifest.version !== expected.manifest ||
    lockRootMismatch ||
    lockPkgMismatch
  ) {
    console.error(
      `Version mismatch: package.json=${pkg.version}, manifest.json=${manifest.version}, lock=${lock?.version}, expected=${expected.full}`,
    );
    process.exit(1);
  }
  console.log(`Versions synchronized: v${pkg.version} (manifest ${manifest.version})`);
  process.exit(0);
}

const next = normalizeSemver(rawVersionArg ?? process.env.RELEASE_VERSION ?? pkg.version);
pkg.version = next.full;
manifest.version = next.manifest;

fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8');
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');

if (hasLock && lock) {
  lock.version = next.full;
  if (lock.packages && lock.packages['']) {
    lock.packages[''].version = next.full;
  }
  fs.writeFileSync(lockPath, JSON.stringify(lock, null, 2) + '\n', 'utf8');
}

console.log(`Synced package.json (${pkg.version}), lockfile, & public/manifest.json (${manifest.version})`);
