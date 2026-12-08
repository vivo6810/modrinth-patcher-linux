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

function patchAsset(assetOffset, lengthOffset, replacements) {
  const assetLength = Number(binary.readBigUInt64LE(lengthOffset));
  const original = binary.subarray(assetOffset, assetOffset + assetLength);
  let source = zlib.brotliDecompressSync(original).toString('utf8');

  for (const [before, after] of replacements) {
    assert.equal(source.split(before).length, 2, `Unexpected count for ${before}`);
    source = source.replace(before, after);
  }

  const asset = zlib.brotliCompressSync(source, {
    params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 },
  });
  assert.ok(asset.length <= assetLength, 'Patched asset exceeds the original slot');
  assert.deepEqual(zlib.brotliDecompressSync(asset), Buffer.from(source));
  asset.copy(binary, assetOffset);
  binary.writeBigUInt64LE(BigInt(asset.length), lengthOffset);
}

// Main frontend asset: hide the sidebar promos and use the theme's solid background.
patchAsset(0x190d873, 0x3bbb610, [
  [
    'b(`div`,{class:p([`app-sidebar mt-px relative',
    'b(`div`,{style:{background:`var(--color-bg)`},class:p([`app-sidebar mt-px relative',
  ],
  ['i.showAd?{paddingBottom:', 'false?{paddingBottom:'],
  ['e.showAd||c(E)?', 'c(E)?'],
  ['e.showAd?(m(),M(GD,{key:0,onUpgradeHeight:', 'false?(m(),M(GD,{key:0,onUpgradeHeight:'],
]);

// Home page asset: keep the translated label and its existing visibility condition.
patchAsset(0x1726d08, 0x3bba490, [
  [
    'w(i(Et),{key:0,class:`!border-green !bg-bg-green !px-2 !font-medium !text-green`},{default:k(()=>[a(i(ve),{"aria-hidden":`true`}),h(` `+t(i(c)(i(b).newInstance)),1)]),_:1})',
    'm(`span`,{key:0,style:{color:`var(--color-green)`}},t(i(c)(i(b).newInstance)),1)',
  ],
]);

// Both stylesheets define the default keyboard focus ring.
const focusRing = [['--color-focus-ring:#ea80ff', '--color-focus-ring:var(--color-brand)']];
patchAsset(0x5e99a4, 0x3bb58b0, focusRing);
patchAsset(0x13317dd, 0x3bb8e50, focusRing);

fs.writeFileSync(outputPath, binary, { flag: 'wx', mode: 0o700 });
