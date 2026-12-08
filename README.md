# Modrinth Patcher for Linux

Hide the **Modrinth Hosting banner** and **Modrinth+ promo card** in the Modrinth App sidebar. The installer adds a per-user app-menu entry. It runs a temporary patched executable in the existing Flatpak sandbox, using your existing instances, saves, and accounts.

## Compatibility

**Flatpak only. Requires the system-installed x86-64 Modrinth App from Flathub and the supported build listed below.**

- Linux x86-64 with the system-installed Flathub package `com.modrinth.ModrinthApp`.
- Modrinth 0.24.0, verified against Flatpak commit `5e20f2487a3dcab2a5116978e4483545253b8be7c9cfc707175d57a6b82e568b`. The Flatpak version label for this deployment may display 0.23.1.
- Compatibility is determined by the executable's SHA-256. The menu entry persists across upgrades. When an update replaces the executable with an unsupported build, the entry launches stock Modrinth.

## Install

Download `modrinthpatcher.AppImage` from [Releases](../../releases). Close Modrinth, open a terminal in the download directory, and run:

```bash
chmod +x modrinthpatcher.AppImage
./modrinthpatcher.AppImage --appimage-extract-and-run --install
```

Open **Modrinth App** from your application menu. Setup is per user and requires no elevated privileges. Use `--check` in place of `--install` to check compatibility. Use `--uninstall` to remove the custom menu entry and restore the default launcher.

## Build from source

Requires Node.js with Brotli, Python 3, and an executable x86-64 Type 2 AppImage to supply the AppImage runtime. Run from the repository root:

```bash
node patch.cjs /path/to/modrinth-app-wrapped
python3 make-image.py /path/to/runtime-donor.AppImage
```

For the supported system Flatpak, the input executable is `files/bin/modrinth-app-wrapped` under the path printed by `flatpak info --system --show-location com.modrinth.ModrinthApp`. The generator extracts the embedded frontend locally, patches the sidebar conditions, and verifies the expected output hash before packaging. The repository contains the patcher source. The original Modrinth executable and generated frontend payload are build inputs and outputs, respectively.

This is an unofficial project. See [LICENSE](LICENSE) for the patcher source and [Modrinth's upstream repository](https://github.com/modrinth/code/tree/v0.24.0) for the app's source and licensing.
