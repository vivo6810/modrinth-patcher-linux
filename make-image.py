# Construct a minimal SquashFS 4.0 with regular files and one root directory.
import pathlib
import struct
import subprocess
import sys

if len(sys.argv) != 2:
    sys.exit('Usage: python3 make-image.py /path/to/x86-64-runtime-donor.AppImage')

files = [pathlib.Path('patcher/AppRun'), pathlib.Path('patcher/patch.cjs')]
for file in files:
    if not file.is_file():
        sys.exit(f'Missing package input: {file}')

runtime = pathlib.Path(sys.argv[1]).resolve()
try:
    offset = int(subprocess.check_output([runtime, '--appimage-offset']))
except (ValueError, OSError, subprocess.CalledProcessError) as exc:
    sys.exit(f'Could not read AppImage runtime: {exc}')
if not 64 <= offset <= runtime.stat().st_size:
    sys.exit('Invalid AppImage filesystem offset')
with runtime.open('rb') as stream:
    prefix = bytearray(stream.read(offset))
    squash_magic = stream.read(4)
if prefix[:6] != b'\x7fELF\x02\x01' or squash_magic != b'hsqs' or prefix[18:20] != b'\x3e\x00':
    sys.exit('The runtime donor must be an x86-64 Type 2 AppImage')
prefix[8:11] = b'AI\x02'
section_offset = struct.unpack_from('<Q', prefix, 40)[0]
header_size, count, names_index = struct.unpack_from('<HHH', prefix, 58)
headers = [struct.unpack_from('<IIQQQQIIQQ', prefix, section_offset+i*header_size)
           for i in range(count)]
strings = headers[names_index][4]
for header in headers:
    name = strings + header[0]
    if prefix[name:prefix.index(0, name)] in (b'.upd_info', b'.sha256_sig', b'.sig_key'):
        start, length = header[4:6]
        prefix[start:start+length] = bytes(length)

pack = lambda layout, *values: struct.pack('<' + layout, *values)
def metadata(data):
    assert len(data) < 8192
    return pack('H', 0x8000 | len(data)) + data

image = bytearray(96)
block_size = 131072
inodes = bytearray()
entries = bytearray()
for number, file in enumerate(files, 2):
    name = file.name.encode()
    data = file.read_bytes()
    start = len(image)
    image.extend(data)
    entries += pack('HhHH', len(inodes), number - 2, 2, len(name) - 1) + name
    mode = 0o755 if file.name == 'AppRun' else 0o644
    inodes += pack('HHHHII', 2, mode, 0, 0, 0, number)
    inodes += pack('IIII', start, 0xffffffff, 0, len(data))
    for pos in range(0, len(data), block_size):
        inodes += pack('I', 0x1000000 | min(block_size, len(data) - pos))
directory = pack('III', len(files) - 1, 0, 2) + entries
root = len(inodes)
inodes += pack('HHHHII', 1, 0o755, 0, 0, 0, 1)
inodes += pack('IIHHI', 0, 2, len(directory) + 3, 0, 1)
inode_table = len(image)
image.extend(metadata(inodes))
directory_table = len(image)
image.extend(metadata(directory))
id_block = len(image)
image.extend(metadata(pack('I', 0)))
id_table = len(image)
image.extend(pack('Q', id_block))
absent = 0xffffffffffffffff
image[:96] = pack('IIIIIHHHHHHQQQQQQQQ', 0x73717368, len(files)+1, 0,
                  block_size, 0, 1, 17, 0x0210, 1, 4, 0, root, len(image),
                  id_table, absent, inode_table, directory_table, absent, absent)
out = pathlib.Path('modrinthpatcher-linux.AppImage')
out.write_bytes(prefix + image)
out.chmod(0o755)
