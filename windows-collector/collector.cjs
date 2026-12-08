const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { createInterface } = require('node:readline/promises');

function powerShell(command, extraEnv = {}) {
  try {
    const executable = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    return execFileSync(executable, ['-NoProfile', '-NonInteractive', '-Command', command], {
      encoding: 'utf8', windowsHide: true, timeout: 5000,
      env: { ...process.env, ...extraEnv }, stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}

function installedApp() {
  const running = powerShell("(Get-Process -Name 'Modrinth App','ModrinthApp' -ErrorAction SilentlyContinue | Select-Object -First 1).Path");
  if (running && fs.existsSync(running)) return running;
  const roots = [
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs'),
    process.env.LOCALAPPDATA, process.env.ProgramFiles, process.env['ProgramFiles(x86)'],
  ].filter(Boolean);
  for (const root of new Set(roots)) {
    for (const folder of ['Modrinth App', 'ModrinthApp', 'Modrinth']) {
      for (const name of ['Modrinth App.exe', 'ModrinthApp.exe']) {
        const candidate = path.join(root, folder, name);
        if (fs.existsSync(candidate)) return candidate;
      }
    }
  }
  return undefined;
}

function describeExecutable(file, readVersion) {
  const bytes = fs.readFileSync(file);
  if (bytes.length < 64 || bytes.readUInt16LE(0) !== 0x5a4d) {
    throw new Error('Select the installed Modrinth App.exe.');
  }
  const offset = bytes.readUInt32LE(60);
  if (offset + 6 > bytes.length || bytes.readUInt32LE(offset) !== 0x4550) {
    throw new Error('Select the installed Modrinth App.exe.');
  }
  const machine = bytes.readUInt16LE(offset + 4);
  const architectures = new Map([[0x8664, 'x64'], [0xaa64, 'ARM64'], [0x14c, 'x86']]);
  return { bytes, lines: [
    `Executable architecture: ${architectures.get(machine) || 'unknown'}`,
    `File version: ${readVersion(file) || 'unavailable'}`,
    `Executable size: ${bytes.length} bytes`,
    `SHA-256: ${crypto.createHash('sha256').update(bytes).digest('hex')}`,
  ] };
}

function writeBundle(folder, lines, bytes) {
  let directory;
  try {
    directory = fs.mkdtempSync(path.join(folder, 'Modrinth-Compatibility-'));
  } catch (error) {
    if (folder === os.tmpdir()) throw error;
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'Modrinth-Compatibility-'));
  }
  try {
    fs.writeFileSync(path.join(directory, 'report.txt'), lines.join('\r\n') + '\r\n', { flag: 'wx' });
    if (bytes) fs.writeFileSync(path.join(directory, 'Modrinth App.exe'), bytes, { flag: 'wx' });
    return directory;
  } catch (error) {
    fs.rmSync(directory, { recursive: true, force: true });
    throw error;
  }
}

async function main(args) {
  if (args[0] === '--self-test' && args.length === 3) {
    const result = describeExecutable(args[1], () => 'test version');
    console.log(writeBundle(args[2], result.lines, result.bytes));
    return;
  }
  if (process.platform !== 'win32') throw new Error('Windows is required.');
  const file = args[0] || installedApp();
  const lines = [
    'Modrinth compatibility report',
    `Windows version: ${os.release()}`,
    `Windows architecture: ${process.env.PROCESSOR_ARCHITEW6432 || process.env.PROCESSOR_ARCHITECTURE || os.arch()}`,
  ];
  let bytes;
  if (file) {
    if (!/^modrinth ?app\.exe$/i.test(path.basename(file))) {
      throw new Error('Choose the installed Modrinth App.exe, not the installer.');
    }
    console.log('This will copy only the installed Modrinth executable and write a version and checksum report.');
    console.log('Nothing will be uploaded. Only share the files if you have permission.');
    const confirm = createInterface({ input: process.stdin, output: process.stdout });
    try {
      const answer = await confirm.question('Create the compatibility folder? [y/N] ');
      if (!/^y(?:es)?$/i.test(answer.trim())) {
        console.log('Cancelled.');
        return;
      }
    } finally {
      confirm.close();
    }
    const result = describeExecutable(file, (selected) => powerShell(
      '(Get-Item -LiteralPath $env:MODRINTH_COLLECTOR_INPUT).VersionInfo.FileVersion',
      { MODRINTH_COLLECTOR_INPUT: path.resolve(selected) }
    ));
    lines.push(...result.lines);
    bytes = result.bytes;
  } else {
    lines.push('Modrinth was not found. Open the normal Modrinth app and run the collector again.');
  }
  const folder = writeBundle(path.dirname(process.execPath), lines, bytes);
  console.log(`Files saved to:\n${folder}`);
  if (bytes) console.log('Send report.txt and Modrinth App.exe from that folder.');
  else console.log('Open Modrinth and run this collector again to collect its executable.');

}

main(process.argv.slice(2)).catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
}).finally(async () => {
  if (process.platform === 'win32' && process.stdin.isTTY) {
    const consoleInput = createInterface({ input: process.stdin, output: process.stdout });
    try { await consoleInput.question('Press Enter to close.'); } finally { consoleInput.close(); }
  }
});
