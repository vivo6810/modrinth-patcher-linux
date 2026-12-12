const assert = require('node:assert/strict');
const zlib = require('node:zlib');
function patchBinary(binary) {
const isWindows = binary.subarray(0, 2).toString('ascii') === 'MZ';

const readWord = (offset) => {
  const value = Number(binary.readBigUInt64LE(offset));
  assert.ok(Number.isSafeInteger(value), 'Invalid ELF word');
  return value;
};
// Resolve Tauri's path and data pointers through file-backed binary sections.
function readElf() {
  assert.ok(binary.length >= 64 && binary.subarray(0, 6).equals(Buffer.from([0x7f, 69, 76, 70, 2, 1])),
    'Expected a little-endian ELF64 executable');
  assert.equal(binary.readUInt16LE(18), 62, 'Expected a Linux x86-64 executable');
  const relativeRelocation = 8; // R_X86_64_RELATIVE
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
  const relocations = new Map();
  for (const section of fileSections) {
    if (section.type !== 4 || section.entrySize !== 24 || section.size % 24) continue;
    for (let at = section.offset; at < section.offset + section.size; at += 24) {
      if (readWord(at + 8) === relativeRelocation) relocations.set(readWord(at), readWord(at + 16));
    }
  }
  return { fileSections, relocations };
}

function readPe() {
  const header = binary.readUInt32LE(60);
  assert.ok(header + 24 <= binary.length && binary.readUInt32LE(header) === 0x4550,
    'Expected a PE executable');
  assert.equal(binary.readUInt16LE(header + 4), 0x8664, 'Expected a Windows x64 executable');
  const count = binary.readUInt16LE(header + 6);
  const optionalSize = binary.readUInt16LE(header + 20);
  const optional = header + 24;
  const table = optional + optionalSize;
  assert.ok(optionalSize >= 32 && table + count * 40 <= binary.length &&
    binary.readUInt16LE(optional) === 0x20b, 'Invalid PE32+ header');
  const imageBase = readWord(optional + 24);
  const fileSections = [];
  for (let at = table; at < table + count * 40; at += 40) {
    const name = binary.toString('ascii', at, at + 8).replace(/\0.*$/, '');
    const size = binary.readUInt32LE(at + 16);
    const offset = binary.readUInt32LE(at + 20);
    if (size && offset + size <= binary.length) {
      fileSections.push({ name, size, offset, address: imageBase + binary.readUInt32LE(at + 12) });
    }
  }

  const pathPointers = new Set();
  const prefix = Buffer.from('/assets/');
  for (const { name, size, offset, address } of fileSections) {
    if (name !== '.rdata' && name !== '.data') continue;
    const section = binary.subarray(offset, offset + size);
    for (let at = section.indexOf(prefix); at !== -1; at = section.indexOf(prefix, at + prefix.length)) {
      pathPointers.add(address + at);
    }
  }
  const relocations = new Map();
  for (const { name, size, offset, address } of fileSections) {
    if (name !== '.rdata' && name !== '.data') continue;
    for (let at = offset; at + 32 <= offset + size; at += 8) {
      const pointer = binary.readUInt32LE(at) + 0x100000000 * binary.readUInt32LE(at + 4);
      if (!pathPointers.has(pointer)) continue;
      const slot = address + at - offset;
      relocations.set(slot, pointer);
      relocations.set(slot + 16, readWord(at + 16));
    }
  }
  return { fileSections, relocations };
}

const { fileSections, relocations } = isWindows ? readPe() : readElf();
assert.ok(relocations.size, 'No supported asset pointers found');
function fileOffset(address, length) {
  const section = fileSections.find(({ address: start, size }) =>
    address >= start && address + length <= start + size);
  return section ? section.offset + address - section.address : undefined;
}

function indexAssets() {
  const assets = [];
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
    const length = Number(binary.readBigUInt64LE(lengthOffset));
    if (length <= 0 || length > 8 * 1024 * 1024) continue;
    const offset = fileOffset(dataAddress, length);
    if (offset === undefined) continue;
    assets.push({ name, offset, lengthOffset, length });
  }
  return assets;
}

