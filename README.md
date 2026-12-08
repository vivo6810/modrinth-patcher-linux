# Modrinth Patcher for Linux

Hide the **Modrinth Hosting banner** and **Modrinth+ promo card** in the Modrinth App sidebar. The sidebar uses a solid theme background, the default keyboard focus ring is green, and the Home page’s **New instance** badge appears as plain green text. The installer adds a per-user app-menu entry. It runs a cached patched executable in the existing Flatpak sandbox, using your existing instances, saves, and accounts.

## Compatibility

**Flatpak only. Requires the system-installed x86-64 Modrinth App from Flathub and a compatible build.**

- Node.js 22 or newer is recommended when generating a patch. The launcher also uses `flock` from util-linux.
- Modrinth 0.24.0, verified against Flatpak commit `5e20f2487a3dcab2a5116978e4483545253b8be7c9cfc707175d57a6b82e568b`. The Flatpak version label for this deployment may display 0.23.1.
- The patcher looks for matching embedded frontend assets after upgrades. It caches by executable and patch-script SHA-256. If the UI no longer matches, the menu entry launches stock Modrinth.

## Install

Download `modrinthpatcher-linux.apimage` from [Releases](../../releases). Open a terminal in the download directory, and run:

```bash
chmod +x modrinthpatcher-linux.apimage
./modrinthpatcher-linux.apimage --appimage-extract-and-run --install
```

Open **Modrinth App** from your application menu. Setup is per user and requires no elevated privileges. If Modrinth is already running, the patcher asks you to close it, waits, then starts the patched copy. Use `--check` in place of `--install` to check compatibility. Use `--uninstall` to remove the custom menu entry and restore the default launcher.

## Build from source

Requires Python 3 and a trusted executable x86-64 Type 2 AppImage to supply the AppImage runtime. Run from the repository root:

```bash
python3 make-image.py /path/to/runtime-donor.AppImage
```

For the supported system Flatpak, the input executable is `files/bin/modrinth-app-wrapped` under the path printed by `flatpak info --system --show-location com.modrinth.ModrinthApp`. The generator locates the embedded frontend assets, patches them and verifies the replacements before caching them. The repository contains the patcher source. The AppImage contains the patcher and AppImage runtime. It generates the replacement frontend locally from the installed Flatpak executable and reuses the cached result on later launches.

This is an unofficial project. See [LICENSE](LICENSE) for the patcher source and [Modrinth's upstream repository](https://github.com/modrinth/code/tree/v0.24.0) for the app's source and licensing.
