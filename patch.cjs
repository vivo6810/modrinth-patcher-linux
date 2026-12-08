const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const zlib = require('node:zlib');

const binaryPath = process.argv[2];
if (!binaryPath) throw new Error('Usage: node patch.cjs /path/to/modrinth-app-wrapped');

const binary = fs.readFileSync(binaryPath);
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');
assert.equal(sha256(binary), 'd3a17734dcca8505a099229e71087728c536fd98eba70e837580527faba9e73a',
  'Unsupported Modrinth executable');

const assetOffset = 0x190d873;
const lengthOffset = 0x3bbb610;
const assetLength = Number(binary.readBigUInt64LE(lengthOffset));
let source = zlib.brotliDecompressSync(binary.subarray(assetOffset, assetOffset + assetLength)).toString('utf8');

for (const [before, after] of [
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
assert.equal(sha256(binary), 'aa4737f4aa69a68c804294fea51791d071e4aac19c9cb160bb3b4eb52ebff4b5',
  'Build output differs from the verified patch. Check the Node.js and Brotli versions.');
fs.writeFileSync('patcher/sidebar.br', asset);