const assets = indexAssets();
function findAsset(namePattern, marker) {
  const matches = [];
  for (const asset of assets) {
    if (!namePattern.test(asset.name)) continue;
    const { offset, length } = asset;
    let source;
    try {
      source = zlib.brotliDecompressSync(binary.subarray(offset, offset + length),
        { maxOutputLength: 16 * 1024 * 1024 }).toString('utf8');
    } catch {
      continue;
    }
    if (source.includes(marker)) matches.push({ ...asset, source });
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
  [/\b[\w$]+\.showAd\?\{paddingBottom:`calc\(1rem \+ \$\{[\w$]+\.value\}px\)`\}:void 0/g,
    'void 0'],
  [/\b[\w$]+\.showAd\|\|(\w+\([\w$]+\)\?`opacity-100`:`opacity-0`)/g, '$1'],
  [/\b[\w$]+\.showAd\?(?=\(\w+\(\),\w+\([\w$]+,\{key:0,onUpgradeHeight:)/g, 'false?'],
  ...(isWindows ? [[
    /async function ([\w$]+)\(([\w$]+)=!1\)\{return await [\w$]+\(`plugin:ads\|init_ads_window`,\{overrideShown:\2,dpr:window\.devicePixelRatio\}\)\}/g,
    'async function $1(){}',
  ]] : []),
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

}
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, execFileSync } = require('node:child_process');
const { createInterface } = require('node:readline/promises');
const { setTimeout: delay } = require('node:timers/promises');

const originalHash = 'd7fd3c4d85d7129b6ae1028c64d08ad5ae7e379425b20dc0d9b89a40f6d58c30';
const patchedHash = 'cdcbfa4c86f0feb12d1f4ec98f0984f30ab9a8b08bbce2cce7ba24e3643ba626';
const hash = (data) => crypto.createHash('sha256').update(data).digest('hex');
const readHash = (file) => fs.existsSync(file) ? hash(fs.readFileSync(file)) : null;

function buildPatch(input, output) {
  const binary = fs.readFileSync(input);
  if (hash(binary) !== originalHash) {
    throw new Error('This preview supports the official Modrinth App 0.24.0 Windows x64 executable. Select the installed app, not the setup file.');
  }
  patchBinary(binary);
  if (hash(binary) !== patchedHash) throw new Error('The patched copy did not match the verified output.');
  fs.writeFileSync(output, binary, { flag: 'wx' });
}

async function locateModrinth(input) {
  if (input) return path.resolve(input);
  const roots = [
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs'),
    process.env.LOCALAPPDATA,
    process.env.ProgramFiles,
    process.env['ProgramFiles(x86)'],
    process.env.ProgramW6432,
  ].filter(Boolean);
  const names = ['Modrinth App', 'ModrinthApp', 'Modrinth'];
  for (const root of new Set(roots)) {
    for (const name of names) {
      const candidate = path.join(root, name, 'Modrinth App.exe');
      if (fs.existsSync(candidate) && readHash(candidate) === originalHash) return candidate;
    }
  }
  const console = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const chosen = (await console.question('Paste the full path to the installed Modrinth App.exe: ')).trim().replace(/^"(.*)"$/, '$1');
    if (chosen) return path.resolve(chosen);
  } finally {
    console.close();
  }
  throw new Error('No installed executable was selected.');
}

async function waitUntilClosed() {
  const tasklist = path.join(process.env.SystemRoot, 'System32', 'tasklist.exe');
  const running = () => /"(?:Modrinth App|Modrinth-patched)\.exe",/i.test(
    execFileSync(tasklist, ['/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true })
  );
  if (!running()) return;
  console.log('Close Modrinth. The patched copy will open automatically.');
  while (running()) await delay(1000);
}

async function main(args) {
  if (args[0] === '--self-test' && args.length === 3) {
    buildPatch(args[1], args[2]);
    console.log('Verified patch output.');
    return;
  }
  if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('Windows x64 is required.');
  const original = await locateModrinth(args[0]);
  if (readHash(original) !== originalHash) {
    throw new Error('Select the installed official Modrinth App 0.24.0 Windows x64 executable.');
  }
  await waitUntilClosed();
  const cache = path.join(process.env.LOCALAPPDATA, 'ModrinthPatcher', '0.24.0-x64');
  fs.mkdirSync(cache, { recursive: true });
  let output = path.join(cache, 'Modrinth-patched.exe');
  if (readHash(output) !== patchedHash) {
    console.log('Creating a verified patched copy…');
    const staging = fs.mkdtempSync(path.join(cache, 'preview-'));
    output = path.join(staging, 'Modrinth-patched.exe');
    try {
      buildPatch(original, output);
      const canonical = path.join(cache, 'Modrinth-patched.exe');
      try {
        // Link atomically without overwriting an existing file.
        fs.linkSync(output, canonical);
        output = canonical;
        fs.rmSync(staging, { recursive: true });
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
        if (readHash(canonical) === patchedHash) {
          output = canonical;
          fs.rmSync(staging, { recursive: true });
        }
      }
    } catch (error) {
      fs.rmSync(staging, { recursive: true, force: true });
      throw error;
    }
  }
  console.log('Opening patched Modrinth…');
  const child = spawn(output, [], { cwd: path.dirname(original), detached: true, stdio: 'ignore' });
  await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('spawn', resolve);
  });
  child.unref();
}

main(process.argv.slice(2)).catch(async (error) => {
  console.error(error.message);
  process.exitCode = 1;
  if (process.platform === 'win32' && process.stdin.isTTY) {
    const prompt = createInterface({ input: process.stdin, output: process.stdout });
    try { await prompt.question('Press Enter to close.'); } finally { prompt.close(); }
  }
});
