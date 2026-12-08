## Features

- Cache the patched executable so repeat launches skip recompressing the bundled UI assets.
- Discover embedded assets by their ELF metadata and UI signatures. Compatible Flatpak updates can be patched automatically.

## Fixes

- If Modrinth is open, the patcher asks you to close it, waits, and then launches the patched app.
- If an updated build cannot be matched, launching from the app menu falls back to standard Modrinth.

## Compatibility

System-installed x86-64 Flathub only. Node.js is required when generating a new patch. Tested on Modrinth 0.24.0 and with a simulated asset relocation. Future builds that change the UI patterns may need a patcher update.

Run the [one-time install command](https://github.com/vivo6810/modrinth-patcher-linux#install) to update the app-menu entry.
