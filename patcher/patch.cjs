const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const zlib = require('node:zlib');

const [binaryPath, outputPath] = process.argv.slice(2);
if (!binaryPath || !outputPath) throw new Error('Usage: node patch.cjs INPUT OUTPUT');

const binary = fs.readFileSync(binaryPath);
// Tauri stores each asset as a relocated path pointer and a relocated Brotli
// data pointer, each followed by its length. Resolve those through the ELF sections.
assert.ok(binary.length >= 64 && binary.subarray(0, 6).equals(Buffer.from([0x7f, 69, 76, 70, 2, 1])),
  'Expected a little-endian ELF64 executable');
assert.equal(binary.readUInt16LE(18), 62, 'Expected an x86-64 executable');
const readWord = (offset) => {
  const value = Number(binary.readBigUInt64LE(offset));
  assert.ok(Number.isSafeInteger(value), 'Invalid ELF word');
  return value;
};
const sectionOffset = readWord(40);
const sectionSize = binary.readUInt16LE(58);
const sectionCount = binary.readUInt16LE(60);
assert.ok(sectionSize === 64 && sectionCount && sectionOffset + sectionSize * sectionCount <= binary.length,
  'Invalid ELF section table');
const sections = Array.from({ length: sectionCount }, (_, index) => {
  const at = sectionOffset + index * sectionSize;
  return {
    type: binary.readUInt32LE(at + 4),
    flags: readWord(at + 8),
    address: readWord(at + 16),
    offset: readWord(at + 24),
    size: readWord(at + 32),
    entrySize: readWord(at + 56),
  };
});
const fileSections = sections.filter(({ type, flags, offset, size }) =>
  type !== 8 && (flags & 2) && offset + size <= binary.length);
function fileOffset(address, length) {
  const section = fileSections.find(({ address: start, size }) =>
    address >= start && address + length <= start + size);
  return section ? section.offset + address - section.address : undefined;
}
const relocations = new Map();
for (const section of fileSections) {
  if (section.type !== 4 || section.entrySize !== 24 || section.size % 24) continue;
  for (let at = section.offset; at < section.offset + section.size; at += 24) {
    if (readWord(at + 8) === 8) relocations.set(readWord(at), readWord(at + 16));
  }
}
assert.ok(relocations.size, 'ELF has no supported relative asset relocations');

function findAsset(namePattern, marker) {
  const matches = [];
  for (const [slot, pathAddress] of relocations) {
    const dataAddress = relocations.get(slot + 16);
    if (dataAddress === undefined) continue;
    const pathOffset = fileOffset(pathAddress, 8);
    if (pathOffset === undefined || binary.toString('ascii', pathOffset, pathOffset + 8) !== '/assets/') continue;
    const pathLengthOffset = fileOffset(slot + 8, 8);
    const lengthOffset = fileOffset(slot + 24, 8);
    if (pathLengthOffset === undefined || lengthOffset === undefined) continue;
    const pathLength = Number(binary.readBigUInt64LE(pathLengthOffset));
    if (pathLength < 12 || pathLength > 256 || fileOffset(pathAddress, pathLength) === undefined) continue;
    const name = binary.toString('ascii', pathOffset, pathOffset + pathLength);
    if (!namePattern.test(name)) continue;
    const length = Number(binary.readBigUInt64LE(lengthOffset));
    if (length <= 0 || length > 8 * 1024 * 1024) continue;
    const offset = fileOffset(dataAddress, length);
    if (offset === undefined) continue;
    let source;
    try {
      source = zlib.brotliDecompressSync(binary.subarray(offset, offset + length),
        { maxOutputLength: 16 * 1024 * 1024 }).toString('utf8');
    } catch {
      continue;
    }
    if (source.includes(marker)) matches.push({ name, offset, lengthOffset, length, source });
  }
  assert.equal(matches.length, 1, `Expected one matching asset for ${marker}, found ${matches.length}`);
  return matches[0];
}

function patchAsset({ name, offset, lengthOffset, length, source }, replacements) {
  for (const [before, after] of replacements) {
    const count = typeof before === 'string' ? source.split(before).length - 1 : [...source.matchAll(before)].length;
    assert.equal(count, 1, `Unexpected match count in ${name} for ${before}`);
    source = source.replace(before, after);
  }

  if (name.endsWith('.js')) {
    const check = spawnSync(process.execPath, ['--input-type=module', '--check'], { input: source });
    assert.equal(check.status, 0, `Invalid patched JavaScript in ${name}`);
  }
  const asset = zlib.brotliCompressSync(source, {
    params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 },
  });
  assert.ok(asset.length <= length, 'Patched asset exceeds the original slot');
  assert.deepEqual(zlib.brotliDecompressSync(asset), Buffer.from(source));
  asset.copy(binary, offset);
  binary.writeBigUInt64LE(BigInt(asset.length), lengthOffset);
}

// Match the sidebar markup and behavior without relying on minified identifiers.
patchAsset(findAsset(/^\/assets\/index-[\w-]+\.js$/, 'app-sidebar mt-px relative'), [
  [
    /(\w+\(`div`,\{)(class:\w+\(\[\x60app-sidebar mt-px relative)/g,
    '$1style:{background:`var(--color-bg)`},$2',
  ],
  [/\b[\w$]+\.showAd\?\{paddingBottom:`calc\(1rem \+ \$\{[\w$]+\.value\}px\)`\}/g,
    'false?{paddingBottom:`0px`}'],
  [/\b[\w$]+\.showAd\|\|(\w+\([\w$]+\)\?`opacity-100`:`opacity-0`)/g, '$1'],
  [/\b[\w$]+\.showAd\?(?=\(\w+\(\),\w+\([\w$]+,\{key:0,onUpgradeHeight:)/g, 'false?'],
]);

// Use the element-block renderer from the neighboring div in the same component.
patchAsset(findAsset(/^\/assets\/Index-[\w-]+\.js$/, 'app.home.jump-back-in.new-instance'), [
  [
    /(newlyAdded\?\(([\w$]+)\(\),)[\w$]+\([\w$]+\([\w$]+\),\{key:0,class:`!border-green !bg-bg-green !px-2 !font-medium !text-green`\},\{default:[\w$]+\(\(\)=>\[[\w$]+\([\w$]+\([\w$]+\),\{"aria-hidden":`true`\}\),[\w$]+\(` `\+(\w+\(\w+\(\w+\)\(\w+\(\w+\)\.newInstance\)\)),1\)\]\),_:1\}\)(?=.{0,400}\b\2\(\),([\w$]+)\(`div`,\{class:)/g,
    '$1$4(`span`,{key:0,style:{color:`var(--color-green)`}},$3,1)',
  ],
]);

// Both stylesheets define the default keyboard focus ring.
const focusRing = [['--color-focus-ring:#ea80ff', '--color-focus-ring:var(--color-brand)']];
patchAsset(findAsset(/^\/assets\/index-[\w-]+\.css$/, '--color-focus-ring:#ea80ff'), focusRing);
patchAsset(findAsset(/^\/assets\/_plugin-vue_export-helper-[\w-]+\.css$/, '--color-focus-ring:#ea80ff'), focusRing);

fs.writeFileSync(outputPath, binary, { flag: 'wx', mode: 0o700 });
