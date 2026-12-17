import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkgPath = path.join(rootDir, 'package.json');
const lockPath = path.join(rootDir, 'package-lock.json');
const manifestPath = path.join(rootDir, 'public', 'manifest.json');

const args = process.argv.slice(2);
const checkOnly = args.includes('--check');
const printNext = args.includes('--next-version');

function readFlagValue(flag) {
  const idx = args.indexOf(flag);
  if (idx !== -1 && idx + 1 < args.length) {
    return args[idx + 1];
  }
  return null;
}

const currentOverride = readFlagValue('--current');
const tagsOverride = readFlagValue('--tags');

const rawVersionArg = args.find(
  (arg, i) =>
    !arg.startsWith('-') &&
    args[i - 1] !== '--current' &&
    args[i - 1] !== '--tags',
);

function parseSemver(input) {
  const cleaned = input.trim().replace(/^v/i, '');
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(cleaned);
  if (!match) {
    throw new Error(`Invalid semantic version: "${input}" (expected X.Y.Z or vX.Y.Z)`);
  }
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  return {
    full: cleaned,
    base: `${major}.${minor}.${patch}`,
    manifest: `${major}.${minor}.${patch}`,
    major,
    minor,
    patch,
    prerelease: match[4] ?? '',
  };
}

function compareSemver(a, b) {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  if (a.patch !== b.patch) return a.patch - b.patch;
  if (!a.prerelease && b.prerelease) return 1;
  if (a.prerelease && !b.prerelease) return -1;
  return a.prerelease.localeCompare(b.prerelease);
}

function readGitTags() {
  if (tagsOverride !== null) {
    return tagsOverride
      .split(/[,\r\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  try {
    const out = execFileSync('git', ['tag', '-l', 'v*'], {
      cwd: rootDir,
      encoding: 'utf8',
    });
    return out
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

function resolveNextVersion(currentRaw, tagNames) {
  const current = parseSemver(currentRaw);
  const parsedTags = [];
  const existingBases = new Set();

  for (const tag of tagNames) {
    try {
      const parsed = parseSemver(tag);
      parsedTags.push(parsed);
      existingBases.add(parsed.base);
    } catch {
      // Ignore non-semver tags
    }
  }

  if (parsedTags.length === 0) {
    return current.full;
  }

  parsedTags.sort(compareSemver);
  const highestTag = parsedTags[parsedTags.length - 1];

  if (compareSemver(current, highestTag) > 0 && !existingBases.has(current.base)) {
    return current.full;
  }

  const ceiling = compareSemver(current, highestTag) >= 0 ? current : highestTag;
  let nextPatch = ceiling.patch + 1;
  while (existingBases.has(`${ceiling.major}.${ceiling.minor}.${nextPatch}`)) {
    nextPatch += 1;
  }
  return `${ceiling.major}.${ceiling.minor}.${nextPatch}`;
}

const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const hasLock = fs.existsSync(lockPath);
const lock = hasLock ? JSON.parse(fs.readFileSync(lockPath, 'utf8')) : null;

if (printNext) {
  const nextVer = resolveNextVersion(currentOverride ?? pkg.version, readGitTags());
  process.stdout.write(`${nextVer}\n`);
  process.exit(0);
}

if (checkOnly) {
  const expected = parseSemver(rawVersionArg ?? pkg.version);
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

const next = parseSemver(rawVersionArg ?? process.env.RELEASE_VERSION ?? pkg.version);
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
