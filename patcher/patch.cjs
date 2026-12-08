const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const zlib = require('node:zlib');

const [binaryPath, outputPath] = process.argv.slice(2);
if (!binaryPath || !outputPath) throw new Error('Usage: node patch.cjs INPUT OUTPUT');

const binary = fs.readFileSync(binaryPath);
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');
assert.equal(sha256(binary), 'd3a17734dcca8505a099229e71087728c536fd98eba70e837580527faba9e73a',
  'Unsupported Modrinth executable');

const assetOffset = 0x190d873;
const lengthOffset = 0x3bbb610;
const assetLength = Number(binary.readBigUInt64LE(lengthOffset));
let source = zlib.brotliDecompressSync(binary.subarray(assetOffset, assetOffset + assetLength)).toString('utf8');

for (const [before, after] of [
  [
    'b(`div`,{class:p([`app-sidebar mt-px relative',
    'b(`div`,{style:{background:`var(--color-bg)`},class:p([`app-sidebar mt-px relative',
  ],
  ['i.showAd?{paddingBottom:', 'false?{paddingBottom:'],
  ['e.showAd||c(E)?', 'c(E)?'],
  ['e.showAd?(m(),M(GD,{key:0,onUpgradeHeight:', 'false?(m(),M(GD,{key:0,onUpgradeHeight:'],
]) {
  assert.equal(source.split(before).length, 2, `Unexpected count for ${before}`);
  source = source.replace(before, after);
}

const asset = zlib.brotliCompressSync(source, {
  params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 },
});
assert.ok(asset.length <= assetLength, 'Patched asset exceeds the original slot');
asset.copy(binary, assetOffset);
binary.writeBigUInt64LE(BigInt(asset.length), lengthOffset);
assert.deepEqual(zlib.brotliDecompressSync(asset), Buffer.from(source));
fs.writeFileSync(outputPath, binary, { flag: 'wx', mode: 0o700 });
