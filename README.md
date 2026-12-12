# Modrinth Patcher

An unofficial patcher for the Modrinth App. It removes sidebar promotions, gives the sidebar a solid background, simplifies the **New instance** label, and turns the default keyboard focus ring green. The original Modrinth executable stays in place. Both launchers generate their patched copy locally.

## Downloads

| Platform | File | Supported Modrinth installation |
| --- | --- | --- |
| Linux x86-64 | `modrinthpatcher-linux.AppImage` | **System-installed Flathub Flatpak only** |
| Windows x64 preview | `Modrinth-Patcher-Windows-x64.exe` | **Official Modrinth App 0.24.0**, exact build listed below |

Get both files from [GitHub Releases](../../releases). The temporary Windows data collector is a separate diagnostic download.

## Linux

Install the x86-64 system Flatpak from Flathub first. The patcher uses Node.js to generate a new patch (Node.js 22 or later recommended) and `flock` from util-linux. From your download folder, run:

```bash
chmod +x modrinthpatcher-linux.AppImage
./modrinthpatcher-linux.AppImage --appimage-extract-and-run --install
```

Open **Modrinth App** from your application menu. If Modrinth is already open, the patcher asks you to close it, then opens the patched copy. It reuses the cached copy on subsequent launches. If a Flatpak update changes the UI beyond what the patcher recognizes, the menu entry opens standard Modrinth.

Use `--check` to check compatibility or `--uninstall` to remove the custom menu entry. The Linux path was verified against Modrinth 0.24.0, Flathub commit `5e20f2487a3dcab2a5116978e4483545253b8be7c9cfc707175d57a6b82e568b`. That deployment may show 0.23.1 in its Flatpak metadata.

## Windows x64 preview

1. Install the official Windows x64 Modrinth App 0.24.0.
2. Double-click `Modrinth-Patcher-Windows-x64.exe`. If it prompts for a file, select the installed `Modrinth App.exe`.
3. Close Modrinth if prompted. The patcher creates a verified copy under `%LOCALAPPDATA%\ModrinthPatcher` and launches it. Run the patcher again to open that copy later.

Node.js is bundled. This preview accepts the installed binary with SHA-256 `d7fd3c4d85d7129b6ae1028c64d08ad5ae7e379425b20dc0d9b89a40f6d58c30`. We verified patch generation against that exact executable. The Windows desktop launch still needs a live test. The preview is unsigned. Your normal Modrinth shortcut continues to launch the installed app.

## Build and source

Build the Linux AppImage with Python 3 and a trusted executable x86-64 Type 2 AppImage as the runtime donor:

```bash
python3 make-image.py /path/to/runtime-donor.AppImage
```

The Windows entry point is in [windows/main.cjs](windows/main.cjs). The release workflow packages the verified Node.js payload and checks the final executable digest before publication. The shipped patchers contain no copy of the Modrinth app.

See [LICENSE](LICENSE) and the [upstream Modrinth source](https://github.com/modrinth/code/tree/v0.24.0).
